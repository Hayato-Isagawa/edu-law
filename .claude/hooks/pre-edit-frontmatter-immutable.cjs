#!/usr/bin/env node
/**
 * PreToolUse hook (Edit | Write | MultiEdit) — frontmatter immutable guard for edu-law.
 *
 * Blocks silent edits to high-stakes frontmatter fields in
 * src/content/laws/*.md (the 12 law entries).
 *
 * このサイトは自前の法解釈をせず「公式解説への入口」だけを提供する。
 * つまり **URL と識別子そのものが商品**で、e-Gov の法令 ID は不透明:
 *
 *   418AC0000000120 教育基本法 / 322AC0000000026 学校教育法
 *
 * 1 文字違うだけで別の実在法令を指すことがあり、そのときも 200 が返る。
 * link-check(lychee)も astro check も e2e も vrt も、この誤りを検出できない。
 * lastVerified も同様で、黙って日付が進むと stale-check が
 * 「再確認していないものを確認済み」と報告する。
 *
 * Protected fields (a change in how the value reads → permissionDecision="ask"):
 *   - title                 (法令名。officialExplanations[].title も同じキーで拾う)
 *   - order                 (一覧の並び。1〜12)
 *   - eGovUrl               (法令 ID を含む e-Gov URL)
 *   - url                   (officialExplanations[].url)
 *   - lastVerified          (鮮度管理の基準日)
 *   - publishedAt           (公式解説の公表日)
 *   - retrievedAt           (取得日。公共データ利用規約の明記義務)
 *
 * Plus: URLs and e-Gov law IDs anywhere in the file (読む書き方の目安は下にある).
 * officialExplanations は YAML リストなので、URL は多重集合として比較する。
 *
 * 比べるのは、ディスクの現物と、編集を当てた後のファイル全体(Write は content)。
 * old_string と new_string だけを比べると、`lastVerified` の日付だけ・法令 ID の末尾だけの
 * 置き換えには、キー名も ID の全体も現れないので見えない(#463)。
 * 編集後を組み立てられない・現物を読めない・frontmatter を切り出せない・比べ終わらないときは
 * 確認を出す。ただし、機体がとても詰まったときと、入力がとても大きいときは、確認が出ないことが
 * ある(CHECK_TIMEOUT_MS の上のコメント)。
 * MultiEdit は 1 件ごとの変化も見る(全部当てた後だけだと、2 つのリンク先の入れ替えが消える)。
 *
 * 読む書き方の目安(正確な条件は、下の抽出の関数とテストを見る):
 *   - 保護キー: 法令の frontmatter で、行頭(字下げと `- ` の後ろを含む)にある `キー:`。引用符つきの
 *     キーと、コロンの前の空白も読む。値は、同じ行と、キーより深く字下げした続きの行
 *   - URL: `http://` か `https://` で始まる文字列。自サイトと schema.org は除く
 *   - 法令 ID: `322AC0000000026` の形の文字列
 *   - 定数で組む URL: バッククォートの直後の `${名前}/…` `${名前}?…` `${名前}#…`。名前は
 *     半角の英数字・`_`・`$` だけ。サイト内のパスと分かる定数は除く
 *
 * 確認の画面: 保護キーは、変わったキーの値を、変わっていない値も含めて全部、属する項目の名前つきで
 * 出す。URL と法令 ID は、名前(リンクの文字・`label`・`const` の名前など)と値の組が前後で同じものを省く。
 * 名前を決められないものと、同じ名前で値の違うものは省かない。CR・U+2028・U+2029 だけで区切った
 * 行では、別の項目の名前が付くことがある。保護キーの値の途中にあると、値がそこで切れ、後ろだけの
 * 変化には確認が出ない。
 *
 * 見えないことがある変化の例。ほかの書き方にもありうる:
 *   - 複数行の値の、空行・字下げ・行の区切りだけの変化(字下げが浅くなって、`# …` の行が
 *     文字列からコメントに変わるときも)
 *   - フロー形式(`{ title: … }`)、エスケープで書いたキー名、エイリアスが指す先
 *   - 定数の定義で、`http(s)://` から始まらない値(`"www.…"`・`"//…"`・`` `https://${host}` `` の
 *     host・import 元)の書き換え
 *   - 文字列の連結で組む URL と、URL の途中の `)`・空白・引用符より後ろ
 *   - 値の組み合わせだけが変わる Edit / Write(本文やページの 2 つのリンク先の入れ替え、
 *     publishedAt を別の解説へ移す、`href={定数}` を別の定数に替える)
 *   - Write での新規作成(比べる相手が無い。Edit での新規作成は、足した値を確認する)
 *
 * 保護する値が変わらなくても、確認が出ることがある例:
 *   - 定数の中身を決められるかどうかが切り替わる編集(名前と同じ語を、コメントや文など
 *     `${名前}` でない形で書き足す・消すなど)。その定数で組む URL が、触っていないものも並び、
 *     本物の変化が混ざることがある。中身を決められない間は、自サイトの URL も除けない
 *   - YAML のコメントだけの変更のうち、値と見分けていないもの(タグ・アンカーの付いた値など)
 *   - 複数行文字列の中にある、`キー:` の形の行の変更
 *
 * Backed by DELEGATE-52 (arxiv 2604.15597) — sparse silent corruption
 * (Claude 4.6 Opus 26.9% rate) most often targets numeric/URL frontmatter.
 */

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { Worker } = require("node:worker_threads");

const PROTECTED_KEYS = [
  "title",
  "order",
  "eGovUrl",
  "url",
  "lastVerified",
  "publishedAt",
  "retrievedAt",
];

const FRONTMATTER_RE = /^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)/;
const LAW_PATH_RE = /(?:^|\/)src\/content\/laws\/[^/]+\.(md|mdx)$/i;
// ガイドページにも e-Gov リンクが 20 箇所(14 種の ID)直書きされている。
// コンテンツコレクションの外なので、パスを分けて拾う。
const PAGE_PATH_RE = /(?:^|\/)src\/pages\/.+\.astro$/i;
const URL_RE = /\bhttps?:\/\/[^\s)>"']+/gi;
// e-Gov の法令 ID を URL とは別に単独で拾う。
// ページのデータや本文に、URL を伴わず ID だけが書かれていると、その書き換えは URL 集合にも
// `eGovUrl:` の行にも現れない。**最も小さく最も危険な編集**なので、ID そのものを見る。
// 形は「元号年 3 桁 + 種別英字 + 番号」(322AC0000000026 / 321CONSTITUTION)。
// このパターンを src/ 全体に当てると 77 件マッチし、すべて実在の法令 ID だった
// (誤検出ゼロ)。
const EGOV_ID_RE = /\b\d{3}[A-Z][A-Z0-9]{6,}\b/g;
// 自サイトへのリンクと JSON-LD の語彙 URL は「公式解説への入口」ではないので外す。
// ガイドページには両者が 26 本あり、含めると本題と無関係な差分で鳴る。
// 中身を決められない定数で組んだ自サイトの URL は、見分けられないので外れない(下の templateUrls)。
const BOILERPLATE_URL_RE =
  /^https?:\/\/(?:[a-z0-9-]+\.)*(?:edu-evidence\.org|schema\.org)(?:[/:?#]|$)/i;
// ページには、共通部分を定数にして `${cfaResources}/….pdf` と組む公式 URL がある。URL_RE は
// 定数の定義(`http(s)://` で始まる値)しか拾わないので、使う側も拾い、定数を展開してから
// URL の集合に入れる。
// 展開するのは、`const 名前 = "…";` の形の定義が 1 つあり、その名前がほかでは `${名前}` の形で
// しか出てこないときだけ。値が `/` 1 つで始まり、後ろに `/` と `\` のほかの文字が続くなら、
// サイト内のパスとみなして外す。ほかの定数(import・再代入・同名の定義やコメント・型注釈・式の途中の文字列など)は、URL か
// どうかを決められないので `${名前}/…` のまま入れる。定義の側の変更は、`http(s)://` で始まる値の
// ほかは見えないことがある。
// 編集の前後で決められるかどうかが切り替わると、同じ URL でも表し方が変わり、変化として出ることがある。
const TEMPLATE_URL_RE = /`\$\{([A-Za-z_$][\w$]*)\}([/?#][^\s)>"'`]*)/g;
const STRING_CONST_RE =
  /\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*["'`]([^\n"'`]*)["'`]\s*;/g;
const SITE_PATH_RE = /^\/[^/\\]/;

// .astro は `---` の中身が JS で、`title:` がデータとして何度も出てくる。
// 保護キーの抽出は法令エントリ(YAML frontmatter)だけに適用し、
// ページ側は URL の集合だけを見る。
function targetKind(filePath) {
  if (LAW_PATH_RE.test(filePath)) return "law";
  if (PAGE_PATH_RE.test(filePath)) return "page";
  return null;
}

// フォルダのシンボリックリンク越しの編集は、パスの字面に src/content/laws が出ない
function realPath(absPath) {
  try {
    return fs.realpathSync(absPath);
  } catch {
    return absPath;
  }
}

function extractFrontmatter(s) {
  if (!s) return null;
  const m = s.match(FRONTMATTER_RE);
  return m ? m[1] : null;
}

// 保護キーの値。旧 `key:[ \t]*(.+?)[ \t]*$` と同じ値を線形で取る: 前後の [ \t] を落とし、
// 空白だけの値は最後の 1 文字、空なら値なし。正規表現で `(.+?)` と `[ \t]*$` を隣り合わせると、
// 値の途中の長い空白で 2 乗になる(32KB で約 2.4 秒)。
function valueAfterColon(rest) {
  if (!rest) return null;
  const isBlank = (c) => c === " " || c === "\t";
  let i = 0;
  while (i < rest.length && isBlank(rest[i])) i++;
  if (i === rest.length) return rest[rest.length - 1];
  let j = rest.length;
  while (j > i && isBlank(rest[j - 1])) j--;
  return rest.slice(i, j);
}

// 次の行へ続く値。キーより深く字下げした行は、YAML では前のキーの値の続きになる。
function continuationLines(fm, from, column) {
  const lines = [];
  const re = /\r?\n([ \t]*)(.*)/y;
  re.lastIndex = from;
  for (let m = re.exec(fm); m; m = re.exec(fm)) {
    if (m[2] === "") continue;
    if (m[1].length <= column) break;
    lines.push(valueAfterColon(m[2]));
  }
  return lines;
}

// キーの後ろの値と続きの行(改行でつないだもの)から、YAML の値を取る。コメントは値に入れない。
// 引用符は閉じているときだけ外す。片側だけの引用符は値の一部。タグかアンカーで
// 始まる値は、続きの種類を読まず、コメントも含めて全部を値とみなす(確認を出す側に倒す)
function scalarValue(raw) {
  const oneLine = (v) => v.replaceAll("\n", " ");
  const text = raw.replace(/^(?:#.*\n)+/, "");
  if (/^[!&]/.test(text)) return oneLine(text);
  if (/^[|>]/.test(text)) return oneLine(text.replace(/^(\S+)[ \t]+#.*/, "$1"));
  const quoted = text.match(/^(?:"(?:[^"\\]|\\[^])*"|'(?:[^']|'')*')/)?.[0];
  if (quoted && /^(?:\s*$|\s+#)/.test(text.slice(quoted.length)))
    return oneLine(quoted.slice(1, -1));
  if (/^["']/.test(text)) return oneLine(text);
  return text
    .split("\n")
    .filter((line) => !line.startsWith("#"))
    .map((line) => {
      const comment = line.search(/[ \t]#/);
      return comment < 0 ? line : valueAfterColon(line.slice(0, comment));
    })
    .join(" ");
}

function templateUrls(chunk) {
  const uses = (name) => chunk.split(`\${${name}}`).length - 1;
  const names = new Map();
  for (const [name] of chunk.matchAll(/[A-Za-z_$][\w$]*/g))
    names.set(name, (names.get(name) ?? 0) + 1);
  const consts = new Map();
  for (const [, name, value] of chunk.matchAll(STRING_CONST_RE))
    if (names.get(name) - uses(name) === 1) consts.set(name, value);
  return [...chunk.matchAll(TEMPLATE_URL_RE)].flatMap((m) => {
    const [, name, rest] = m;
    const value = consts.get(name) ?? "";
    if (SITE_PATH_RE.test(value)) return [];
    const base = /^https?:[^$]*$/i.test(value) ? value : `\${${name}}`;
    return [{ value: base + rest, index: m.index, length: m[0].length }];
  });
}

function keyValues(fm, key) {
  // 前置きを `[ \t]*(?:-[ \t]*)?` にしてある。移植元の `\s*-?\s*` は
  // **隣り合う 2 つの `*` が空白を分け合える**ため探索が O(N²) に落ちる。
  // 実測(7 キー分を走査、16KB の空白):
  //   \s*-?\s*        2,969ms
  //   [ \t]*-?[ \t]*  2,833ms  ← \s を [ \t] に変えるだけでは直らない
  //   [ \t]*(?:-[ \t]*)?  0.5ms
  // `-` を伴う場合だけ 2 つ目の空白列を許すと分割の曖昧さが消えて線形になる。
  // 実データの抽出結果は 3 変種とも一致する(#169 の時点の laws 12 + pages 20 = 32 ファイル
  // × 保護キー 7 本 × 2 窓 = 448 比較で差分 0)。合成入力では 2 種類だけ差が出て、
  // **どちらも `[ \t]` 版の方が正しい**:
  //   1. **値が空のキー**。`\s` は改行を跨げるので、`\s` 版は `title:` の値として
  //      **次の行をまるごと**拾う。空のまま次の行を編集すると before/after が変わり、
  //      **無関係な ask が出る**(`__tests__` の「値が空のキーは拾わない」が固定している)。
  //   2. `\s` に含まれて `[ \t]` に含まれない非改行文字(全角空白・NBSP・垂直タブ・
  //      フォームフィード)でインデントした行。YAML から見るとキー名自体が別物
  //      (`　title`)なので、拾う方が誤り。
  //
  // 詰めておく理由: 遅いと、比べる処理が CHECK_TIMEOUT_MS で打ち切られ、変わった値の
  // 出ない確認(Bash 側では「照合していない」という警告)になる。
  const re = new RegExp(
    `^([ \\t]*(?:-[ \\t]*)?)(["']?)${key}\\2[ \\t]*:(.*)$`,
    "gm"
  );
  const values = [];
  for (const m of fm.matchAll(re)) {
    const first = valueAfterColon(m[3]);
    const rest = continuationLines(fm, m.index + m[0].length, m[1].length);
    const v = scalarValue(
      [...(first === null ? [] : [first]), ...rest].join("\n")
    );
    if (v) values.push({ value: v, index: m.index });
  }
  return values;
}

// http(s) の URL と、定数で組む URL。自サイトと schema.org は除く
function urlValues(chunk) {
  return [
    ...[...chunk.matchAll(URL_RE)].map((m) => ({
      value: m[0],
      index: m.index,
      length: m[0].length,
    })),
    ...templateUrls(chunk),
  ].filter((u) => !BOILERPLATE_URL_RE.test(u.value));
}

// 保護キーは frontmatter の窓から、URL はファイルの全体から拾う。
// 窓を分けているのは、extractFrontmatter が閉じフェンス以降を捨てるため。同じ窓を
// 使うと本文リンクの監視が外れる。このサイトでは本文の公式解説リンクも
// frontmatter の URL と同じく商品なので、そこは全体で見る。
function captureProtectedFields(fm, chunk = fm, { keys = true } = {}) {
  if (!fm && !chunk) return new Map();
  const map = new Map();
  for (const key of keys ? PROTECTED_KEYS : []) {
    const values = keyValues(fm || "", key).map((v) => v.value);
    if (values.length) map.set(key, values);
  }
  const urls = urlValues(chunk || "").map((u) => u.value);
  if (urls.length) map.set("__urls__", urls.sort());

  const ids = (chunk || "").match(EGOV_ID_RE) || [];
  if (ids.length) map.set("__egovIds__", [...ids].sort());
  return map;
}

function diffMaps(beforeM, afterM) {
  const allKeys = new Set([...beforeM.keys(), ...afterM.keys()]);
  const diffs = [];
  for (const key of allKeys) {
    const before = beforeM.get(key) ?? [];
    const after = afterM.get(key) ?? [];
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      diffs.push({ key, before, after });
    }
  }
  return diffs;
}

const KEY_LINE_RE = /^(["']?)([^\s"'#:]+)\1[ \t]*:(?:[ \t]+(.*))?$/;
const NO_VALUE_RE = /^(?:[!&]\S*[ \t]*)?(?:#.*)?$/;

// frontmatter の各行が属する項目を、字下げから求める。画面に出す名前のためだけに使い、確認を
// 出すかどうかは、これで決めない。値のあるキーより深い行は、その値の続きとみなす。
function fmRows(fm) {
  const rows = [];
  const root = { count: 0 };
  let path = [];
  let text = null;
  for (const m of fm.matchAll(/^([ \t]*)(-(?=[ \t]|$)[ \t]*)?(.*)$/gm)) {
    const [, { length: indent }, dash = "", body] = m;
    if (!dash && (!body || body.startsWith("#"))) continue;
    if (text && indent > text.column) {
      rows.push({ index: m.index, path, key: text.key, inText: true });
      continue;
    }
    const inside = (p) =>
      p.column < indent || (p.column === indent && dash && !p.item);
    while (path.length && !inside(path.at(-1))) path = path.slice(0, -1);
    if (dash) {
      const n = ++(path.at(-1) ?? root).count;
      path = [...path, { column: indent, item: true, name: `#${n}` }];
    }
    const [, , key, value = ""] = body.match(KEY_LINE_RE) ?? [];
    const column = indent + dash.length;
    rows.push({ index: m.index, path, key });
    text = null;
    if (key && NO_VALUE_RE.test(value))
      path = [...path, { column, name: key, count: 0 }];
    else if (body) text = { column, key };
  }
  return rows;
}

function rowAt(rows, index) {
  let [low, high] = [0, rows.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (rows[mid].index <= index) low = mid + 1;
    else high = mid;
  }
  return rows[low - 1];
}

// 値の属する項目の名前(`officialExplanations「解説の title」`)。リストの項目は title で呼び、
// title が無いときと、title 自身の値には、何番目かを付ける。key を渡さなければ、行のキーも添える
function fmNames(fm) {
  const rows = fmRows(fm);
  const titles = new Map();
  for (const { value, index } of keyValues(fm, "title")) {
    const { path, inText } = rowAt(rows, index) ?? {};
    const item = path?.at(-1);
    if (item?.item && !inText) titles.set(item, value);
  }
  return (index, key) => {
    // コメントの中の URL は、どのキーの値でもない
    const line = fm.slice(fm.lastIndexOf("\n", index - 1) + 1, index);
    if (!key && /(?:^|[ \t])#/.test(line)) return { name: "" };
    const { path = [], key: lineKey } = rowAt(rows, index) ?? {};
    let numbered = false;
    const names = path.map((p) => {
      if (!p.item) return ` ${p.name}`;
      const title = titles.get(p);
      if (!title || key === "title") numbered = true;
      return title && key !== "title" ? `「${title}」` : ` ${p.name}`;
    });
    const owner = names.join("").trim();
    if (key) return { name: owner, numbered };
    return { name: [owner, lineKey].filter(Boolean).join(" "), numbered };
  };
}

// 本文とページのリンクの名前: リンクの文字、`const` の名前、同じ字下げの並びにある `label`。
// 1 つに決められなければ空にする
function linkName(text, index) {
  const line = text.lastIndexOf("\n", index - 1) + 1;
  const before = text.slice(line, index);
  if (before.endsWith("](")) {
    let depth = 1;
    let i = before.length - 2;
    while (depth && --i >= 0)
      depth += before[i] === "]" ? 1 : before[i] === "[" ? -1 : 0;
    return depth ? "" : before.slice(i + 1, -2);
  }
  const name = text
    .slice(Math.max(0, index - 200), index)
    .match(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*["'`]?$/);
  if (name) return name[1];
  if (!/^[ \t]*[\w$]+:[ \t]*["'`]?$/.test(before)) return "";
  const indent = before.search(/[^ \t]/);
  const labels = [];
  const label = /[ \t]*label:\s*(["'`])(.*)\1,?[ \t]*$/my;
  const read = (from, to) => {
    const at = text.slice(from, to).search(/\S/);
    if (at < indent) return at < 0;
    label.lastIndex = from;
    const m = at === indent && label.exec(text);
    if (m) labels.push(m[2]);
    return true;
  };
  for (let end = line - 1; end > 0;) {
    const start = text.lastIndexOf("\n", end - 1) + 1;
    if (!read(start, end)) break;
    end = start - 1;
  }
  for (let start = text.indexOf("\n", index) + 1; start > 0;) {
    const end = text.indexOf("\n", start);
    if (!read(start, end < 0 ? text.length : end)) break;
    start = end + 1;
  }
  return labels.length === 1 ? labels[0] : "";
}

// 1 つのキーの値を、名前つきで、ファイルに出てくる順に全部並べる
function namedValues(text, key, { keys }) {
  const found = keys ? extractFrontmatter(text) : null;
  const fm = found ?? (keys ? text : "");
  const start = found === null ? 0 : text.indexOf(fm);
  const nameInFm = fmNames(fm);
  if (key !== "__urls__" && key !== "__egovIds__")
    return keyValues(fm, key).map(({ value, index }) => ({
      ...nameInFm(index, key),
      value,
    }));
  const nameAt = (index) => {
    const inFm =
      index >= start && index < start + fm.length && nameInFm(index - start);
    return inFm?.name ? inFm : { name: linkName(text, index) };
  };
  const urls = urlValues(text).sort((a, b) => a.index - b.index);
  if (key === "__urls__")
    return urls.map(({ value, index }) => ({ ...nameAt(index), value }));
  let u = 0;
  return [...text.matchAll(EGOV_ID_RE)].map(({ 0: value, index }) => {
    while (u < urls.length && urls[u].index + urls[u].length <= index) u++;
    const inUrl = urls[u]?.index <= index;
    return { ...nameAt(inUrl ? urls[u].index : index), value };
  });
}

// 前後で変わったキーの値。保護キーは、変わっていない値も含めて全部出す。変わった値だけを選ぶと、
// 値が増減したときに、どれが変わったのかを取り違える(#482)。ファイル全体の URL と法令 ID は数が
// 多いので、名前と値の組が前後にあるものだけを省く。名前を決められないものと、同じ名前で値の
// 違うものは省かない(省くと、別の項目の同じ値と取り違える)
function changedValues(before, after, opts) {
  const capture = (text) => {
    const fm = opts.keys ? extractFrontmatter(text) : null;
    return captureProtectedFields(fm ?? text, text, opts);
  };
  return diffMaps(capture(before), capture(after)).map(({ key }) => {
    let [x, y] = [before, after].map((text) => namedValues(text, key, opts));
    if (key === "__urls__" || key === "__egovIds__") {
      const shared = new Set();
      for (const list of [x, y]) {
        const seen = new Map();
        for (const { name, value } of list)
          if ((seen.get(name) ?? value) !== value) shared.add(name);
          else seen.set(name, value);
      }
      const id = (v) =>
        v.name && !shared.has(v.name)
          ? JSON.stringify([v.name, v.value])
          : null;
      const minus = (a, b) => {
        const rest = new Map();
        for (const v of b) rest.set(id(v), (rest.get(id(v)) ?? 0) + 1);
        return a.filter((v) => {
          const n = rest.get(id(v)) ?? 0;
          if (id(v) === null || n === 0) return true;
          rest.set(id(v), n - 1);
          return false;
        });
      };
      [x, y] = [minus(x, y), minus(y, x)];
    }
    const show = (v) => (v.name ? `[${v.name}] ${v.value}` : v.value);
    const numbered = [...x, ...y].some((v) => v.numbered);
    return { key, before: x.map(show), after: y.map(show), numbered };
  });
}

// 値は省略せずに全部出す。先頭や中央で切ると、切った所だけが違う URL の before と after が
// 同じ文字列になり、**何を確認すればよいか分からない ask** になる(= 空押しを育てる)。
// 実データには、57 文字目まで一致する 3 本組と、中央の UUID だけが違いうる 180 文字台の URL がある。
const valueLines = (side, values) =>
  values.length > 1
    ? [`    ${side}:`, ...values.map((v) => `      ${v}`)]
    : [`    ${`${side}:`.padEnd(7)} ${values[0] ?? "∅"}`];

// 値を確かめられないこと。edits を渡すと、その前後をそのまま出す
const unverified = (note, edits = []) => ({
  key: `__unverified__${note}`,
  note,
  edits,
});

// 編集前後のファイル全体を比べる。
function evaluatePair(before, after, { keys = true } = {}) {
  const beforeFm = extractFrontmatter(before);
  const afterFm = extractFrontmatter(after);
  const diffs = changedValues(before, after, { keys });
  // 窓を切り出せないと保護キーの値を正しく読めないので、差分の有無によらず確認に回す。
  // 編集前が空(新規作成)なら、読めない値は無い
  const lostBefore = beforeFm === null && before !== "";
  if (keys && (lostBefore || afterFm === null)) {
    const side = lostBefore ? "before the edit" : "after the edit";
    diffs.push(unverified(`frontmatter block not found: ${side}`));
  }
  return diffs;
}

// Claude Code の Edit と同じ当て方をする(2.1.358 で実測):
//   - `$&` などの置換パターンは解釈しない(`String.prototype.replace` に文字列を渡さない)
//   - new_string が空で old_string が改行で終わらないとき、`old_string + 改行` があれば
//     改行ごと消す。次の行が前の行につながるので、隣の行のキーが消えることがある
// 後者は版で変わりうるので、呼び出し側が eatNewline の両方で当てて比べる。
//
// 当てられなければ理由を返す。
// どれも Edit 自身が hook より前に拒否する。hook まで届くのは、Edit が曲がった引用符などを
// 読み替えて当てるときで、編集後の姿をここでは決められない。
function applyEdit(content, edit, eatNewline) {
  let oldS = toLf(edit?.old_string);
  const newS = toLf(edit?.new_string);
  if (!oldS)
    return content
      ? { problem: "old_string is empty but the file is not" }
      : { text: newS };
  const hits = content.split(oldS).length - 1;
  if (hits === 0) return { problem: "old_string is not in the file as is" };
  if (hits > 1 && edit.replace_all !== true)
    return { problem: `old_string matches ${hits} places in the file` };
  if (
    eatNewline &&
    !newS &&
    !oldS.endsWith("\n") &&
    content.includes(`${oldS}\n`)
  )
    oldS += "\n";
  return { text: content.split(oldS).join(newS) };
}

// Edit は CRLF のファイルを LF に直してから当てる(書き戻すときに CRLF へ戻す)
const toLf = (s) => String(s ?? "").replaceAll("\r\n", "\n");

// 順に変わっていく全文を比べ、同じキーの変化を起きた順にまとめる。1 件ごとに比べるので、
// MultiEdit で元に戻る・入れ替わるだけの変化も残る。frontmatter を切り出せるかは、最初と最後で見る
function compareTexts(texts, opts) {
  const byKey = new Map();
  for (const [i, text] of texts.slice(1).entries())
    for (const { key, note, before, after, numbered } of evaluatePair(
      texts[i],
      text,
      opts
    )) {
      if (note) continue;
      if (!byKey.has(key)) byKey.set(key, { key, steps: [] });
      byKey.get(key).steps.push({ before, after, numbered });
    }
  const notes = evaluatePair(texts[0], texts.at(-1), opts).filter(
    (d) => d.note
  );
  return [...notes, ...byKey.values()];
}

function evaluateEdits(current, edits, opts) {
  const merged = new Map();
  for (const eatNewline of [true, false]) {
    const texts = [toLf(current)];
    for (const [i, e] of edits.entries()) {
      const { text, problem } = applyEdit(texts[i], e, eatNewline);
      if (problem)
        return [
          unverified(`${problem} (edit ${i + 1} of ${edits.length})`, edits),
        ];
      texts.push(text);
    }
    for (const d of compareTexts(texts, opts))
      if (!merged.has(d.key)) merged.set(d.key, d);
  }
  return [...merged.values()];
}

// 比較対象はディスク上の現物。読めない理由で挙動を分ける:
//   ファイルが無い   → 新規作成。Write は比較対象が無いので通す。Edit は空のファイルに当てて、
//                      足した値を確認する(old_string があるなら新規作成ではないので、下と同じ)
//   それ以外の失敗   → 検証できない。通さずに確認を出す(fail-safe)
function evaluatePayload(toolName, toolInput, absPath, opts = {}) {
  const edits =
    toolName === "Edit"
      ? [toolInput]
      : toolName === "MultiEdit" && Array.isArray(toolInput?.edits)
        ? toolInput.edits
        : [];
  let current;
  try {
    current = fs.readFileSync(absPath, "utf8");
  } catch (err) {
    const created = err?.code === "ENOENT" && !edits[0]?.old_string;
    if (created && toolName === "Write") return [];
    if (!created)
      return [
        unverified(
          `current file could not be read (error code): ${err?.code || "read error"}`,
          edits
        ),
      ];
    current = "";
  }
  return toolName === "Write"
    ? compareTexts([current, String(toolInput?.content ?? "")], opts)
    : evaluateEdits(current, edits, opts);
}

// 確かめられなかった編集の前後。前後で同じ行を両端から除き、残りは省略せずに出す
function fmtEdit(edit) {
  const [a, b] = [toLf(edit?.old_string), toLf(edit?.new_string)];
  const [x, y] = [a.split("\n"), b.split("\n")];
  const { head, tail } = commonEnds(x, y);
  const cut = (lines) =>
    [
      ...(head ? ["…"] : []),
      ...lines.slice(head, lines.length - tail),
      ...(tail ? ["…"] : []),
    ].join("\n");
  return [a ? cut(x) : "∅", b ? cut(y) : "∅"];
}

const LABELS = {
  __urls__: "urls (whole file)",
  __egovIds__: "e-Gov law IDs",
};

// 2 つの配列の、先頭と末尾で一致する件数
function commonEnds(a, b) {
  const shorter = Math.min(a.length, b.length);
  let head = 0;
  while (head < shorter && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < shorter - head && a.at(-1 - tail) === b.at(-1 - tail)) tail++;
  return { head, tail };
}

function buildReason(diffs, filePath) {
  const lines = [];
  const notes = diffs.filter((d) => d.note);
  const changed = diffs.filter((d) => !d.note);
  if (notes.length) {
    lines.push(
      `[frontmatter-immutable] Cannot verify protected fields in ${filePath}:`
    );
    for (const { note, edits } of notes) {
      lines.push(`  ${note}`);
      for (const [oldS, newS] of edits.map(fmtEdit))
        lines.push(`    old_string: ${oldS}`, `    new_string: ${newS}`);
    }
  }
  if (changed.length) {
    lines.push(
      `[frontmatter-immutable] Protected fields changed in ${filePath}:`
    );
    const many = (step) => step.before.length > 1 || step.after.length > 1;
    if (changed.some((d) => d.steps.some(many))) {
      lines.push(
        "  変わっていない値も並ぶことがある。before と after を 1 行ずつ照らすこと。"
      );
      if (changed.some((d) => d.steps.some((step) => step.numbered)))
        lines.push("  解説を足すか消すと、後ろの項目の番号(#N)がずれる。");
    }
  }
  for (const d of changed) {
    lines.push(`  ${LABELS[d.key] ?? d.key}:`);
    for (const { before, after } of d.steps) {
      lines.push(...valueLines("before", before));
      lines.push(...valueLines("after", after));
    }
  }
  lines.push("");
  lines.push(
    "法令エントリの frontmatter とページ内の公式リンクは、読者に見せる事実"
  );
  lines.push(
    "そのもの(e-Gov の法令 ID・公式解説 URL・確認日)。e-Gov の ID は 1 文字"
  );
  lines.push(
    "違うだけで別の実在法令を指すことがあり、link-check では気づけない。"
  );
  lines.push("原典で引き直してから適用すること。");
  return lines.join("\n");
}

// 対象の編集なら入力とパスを、対象外か読めない入力なら null を返す
function targetInput(inputOrRaw) {
  let input;
  try {
    input =
      typeof inputOrRaw === "string"
        ? inputOrRaw.trim()
          ? JSON.parse(inputOrRaw)
          : {}
        : inputOrRaw || {};
  } catch {
    return null;
  }

  const toolName = String(input?.tool_name || "");
  if (!["Edit", "Write", "MultiEdit"].includes(toolName)) return null;

  const toolInput = input?.tool_input || {};
  const filePath = String(toolInput?.file_path || "");
  if (!filePath) return null;
  const absPath = path.resolve(String(input?.cwd || ""), filePath);
  const kind = targetKind(absPath) ?? targetKind(realPath(absPath));
  return kind ? { toolName, toolInput, filePath, absPath, kind } : null;
}

function ask(diffs, filePath) {
  const reason = buildReason(diffs, filePath);
  const stdout = JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "ask",
      permissionDecisionReason: reason,
    },
  });

  return { exitCode: 0, stdout, stderr: reason };
}

function run(inputOrRaw, _options = {}) {
  const target = targetInput(inputOrRaw);
  if (!target) return { exitCode: 0 };
  const { toolName, toolInput, filePath, absPath, kind } = target;
  const diffs = evaluatePayload(toolName, toolInput, absPath, {
    keys: kind === "law",
  });
  return diffs.length ? ask(diffs, filePath) : { exitCode: 0 };
}

// 比べる処理は子プロセスで走らせ、終わらなければ確認を出す。hook 自身が settings.json の
// `timeout: 5`(秒)を超えるかメモリ不足で落ちると、確認が出ないまま編集が通る。入力の作り方で
// 遅くなる処理・大きくなる出力はいくつもあるので、1 つずつ上限を置かずに、ここでまとめて受ける。
// 起動が遅れても 5 秒に間に合うように、打ち切りは hook の起動からも数える。
// それでも確認が出ないことがある: 入力の JSON とパスは hook 自身が読むので、とても大きいと打ち切り
// が効かない。Node が動き出すまでの遅れは数えられない。機体がとても詰まると(最低の優先度で動く
// ときなど)、動き出した後のどこでも遅れ、打ち切りも時間どおりには効かない。
const CHECK_TIMEOUT_MS = 3000;
const CHECK_DEADLINE_MS = 4300;
const CHECK_HEAP_MB = 512;
const CHECK_OUTPUT_BYTES = 8 * 1024 * 1024;

const timeLeft = () => {
  const left = Math.floor(CHECK_DEADLINE_MS - performance.now());
  return Math.max(1, Math.min(CHECK_TIMEOUT_MS, left));
};

// 親だけが外から止められると、子を打ち切る相手がいなくなる。比べる処理の間はタイマーが動かない
// ので、別のスレッドから止める
function stopItself() {
  new Worker(
    `setTimeout(() => process.kill(process.pid, "SIGKILL"), ${CHECK_TIMEOUT_MS + 500})`,
    { eval: true }
  ).unref();
}

function runGuarded(raw) {
  const target = targetInput(raw);
  if (!target) return { exitCode: 0 };
  const res = spawnSync(
    process.execPath,
    [
      `--max-old-space-size=${CHECK_HEAP_MB}`,
      __filename,
      "--check",
      String(process.pid),
    ],
    {
      input: raw,
      encoding: "utf8",
      timeout: timeLeft(),
      killSignal: "SIGKILL",
      maxBuffer: CHECK_OUTPUT_BYTES,
    }
  );
  if (!res.error && res.status === 0)
    return { exitCode: 0, stdout: res.stdout, stderr: res.stderr };
  const why = res.error?.code || res.signal || `exit ${res.status}`;
  return ask(
    [
      unverified(
        `the check did not finish (${why}); whether a protected value changed is unknown. Check the diff of this edit yourself.`
      ),
    ],
    target.filePath
  );
}

module.exports = {
  run,
  extractFrontmatter,
  captureProtectedFields,
  diffMaps,
  changedValues,
  fmRows,
  PROTECTED_KEYS,
  FRONTMATTER_RE,
  URL_RE,
  EGOV_ID_RE,
  BOILERPLATE_URL_RE,
  TEMPLATE_URL_RE,
  STRING_CONST_RE,
  SITE_PATH_RE,
  LAW_PATH_RE,
  PAGE_PATH_RE,
  targetKind,
  CHECK_TIMEOUT_MS,
  CHECK_DEADLINE_MS,
};

if (require.main === module) {
  if (process.argv[2] === "--check") stopItself();
  let data = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (c) => {
    data += c;
  });
  process.stdin.on("end", () => {
    const out = process.argv[2] === "--check" ? run(data) : runGuarded(data);
    if (out.stdout) process.stdout.write(out.stdout);
    if (out.stderr)
      process.stderr.write(
        out.stderr.endsWith("\n") ? out.stderr : out.stderr + "\n"
      );
    // **`process.exit()` にしないこと。** stdout がパイプのとき write は非同期なので、
    // 直後に exit すると書き残しが捨てられ、判定 JSON がちょうど 65536B
    // (パイプバッファ)で切れる。切れた JSON は誰もエラーにせず、
    // ディスパッチャは「判定ではない付随出力」として捨てて exit 0 =
    // **ask が無音で消える**。exitCode を置くだけにして、Node に flush させる。
    process.exitCode = Number.isInteger(out.exitCode) ? out.exitCode : 0;
  });
}

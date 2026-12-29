#!/usr/bin/env node
/**
 * PreToolUse / PostToolUse / PostToolUseFailure hook (Bash) — protected-value guard for Bash.
 *
 * pre-edit-frontmatter-immutable.cjs は Edit / Write / MultiEdit しか見ない。法令エントリの
 * `lastVerified` / `publishedAt` / 公式解説の `url` を python3 で書き換えたセッションがあり、
 * 確認が一度も出なかった。本ガードは同じ保護値(保護キー・URL 集合・e-Gov 法令 ID)を
 * Bash の側から見る。姉妹リポ edu-evidence の同名ガードからの移植。
 *
 * 網は 2 枚:
 *   - PreToolUse: コマンド文字列が書き換えの形なら ask(補助。取りこぼしも誤検知もある)
 *   - PreToolUse で全 worktree の対象ファイルの本文を控え、PostToolUse / PostToolUseFailure で
 *     比べて、変化を Claude(additionalContext)とユーザー(systemMessage)へ出す(本命)
 *
 * `~` 起点のセッションではこのリポの settings.json が読まれない。その経路では、ユーザー環境の
 * グローバルなディスパッチャがこのファイルを呼ぶ。require を組み込みに限っているのは、
 * ディスパッチャの sha256 ピンが実行する 1 ファイルしか照合しないため。
 *
 * 既知の限界(値の読み方の限界は pre-edit-frontmatter-immutable.cjs の冒頭と同じ):
 *   - Post が発火しない経路(権限拒否。ユーザーによる中断では PostToolUse は発火しない)では
 *     照合しない
 *   - Post が書き換えの完了前に走る経路(run_in_background・タイムアウトによる自動
 *     バックグラウンド化)では照合が空振りする。事前 ask だけが効く
 *   - 並列の tool call・別セッションの編集・git の切り替えによる変化も、その Bash の
 *     変化として出る(安全側の誤報)
 *   - `src/pages` の事前 ask は、このリポに向いたコマンド(リポ名を含む・cwd がこのリポの中)
 *     だけに出す。cwd が前の Bash の `cd` を反映するかは確かめていないので、取りこぼしうる
 *     (事後照合は拾う)
 *   - 事後なので取り消しはしない
 *   - 控え・判定・照合は子プロセスで走らせ、3 秒(hook の起動からは 4.3 秒)で終わらないか落ちたら
 *     知らせる。Node が動き出すまでの遅れは数えられず、機体がとても詰まると打ち切りも時間どおりに
 *     効かないので、hook ごと止められて何も知らせないことがある。入力の JSON は hook 自身が
 *     読むので、とても大きいときも同じ。事前の判定が終わらないときは、`src/content/laws` か
 *     `src/pages` を含むコマンドに確認を出すので、機体の負荷がとても高いと、読むだけのコマンドにも
 *     出ることがある
 *   - 同じ Bash でこのガードが二重に走る(このリポの配線とユーザー環境のディスパッチャ)と、
 *     変化は Post ごとに 2 回出る。Pre だけが二重に走ると控えと印が残り、1 日より古くなると
 *     次の Pre が消す
 *   - 控えの形が違う版(値を控えていた 2026-12 までの版)とは、互いに照合しない。版をまたいだ
 *     Bash では「照合していない」と警告する
 *   - hook ごと止められたときのほかは、何が起きても exit 0。ディスパッチャ経由では exit 2 が
 *     全 Bash の停止になるため、失敗は systemMessage の警告で知らせる
 */

"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { Worker } = require("node:worker_threads");

// ここから抽出の関数までは pre-edit-frontmatter-immutable.cjs の複製(定義の理由は向こうの
// コメントにある)。一致はテストが実データ全件と合成入力で固定している。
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
const URL_RE = /\bhttps?:\/\/[^\s)>"']+/gi;
const EGOV_ID_RE = /\b\d{3}[A-Z][A-Z0-9]{6,}\b/g;
const BOILERPLATE_URL_RE =
  /^https?:\/\/(?:[a-z0-9-]+\.)*(?:edu-evidence\.org|schema\.org)(?:[/:?#]|$)/i;
const TEMPLATE_URL_RE = /`\$\{([A-Za-z_$][\w$]*)\}([/?#][^\s)>"'`]*)/g;
const STRING_CONST_RE =
  /\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*["'`]([^\n"'`]*)["'`]\s*;/g;
const SITE_PATH_RE = /^\/[^/\\]/;

function extractFrontmatter(s) {
  if (!s) return null;
  const m = s.match(FRONTMATTER_RE);
  return m ? m[1] : null;
}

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

const valueLines = (side, values) =>
  values.length > 1
    ? [`    ${side}:`, ...values.map((v) => `      ${v}`)]
    : [`    ${`${side}:`.padEnd(7)} ${values[0] ?? "∅"}`];

// 控えの対象。法令は Edit 側の LAW_PATH_RE と同じ(直下の .md / .mdx)、ページは再帰
const LAWS_DIR = "src/content/laws";
const LAW_FILE_RE = /\.(md|mdx)$/i;
const PAGES_DIR = "src/pages";
const PAGE_FILE_RE = /\.astro$/i;

// --- 事前 ask: コマンド文字列の補助の網 -----------------------------------
//
// 文字列の走査なので取りこぼしも誤検知も避けられない。取りこぼしは事後照合が拾う。
// 誤検知を抑えるため、対象のパスを含み、かつ書き換えの形をしているときだけ ask する。
// 拡張子は見ない — `git checkout -- src/pages` のようなディレクトリ単位の書き換えを拾うため。

const LAWS_PATH_RE = /\bsrc\/content\/laws\b/;
const PAGES_PATH_RE = /\bsrc\/pages\b/;
const CONTENT_PATH_RE = /\bsrc\/(?:content\/laws|pages)\b/;

// 引用符・空白・区切りを挟まずにコンテンツのパスへ続く 1 語
const CONTENT_WORD = String.raw`["']?[^\s"'|;&<>]*src\/(?:content\/laws|pages)`;

// インタプリタはパスを読むだけのことも多い。書き込み API の呼び出しがあり、その書き込み先が
// コンテンツ外の文字列リテラルと読めないときだけ書き換えの形とみなす。
const INTERPRETER_RE = /\b(?:python3?|node|ruby|deno|bun)\b/;
// 書き込み先が第 1 引数(open は第 2 引数が書き込みモードのときだけ。モードは 2 番目の捕獲)。
// 量指定子を隣り合わせない — 重なると長い空白で 2 乗・3 乗になり、判定が打ち切られる。
// open は先読みで捕獲し `open(` だけを消費する(モードの文字列の中にある次の open( を飲み込まない)。
const WRITE_TARGET_RES = [
  /\bopen\((?=([^,()]*),\s*(?:mode\s*=\s*)?["']([^"']*)["'])/g,
  /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream)\(\s*([^,()]*)/g,
  /\bFile\.write\(\s*([^,()]*)/g,
];
// 書き込み先を字面から取れない API(移動・置換の宛先が第 2 引数)
const OPAQUE_WRITE_RE =
  /\b(?:os\.replace|os\.rename|shutil\.(?:move|copy\w*))\(/;

/**
 * write_text / write_bytes の受け手(書き込み先)。呼び出し位置から後ろ向きに切り出す。
 * 受け手が `)` で終わるなら対応する `(` まで戻り(入れ子も数える)、その前の名前を含める。
 * 対応が取れない・名前が無いときは受け手とみなさない。
 */
function writeTextReceivers(segment) {
  const calls = [...segment.matchAll(/\.write_(?:text|bytes)\(/g)];
  if (!calls.length) return [];
  // 閉じ括弧ごとの対応する開き括弧を 1 回の走査で求める(呼び出しごとに後ろへ辿ると、
  // 入れ子の受け手で 2 乗になる)
  const openOf = new Map();
  const stack = [];
  for (let k = 0; k < segment.length; k++) {
    if (segment[k] === "(") stack.push(k);
    else if (segment[k] === ")" && stack.length) openOf.set(k, stack.pop());
  }
  const receivers = [];
  for (const m of calls) {
    let j = m.index;
    if (segment[j - 1] === ")") {
      if (!openOf.has(j - 1)) continue;
      j = openOf.get(j - 1);
    }
    let start = j;
    while (start > 0 && /[\w.]/.test(segment[start - 1])) start--;
    if (start < j) receivers.push(segment.slice(start, m.index));
  }
  return receivers;
}

function interpreterMayWriteContent(segment) {
  if (OPAQUE_WRITE_RE.test(segment)) return true;
  const targets = writeTextReceivers(segment);
  for (const re of WRITE_TARGET_RES) {
    for (const m of segment.matchAll(re)) {
      if (m[2] !== undefined && !/[wax+]/.test(m[2])) continue;
      targets.push(m[1].trim());
    }
  }
  return targets.some(
    (target) => !(/["']/.test(target) && !CONTENT_PATH_RE.test(target))
  );
}

/**
 * 制御演算子(`;` `&&` `||` `|` `&` 改行)で区切る。引用符の中と heredoc の本文は
 * 区切らない — 区切ると `python3 -c "a; b"` や heredoc の Python が別の区切りに散り、
 * インタプリタと書き込み先の対応が切れる。`2>&1` / `&>` の `&` はリダイレクト。
 */
function splitSegments(command) {
  const segments = [];
  const heredocs = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      cur += c;
      if (c === "\\" && quote === '"') cur += command[++i] ?? "";
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      cur += c;
      continue;
    }
    if (c === "\\") {
      cur += c + (command[++i] ?? "");
      continue;
    }
    const doc = command.slice(i).match(/^<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1/);
    if (doc && command[i - 1] !== "<") {
      heredocs.push(doc[2]);
      cur += doc[0];
      i += doc[0].length - 1;
      continue;
    }
    if (c === "\n" && heredocs.length) {
      // 本文を区切りの一部として取り込み、終端行まで進める
      let rest = command.slice(i + 1);
      cur += "\n";
      while (heredocs.length && rest) {
        const nl = rest.indexOf("\n");
        const line = nl === -1 ? rest : rest.slice(0, nl);
        cur += line + "\n";
        rest = nl === -1 ? "" : rest.slice(nl + 1);
        if (line.replace(/^\t+/, "") === heredocs[0]) heredocs.shift();
      }
      i = command.length - rest.length - 1;
      segments.push(cur);
      cur = "";
      continue;
    }
    const redirectAmp =
      c === "&" && (command[i - 1] === ">" || command[i + 1] === ">");
    if ((c === ";" || c === "|" || c === "&" || c === "\n") && !redirectAmp) {
      if ((c === "&" || c === "|") && command[i + 1] === c) i++;
      segments.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  segments.push(cur);
  return segments.map((s) => s.trim()).filter(Boolean);
}

/**
 * `sed` / `perl` の in-place 編集。正規表現にすると
 * `/\bsed\s+(?:[^|;&\n]*\s)?(?:-[A-Za-z]*i|--in-place)/` で、`\s+` と `[^|;&\n]*` が重なり
 * 長い空白で 2 乗になる。同じ集合を 1 回の走査で判定する: コマンド名の後の空白の連続の
 * 末尾 p から見て、直前が空白のフラグ f があり、[p, f-1) に | ; & 改行を含まない。
 */
function hasInPlaceFlag(segment, name, allowLong) {
  const starts = [
    ...segment.matchAll(new RegExp(String.raw`\b${name}(?=\s)`, "g")),
  ];
  if (!starts.length) return false;
  const n = segment.length;
  const isSpace = (c) => /\s/.test(c);
  const isLetter = (c) => /[A-Za-z]/.test(c);
  // 後ろから: 英字の連続に i があるか / 次のフラグ / 次の区切り
  const hasI = new Uint8Array(n + 1);
  const nextFlag = new Int32Array(n + 1).fill(-1);
  const nextBarrier = new Int32Array(n + 1).fill(n);
  for (let k = n - 1; k >= 0; k--) {
    const c = segment[k];
    hasI[k] = isLetter(c) && (c === "i" || hasI[k + 1]) ? 1 : 0;
    const flag =
      c === "-" &&
      k > 0 &&
      isSpace(segment[k - 1]) &&
      (hasI[k + 1] === 1 || (allowLong && segment.startsWith("--in-place", k)));
    nextFlag[k] = flag ? k : nextFlag[k + 1];
    nextBarrier[k] = "|;&\n".includes(c) ? k : nextBarrier[k + 1];
  }
  for (const m of starts) {
    let p = m.index + name.length;
    while (p < n && isSpace(segment[p])) p++;
    const f = nextFlag[p];
    if (f !== -1 && nextBarrier[p] >= f - 1) return true;
  }
  return false;
}

const WRITE_FORMS = [
  new RegExp(String.raw`\btee\s+(?:-\S+\s+)*${CONTENT_WORD}`),
  new RegExp(String.raw`>>?\s*${CONTENT_WORD}`),
  /\bgit\s+(?:-C\s+\S+\s+)?(?:checkout|restore|apply)\b/,
];

const MOVE_COMMANDS = new Set(["mv", "cp", "rsync", "install", "ln"]);

/** mv / cp などの宛先(最後の非オプション引数)がコンテンツか */
function movesIntoContent(segment) {
  const words = segment.split(/\s+/).filter(Boolean);
  if (!MOVE_COMMANDS.has(words[0])) return false;
  const args = words.slice(1).filter((w) => !w.startsWith("-"));
  return CONTENT_PATH_RE.test(args[args.length - 1] || "");
}

/**
 * 区切りごとに見る。コマンド全体で「パスがある」「書き換えの形がある」を別々に探すと、
 * `git checkout main && grep … src/content/…` のような読むだけの組み合わせで ask になり、
 * 無人の routine が承認待ちで止まる。
 *
 * `pagesInScope` は `src/pages` だけを含む区切りで呼ぶ(遅延)。`src/pages` を持つリポは
 * ほかにもあり、ディスパッチャ経由では全セッションの Bash を見るので、このリポに向いた
 * コマンドのときだけ ask する。`src/content/laws` はこのリポにしか無いので絞らない。
 */
function looksLikeContentWrite(command, { pagesInScope = () => true } = {}) {
  if (!CONTENT_PATH_RE.test(command)) return false;
  let pagesOk;
  const targets = (seg) =>
    LAWS_PATH_RE.test(seg) ||
    (PAGES_PATH_RE.test(seg) && (pagesOk ??= Boolean(pagesInScope())));
  return splitSegments(command).some(
    (seg) =>
      CONTENT_PATH_RE.test(seg) &&
      (hasInPlaceFlag(seg, "sed", true) ||
        hasInPlaceFlag(seg, "perl", false) ||
        WRITE_FORMS.some((re) => re.test(seg)) ||
        (INTERPRETER_RE.test(seg) && interpreterMayWriteContent(seg)) ||
        movesIntoContent(seg)) &&
      targets(seg)
  );
}

function preAskReason(command, unjudged) {
  return [
    unjudged
      ? `[bash-frontmatter-guard] Could not tell whether this command rewrites src/content/laws or src/pages (${unjudged}).`
      : "[bash-frontmatter-guard] This command may rewrite src/content/laws or src/pages.",
    "Protected values (law titles, e-Gov URLs and law IDs, official explanation URLs,",
    "verification dates) are confirmed on Edit / Write; a Bash rewrite skips that check.",
    "Prefer the Edit tool, or check the official source before approving.",
    "",
    `command: ${command.length > 300 ? command.slice(0, 297) + "..." : command}`,
  ].join("\n");
}

// --- 事後照合: Pre で対象ファイルの本文を控え、Post / PostToolUseFailure で比べる --------
//
// 書き方(sed / python / スクリプト経由)に依存しない本命の網。事後なので取り消しは
// しない。書き換えを Claude とユーザーの両方に知らせる。

const DEFAULT_STATE_DIR = path.join(os.tmpdir(), "edu-law-fm-guard");
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const STALE_MS = 24 * 60 * 60 * 1000;
// Claude Code は、1 つの文が 1 万字を超えるとファイルに保存し、Claude には保存先のパスと先頭の
// 2,000 字までを渡す(公式の hooks の文書、2026-12-28 確認)。保存先を読めば全部の値がある
const MESSAGE_CAP = 10_000;

/**
 * 照合する worktree の一覧。メインだけでなく `.claude/worktrees/*` などの
 * worktree の中の書き換えも拾う。git が失敗したらメインだけを見て警告する。
 */
function listWorktrees(root) {
  const res = spawnSync(
    "git",
    ["-C", root, "worktree", "list", "--porcelain"],
    {
      encoding: "utf8",
      timeout: 2000,
      env: {
        PATH: process.env.PATH || "",
        HOME: os.homedir(),
        GIT_OPTIONAL_LOCKS: "0",
      },
    }
  );
  if (res.status !== 0) {
    return {
      roots: [root],
      warning: `git worktree list failed (${res.error?.code || `status ${res.status}`}); checked ${root} only.`,
    };
  }
  const roots = [...res.stdout.matchAll(/^worktree (.+)$/gm)].map((m) => m[1]);
  return { roots: roots.length ? roots : [root] };
}

/** ページは再帰で集める(ガイドは src/pages/guides/ の下)。symlink は辿らない */
function listPages(dir) {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out; // 消えた worktree・ページの無いブランチ
  }
  for (const e of entries) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listPages(abs));
    else if (e.isFile() && PAGE_FILE_RE.test(e.name)) out.push(abs);
  }
  return out;
}

const readText = (abs) => {
  try {
    return fs.readFileSync(abs, "utf8");
  } catch {
    return null;
  }
};

/**
 * 全 worktree の対象ファイルの本文。値でなく本文を控えるのは、照合する Post が、自分の抽出で
 * 前と後の両方を読めるようにするため。値を控えると、Pre と Post で抽出の違う版が走ったとき
 * (片方の checkout だけが古い・Bash がガード自身を更新した)に、変わっていない値が変わったと出る。
 * 同じ本文は 1 つだけ持つ(worktree はほとんどのファイルが同じ)。
 */
function takeSnapshot(root, listed = listWorktrees(root)) {
  const { roots, warning } = listed;
  const files = {};
  const texts = new Map();
  const add = (abs) => {
    const text = readText(abs);
    if (text === null) return;
    if (!texts.has(text)) texts.set(text, texts.size);
    files[abs] = texts.get(text);
  };
  for (const wt of roots) {
    let laws = [];
    try {
      laws = fs.readdirSync(path.join(wt, LAWS_DIR));
    } catch {
      // 消えた worktree・法令の無いブランチ
    }
    for (const name of laws)
      if (LAW_FILE_RE.test(name)) add(path.join(wt, LAWS_DIR, name));
    listPages(path.join(wt, PAGES_DIR)).forEach(add);
  }
  return {
    snapshot: { worktrees: roots, files, texts: [...texts.keys()] },
    warning,
  };
}

/** 変化の一覧。消えたファイルは値の変化ではないので数えない。既存 worktree の新規ファイルは数える */
function diffSnapshots(before, after) {
  const changes = [];
  for (const [abs, id] of Object.entries(after.files)) {
    const text = after.texts[id];
    const old = before.texts[before.files[abs]];
    if (old === text) continue;
    if (old === undefined) {
      // 帰属は最長一致で決める。メインは `.claude/worktrees/*` の接頭辞でもあるので、
      // 前方一致だけだと、Bash で作った worktree の全ファイルがメインの新規ファイルに化ける
      const owner = after.worktrees
        .filter((wt) => abs.startsWith(wt + path.sep))
        .sort((a, b) => b.length - a.length)[0];
      if (!owner || !before.worktrees.includes(owner)) continue;
    }
    // 法令は frontmatter(無ければ全文)から保護キー、全文から URL と法令 ID。ページは保護キーを見ない
    const keys = LAW_FILE_RE.test(abs);
    for (const c of changedValues(old ?? "", text, { keys }))
      changes.push({ file: abs, ...c });
  }
  return changes;
}

/** 自分だけが読み書きできるディレクトリであることを確かめる。満たさなければ throw */
function ensureStateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = fs.lstatSync(dir);
  if (!st.isDirectory()) throw new Error(`${dir} is not a directory`);
  if (typeof process.getuid === "function" && st.uid !== process.getuid())
    throw new Error(`${dir} is owned by another user`);
  if (st.mode & 0o077) throw new Error(`${dir} is accessible by others`);
}

function removeStale(dir, now) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    try {
      if (now - fs.lstatSync(p).mtimeMs > STALE_MS) fs.unlinkSync(p);
    } catch {
      // 並行するセッションが先に消した
    }
  }
}

function snapshotPath(dir, input) {
  const session = String(input?.session_id ?? "");
  const toolUse = String(input?.tool_use_id ?? "");
  if (!ID_RE.test(session) || !ID_RE.test(toolUse)) return null;
  return path.join(dir, `${session}-${toolUse}.text.json`);
}

function saveSnapshot(dir, input, root, now, worktrees, parentAlive) {
  const p = snapshotPath(dir, input);
  if (!p)
    return {
      warning:
        "session_id / tool_use_id missing or malformed; not snapshotted.",
    };
  ensureStateDir(dir);
  removeStale(dir, now);
  const { snapshot, warning } = takeSnapshot(root, worktrees());
  const body = JSON.stringify(snapshot);
  // hook が止められていれば、Bash はもう走っている。書き換えた後の本文を控えにしない
  if (!parentAlive()) throw new Error("the hook was stopped");
  try {
    fs.writeFileSync(p, body, { flag: "wx", mode: 0o600 });
  } catch (e) {
    if (e?.code !== "EEXIST") throw e;
    fs.unlinkSync(p);
    fs.writeFileSync(p, body, { flag: "wx", mode: 0o600 });
  }
  addTicket(p);
  return { warning };
}

// --- 控えの印 ------------------------------------------------------------
//
// 同じ Bash でこのガードが二重に走る経路がある(このリポの配線とユーザー環境のディスパッチャ)。
// Pre は走るたびに印 `<控え>.t<k>` を 1 つ作り、Post は控えを読んでから印を 1 つ取る。
// 印が残っていれば控えは消さない(まだ読む Post がいる)。これが無いと 1 本目の Post が控えを
// 消し、2 本目が「not verified」と誤って警告する。
//
// 印は rename で取る。同じパスへの同時の unlink は APFS で両方とも成功を返す(実測)ので、
// unlink では取り合いの勝者が決まらない。rename は片方だけが成功する。

const TICKET_LIMIT = 16;

const ticketBase = (p) => p.slice(0, -".json".length);

function addTicket(p) {
  for (let k = 0; k < TICKET_LIMIT; k++) {
    try {
      fs.writeFileSync(`${ticketBase(p)}.t${k}`, "", {
        flag: "wx",
        mode: 0o600,
      });
      return;
    } catch (e) {
      if (e?.code !== "EEXIST") throw e;
    }
  }
}

/** まだ取られていない印のパス */
function openTickets(p) {
  const prefix = `${path.basename(ticketBase(p))}.t`;
  return fs
    .readdirSync(path.dirname(p))
    .filter((n) => n.startsWith(prefix) && /^\d+$/.test(n.slice(prefix.length)))
    .map((n) => path.join(path.dirname(p), n));
}

/** 印を 1 つ取る。取れる印が無ければ何もしない */
function takeTicket(p) {
  for (const t of openTickets(p)) {
    const taken = `${t}.c${process.pid}`;
    try {
      fs.renameSync(t, taken);
    } catch (e) {
      if (e?.code === "ENOENT") continue; // 別の Post が先に取った
      throw e;
    }
    fs.unlinkSync(taken);
    return;
  }
}

/**
 * 控えを読み、印を 1 つ取る。印が残っていなければ控えを消す。無ければ null。
 * 読んでから取るので、控えを消すのは最後に取った Post で、そのとき他の Post は読み終えている。
 * 最後の 2 本がどちらも「残り 0」を見ることはあるので、控えの unlink の ENOENT は許す。
 */
function loadSnapshot(dir, input) {
  const p = snapshotPath(dir, input);
  if (!p) return null;
  let body;
  try {
    if (!fs.lstatSync(p).isFile()) return null;
    body = fs.readFileSync(p, "utf8");
  } catch (e) {
    if (e?.code === "ENOENT") return null;
    throw e;
  }
  takeTicket(p);
  if (openTickets(p).length === 0) {
    try {
      fs.unlinkSync(p);
    } catch (e) {
      if (e?.code !== "ENOENT") throw e;
    }
  }
  return JSON.parse(body);
}

function describeChanges(changes, root) {
  const shown = (file) => {
    const rel = path.relative(root, file);
    return rel.startsWith("..") ? file : rel;
  };
  // 件数とファイル一覧を先に出す。長くて先頭しか渡らないときも、どこが変わったかは伝わる
  const files = [...new Set(changes.map((c) => shown(c.file)))];
  const lines = [
    `[bash-frontmatter-guard] ${changes.length} protected frontmatter field(s) changed in ${files.length} file(s) during this Bash command:`,
    `  ${files.join(", ")}`,
    "",
  ];
  if (changes.some((c) => c.before.length > 1 || c.after.length > 1)) {
    lines.push(
      "  Unchanged values may be listed too: compare before and after line by line."
    );
    if (changes.some((c) => c.numbered))
      lines.push("  Item numbers (#N) shift when an item is added or removed.");
    lines.push("");
  }
  for (const c of changes) {
    lines.push(`  ${shown(c.file)} ${c.key}:`);
    lines.push(...valueLines("before", c.before));
    lines.push(...valueLines("after", c.after));
  }
  lines.push(
    "",
    "Edit / Write would have asked for confirmation. Check each value against the official",
    "source (e-Gov / the publishing ministry) and tell the user what changed.",
    "Changes from a parallel tool call, another session or a git checkout are reported here too."
  );
  return lines.join("\n");
}

const warn = (s) => `[bash-frontmatter-guard] ${s}`;
// 照合できなかったことを伝える文には、どれにも次にすることを添える。git diff だけでは、commit・
// stage した変更、新しいページ、別の worktree の変更が見えない
const unchecked = (s) =>
  warn(
    `${s} After the command, check by hand: git status and git diff HEAD in every worktree, and the diff of any commit it made. Skip this only when the command cannot write files, such as the git commands above.`
  );
const notSnapshotted = (why) =>
  unchecked(
    `could not snapshot protected keys (${why}). Changes made by this command may go unreported.`
  );
const notVerified = (why) =>
  unchecked(
    `could not verify protected keys (${why}). Whether a protected value changed is unknown.`
  );

/**
 * 出力は 1 つの JSON にまとめる(行を分けると全体がパース失敗になり ask ごと消える)。
 * Post では `additionalContext`(Claude へ。PostToolUseFailure が受け付ける唯一の
 * 判定フィールド)と `systemMessage`(ユーザーへ)に同じ文を載せる。
 */
function output(event, { ask, messages }) {
  const out = {};
  let text = messages.join("\n\n");
  if (text.length > MESSAGE_CAP)
    text = `${warn("long message: read the saved file to see every value listed.")}\n${text}`;
  if (event === "PreToolUse") {
    if (ask)
      out.hookSpecificOutput = {
        hookEventName: event,
        permissionDecision: "ask",
        permissionDecisionReason: ask,
      };
    if (text) out.systemMessage = text;
  } else if (text) {
    out.systemMessage = text;
    out.hookSpecificOutput = { hookEventName: event, additionalContext: text };
  }
  return Object.keys(out).length
    ? { exitCode: 0, stdout: JSON.stringify(out) }
    : { exitCode: 0 };
}

/**
 * `src/pages` への書き換えがこのリポに向いているか。コマンドがこのリポの worktree 名を含む・
 * cwd がこのリポのいずれかの worktree の中、のどちらか。判定できないときは向いているとみなす。
 */
function pagesInScope(
  command,
  cwd,
  root,
  worktrees = () => listWorktrees(root)
) {
  if (!root) return true;
  const { roots } = worktrees();
  const real = (p) => {
    try {
      return fs.realpathSync(p).toLowerCase();
    } catch {
      return String(p).toLowerCase();
    }
  };
  const names = new Set(["edu-law", ...roots.map((wt) => path.basename(wt))]);
  if ([...names].some((n) => command.includes(n))) return true;
  if (!cwd) return true;
  let here;
  try {
    here = fs.realpathSync(String(cwd)).toLowerCase();
  } catch {
    return true;
  }
  return roots.some((wt) => {
    const r = real(wt);
    return here === r || here.startsWith(r + path.sep);
  });
}

function bashInput(inputOrRaw) {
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
  if (String(input?.tool_name || "") !== "Bash") return null;
  const event = String(input?.hook_event_name || "");
  return ["PreToolUse", "PostToolUse", "PostToolUseFailure"].includes(event)
    ? { input, event }
    : null;
}

function run(inputOrRaw, options = {}) {
  const target = bashInput(inputOrRaw);
  if (!target) return { exitCode: 0 };
  const { input, event } = target;

  const command = String(input?.tool_input?.command || "");
  const stateDir = options.stateDir ?? DEFAULT_STATE_DIR;
  const now = options.now ?? Date.now();
  const messages = [];
  let root;
  try {
    root = fs.realpathSync(options.root ?? path.resolve(__dirname, "..", ".."));
  } catch (e) {
    messages.push(
      unchecked(`could not resolve the repository root (${e?.message || e}).`)
    );
  }

  if (event === "PreToolUse") {
    // git の起動を 1 回に抑え、打ち切りまでの時間に余裕を残す
    let listed;
    const worktrees = () => (listed ??= listWorktrees(root));
    const ask = looksLikeContentWrite(command, {
      pagesInScope: () => pagesInScope(command, input?.cwd, root, worktrees),
    })
      ? preAskReason(command)
      : null;
    // 判定を先に渡す。控えが終わらなくても、判定は残る
    options.onJudged?.(ask);
    if (root) {
      try {
        const saved = saveSnapshot(
          stateDir,
          input,
          root,
          now,
          worktrees,
          options.parentAlive ?? (() => true)
        );
        if (saved.warning) messages.push(unchecked(saved.warning));
      } catch (e) {
        messages.push(notSnapshotted(e?.message || e));
      }
    }
    return output(event, { ask, messages });
  }

  if (root) {
    try {
      const before = loadSnapshot(stateDir, input);
      if (!before) {
        messages.push(
          unchecked(
            "no snapshot from PreToolUse; protected keys were not verified for this command."
          )
        );
      } else {
        const { snapshot: after, warning } = takeSnapshot(root);
        if (warning) messages.push(unchecked(warning));
        const changes = diffSnapshots(before, after);
        if (changes.length) messages.push(describeChanges(changes, root));
      }
    } catch (e) {
      messages.push(notVerified(e?.message || e));
    }
  }
  return output(event, { messages });
}

// 判定と照合は子プロセスで走らせる(理由は pre-edit-frontmatter-immutable.cjs の runGuarded と同じ)。
// 終わらなければ、事後の照合と控えは「照合していない」と警告し、事前の判定は、対象のパスを
// 含むコマンドにだけ確認を出す。子は 1 行目に判定、2 行目に出力を書く。
const CHECK_TIMEOUT_MS = 3000;
const CHECK_DEADLINE_MS = 4300;
const CHECK_HEAP_MB = 512;
// ディスパッチャが受け取れる 1MB(spawnSync の既定)より小さくする
const CHECK_OUTPUT_BYTES = 1_000_000;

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

function runCheck(raw) {
  // 控えの途中で止められても届くように、同期で書く
  const onJudged = (ask) => fs.writeSync(1, JSON.stringify({ ask }) + "\n");
  const parentAlive = () => process.ppid === Number(process.argv[3]);
  const out = run(raw, { onJudged, parentAlive });
  if (out.stdout) process.stdout.write(out.stdout);
}

function runGuarded(raw) {
  const target = bashInput(raw);
  if (!target) return { exitCode: 0 };
  const { input, event } = target;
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
  const pre = event === "PreToolUse";
  const end = pre ? (res.stdout ?? "").indexOf("\n") : -1;
  if (!res.error && res.status === 0)
    return { exitCode: 0, stdout: res.stdout.slice(end + 1) };
  const why = `the check did not finish: ${res.error?.code || res.signal || `exit ${res.status}`}`;
  if (!pre)
    return output(event, {
      messages: [notVerified(why)],
    });
  const command = String(input?.tool_input?.command || "");
  const judged = end >= 0;
  const ask = judged
    ? JSON.parse(res.stdout.slice(0, end)).ask
    : CONTENT_PATH_RE.test(command)
      ? preAskReason(command, why)
      : null;
  return output(event, {
    ask,
    messages: [notSnapshotted(why)],
  });
}

module.exports = {
  run,
  CHECK_TIMEOUT_MS,
  CHECK_DEADLINE_MS,
  PROTECTED_KEYS,
  FRONTMATTER_RE,
  URL_RE,
  EGOV_ID_RE,
  BOILERPLATE_URL_RE,
  TEMPLATE_URL_RE,
  STRING_CONST_RE,
  SITE_PATH_RE,
  LAWS_DIR,
  PAGES_DIR,
  extractFrontmatter,
  captureProtectedFields,
  changedValues,
  looksLikeContentWrite,
  pagesInScope,
  takeSnapshot,
};

if (require.main === module) {
  if (process.argv[2] === "--check") stopItself();
  let data = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (c) => {
    data += c;
  });
  process.stdin.on("end", () => {
    // 子で落ちた例外は、終了コードで親に伝わる
    if (process.argv[2] === "--check") return runCheck(data);
    let out;
    try {
      out = runGuarded(data);
    } catch (e) {
      // 何が起きても Bash を止めない(exit 2 は全 Bash の停止になる)。黙りもしない。
      out = {
        exitCode: 0,
        stdout: JSON.stringify({
          systemMessage: unchecked(
            `crashed; nothing was verified (${e?.message || e}).`
          ),
        }),
      };
    }
    if (out.stdout) process.stdout.write(out.stdout);
    // `process.exit()` にしない。stdout がパイプのとき書き残しが捨てられ、判定 JSON が
    // 64KiB で切れる(pre-edit-frontmatter-immutable.cjs の同じ箇所を参照)。
    process.exitCode = 0;
  });
}

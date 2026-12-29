"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  run,
  extractFrontmatter,
  captureProtectedFields,
  diffMaps,
  PROTECTED_KEYS,
  LAW_PATH_RE,
  PAGE_PATH_RE,
  targetKind,
  CHECK_TIMEOUT_MS,
  CHECK_DEADLINE_MS,
} = require("../pre-edit-frontmatter-immutable.cjs");

const LAW_PATH = "src/content/laws/basic-act-on-education.md";

// ガードはディスクの現物に編集を当てて比べるので、現物は一時フォルダに置く。
const TMP = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "law-edit-"))
);
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const place = (filePath, content) => {
  const abs = path.join(TMP, filePath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return abs;
};

const editOf = (file_path, old_string, new_string, extra = {}) =>
  JSON.stringify({
    tool_name: "Edit",
    tool_input: { file_path, old_string, new_string, ...extra },
  });

// 断片だけを書くテスト用。断片を含む現物を置いてから、その断片の Edit を作る。
// 法令の断片は、フェンス込みならそのまま、そうでなければ frontmatter の中に置く。
const edit = (oldStr, newStr, filePath = LAW_PATH) => {
  const bare = !oldStr || oldStr.startsWith("---\n") || filePath !== LAW_PATH;
  const content = bare ? oldStr : `---\npublisher: mext\n${oldStr}\n---\n`;
  return editOf(place(filePath, content), oldStr, newStr);
};

const multiEdit = (edits) =>
  JSON.stringify({
    tool_name: "MultiEdit",
    tool_input: {
      file_path: place(
        LAW_PATH,
        `---\n${edits.map((e) => e.old_string).join("\n")}\n---\n`
      ),
      edits,
    },
  });

const reasonOf = (out) => {
  assert.ok(out.stdout, "expected the hook to emit stdout");
  return JSON.parse(out.stdout).hookSpecificOutput.permissionDecisionReason;
};

// --- 保護キーの集合 -------------------------------------------------------
//
// 期待値はここに直書きする。実装の PROTECTED_KEYS を for で回して
// 「各キーが発火する」だけを見ると、キーを削ったときにループが短くなるだけで
// 緑のまま通る(2026-08-09 に姉妹リポで実測したトートロジー)。

const EXPECTED_KEYS = [
  "title",
  "order",
  "eGovUrl",
  "url",
  "lastVerified",
  "publishedAt",
  "retrievedAt",
];

test("PROTECTED_KEYS: 実装の集合がテスト側の期待と一致する", () => {
  assert.deepEqual(PROTECTED_KEYS, EXPECTED_KEYS);
});

// 各キーが実際に発火することも、テスト側の表から回す。
const KEY_CASES = [
  { key: "title", before: "title: 教育基本法", after: "title: 教育基本方" },
  { key: "order", before: "order: 11", after: "order: 1" },
  {
    key: "eGovUrl",
    before: "eGovUrl: https://laws.e-gov.go.jp/law/418AC0000000120/",
    after: "eGovUrl: https://laws.e-gov.go.jp/law/418AC0000000121/",
  },
  {
    key: "url",
    before: "    url: https://www.mext.go.jp/b_menu/kihon/index.htm",
    after: "    url: https://www.mext.go.jp/b_menu/kihon/index2.htm",
  },
  {
    key: "lastVerified",
    before: 'lastVerified: "2026-05-28"',
    after: 'lastVerified: "2026-08-09"',
  },
  {
    key: "publishedAt",
    before: '    publishedAt: "2022-12-06"',
    after: '    publishedAt: "2022-12-16"',
  },
  {
    key: "retrievedAt",
    before: '    retrievedAt: "2026-05-28"',
    after: '    retrievedAt: "2026-08-09"',
  },
];

test("KEY_CASES: 期待キーが網羅されている", () => {
  assert.deepEqual(
    KEY_CASES.map((c) => c.key),
    EXPECTED_KEYS
  );
});

for (const { key, before, after } of KEY_CASES) {
  test(`Edit: ${key} の変更で ask が出る`, () => {
    const reason = reasonOf(run(edit(before, after)));
    // buildReason は `  <key>:` の形で出す。`url` が `urls (whole file)`
    // に巻き込まれて偽陽性にならないよう行頭アンカーで見る。
    assert.match(reason, new RegExp(`^  ${key}:$`, "m"));
  });
}

// --- フェンス無しペイロード ----------------------------------------------
//
// 実際の Edit は `---` を含まない断片で来る。姉妹リポ edu-evidence 版は
// extractFrontmatter が null を返すとそのまま [] を返しており、
// **普通の Edit がすべて素通り**していた(2026-08-09 に発覚・修正済み)。
// 移植元に edu-watch 版を選んだ理由そのものなので、回帰テストを置く。

test("フェンス無し: lastVerified の 1 行 Edit で発火する", () => {
  const out = run(
    edit('lastVerified: "2026-05-28"', 'lastVerified: "2026-08-09"')
  );
  assert.equal(out.exitCode, 0);
  assert.match(reasonOf(out), /^  lastVerified:$/m);
});

test("フェンス無し: eGovUrl の法令 ID 1 文字違いで発火する", () => {
  const reason = reasonOf(
    run(
      edit(
        "eGovUrl: https://laws.e-gov.go.jp/law/322AC0000000026/",
        "eGovUrl: https://laws.e-gov.go.jp/law/322AC0000000025/"
      )
    )
  );
  assert.match(reason, /^  eGovUrl:$/m);
  assert.match(reason, /322AC0000000026/);
  assert.match(reason, /322AC0000000025/);
});

test("フェンスあり: 従来どおり frontmatter ブロックを見る", () => {
  const oldS = "---\ntitle: 教育基本法\norder: 11\n---\n\n本文。";
  const newS = "---\ntitle: 教育基本法\norder: 12\n---\n\n本文。";
  assert.match(reasonOf(run(edit(oldS, newS))), /^  order:$/m);
});

// --- URL 多重集合 ---------------------------------------------------------

test("officialExplanations の url 差し替えで urls も報告される", () => {
  const oldS =
    [
      "---",
      "officialExplanations:",
      "  - publisher: mext",
      "    url: https://www.mext.go.jp/a.htm",
      "---",
    ].join("\n") + "\n";
  const newS = oldS.replace("www.mext.go.jp/a.htm", "www.mhlw.go.jp/b.htm");
  const reason = reasonOf(run(edit(oldS, newS)));
  assert.match(reason, /^  urls \(whole file\):$/m);
});

// 比較は 2 系統ある。__urls__ はソートした多重集合(集合が同じなら黙る)、
// キー別の値は文書順の配列(並びが変われば鳴る)。officialExplanations の
// 並べ替えは title↔url の対応が崩れる典型なので、鳴る側で正しい。
test("URL の並べ替え: url キーは発火し、__urls__ は差分を出さない", () => {
  const oldS = "  - url: https://a.go.jp/1\n  - url: https://a.go.jp/2";
  const newS = "  - url: https://a.go.jp/2\n  - url: https://a.go.jp/1";
  const reason = reasonOf(run(edit(oldS, newS)));
  assert.match(reason, /^  url:$/m);
  assert.doesNotMatch(reason, /^  urls \(whole file\):$/m);
});

test("本文リンクの差し替えでも発火する(このサイトでは本文 URL も商品)", () => {
  const out = run(
    edit(
      "詳細は[生徒指導提要](https://www.mext.go.jp/content/a.pdf)を参照。",
      "詳細は[生徒指導提要](https://www.mext.go.jp/content/b.pdf)を参照。"
    )
  );
  assert.match(reasonOf(out), /^  urls \(whole file\):$/m);
});

// extractFrontmatter は閉じフェンス以降を捨てるので、URL と ID の検査窓を frontmatter に
// 狭めると、本文リンクの監視がどの形の編集でも外れる。
test("フェンス込みチャンクでも本文リンクの差し替えで発火する", () => {
  const body = (u) =>
    `---\ntitle: 学校教育法\n---\n\n詳細は[提要](${u})を参照。`;
  const out = run(
    edit(
      body("https://www.mext.go.jp/a.pdf"),
      body("https://www.mext.go.jp/b.pdf")
    )
  );
  assert.match(reasonOf(out), /^  urls \(whole file\):$/m);
});

test("フェンス込みチャンクで本文だけ推敲しても発火しない", () => {
  const out = run(
    edit(
      "---\ntitle: 学校教育法\n---\n\n本文 https://a.go.jp/1 参照。",
      "---\ntitle: 学校教育法\n---\n\n本文 https://a.go.jp/1 を参照。"
    )
  );
  assert.ok(!out.stdout);
});

// URL の切り出し境界。緩めると本文の句読点や括弧の差し替えで鳴り始める。
test("URL の切り出し: markdown リンクの閉じ括弧・引用符で止まる", () => {
  const m = captureProtectedFields(
    '[提要](https://a.go.jp/1)。 <https://b.go.jp/2> "https://c.go.jp/3"'
  );
  assert.deepEqual(m.get("__urls__"), [
    "https://a.go.jp/1",
    "https://b.go.jp/2",
    "https://c.go.jp/3",
  ]);
});

test("URL の切り出し: 直前に文字が続くものは URL として扱わない", () => {
  assert.equal(
    captureProtectedFields("xhttps://a.go.jp/1").get("__urls__"),
    undefined
  );
});

test("URL の切り出し: スキームだけの文字列は拾わない", () => {
  assert.equal(
    captureProtectedFields("https:// と書いただけ").get("__urls__"),
    undefined
  );
});

test("本文の句読点だけを直しても発火しない", () => {
  const out = run(
    edit(
      "詳細は[提要](https://a.go.jp/1)。次に",
      "詳細は[提要](https://a.go.jp/1)、次に"
    )
  );
  assert.ok(!out.stdout);
});

test("重複 URL の 1 本削除で発火する(集合ではなく多重集合)", () => {
  const out = run(
    edit(
      "  - url: https://a.go.jp/1\n  - url: https://a.go.jp/1",
      "  - url: https://a.go.jp/1"
    )
  );
  assert.match(reasonOf(out), /^  urls \(whole file\):$/m);
});

// --- 誤検知しないこと -----------------------------------------------------

test("本文のみの編集では発火しない", () => {
  const out = run(
    edit("学校現場でよく参照される。", "学校現場でとくによく参照される。")
  );
  assert.equal(out.exitCode, 0);
  assert.ok(!out.stdout);
});

test("summary の変更では発火しない(保護対象外)", () => {
  const out = run(
    edit(
      "---\ntitle: 教育基本法\nsummary: 古い要約\n---\n",
      "---\ntitle: 教育基本法\nsummary: 新しい要約\n---\n"
    )
  );
  assert.ok(!out.stdout);
});

test("tags の変更では発火しない(保護対象外)", () => {
  const out = run(edit("tags: []", 'tags: ["生徒指導"]'));
  assert.ok(!out.stdout);
});

// キー正規表現が「何を拾わないか」も固定する。ここが緩むと、
// 本文の `URL:` や `subtitle:` を保護キーとして拾い、鳴りすぎるガードになる。
// 鳴りすぎるガードは ask を空押しさせるので、見逃しと同じくらい危険。

test("subtitle の変更では発火しない(title の前方一致で拾わない)", () => {
  assert.ok(!run(edit("subtitle: 旧", "subtitle: 新")).stdout);
  assert.ok(!run(edit("  eGovUrlMemo: a", "  eGovUrlMemo: b")).stdout);
});

test("本文中の大文字キー(Title: / URL:)は拾わない", () => {
  assert.ok(!run(edit("> Title: 旧タイトル", "> Title: 新タイトル")).stdout);
  assert.ok(!run(edit("URL: /a", "URL: /b")).stdout);
});

test("値が空のキーは拾わない", () => {
  const m = captureProtectedFields("title:\norder: 1");
  assert.equal(m.get("title"), undefined);
  assert.deepEqual(m.get("order"), ["1"]);
});

test("前後の引用符だけを剥がす(値の途中の引用符は残す)", () => {
  const m = captureProtectedFields(
    'title: "教育基本法"\norder: 1\nlastVerified: 教育"基本"法'
  );
  assert.deepEqual(m.get("title"), ["教育基本法"]);
  assert.deepEqual(m.get("lastVerified"), ['教育"基本"法']);
});

test("引用符の有無だけの変更では発火しない", () => {
  assert.ok(
    !run(edit('lastVerified: "2026-05-28"', "lastVerified: '2026-05-28'"))
      .stdout
  );
});

// 値を連結して比較すると ['a','b'] と ['a,b'] が同一視される。
test("値の個数が変わる編集を、連結して見逃さない", () => {
  assert.match(
    reasonOf(run(edit("title: a\ntitle: b", "title: a,b"))),
    /^  title:$/m
  );
});

test("保護フィールドの「追加」も差分として報告する", () => {
  const reason = reasonOf(
    run(
      edit(
        "  - publisher: mext\n    url: https://a.go.jp/1",
        "  - publisher: mext\n    url: https://a.go.jp/1\n  - publisher: mhlw\n    url: https://b.go.jp/2"
      )
    )
  );
  assert.match(reason, /^  url:$/m);
});

test("保護フィールドの純粋な削除・挿入でも発火する", () => {
  assert.match(
    reasonOf(run(edit('lastVerified: "2026-05-28"', ""))),
    /^  lastVerified:$/m
  );
  assert.match(
    reasonOf(run(edit("", 'lastVerified: "2026-08-09"'))),
    /^  lastVerified:$/m
  );
});

// --- 対象パス -------------------------------------------------------------

test("LAW_PATH_RE: laws 配下にマッチする", () => {
  assert.match("src/content/laws/school-education-act.md", LAW_PATH_RE);
  assert.match(
    "/Users/H/edu-law/src/content/laws/school-education-act.md",
    LAW_PATH_RE
  );
  assert.match("src/content/laws/x.mdx", LAW_PATH_RE);
  // 大文字小文字を無視する。macOS の既定 FS は case-insensitive なので、
  // 同じファイルが別表記で届いても対象から外れない
  assert.match("SRC/CONTENT/LAWS/X.MD", LAW_PATH_RE);
});

test("LAW_PATH_RE: パス境界を無視して部分一致しない", () => {
  assert.doesNotMatch("xsrc/content/laws/x.md", LAW_PATH_RE);
});

test("LAW_PATH_RE: laws 以外は対象外", () => {
  assert.doesNotMatch(
    "docs/decisions/0023-visual-regression-testing.md",
    LAW_PATH_RE
  );
  assert.doesNotMatch("src/content/guides/x.md", LAW_PATH_RE);
  assert.doesNotMatch("src/content/laws/sub/x.md", LAW_PATH_RE);
  assert.doesNotMatch("src/content/laws/x.ts", LAW_PATH_RE);
  assert.doesNotMatch("src/content/laws/x.md.bak", LAW_PATH_RE);
  assert.doesNotMatch("other/src/content/lawsuits/x.md", LAW_PATH_RE);
});

test("対象外パスなら保護キーが変わっても素通りする", () => {
  const out = run(
    edit(
      'lastVerified: "2026-05-28"',
      'lastVerified: "2026-08-09"',
      "docs/x.md"
    )
  );
  assert.ok(!out.stdout);
});

// キーだけで確かめると、パス判定を外す変異が生き残る(対象外パスでは
// keys=false 相当になり、キーの差分がそもそも出ないため)。
// URL と ID でも素通りすることまで見る。
test("対象外パスなら URL も e-Gov ID も見ない", () => {
  assert.ok(
    !run(edit("https://a.go.jp/1", "https://a.go.jp/2", "docs/x.md")).stdout
  );
  assert.ok(
    !run(edit("322AC0000000026", "322AC0000000027", "README.md")).stdout
  );
  assert.ok(
    !run(
      edit("322AC0000000026", "322AC0000000027", "src/components/Logo.astro")
    ).stdout
  );
});

// --- Write(全文上書き) ---------------------------------------------------
//
// Edit|MultiEdit だけを見ていると、Read → Write の全文書き換えという
// **ファイル全体を最も安く壊せる経路**が無防備なまま残る。
// Write は差分を持たないので、ディスク上の現物と突き合わせる。

const REAL_LAW = path.join(
  __dirname,
  "..",
  "..",
  "..",
  "src/content/laws/basic-act-on-education.md"
);

const write = (filePath, content) =>
  JSON.stringify({
    tool_name: "Write",
    tool_input: { file_path: filePath, content },
  });

test("Write: 現物と比べて eGovUrl が変わっていれば発火する", () => {
  const current = require("node:fs").readFileSync(REAL_LAW, "utf8");
  const tampered = current.replace("418AC0000000120", "418AC0000000121");
  assert.notEqual(tampered, current, "テストデータの前提が崩れている");
  const reason = reasonOf(run(write(REAL_LAW, tampered)));
  assert.match(reason, /^  eGovUrl:$/m);
  assert.match(reason, /418AC0000000121/);
});

test("Write: 本文だけ変えた全文上書きでは発火しない", () => {
  const current = require("node:fs").readFileSync(REAL_LAW, "utf8");
  assert.ok(!run(write(REAL_LAW, current + "\n\n追記した段落。\n")).stdout);
});

test("Write: 新規ファイルの作成は通す(比較対象が無い)", () => {
  const out = run(
    write("src/content/laws/does-not-exist-yet.md", "---\ntitle: 新法\n---\n")
  );
  assert.ok(!out.stdout);
});

// 読めない = 検証できない。素通りさせると「確認したことになっている」ので、
// 確認を出す側に倒す。ENOENT(新規作成)だけが通る。
test("Write: 現物を読めないときは確認を出す", () => {
  // パスは法令エントリに見えるが実体がディレクトリ = 読めば EISDIR
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "law-guard-"));
  const decoy = path.join(dir, "src/content/laws/decoy.md");
  fs.mkdirSync(decoy, { recursive: true });
  try {
    assert.equal(
      targetKind(decoy),
      "law",
      "テストの前提: パスは対象として認識される"
    );
    const reason = reasonOf(run(write(decoy, "---\ntitle: x\n---\n")));
    assert.match(reason, /could not be read/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --- 値の一部だけの置き換え(#463) -----------------------------------------
//
// 断片にキー名も ID の全体も現れないので、old_string と new_string を比べる形では見えない。
// 法令エントリと同じ形の見本に当てて確かめる(実物を使うと、内容の更新で赤くなる)。

const PAGE = `---
title: 教育基本法
order: 11
summary: 教育の目的及び理念を定める法律。
eGovUrl: https://laws.e-gov.go.jp/law/418AC0000000120/
officialExplanations:
  - publisher: mext
    title: 資料室
    url: https://www.mext.go.jp/b_menu/kihon/index.htm
    format: html
  - publisher: mext
    title: 規定の概要
    url: https://www.mext.go.jp/b_menu/kihon/about/1354049.htm
    format: html
lastVerified: "2026-09-18"
tags: []
---

## このページの立場

EduLaw JP は公式解説への入口です。

## 法令本文

- [教育基本法 全文](https://laws.e-gov.go.jp/law/418AC0000000120/)
`;
const DATE = "2026-09-18";
const onPage = (oldStr, newStr, extra) =>
  run(editOf(place(LAW_PATH, PAGE), oldStr, newStr, extra));

// 値が 1 つなら `before:` の行に、2 つ以上(配列で渡す)なら 1 行に 1 つずつ出る
const side = (name, v) =>
  Array.isArray(v)
    ? `    ${name}:\n${v.map((x) => `      ${x}\n`).join("")}`
    : `    ${`${name}:`.padEnd(7)} ${v}\n`;
const changes = (reason, key, before, after) =>
  assert.ok(
    reason.includes(
      `  ${key}:\n${side("before", before)}${side("after", after)}`
    ),
    reason
  );

test("部分置換: lastVerified の日付だけでも発火する", () => {
  changes(
    reasonOf(onPage(DATE, "2099-01-01")),
    "lastVerified",
    DATE,
    "2099-01-01"
  );
  const day = DATE.slice(4);
  assert.match(reasonOf(onPage(`${day}"`, '-12-31"')), /^  lastVerified:$/m);
});

test("部分置換: 法令 ID の末尾だけでも発火する", () => {
  const reason = reasonOf(onPage("0120/\nofficial", "0121/\nofficial"));
  changes(
    reason,
    "e-Gov law IDs",
    "[eGovUrl] 418AC0000000120",
    "[eGovUrl] 418AC0000000121"
  );
  assert.match(reason, /^  eGovUrl:$/m);
});

test("部分置換: ガイドページの法令 ID の末尾だけでも発火する", () => {
  const p = place(
    GUIDE,
    'const a = "https://laws.e-gov.go.jp/law/322AC0000000026";'
  );
  assert.match(
    reasonOf(run(editOf(p, '0026"', '0025"'))),
    /^  e-Gov law IDs:$/m
  );
});

test("部分置換: 本文と summary と tags だけの編集では発火しない", () => {
  for (const [a, b] of [
    ["## このページの立場", "## 立場"],
    ["教育の目的及び理念", "教育の目的と理念"],
    ["tags: []", 'tags: ["基本"]'],
    ["## 法令本文\n\n", ""],
  ]) {
    assert.ok(!onPage(a, b).stdout, a);
  }
});

test("部分置換: 本文にある保護キーと同じ形の行は値として扱わない", () => {
  const p = place(LAW_PATH, "---\norder: 1\n---\n\ntitle: 例\n");
  assert.ok(!run(editOf(p, "title: 例", "title: 見本")).stdout);
});

test("replace_all: 複数箇所を全部当てて比べる", () => {
  const reason = reasonOf(onPage("0120", "0121", { replace_all: true }));
  changes(
    reason,
    "e-Gov law IDs",
    ["[eGovUrl] 418AC0000000120", "[教育基本法 全文] 418AC0000000120"],
    ["[eGovUrl] 418AC0000000121", "[教育基本法 全文] 418AC0000000121"]
  );
  assert.ok(!onPage("教育の", "きょういくの", { replace_all: true }).stdout);
});

test("当てられない Edit は、値を確かめられないとして確認を出す", () => {
  const cannot = (why) => new RegExp(`Cannot verify[^]*${why}`);
  assert.match(
    reasonOf(onPage("存在しない文字列", "x")),
    cannot("old_string is not in the file as is")
  );
  assert.match(
    reasonOf(onPage("format: html", "x")),
    cannot("old_string matches 2 places in the file")
  );
  assert.match(
    reasonOf(onPage("", "x")),
    cannot("old_string is empty but the file is not")
  );
  assert.doesNotMatch(
    reasonOf(onPage("存在しない文字列", "x")),
    /Protected fields changed/
  );
});

test("new_string の `$&` などは置換パターンとして解釈しない", () => {
  changes(reasonOf(onPage(DATE, "$&")), "lastVerified", DATE, "$&");
});

// Edit は、空の new_string のとき直後の改行も消す。前の行に次の行がつながり、キーが消える
test("空の new_string で次の行の保護キーが消える編集で発火する", () => {
  const p = place(
    LAW_PATH,
    '---\nformat: pdf\nlastVerified: "2026-01-01"\n---\n'
  );
  changes(
    reasonOf(run(editOf(p, "pdf", ""))),
    "lastVerified",
    "2026-01-01",
    "∅"
  );
});

test("空の new_string の replace_all でも、次の行の保護キーが消える編集で発火する", () => {
  const p = place(
    LAW_PATH,
    "---\nformat: pdf\nlastVerified: 2026-01-01\n---\n"
  );
  changes(
    reasonOf(run(editOf(p, "pdf", "", { replace_all: true }))),
    "lastVerified",
    "2026-01-01",
    "∅"
  );
});

// replace_all の削除で改行ごと消えるのは、直後が改行の箇所だけ。残る箇所の扱いが版で
// 変わっても見逃さないよう、全部消えた形とも比べている
test("空の new_string の replace_all は、改行を消さない当て方でも比べる", () => {
  const p = place(LAW_PATH, "---\ntitle: AXB\nformat: X\ntags: []\n---\n");
  changes(
    reasonOf(run(editOf(p, "X", "", { replace_all: true }))),
    "title",
    "AXB",
    "AB"
  );
});

test("frontmatter の区切りをまたぐ・壊す編集で確認を出す", () => {
  const across = reasonOf(
    onPage(`"${DATE}"\ntags: []\n---`, '"2099-01-01"\ntags: []\n---')
  );
  assert.match(across, /^  lastVerified:$/m);
  assert.ok(!onPage("tags: []\n---\n", 'tags: ["a"]\n---\n').stdout);
  assert.match(
    reasonOf(onPage("tags: []\n---\n", "tags: []\n")),
    /frontmatter block not found: after the edit/
  );
  // 途中に区切りを足すと、後ろのキーが frontmatter から外れる
  assert.match(
    reasonOf(onPage("officialExplanations:\n", "---\nofficialExplanations:\n")),
    /^  lastVerified:$/m
  );
});

test("frontmatter が元から壊れているファイルの編集は確認を出す", () => {
  const p = place(LAW_PATH, "---\ntitle: a\n本文\n");
  assert.match(
    reasonOf(run(editOf(p, "本文", "本文2"))),
    /frontmatter block not found: before the edit/
  );
  // 編集で直る場合も、直す前の値を正しく読めていないので確認を出す
  assert.match(
    reasonOf(run(editOf(p, "本文", "---\n本文"))),
    /frontmatter block not found: before the edit/
  );
});

test("行の移動: 値の並びが変わらなければ黙り、変われば発火する", () => {
  const line = `lastVerified: "${DATE}"\n`;
  assert.ok(!onPage(`${line}tags: []\n`, `tags: []\n${line}`).stdout);
  const p = place(LAW_PATH, "---\n- url: a\n- url: b\n- url: c\n---\n");
  changes(
    reasonOf(run(editOf(p, "- url: b\n- url: c", "- url: c\n- url: b"))),
    "url",
    ["[#1] a", "[#2] b", "[#3] c"],
    ["[#1] a", "[#2] c", "[#3] b"]
  );
});

test("引用符と前後の空白だけの違いでは発火しない", () => {
  assert.ok(!onPage(`"${DATE}"`, `'${DATE}'`).stdout);
  assert.ok(!onPage(`"${DATE}"`, `  ${DATE}  `).stdout);
});

test("CRLF のファイルでも LF の old_string を当てて比べる", () => {
  const p = place(LAW_PATH, PAGE.replaceAll("\n", "\r\n"));
  assert.match(
    reasonOf(run(editOf(p, `${DATE}"\ntags`, '2099-01-01"\ntags'))),
    /^  lastVerified:$/m
  );
  assert.ok(!run(editOf(p, "立場\n\nEduLaw", "立場\n\nこの EduLaw")).stdout);
  assert.ok(!run(write(p, PAGE)).stdout, "改行コードだけの違いで鳴る");
});

test("Edit: あるはずの現物が無い・読めないときは、編集の前後を添えて確認を出す", () => {
  const p = path.join(TMP, "src/content/laws/new.md");
  const gone = reasonOf(run(editOf(p, "2026-01-01", "2099-01-01")));
  assert.match(
    gone,
    /could not be read.*ENOENT\n    old_string: 2026-01-01\n    new_string: 2099-01-01\n/
  );
  const dir = path.join(TMP, "src/content/laws/dir.md");
  fs.mkdirSync(dir, { recursive: true });
  assert.match(
    reasonOf(run(editOf(dir, "a", "b"))),
    /could not be read.*EISDIR/
  );
  const multi = JSON.stringify({
    tool_name: "MultiEdit",
    tool_input: {
      file_path: dir,
      edits: [
        { old_string: "a", new_string: "b" },
        { old_string: "2026-01-01", new_string: "2099-01-01" },
      ],
    },
  });
  assert.match(
    reasonOf(run(multi)),
    /EISDIR\n    old_string: a\n    new_string: b\n    old_string: 2026-01-01\n    new_string: 2099-01-01\n/
  );
});

test("相対パスは入力の cwd から、フォルダのリンクは実体で判定する", () => {
  const p = place(LAW_PATH, PAGE);
  const rel = JSON.parse(editOf(path.basename(p), DATE, "2099-01-01"));
  assert.match(
    reasonOf(run({ ...rel, cwd: path.dirname(p) })),
    /^  lastVerified:$/m
  );
  const link = path.join(TMP, "linked");
  fs.symlinkSync(path.dirname(p), link);
  assert.match(
    reasonOf(
      run(editOf(path.join(link, path.basename(p)), DATE, "2099-01-01"))
    ),
    /^  lastVerified:$/m
  );
});

test("MultiEdit: 前の編集の結果に順に当てて比べる", () => {
  const multi = (...edits) =>
    run(
      JSON.stringify({
        tool_name: "MultiEdit",
        tool_input: {
          file_path: place(LAW_PATH, PAGE),
          edits: edits.map(([old_string, new_string]) => ({
            old_string,
            new_string,
          })),
        },
      })
    );
  // 1 件ずつの変化を順に出す。元に戻る変化も出す(全部当てた後だけでは、入れ替えと区別できない)
  assert.match(
    reasonOf(multi([DATE, "仮の日付"], ["仮の日付", "2099-01-01"])),
    /lastVerified:\n.*2026-09-18\n.*仮の日付\n.*仮の日付\n.*2099-01-01\n/
  );
  assert.match(reasonOf(multi([DATE, "仮"], ["仮", DATE])), /lastVerified/);
  assert.ok(!multi(["tags: []", "tags: [a]"], ["目的及び", "目的と"]).stdout);
  assert.match(reasonOf(multi(["無い文字列", "x"])), /Cannot verify/);
  // 2 件目以降が当たらないときも、空の new_string が改行を消すときも見逃さない
  assert.match(
    reasonOf(multi(["tags: []", "tags: [a]"], ["無い", "x"])),
    /is not in the file as is \(edit 2 of 2\)\n    old_string: tags: \[\]\n    new_string: tags: \[a\]\n    old_string: 無い\n    new_string: x\n/
  );
  const p = place(
    LAW_PATH,
    "---\nformat: pdf\nlastVerified: 2026-01-01\ntags: []\n---\n"
  );
  const eaten = run(
    JSON.stringify({
      tool_name: "MultiEdit",
      tool_input: {
        file_path: p,
        edits: [
          { old_string: "pdf", new_string: "" },
          { old_string: "tags: []", new_string: "tags: [a]" },
        ],
      },
    })
  );
  changes(reasonOf(eaten), "lastVerified", "2026-01-01", "∅");
  // 区切りを壊したまま終わるなら出し、途中で壊れても最後に戻れば出さない
  assert.match(
    reasonOf(multi(["tags: []\n---", "tags: []"], ["目的及び", "目的と"])),
    /frontmatter block not found: after the edit/
  );
  assert.ok(
    !multi(["tags: []\n---", "tags: []"], ["tags: []", "tags: []\n---"]).stdout
  );
});

test("MultiEdit: 2 つのリンク先の入れ替えで発火する", () => {
  const swap = (file, content, a, b) =>
    reasonOf(
      run(
        JSON.stringify({
          tool_name: "MultiEdit",
          tool_input: {
            file_path: place(file, content),
            edits: [
              { old_string: `甲 ${a}`, new_string: `甲 ${b}` },
              { old_string: `乙 ${b}`, new_string: `乙 ${a}` },
            ],
          },
        })
      )
    );
  const [a, b] = ["322AC0000000026", "418AC0000000120"];
  // 1 件ずつの変化を順に出す。名前を決められない ID は、変わっていないものも並ぶ
  const both =
    side("before", [a, b]) +
    side("after", [b, b]) +
    side("before", [b, b]) +
    side("after", [b, a]);
  const body = `甲 ${a}\n乙 ${b}\n`;
  for (const reason of [
    swap(LAW_PATH, `---\norder: 1\n---\n${body}`, a, b),
    swap(GUIDE, body, a, b),
  ])
    assert.ok(reason.includes(`law IDs:\n${both}`), reason);
});

test("Edit / MultiEdit での新規作成は、足した値の確認を出す", () => {
  const added = {
    "src/content/laws/created.md": "---\ntitle: 新法\n---\n\n322AC0000000026\n",
    "src/pages/guides/created.astro": "<p>322AC0000000026</p>\n",
  };
  for (const [file, content] of Object.entries(added)) {
    const p = path.join(TMP, file);
    const multi = JSON.stringify({
      tool_name: "MultiEdit",
      tool_input: {
        file_path: p,
        edits: [{ old_string: "", new_string: content }],
      },
    });
    for (const payload of [editOf(p, "", content), multi]) {
      const reason = reasonOf(run(payload));
      changes(reason, "e-Gov law IDs", "∅", "322AC0000000026");
      assert.doesNotMatch(reason, /Cannot verify/);
    }
  }
  const plain = path.join(TMP, "src/pages/plain.astro");
  assert.ok(!run(editOf(plain, "", "<p>本文</p>\n")).stdout);
});

// ページでは、共通部分を定数にして `${base}/….pdf` と組む公式 URL がある
test("ガイド: `${定数}/…` で組んだ URL の差し替えで発火する", () => {
  const page = [
    'const siteUrl = "https://law.edu-evidence.org";',
    "const base =",
    '  "https://www.cfa.go.jp/x";',
    "const a = `${base}/a_16.pdf`;",
    "const b = `${base}#guideline`;",
    "const c = `${siteUrl}/guides/`;",
    "const d = `/scenes/${slug}/`;",
    "const e = `${imported}/e.pdf`;",
    'const local = "/laws/x";',
    "const f = `${local}#a`;",
    "const mixed = `${imported}/m`;",
    "const g = `${mixed}/g.pdf`;",
    "",
  ].join("\n");
  const on = (oldStr, newStr) =>
    run(editOf(place(GUIDE, page), oldStr, newStr));
  const urls = "urls (whole file)";
  const x = "https://www.cfa.go.jp/x";
  changes(
    reasonOf(on("a_16", "a_46")),
    urls,
    `[a] ${x}/a_16.pdf`,
    `[a] ${x}/a_46.pdf`
  );
  changes(
    reasonOf(on("#guideline", "#leaflet")),
    urls,
    `[b] ${x}#guideline`,
    `[b] ${x}#leaflet`
  );
  changes(
    reasonOf(on("/e.pdf", "/f.pdf")),
    urls,
    "[e] ${imported}/e.pdf",
    "[e] ${imported}/f.pdf"
  );
  assert.ok(!on("}/guides/", "}/laws/").stdout, "自サイトの URL");
  assert.ok(!on("${slug}/", "${id}/").stdout, "自サイトのパス");
  assert.ok(!on("}#a`", "}#b`").stdout, "URL でないと分かる定数");
  changes(
    reasonOf(on("/g.pdf", "/h.pdf")),
    urls,
    "[g] ${mixed}/g.pdf",
    "[g] ${mixed}/h.pdf"
  );
});

// 定数の値を決められないときに外すと、公式 URL の差し替えが確認なしで通る
test("ガイド: URL かどうかを決められない定数は、`${名前}/…` のまま確認を出す", () => {
  const url = "https://www.cfa.go.jp/x";
  const on = (defs) =>
    run(
      editOf(
        place(GUIDE, `${defs}\nconst a = \`\${base}/a_1.pdf\`;\n`),
        "a_1",
        "a_2"
      )
    );
  for (const defs of [
    `const base = "${url}";\nconst f = () => {\n  const base = "/laws";\n};`,
    `const base = "${url}";\n// const base = "/old";`,
    `const base = "${url}";\n// const base = "https://schema.org";`,
    `const base = "/laws";\nconst f = (base) => base;`,
    `let base = "";\nbase = "${url}";`,
    'let base = "/laws";',
    'const base = "" + host;',
    'const base = "/x" in m ? m.x : y;',
    'const base = "";',
    'const base = "/";',
    'const base = "//www.cfa.go.jp/x";',
    'const base = "/\\\\www.cfa.go.jp/x";',
    'const base = "www.cfa.go.jp";',
    'const base: string = "/laws";',
    "const base = `https://${host}`;",
  ]) {
    // 再代入の URL には名前が無いので、変わっていなくても並ぶ
    const show = (n) => {
      const own = `[a] \${base}/a_${n}.pdf`;
      return /^base = /m.test(defs) ? [url, own] : own;
    };
    changes(reasonOf(on(defs)), "urls (whole file)", show(1), show(2));
  }
  for (const scheme of ["http", "https"])
    changes(
      reasonOf(on(`const base = "${scheme}://www.mext.go.jp";`)),
      "urls (whole file)",
      `[a] ${scheme}://www.mext.go.jp/a_1.pdf`,
      `[a] ${scheme}://www.mext.go.jp/a_2.pdf`
    );
  for (const defs of ['const base = "/laws/x";', "const base = `/laws/${s}`;"])
    assert.ok(!on(defs).stdout, defs);
});

// 名前や値を読み違えて展開をやめると、`${名前}/…` のまま前後が同じになり、確認が出ない
test("ガイド: `$` を含む名前の定数と、大文字の `HTTPS://` も展開して比べる", () => {
  const on = (defs, newDefs, name) =>
    reasonOf(
      run(
        editOf(
          place(GUIDE, `${defs}\nconst a = \`\${${name}}/a.pdf\`;\n`),
          defs,
          newDefs
        )
      )
    );
  changes(
    on('const $k = "/www.cfa.go.jp";', 'const $k = "//www.cfa.go.jp";', "$k"),
    "urls (whole file)",
    "∅",
    "[a] ${$k}/a.pdf"
  );
  const pair = (a, b) =>
    `const k1 = "HTTPS://${a}";\nconst k2 = "HTTPS://${b}";`;
  const [a, b] = ["www.cfa.go.jp", "www.mext.go.jp"];
  const shown = (x, y) => [
    `[k1] HTTPS://${x}`,
    `[k2] HTTPS://${y}`,
    `[a] HTTPS://${x}/a.pdf`,
  ];
  changes(
    on(pair(a, b), pair(b, a), "k1"),
    "urls (whole file)",
    shown(a, b),
    shown(b, a)
  );
});

test("YAML: 次の行へ続く値・コロンの前の空白・引用符つきのキー・片側の引用符を読む", () => {
  const law =
    '---\ntitle: 教育基本法\nlist:\n  - title: 解説\n    url: /a\nlastVerified: "2026-01-01"\n---\n';
  const on = (oldStr, newStr) =>
    reasonOf(run(editOf(place(LAW_PATH, law), oldStr, newStr)));
  const item = "[list #1] 解説";
  changes(
    on("基本法\n", "基本法\n\n  施行令\n"),
    "title",
    ["教育基本法", item],
    ["教育基本法 施行令", item]
  );
  changes(
    on("解説\n", "解説\n      追補\n"),
    "title",
    ["教育基本法", item],
    ["教育基本法", `${item} 追補`]
  );
  changes(
    on("list:", 'publishedAt : "2020-01-01"\nlist:'),
    "publishedAt",
    "∅",
    "2020-01-01"
  );
  changes(
    on("list:", '"publishedAt": 2020-01-01\nlist:'),
    "publishedAt",
    "∅",
    "2020-01-01"
  );
  for (const v of ['解説"', '"解説'])
    changes(
      on("解説", v),
      "title",
      ["教育基本法", item],
      ["教育基本法", `[list #1] ${v}`]
    );
  assert.match(
    on(
      'lastVerified: "2026-01-01"',
      'x: |\n  lastVerified: "2026-01-01"\n"lastVerified": "2026-12-27"'
    ),
    /^  lastVerified:$/m
  );
  assert.deepEqual(
    [...captureProtectedFields("title:\n  続き\r\n  - url: a\r\n  order: 1")],
    [
      ["title", ["続き - url: a order: 1"]],
      ["order", ["1"]],
      ["url", ["a"]],
    ]
  );
});

test("対象外のまだ無いファイルでも落ちない", () => {
  const p = path.join(TMP, "no-such-dir/new.md");
  for (const payload of [editOf(p, "", "x"), write(p, "x")])
    assert.deepEqual(run(payload), { exitCode: 0 });
});

test("laws/ に置いた、外のファイルへのリンクも対象にする", () => {
  const real = place("store/x.md", PAGE);
  const link = path.join(TMP, "src/content/laws/link.md");
  fs.symlinkSync(real, link);
  assert.match(
    reasonOf(run(editOf(link, DATE, "2099-01-01"))),
    /^  lastVerified:$/m
  );
});

test("ガイド: Write・MultiEdit・リンク越し・検証できないときも確認を出す", () => {
  const [a, b] = ["322AC0000000026", "322AC0000000025"];
  const p = place(GUIDE, `<p>${a}</p>`);
  const id = (payload) =>
    changes(reasonOf(run(payload)), "e-Gov law IDs", a, b);
  id(write(p, `<p>${b}</p>`));
  id(
    JSON.stringify({
      tool_name: "MultiEdit",
      tool_input: {
        file_path: p,
        edits: [
          { old_string: a, new_string: b },
          { old_string: "<p>", new_string: "<p >" },
        ],
      },
    })
  );
  const link = path.join(TMP, "linked-pages");
  fs.symlinkSync(path.dirname(p), link);
  id(editOf(path.join(link, path.basename(p)), "0026", "0025"));
  assert.match(reasonOf(run(editOf(p, "無い", "x"))), /is not in the file/);
  const dir = path.join(TMP, "src/pages/dir.astro");
  fs.mkdirSync(dir, { recursive: true });
  for (const payload of [editOf(dir, "a", "b"), write(dir, "x")])
    assert.match(reasonOf(run(payload)), /could not be read.*EISDIR/);
});

test("Write: 区切りを消す上書きと、cwd からの相対パスでも確認を出す", () => {
  const p = place(LAW_PATH, "---\ntitle: a\norder: 1\n---\n本文\n");
  assert.match(
    reasonOf(run(write(p, "title: a\norder: 1\n本文\n"))),
    /frontmatter block not found: after the edit/
  );
  const rel = JSON.parse(write(LAW_PATH, "---\ntitle: b\norder: 1\n---\n"));
  changes(reasonOf(run({ ...rel, cwd: TMP })), "title", "a", "b");
});

test("old_string の CRLF を LF に直して当てる", () => {
  const p = place(LAW_PATH, "---\r\ntitle: a\r\n---\r\n本文1\r\n本文2\r\n");
  assert.ok(!run(editOf(p, "本文1\r\n本文2", "本文")).stdout);
});

test("改行で終わる old_string の削除では、次の行をつなげない", () => {
  const p = place(LAW_PATH, "---\nsummary: a追記\n\norder: 1\n---\n");
  assert.ok(!run(editOf(p, "追記\n", "")).stdout);
});

test("当てられない編集では、前後で違う行を省略せずに出す", () => {
  const block = (url, d) =>
    `title: 解説\nurl: ${url}\npublisher: mext\npublishedAt: “${d}”\nformat: pdf`;
  const reason = reasonOf(
    onPage(block("/a", "2022-12-06"), block("/b", "2023-02-20"))
  );
  assert.match(
    reason,
    /    old_string: …\nurl: \/a\npublisher: mext\npublishedAt: “2022-12-06”\n…\n    new_string: …\nurl: \/b\npublisher: mext\npublishedAt: “2023-02-20”\n…\n/
  );
  assert.doesNotMatch(reason, /title: 解説|format: pdf|changed in/);
  const long = `旧${"あ".repeat(5000)}`;
  assert.ok(
    reasonOf(onPage(long, "新")).includes(
      `old_string: ${long}\n    new_string: 新\n`
    )
  );
  assert.match(
    reasonOf(onPage("無\r\n旧", "無\n新")),
    /old_string: …\n旧\n    new_string: …\n新\n/
  );
  assert.match(reasonOf(onPage("無い", "")), /new_string: ∅\n/);
  assert.match(reasonOf(onPage("", "x")), /old_string: ∅\n/);
  // 増えた行・消えた行だけの編集で、両端の一致を二重に数えない
  assert.match(
    reasonOf(onPage("無\n無", "無\n無\n無")),
    /old_string: …\n    new_string: …\n無\n|old_string: …\n…?\n?    new_string: …\n無/
  );
});

test("YAML のコメントは値に入れない", () => {
  const law =
    '---\ntitle: 教育基本法 # 略称なし\nurl: "/a#b" # 控え\norder: 1#2\nlastVerified: 2026-01-01\n  # 次回は12月\n---\n';
  const on = (oldStr, newStr) =>
    run(editOf(place(LAW_PATH, law), oldStr, newStr));
  for (const [a, b] of [
    ["次回は12月", "次回は3月"],
    ["  # 次回は12月\n", ""],
    ["略称なし", "通称なし"],
    [" # 控え\n", "\n"],
    ["01-01\n", "01-01 # 再確認\n"],
  ])
    assert.ok(!on(a, b).stdout, a);
  changes(reasonOf(on("a#b", "a#c")), "url", "/a#b", "/a#c");
  changes(reasonOf(on("1#2", "1#3")), "order", "1#2", "1#3");
  // # で始まっても、閉じていない引用符と複数行文字列の中なら値
  for (const [open, close] of [
    ['"a', '"'],
    ['"a', ""],
    ["|", ""],
  ]) {
    const v = place(LAW_PATH, `---\ntitle: ${open}\n  # b\n  c${close}\n---\n`);
    assert.match(reasonOf(run(editOf(v, "# b", "# d"))), /^  title:$/m, open);
  }
  assert.deepEqual(
    captureProtectedFields(
      `title: 'it''s # 1' # c\ntitle: "a\\" # b" # c\ntitle: "a" b\ntitle: # c\ntitle: a\n  b  \ntitle: |\n  a\n  b`
    ).get("title"),
    ["it''s # 1", 'a\\" # b', '"a" b', "a b", "| a b"]
  );
});

test("YAML: コメント・タグの後ろの値と、複数行文字列の見出しのコメントを読み分ける", () => {
  const on = (title, oldStr, newStr) =>
    run(
      editOf(
        place(LAW_PATH, `---\ntitle: ${title}\norder: 1\n---\n`),
        oldStr,
        newStr
      )
    );
  for (const title of [
    "|\n  a # b",
    ">\n  a # b",
    "| # c\n  a # b",
    "!!str |\n  a # b",
    '!!str "a # b"',
    "&x 'a # b'",
    '# c\n  "a # b"',
    "# c\n  # c\n  |\n  a # b",
    "# c\n  !!str |\n  a # b",
  ])
    assert.match(reasonOf(on(title, "# b", "# d")), /^  title:$/m, title);
  for (const title of [
    "| # c\n  a",
    "|\t# c\n  a",
    ">-  # c\n  a",
    "# c\n  a",
    '# c\n  "a"',
    "a\t# c",
    '"a"  # c',
    '"a"\t# c',
  ])
    assert.ok(!on(title, "# c", "# d").stdout, title);
});

test("frontmatter が壊れた法令では、変わっていない値を足したように出さない", () => {
  const p = place(LAW_PATH, "---\ntitle: a\nlastVerified: 2026-01-01\n本文\n");
  assert.doesNotMatch(
    reasonOf(run(editOf(p, "本文", "---\n本文"))),
    /Protected fields changed/
  );
  changes(reasonOf(run(editOf(p, "title: a", "title: b"))), "title", "a", "b");
});

// 変わった値だけを選ぶと、値が増減したときに、どれが変わったのかを取り違える(#482)
test("理由文: 変わったキーの値を、属する項目の名前つきで全部出す", () => {
  const url = "https://www.mext.go.jp/b_menu/kihon";
  const E = "officialExplanations";
  changes(
    reasonOf(onPage("about/1354049.htm", "about/1354050.htm")),
    "url",
    [
      `[${E}「資料室」] ${url}/index.htm`,
      `[${E}「規定の概要」] ${url}/about/1354049.htm`,
    ],
    [
      `[${E}「資料室」] ${url}/index.htm`,
      `[${E}「規定の概要」] ${url}/about/1354050.htm`,
    ]
  );
  // 1 つ目の日付を変え、元の日付を持つ値を別の項目に足す
  const dated = PAGE.replace(
    "index.htm\n",
    'index.htm\n    publishedAt: "a"\n'
  );
  const p = place(LAW_PATH, dated);
  const moved = dated
    .replace('"a"', '"b"')
    .replace("1354049.htm\n", '1354049.htm\n    publishedAt: "a"\n');
  changes(
    reasonOf(run(editOf(p, dated, moved))),
    "publishedAt",
    `[${E}「資料室」] a`,
    [`[${E}「資料室」] b`, `[${E}「規定の概要」] a`]
  );
  // title 自身には何番目かを付ける
  changes(
    reasonOf(onPage("規定の概要", "概要")),
    "title",
    ["教育基本法", `[${E} #1] 資料室`, `[${E} #2] 規定の概要`],
    ["教育基本法", `[${E} #1] 資料室`, `[${E} #2] 概要`]
  );
});

test("理由文: ファイル全体の URL と法令 ID は、名前と値の組が前後で同じものだけを省く", () => {
  const urls = "urls (whole file)";
  const [a, b] = ["https://a.go.jp/1", "https://a.go.jp/2"];
  const on = (file, text, to) => {
    const reason = reasonOf(run(editOf(place(file, text), text, to)));
    return (before, after) => changes(reason, urls, before, after);
  };
  const law = (body) => `---\norder: 1\n---\n${body}\n`;
  // 甲の URL を変え、元の URL を持つ乙を足す。変わっていない丙は省く
  const keep = "[丙](https://c.go.jp/)";
  on(
    LAW_PATH,
    law(`[甲](${a}) ${keep}`),
    law(`[甲](${b}) [乙 [1]](${a}) ${keep}`)
  )(`[甲] ${a}`, [`[甲] ${b}`, `[乙 [1]] ${a}`]);
  // 同じ名前と値の組が増えたら、増えた分を出す
  on(
    LAW_PATH,
    law(`[甲](${a})`),
    law(`[甲](${a}) [甲](${a})`)
  )("∅", `[甲] ${a}`);
  // 同じ組が前後に 2 つずつあれば、2 つとも省く
  on(
    LAW_PATH,
    law(`[甲](${a}) [甲](${a}) ${keep}`),
    law(`[甲](${a}) [甲](${a}) [丙](${b})`)
  )("[丙] https://c.go.jp/", `[丙] ${b}`);
  // 名前を決められないものは、変わっていなくても出す
  on(
    LAW_PATH,
    law(`${a} [甲](${a})`),
    law(`${a} [甲](${b})`)
  )([a, `[甲] ${a}`], [a, `[甲] ${b}`]);
  // ページは、同じ並びにある label で呼ぶ
  const link = (label, url) =>
    `  {\n    label:${label},\n    p: {\n      label: "内側",\n    },\n    url: "${url}",\n  },\n`;
  on(
    GUIDE,
    link(' "甲"', a) + link(' "丙"', a),
    link(' "甲"', b) + link('\n      "乙"', a) + link(' "丙"', a)
  )(`[甲] ${a}`, [`[甲] ${b}`, `[乙] ${a}`]);
  // label が後ろにあるときも同じ。並びに 2 つあれば決めない
  const tail = (url, more = "") =>
    `  {\n    url: "${url}",\n    label: "甲",\n${more}  },\n`;
  on(GUIDE, tail(a), tail(b))(`[甲] ${a}`, `[甲] ${b}`);
  const twice = '    label: "乙",\n';
  on(GUIDE, tail(a, twice), tail(b, twice))(a, b);
});

test("理由文: 同じ名前で値の違うリンクは、変わっていないものも省かない", () => {
  const u = (n) => `https://a.go.jp/${n}`;
  const urls = (file, from, to, before, after) =>
    changes(
      reasonOf(run(editOf(place(file, from), from, to))),
      "urls (whole file)",
      before,
      after
    );
  const pdf = (x, y) =>
    `---\norder: 1\n---\n[PDF](${u(x)}) [PDF](${u(y)}) [他](${u(9)})\n`;
  const at = (...ns) => ns.map((n) => `[PDF] ${u(n)}`);
  urls(LAW_PATH, pdf(1, 2), pdf(2, 3), at(1, 2), at(2, 3));
  // 片側だけで値が分かれるとき(同じ 2 本の一方を変える・その逆)
  urls(LAW_PATH, pdf(1, 1), pdf(2, 1), at(1, 1), at(2, 1));
  urls(LAW_PATH, pdf(2, 1), pdf(1, 1), at(2, 1), at(1, 1));
});

test("理由文: frontmatter のコメントの中の URL に、キーの名前を付けない", () => {
  const u = (n) => `https://a.go.jp/${n}`;
  for (const [fm, name] of [
    [`eGovUrl: x\n# 旧: ${u(1)}`, ""],
    [`eGovUrl: x # 旧: ${u(1)}`, ""],
    [`a:\n  - title: 甲\n    b: x\n  # ${u(1)}\n  - title: 乙`, ""],
    [`note: ${u(1)}`, "[note] "],
    [`note: x\t# 旧: ${u(1)}`, ""],
    [`note: x#${u(1)}`, "[note] "],
    // YAML のコメントの前の空白は、空白とタブだけ
    [`note: x\u3000# ${u(1)}`, "[note] "],
    // frontmatter の先頭が CR でも、後ろの # の行の URL に名前を付けない(前にキーの行があると付く)
    [`\r# ${u(1)}`, ""],
  ]) {
    const text = `---\n${fm}\n---\n`;
    changes(
      reasonOf(run(editOf(place(LAW_PATH, text), u(1), u(2)))),
      "urls (whole file)",
      name + u(1),
      name + u(2)
    );
  }
});

test("理由文: ページのリンクの名前は、決められるときだけ付ける", () => {
  const u = (n) => `https://a.go.jp/${n}`;
  const page = (...lines) => lines.join("\n") + "\n";
  const urls = (from, to, before, after, file = GUIDE) =>
    changes(
      reasonOf(run(editOf(place(file, from), from, to))),
      "urls (whole file)",
      before,
      after
    );
  const swap = (from, before, after, file) =>
    urls(from, from.replaceAll(u(1), u(2)), before, after, file);
  // `キー: ` の行でない URL は、近くの label で呼ばない
  const loose = page("  {", '    label: "甲",', `    see ${u(1)}`);
  urls(loose, loose + `    x ${u(9)}\n`, u(1), [u(1), u(9)]);
  // 括弧の対応が取れないリンク
  const broken = `---\norder: 1\n---\n甲 ](${u(1)})\n`;
  urls(
    broken,
    `${broken}乙 [z](${u(2)})\n`,
    u(1),
    [u(1), `[z] ${u(2)}`],
    LAW_PATH
  );
  // ページの行は、キーに見えても frontmatter のキーとして読まない
  swap(`注: ${u(1)}\n`, u(1), u(2));
  swap(`---\n注: ${u(1)}\n---\n`, u(1), u(2));
  // 空行を挟む label・長い定数名
  swap(
    page("  {", '    label: "甲",', "", `    url: "${u(1)}",`, "  },"),
    `[甲] ${u(1)}`,
    `[甲] ${u(2)}`
  );
  const long = "n".repeat(80);
  swap(
    `const ${long} =\n  "${u(1)}";\n`,
    `[${long}] ${u(1)}`,
    `[${long}] ${u(2)}`
  );
  // 閉じ引用符が違う・後ろに式が続く label は読まない
  for (const label of [`"甲'`, '"甲" + x'])
    swap(
      page("  {", `    label: ${label},`, `    url: "${u(1)}",`, "  },"),
      u(1),
      u(2)
    );
  // 字下げの浅い行の先にある label は、別の並びのもの
  swap(
    page(
      "const a = {",
      '  label: "甲",',
      "};",
      "const b = {",
      `  url: "${u(1)}",`,
      "};"
    ),
    u(1),
    u(2)
  );
  // 並びが、ファイルの先頭の空行や最後の行まで続く
  swap(`\n  url: "${u(1)}",\n`, u(1), u(2));
  swap(
    page('  label: "甲",', `  url: "${u(1)}",`),
    `[甲] ${u(1)}`,
    `[甲] ${u(2)}`
  );
  // 開始の区切りの後ろに空白があっても、位置がずれない
  swap(
    `---${" ".repeat(40)}\na:\n  url: ${u(1)}\nb:\n  url: x\n---\n`,
    `[a url] ${u(1)}`,
    `[a url] ${u(2)}`,
    LAW_PATH
  );
});

// 名前を読める書き方と、読まない書き方の一覧。名前の読み取りを変えるときは、ここに足す
test("理由文: 名前を読む書き方の一覧", () => {
  const [a, b] = ["https://a.go.jp/1", "https://a.go.jp/2"];
  const named = (file, text, key, [from, to], name, edit = [from, to]) => {
    const tag = name && `[${name}] `;
    // 閉じのバッククォートは、値の一部として出る
    const tail = text.match(/`https:[^`]*(`[;,])/)?.[1] ?? "";
    changes(
      reasonOf(run(editOf(place(file, text), text, text.replace(...edit)))),
      key,
      tag + from + tail,
      tag + to + tail
    );
  };
  // frontmatter の親のキー
  for (const [parent, name] of [
    ["x:", "x"],
    ["x\t:", "x"],
    ["'x':", "x"],
    ['"x":', "x"],
    ["x:  # c", "x"],
    ["x:\t# c", "x"],
    ["x: #", "x"],
    ["x: &a", "x"],
    ["x: ! # c", "x"],
    ["x: !!map\t# c", "x"],
    // 空白・引用符・`#`・`:` を含むキーは読まない
    ["甲 x:", ""],
    ['x"y:', ""],
    ["x'y:", ""],
    ["x#y:", ""],
    ["x:y:", ""],
    ["'x:", ""],
  ])
    named(LAW_PATH, `---\n${parent}\n  url: 1\n---\n`, "url", ["1", "2"], name);
  // リストの `-` の後ろのタブと、タブの字下げ
  for (const [fm, name] of [
    ["x:\n  -\ttitle: 甲\n  \turl: 1", "x「甲」"],
    ["x:\n\t- title: 甲\n\t  url: 1", "x「甲」"],
    // 値の無いキーの後ろの空白と、入れ子のリスト
    ["x: \n  - y: \n      - url: 1", "x #1 y #1"],
  ])
    named(LAW_PATH, `---\n${fm}\n---\n`, "url", ["1", "2"], name);
  named(
    LAW_PATH,
    `---\nx:\n  -\ty: ${a}\n---\n`,
    "urls (whole file)",
    [a, b],
    "x #1 y"
  );
  // 定数で組む URL は、定数の値が `https:` か `http:` で始まるときだけ、値に直して出す
  for (const [base, path, url] of [
    ["https:", "//a.go.jp/1", a],
    ["甲http:", "/1", "${k}/1"],
    ["https", "/1", "${k}/1"],
  ])
    named(
      GUIDE,
      `const k = "${base}";\nconst x = \`\${k}${path}\`;\n`,
      "urls (whole file)",
      [url, url.replace(/1$/, "2")],
      "x",
      [path, path.replace(/1$/, "2")]
    );
  // ページの定数
  for (const [line, name] of [
    [`const _x = "${a}";`, "_x"],
    [`const $x = '${a}';`, "$x"],
    [`const x="${a}";`, "x"],
    [`const X$y = "${a}";`, "X$y"],
    [`const ${"x".repeat(150)} = "${a}";`, "x".repeat(150)],
    [`const  x  =  \`${a}\`;`, "x"],
    [`const x = ${a}`, "x"],
    [`myconst x = "${a}";`, ""],
    [`const 1x = "${a}";`, ""],
  ])
    named(GUIDE, `${line}\n`, "urls (whole file)", [a, b], name);
  // ページの label と、その並びにある URL
  for (const [label, url, name] of [
    ['  label: "甲",', `  url: "${a}",`, "甲"],
    ["  label: '甲'", `  url: '${a}'`, "甲"],
    ["  label:`甲`", `  url:\`${a}\`,`, "甲"],
    ['\tlabel: "甲",\t', `\turl:\t"${a}",`, "甲"],
    ['  label: "甲",', `  $url: "${a}",`, "甲"],
    ['  label: "甲",', `  url: ${a}`, "甲"],
    ['label: "甲", ', `url: "${a}",`, "甲"],
    // 1 行に続く書き方と、値の途中の URL は読まない
    ['  label: "甲",', `  x, url: "${a}",`, ""],
    ['  label: "甲",', `  url: "x ${a}",`, ""],
    ['  label: "",\n  label: "甲",', `  url: "${a}",`, ""],
  ])
    for (const lines of [
      [label, url],
      [url, label],
    ])
      named(
        GUIDE,
        `{\n${lines.join("\n")}\n}\n`,
        "urls (whole file)",
        [a, b],
        name
      );
});

test("理由文: 法令 ID は、入っている URL の名前で呼び、URL の外なら自分の場所で呼ぶ", () => {
  const ids = (from, before, after, file = GUIDE) =>
    changes(
      reasonOf(
        run(editOf(place(file, from), "418AC0000000120", "418AC0000000121"))
      ),
      "e-Gov law IDs",
      before,
      after
    );
  // 定数で組む URL の後に、普通の URL がある
  ids(
    'const base = "https://laws.e-gov.go.jp";\nconst p = `${base}/law/418AC0000000120`;\nconst q = "https://a.go.jp/1";\n',
    "[p] 418AC0000000120",
    "[p] 418AC0000000121"
  );
  // 最初の URL の中・frontmatter の区切りの無い法令・コメントの次の行
  ids(
    'const q = "https://a.go.jp/418AC0000000120";\n',
    "[q] 418AC0000000120",
    "[q] 418AC0000000121"
  );
  for (const [open, close] of [
    ["", ""],
    ["---\na: # c\n", "---\n"],
  ])
    ids(
      `${open}418AC0000000120: x\n${close}`,
      "[418AC0000000120] 418AC0000000120",
      "[418AC0000000121] 418AC0000000121",
      LAW_PATH
    );
  // frontmatter の最初の行のキーが ID
  ids(
    "---\n418AC0000000120: x\n---\n",
    "[418AC0000000120] 418AC0000000120",
    "[418AC0000000121] 418AC0000000121",
    LAW_PATH
  );
  ids(
    '文 418AC0000000120\nconst q = "https://a.go.jp/1";\n',
    "418AC0000000120",
    "418AC0000000121"
  );
});

test("理由文: 値が 2 つ以上並ぶときだけ、変わっていない値も並ぶと断る", () => {
  const note = /変わっていない値も並ぶことがある/;
  assert.match(reasonOf(onPage("about/1354049.htm", "about/1.htm")), note);
  assert.doesNotMatch(reasonOf(onPage(DATE, "2099-01-01")), note);
});

test("理由文: 断りは、片側だけ・一部の編集だけで値が並ぶときも出し、番号の断りは番号があるときだけ出す", () => {
  const one = "---\norder: 1\nx:\n  - url: a\n---\n";
  const two = one.replace("  - url: a\n", "$&  - url: b\n");
  const named = one.replace("  - url: a\n", "  - title: 甲\n    url: a\n");
  const notes = (from, tool_name, tool_input) => {
    const reason = reasonOf(
      run({
        tool_name,
        tool_input: { file_path: place(LAW_PATH, from), ...tool_input },
      })
    );
    return [/変わっていない値も並ぶ/, /番号\(#N\)がずれる/].map((re) =>
      re.test(reason)
    );
  };
  const write = (from, to) => notes(from, "Write", { content: to });
  assert.deepEqual(write(one, two), [true, true]);
  assert.deepEqual(write(two, one), [true, true]);
  assert.deepEqual(write(one, one.replace("url: a", "url: b")), [false, false]);
  // 1 件目の編集では値が 1 つ、2 件目では 2 つ並ぶ
  assert.deepEqual(
    notes(one, "MultiEdit", {
      edits: [
        { old_string: "order: 1", new_string: "order: 2" },
        { old_string: "  - url: a\n", new_string: "  - url: a\n  - url: b\n" },
      ],
    }),
    [true, true]
  );
  // 同じキーで、1 件目の編集では 1 つ、2 件目では 2 つ並ぶ
  assert.deepEqual(
    notes(one, "MultiEdit", {
      edits: [
        { old_string: "url: a", new_string: "url: c" },
        { old_string: "  - url: c\n", new_string: "  - url: c\n  - url: b\n" },
      ],
    }),
    [true, true]
  );
  // 名前で呼べる項目だけなら、番号の断りは出さない
  const both = named.replace("    url: a\n", "$&  - title: 乙\n    url: b\n");
  assert.deepEqual(write(both, both.replace("url: b", "url: c")), [
    true,
    false,
  ]);
  // title 自身は番号で呼ぶ
  assert.deepEqual(write(both, both.replace("乙", "丙")), [true, true]);
  // 番号が、2 件目の編集だけにある
  assert.deepEqual(
    notes(both, "MultiEdit", {
      edits: [
        { old_string: "url: b", new_string: "url: c" },
        { old_string: "url: c\n", new_string: "url: c\n  - url: d\n" },
      ],
    }),
    [true, true]
  );
  // 番号が、前後の片側だけにある
  const more = named.replace("    url: a\n", "$&  - url: b\n");
  assert.deepEqual(write(named, more), [true, true]);
  assert.deepEqual(write(more, named), [true, true]);
  // 名前や値の中の `#1` は番号ではない。名前の中の `]` の後ろにある番号は番号
  for (const [from, to, numbered] of [
    [both.replace("甲", "甲 #1"), "url: c", false],
    [both.replace("url: a", "url: /#1"), "url: c", false],
    [
      both.replace("甲", "[甲]").replace("url: b", "s:\n      - url: b"),
      "url: c",
      true,
    ],
    [`${both}[#1 甲](https://a.go.jp/)\n`, "url: https://b.go.jp/", false],
  ])
    assert.deepEqual(
      write(from, from.replace("url: b", to)),
      [true, numbered],
      from
    );
});

test("理由文: 項目の名前は、字下げとリストの形から決め、文字列の中の行には釣られない", () => {
  const E = "officialExplanations";
  const url = (fm) => {
    const text = `---\n${fm}\n---\n`;
    const p = place(LAW_PATH, text);
    const reason = reasonOf(
      run(editOf(p, text, text.replaceAll("url: a", "url: b")))
    );
    return reason
      .match(/^  url:\n    before: *\n?([^]*?)    after:/m)[1]
      .trim();
  };
  for (const [fm, want] of [
    // `- ` が親のキーと同じ列にある・親にコメントやタグが付く・リストの後の浅いキー
    [`${E}:\n  - title: 一\n    b: x # c\r    url: a`, `[${E}「一」] a`],
    [`${E}:\n- title: 一\n  url: a`, `[${E}「一」] a`],
    [`${E}: # c\n  - title: 一\n    url: a`, `[${E}「一」] a`],
    [`${E}: !!seq\n  - title: 一\n    url: a`, `[${E}「一」] a`],
    [`"${E}" :\n  -\n    title: 一\n    url: a`, `[${E}「一」] a`],
    [`${E}:\n  - title: 一\nurl: a`, "a"],
    [`x:\n  y: 1\nz:\n  url: a`, "[z] a"],
    // title が後ろにある・無い・空・コメントや空行を挟む
    [`${E}:\n  - url: a\n    title: 一`, `[${E}「一」] a`],
    [`${E}:\n  - x: 1\n  - url: a`, `[${E} #2] a`],
    [`${E}:\n  - title:\n    url: a`, `[${E} #1] a`],
    [`${E}:\n  - title: 一\n# c\n\n    url: a`, `[${E}「一」] a`],
    // 前の項目の深いキーが、次の項目の親にならない
    [`${E}:\n  - sub:\n      x: 1\n  - url: a`, `[${E} #2] a`],
    // 番号は親ごとに数える・`-` の後ろに空白が無ければ項目ではない
    [`x:\n  - a: 1\n  - a: 2\ny:\n  - url: a`, "[y #1] a"],
    [`x:\n  -a:\n    url: a`, "[x -a] a"],
    // 入れ子の項目の title は、外の項目の名前にしない
    [
      `${E}:\n  - sub:\n      title: 内\n    url: a\n    more:\n      - title: 二\n        url: a`,
      `[${E} #1] a\n      [${E} #1 more「二」] a`,
    ],
    // 複数行の文字列の中の行
    [
      `${E}:\n  - x: |\n      title: 偽\n      other:\n    url: a`,
      `[${E} #1] a`,
    ],
  ])
    assert.equal(url(fm), want, fm);
});

// --- 理由文 ---------------------------------------------------------------
//
// 理由文は ask の場で人間が読む唯一の情報。ここが壊れると、
// ガードは「鳴るが何も伝えない」状態になり、空押しを育てる。

test("理由文にファイルパスが入る", () => {
  assert.match(
    reasonOf(onPage("無い", "x")),
    /Cannot verify protected fields in .*basic-act-on-education\.md:/
  );
  assert.match(
    reasonOf(run(edit("order: 11", "order: 12"))),
    /src\/content\/laws\/basic-act-on-education\.md/
  );
});

test("片側が空のときは ∅ を出す", () => {
  const reason = reasonOf(run(edit('lastVerified: "2026-05-28"', "")));
  assert.match(reason, /before: 2026-05-28/);
  assert.match(reason, /after: {2}∅/);
});

test("複数値は 1 行に 1 つずつ並べる", () => {
  const reason = reasonOf(
    run(edit("title: a\ntitle: b", "title: c\ntitle: d"))
  );
  changes(reason, "title", ["a", "b"], ["c", "d"]);
});

// 素朴な先頭切り詰めは、この repo の実データで before/after を同一に見せる。
// mext の content URL には 57 文字目まで一致する 3 本組が実在する。
test("長い URL でも差分の箇所が理由文に残る", () => {
  const url = (mid, end) =>
    `https://www.cfa.go.jp/assets/${"x".repeat(60)}/${mid}/${"y".repeat(60)}_0${end}.pdf`;
  for (const [a, b] of [
    [url("fdf4848a", 1), url("fdf4848a", 2)],
    [url("fdf4848a", 1), url("0df4848a", 1)],
  ])
    changes(reasonOf(run(edit(`    url: ${a}`, `    url: ${b}`))), "url", a, b);
});

// --- 探索コスト -----------------------------------------------------------
//
// 比べる処理が 3 秒で終わらないと打ち切られ、変わった値の出ない確認になる。
// 空白の多い入力で二次的に膨らむ書き方に戻っていないかを見る。
//
// **サイズと閾値は実測で決めた**(本機 Node 24、保護キー 7 本):
//   32KB / 線形       1.2ms
//   32KB / 全キー二次  12,091ms
//   32KB / 1 キーだけ二次  1,703ms   ← 部分的な退行もこの閾値で捕まる
//
// 当初は 256KB / 1000ms だった。**検知力は 32KB と変わらない**(1 キーだけの
// 退行も全キーの退行も、どちらのサイズでも閾値を超える)一方、赤になるまでの
// 待ち時間だけが伸びる: 256KB では 1 キーで 109 秒・全キーで約 12 分かかる。
// 32KB なら全キーでも 12 秒で、変異試験を回す速さが実用の範囲に収まる。
// 逆に 16KB まで縮めると 1 キーだけの退行が 425ms で閾値を割り、検知力が落ちる。
// 姉妹 2 リポ(edu-evidence / edu-watch)も同じ 32KB / 500ms で揃えてある。
test("空白の多い入力でも探索が線形にとどまる", () => {
  const started = process.hrtime.bigint();
  captureProtectedFields(" ".repeat(32 * 1024));
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.ok(
    ms < 500,
    `32KB の空白に ${ms.toFixed(0)}ms かかった(二次挙動の疑い)`
  );

  // 値の途中に長い空白を挟む行。値の捕獲と行末の空白が重なると 2 乗になる。
  // キーごとに測る(1 キーだけ 2 乗に戻る部分的な退行も捕まえる)
  for (const key of PROTECTED_KEYS) {
    const t0 = process.hrtime.bigint();
    captureProtectedFields(`${key}: a${" ".repeat(32 * 1024)}b`);
    captureProtectedFields(`${key}${" ".repeat(32 * 1024)}`);
    captureProtectedFields(`${key}: a${"\n  b".repeat(8 * 1024)}`);
    captureProtectedFields(`${key}: "${"a\\".repeat(16 * 1024)}`);
    captureProtectedFields(`${key}: a${"\n".repeat(32 * 1024)}b`);
    captureProtectedFields(`${key}: a\n${" ".repeat(32 * 1024)}`);
    const inLine = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(
      inLine < 500,
      `${key} の値の中の 32KB の空白に ${inLine.toFixed(0)}ms かかった`
    );
  }

  // 線形にしても値の取り方は変えない: 前後の空白を落とす・空白だけなら最後の 1 文字・空なら値なし
  assert.deepEqual(
    [
      ...captureProtectedFields(
        "title: a  b \t\norder:  \t\neGovUrl:\nurl:'x'"
      ),
    ],
    [
      ["title", ["a  b"]],
      ["order", ["\t"]],
      ["url", ["x"]],
    ]
  );
});

// --- ガイドページ(コレクション外の直書きリンク) --------------------------
//
// src/pages/guides/*.astro に e-Gov リンクが 20 箇所(14 種の ID)直書きされている。
// コンテンツコレクションの外なので frontmatter の保護キーは効かない。
// .astro の `---` は中身が JS で、`title:` がデータとして何度も出てくるため、
// ページ側は URL の集合だけを見る。

const GUIDE = "src/pages/guides/legal-hierarchy.astro";

// ファイルに ID だけが(URL を伴わずに)書かれていると、その書き換えは URL 集合にも
// `eGovUrl:` の行にも現れない。ID そのものを別に見る。
test("ID だけの Edit でも発火する(法令エントリ)", () => {
  const reason = reasonOf(run(edit("418AC0000000120", "418AC0000000121")));
  assert.match(reason, /^  e-Gov law IDs:$/m);
  assert.match(reason, /418AC0000000120/);
  assert.match(reason, /418AC0000000121/);
});

test("ID だけの Edit でも発火する(ガイドページ)", () => {
  const reason = reasonOf(
    run(edit("323AC0000000120", "323AC0000000121", GUIDE))
  );
  assert.match(reason, /^  e-Gov law IDs:$/m);
});

test("ID の並べ替えでは発火しない(集合として比較する)", () => {
  assert.ok(
    !run(
      edit(
        "322AC0000000026 と 322AC0000000164",
        "322AC0000000164 と 322AC0000000026"
      )
    ).stdout
  );
});

test("ID パターンが通常の英数字列を拾わない", () => {
  const m = captureProtectedFields(
    "2026年 100VH #6b4423 ABC123 v1.2.3 20260423 SHA256HASH"
  );
  assert.equal(m.get("__egovIds__"), undefined);
});

test("ガイド: e-Gov の法令 ID を差し替えると発火する", () => {
  const reason = reasonOf(
    run(
      edit(
        'const eGovConstitution = "https://laws.e-gov.go.jp/law/321CONSTITUTION";',
        'const eGovConstitution = "https://laws.e-gov.go.jp/law/321CONSTITUTIO";',
        GUIDE
      )
    )
  );
  assert.match(reason, /^  urls \(whole file\):$/m);
});

// 実ファイルの `const details = [...]` は各キーが行頭にインデントで並ぶ。
// 1 行オブジェクトで書くと `^...title:` に当たらず、保護キーを .astro にも
// 当てる変異が生き残る。実際の整形に合わせて確かめる。
test("ガイド: JS データの title / url は保護キーとして拾わない", () => {
  const before = [
    "  {",
    '    id: "rank-constitution-heading",',
    '    title: "憲法",',
    "  },",
  ].join("\n");
  const after = before.replace('"憲法"', '"日本国憲法"');
  assert.ok(
    !run(edit(before, after, GUIDE)).stdout,
    ".astro の JS データで鳴ると、ガイドを整えるたびに ask が出る"
  );

  const m = captureProtectedFields('    title: "憲法",', undefined, {
    keys: false,
  });
  assert.equal(m.get("title"), undefined);
});

test("ガイド: 自サイト URL と schema.org の差し替えでは発火しない", () => {
  assert.ok(
    !run(
      edit(
        'const siteUrl = "https://law.edu-evidence.org";',
        'const siteUrl = "https://law.edu-evidence.org/";',
        GUIDE
      )
    ).stdout
  );
  assert.ok(
    !run(
      edit(
        '"@context": "https://schema.org",',
        '"@context": "https://schema.org/",',
        GUIDE
      )
    ).stdout
  );
});

test("ガイド: 自サイト以外の外部リンクは見る", () => {
  const reason = reasonOf(
    run(
      edit(
        'href="https://www.mext.go.jp/a.htm"',
        'href="https://www.mext.go.jp/b.htm"',
        GUIDE
      )
    )
  );
  assert.match(reason, /^  urls \(whole file\):$/m);
});

test("PAGE_PATH_RE: src/pages 配下の .astro だけにマッチする", () => {
  assert.match("src/pages/guides/legal-hierarchy.astro", PAGE_PATH_RE);
  assert.match("/Users/H/edu-law/src/pages/index.astro", PAGE_PATH_RE);
  assert.doesNotMatch("src/components/Logo.astro", PAGE_PATH_RE);
  assert.doesNotMatch("src/pages/rss.xml.ts", PAGE_PATH_RE);
  assert.doesNotMatch("xsrc/pages/x.astro", PAGE_PATH_RE);
});

test("targetKind: 法令エントリとページを区別し、それ以外は対象外", () => {
  assert.equal(targetKind("src/content/laws/x.md"), "law");
  assert.equal(targetKind("src/pages/guides/x.astro"), "page");
  assert.equal(targetKind("src/pages/index.astro"), "page");
  assert.equal(targetKind("src/components/Logo.astro"), null);
  assert.equal(targetKind("src/pages/x.ts"), null);
  assert.equal(targetKind("docs/decisions/0001.md"), null);
});

// --- MultiEdit / 入力の頑健性 --------------------------------------------

test("MultiEdit: 1 件でも保護キーが変われば発火する", () => {
  const out = run(
    multiEdit([
      { old_string: "本文の typo", new_string: "本文の typo 修正" },
      { old_string: "order: 11", new_string: "order: 3" },
    ])
  );
  assert.match(reasonOf(out), /^  order:$/m);
});

// 保護変更を末尾にだけ置くと「最後の 1 件しか見ない」実装を見逃す。両端を置く。
test("MultiEdit: 保護変更が 1 件目にあっても発火する", () => {
  const out = run(
    multiEdit([
      { old_string: "order: 11", new_string: "order: 3" },
      { old_string: "本文の typo", new_string: "本文の typo 修正" },
    ])
  );
  assert.match(reasonOf(out), /^  order:$/m);
});

test("MultiEdit: すべて本文なら発火しない", () => {
  const out = run(multiEdit([{ old_string: "本文 a", new_string: "本文 b" }]));
  assert.ok(!out.stdout);
});

test("Edit / Write / MultiEdit 以外のツールは無視する", () => {
  assert.ok(!run(JSON.stringify({ tool_name: "Bash", tool_input: {} })).stdout);
  assert.ok(
    !run(
      JSON.stringify({
        tool_name: "NotebookEdit",
        tool_input: { file_path: LAW_PATH, new_source: "order: 1" },
      })
    ).stdout
  );
});

test("壊れた入力でも落ちない", () => {
  assert.equal(run("not json").exitCode, 0);
  assert.equal(run("").exitCode, 0);
  assert.equal(run({}).exitCode, 0);
});

// --- 補助関数 -------------------------------------------------------------

test("extractFrontmatter: フェンスがあれば中身、無ければ null", () => {
  assert.equal(extractFrontmatter("---\norder: 1\n---\n本文"), "order: 1");
  assert.equal(extractFrontmatter("order: 1"), null);
  assert.equal(extractFrontmatter(""), null);
});

test("captureProtectedFields: ネストした title/url をリストとして拾う", () => {
  const fm = [
    "title: 学校教育法",
    "officialExplanations:",
    "  - publisher: mext",
    "    title: 生徒指導提要(改訂版)",
    "    url: https://www.mext.go.jp/content/a.pdf",
  ].join("\n");
  const m = captureProtectedFields(fm);
  assert.deepEqual(m.get("title"), ["学校教育法", "生徒指導提要(改訂版)"]);
  assert.deepEqual(m.get("url"), ["https://www.mext.go.jp/content/a.pdf"]);
});

test("diffMaps: 片側にしか無いキーも差分になる", () => {
  const before = new Map([["order", ["1"]]]);
  const after = new Map();
  assert.deepEqual(diffMaps(before, after), [
    { key: "order", before: ["1"], after: [] },
  ]);
});

// --- CLI 配線 -------------------------------------------------------------
//
// フックは本番では子プロセスとして起動され、stdout と exit code だけが
// Claude Code に届く。run() の戻り値しか見ないテストは、
// `process.stdout.write(out.stdout)` を消しても `process.exit` を潰しても緑になる
// (2026-08-09 に姉妹リポで実測)。ここだけは実際に spawn する。

const HOOK = path.join(__dirname, "..", "pre-edit-frontmatter-immutable.cjs");
// 打ち切りの時間だけを延ばした写し。時間を見ないテストが、遅い機体で時間切れに化けて赤に
// なるのを防ぐ
const patient = (src) => {
  const out = src
    .replace("CHECK_TIMEOUT_MS = 3000", "CHECK_TIMEOUT_MS = 60_000")
    .replace("CHECK_DEADLINE_MS = 4300", "CHECK_DEADLINE_MS = 60_000");
  assert.equal(out.match(/_MS = 60_000/g)?.length, 2);
  return out;
};
const hookCopy = (name, change) => {
  const src = fs.readFileSync(HOOK, "utf8");
  const out = change(src);
  assert.notEqual(out, src);
  return place(`${name}.cjs`, out);
};
const runHook = (hook, payload, ...args) =>
  spawnSync(process.execPath, [hook, ...args], {
    input: payload,
    encoding: "utf8",
  });
const runCli = (payload) => runHook(hookCopy("patient", patient), payload);

test("CLI: 写しでない本物のファイルも、変更に確認を出し、無関係な入力には黙る", () => {
  const res = runHook(HOOK, edit("order: 11", "order: 12"));
  assert.equal(res.status, 0);
  assert.equal(
    JSON.parse(res.stdout).hookSpecificOutput.permissionDecision,
    "ask"
  );
  assert.equal(runHook(HOOK, "{not json").stdout, "");
});

test("CLI: 保護フィールドの変更で permissionDecision を stdout に出す", () => {
  const res = runCli(
    edit('lastVerified: "2026-05-28"', 'lastVerified: "2026-08-09"')
  );
  assert.equal(res.status, 0);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(parsed.hookSpecificOutput.permissionDecision, "ask");
  assert.match(
    parsed.hookSpecificOutput.permissionDecisionReason,
    /^  lastVerified:$/m
  );
});

test("CLI: 理由は stderr にも出る", () => {
  const res = runCli(edit("order: 11", "order: 12"));
  assert.match(res.stderr, /frontmatter-immutable/);
});

test("CLI: 変更が無ければ何も出さずに 0 で終わる", () => {
  const res = runCli(edit("本文をすこし直した", "本文をもうすこし直した"));
  assert.equal(res.status, 0);
  assert.equal(res.stdout.trim(), "");
});

test("CLI: 壊れた入力でも 0 で終わる", () => {
  assert.equal(runCli("{not json").status, 0);
  assert.equal(runCli("").status, 0);
});

test("CLI: 前後に空白のある JSON でも読む", () => {
  const res = runCli("\n  " + edit("order: 11", "order: 12") + "\n");
  assert.match(
    JSON.parse(res.stdout).hookSpecificOutput.permissionDecisionReason,
    /^  order:$/m
  );
});

// --- 比べ終わらないとき ------------------------------------------------------
//
// hook ごと止められるか落ちると、確認が出ないまま編集が通る。ここで見るのは 3 つ: 比べ終わらない
// 入力でも 5 秒以内に終わる・比べる処理がどう落ちても確認が出る・値が壊れずに届く。機体がとても
// 詰まったときは約束できない(hook の `CHECK_TIMEOUT_MS` の上のコメント)

test("CLI: 比べ終わらない入力でも、時間切れやメモリ不足で確認が消えない", async () => {
  const e = (old_string, new_string, extra) => ({
    old_string,
    new_string,
    ...extra,
  });
  const consts = (host) =>
    Array.from(
      { length: 60_000 },
      (_, i) => `const k${i} = "https://${host}/${i}";`
    ).join("\n");
  // 時間切れを見る入力は、打ち切りの 3 秒より十分に長く掛かる大きさにする(速い機体で比べ
  // 終わると、ガードが正しくても赤になる)
  const TIMED = /\(ETIMEDOUT\)/;
  const ANY = /\(\w+\)/;
  const cases = [
    [
      "frontmatter の切り出しが終わらない",
      LAW_PATH,
      `---${"\n".repeat(200_000)}order: 1\n`,
      "Edit",
      e("order: 1", "order: 2"),
      TIMED,
    ],
    [
      "ページの定数の数え上げが終わらない",
      GUIDE,
      consts("a.go.jp"),
      "Write",
      { content: consts("b.go.jp") },
      TIMED,
    ],
    [
      "倍々に増える",
      LAW_PATH,
      "---\ntitle: q\n---\n",
      "MultiEdit",
      { edits: Array(40).fill(e("q", "qq", { replace_all: true })) },
      ANY,
    ],
    [
      "画面が大きくなりすぎる",
      LAW_PATH,
      `---\n${"k".repeat(20_000)}:\n${"  url: a\n".repeat(1000)}---\n`,
      "Edit",
      e("url: a", "url: b", { replace_all: true }),
      /\(ENOBUFS\)/,
    ],
    [
      "比べる処理が例外で落ちる",
      LAW_PATH,
      `---\ntitle: ${"q".repeat(30_000)}\n---\n`,
      "Edit",
      e("q", "q".repeat(20_000), { replace_all: true }),
      /\(exit 1\)/,
    ],
  ];
  const cli = (hook, input) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [hook], {
        stdio: ["pipe", "pipe", "ignore"],
      });
      const started = Date.now();
      let stdout = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (c) => (stdout += c));
      child.on("close", (status) =>
        resolve({ status, stdout, ms: Date.now() - started })
      );
      child.stdin.end(JSON.stringify(input));
    });
  const longer = hookCopy("patient", patient);
  await Promise.all(
    cases.map(async ([name, file, text, tool_name, tool_input, why], i) => {
      const file_path = place(`slow${i}/${file}`, text);
      // 時間切れでない落ち方は、時間切れに隠れないように、打ち切りを延ばした写しで見る
      const inTime = why === TIMED || why === ANY;
      const res = await cli(inTime ? HOOK : longer, {
        tool_name,
        tool_input: { file_path, ...tool_input },
      });
      assert.equal(res.status, 0, name);
      assert.match(reasonOf(res), /the check did not finish \(/, name);
      assert.match(reasonOf(res), why, name);
      assert.match(reasonOf(res), /Check the diff of this edit yourself/, name);
      // settings.json の `timeout: 5`(秒)を超えると、確認を出す前に hook ごと止められる
      if (inTime) assert.ok(res.ms < 5000, `${name}: ${res.ms}ms`);
    })
  );
  assert.ok(CHECK_TIMEOUT_MS <= 3000);
  assert.ok(CHECK_DEADLINE_MS <= 4300);
});

// メモリ不足は signal で終わる。本物のメモリ不足で落とすと、走らせるたびに macOS がクラッシュの
// 記録を作るので、写しの子を signal で終わらせる
test("CLI: 比べる処理が signal で落ちても、確認が消えない", () => {
  const dying = hookCopy("dying", (src) =>
    patient(src).replace(
      "function evaluatePayload(",
      'process.argv[2] === "--check" && process.kill(process.pid, "SIGTERM");\n$&'
    )
  );
  const res = runHook(dying, edit("order: 11", "order: 12"));
  assert.equal(res.status, 0);
  assert.match(reasonOf(res), /did not finish \(SIGTERM\)/);
});

const SLOW = `---${"\n".repeat(200_000)}order: 1\n`;

test("CLI: 打ち切りは、hook の起動が遅れた分だけ早める", () => {
  // 起動から 1 秒で打ち切る写しを、1.5 秒遅らせる。残り時間が無いので、すぐ終わる比べ方でも必ず
  // 打ち切られる。遅れを数えなければ、比べ終わって値が出る。経過した時間は見ない
  const late = hookCopy("late", (src) =>
    src
      .replace("CHECK_DEADLINE_MS = 4300", "CHECK_DEADLINE_MS = 1000")
      .replace(
        "if (require.main === module) {",
        "$& if (process.argv[2] !== '--check') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);"
      )
  );
  const res = runHook(late, edit("order: 11", "order: 12"));
  assert.match(reasonOf(res), /did not finish \(ETIMEDOUT\)/);
});

test("CLI: 比べる処理に渡す時間は、起動から 4.3 秒までの残りで、3 秒を超えない", () => {
  // 時計を止め、子を起こす代わりに、渡された打ち切りの時間を出す写し
  for (const [ms, want] of [
    [0, "3000"],
    [2300, "2000"],
    [4400, "1"],
  ]) {
    const hook = hookCopy(`left${ms}`, (src) =>
      src.replace(
        '"use strict";',
        `$&
performance.now = () => ${ms};
require("node:child_process").spawnSync = (_cmd, _args, { timeout }) => ({ status: 0, stdout: String(timeout), stderr: "" });`
      )
    );
    assert.equal(runHook(hook, edit("order: 11", "order: 12")).stdout, want);
  }
});

test("CLI: 比べる処理は、打ち切る親がいなくても自分で止まる", () => {
  const quick = hookCopy("quick", (src) =>
    src.replace("CHECK_TIMEOUT_MS = 3000", "CHECK_TIMEOUT_MS = 100")
  );
  const p = place(LAW_PATH, SLOW);
  const res = spawnSync(process.execPath, [quick, "--check", "1"], {
    input: editOf(p, "order: 1", "order: 2"),
    timeout: 30_000,
  });
  assert.equal(res.error, undefined);
  assert.equal(res.signal, "SIGKILL");
});

test("CLI: 子が自分で止まる時間は、入力を待つ hook には掛からない", async () => {
  const quick = hookCopy("quick", (src) =>
    src.replace("CHECK_TIMEOUT_MS = 3000", "CHECK_TIMEOUT_MS = 100")
  );
  const hook = spawn(process.execPath, [quick], {
    stdio: ["pipe", "ignore", "ignore"],
  });
  const exited = new Promise((resolve) =>
    hook.on("exit", (status, signal) => resolve({ status, signal }))
  );
  // 子は 0.6 秒で自分を止める。hook はその後に届いた入力も読む
  await new Promise((resolve) => setTimeout(resolve, 1500));
  hook.stdin.on("error", () => {});
  hook.stdin.end("{}");
  assert.deepEqual(await exited, { status: 0, signal: null });
});

test("CLI: 本文が大きくても、小さな Edit は変わった値を出し、日本語の長い値も壊れない", () => {
  const big = place(LAW_PATH, `---\norder: 1\n---\n${"本文\n".repeat(20_000)}`);
  changes(reasonOf(runCli(editOf(big, "1", "2"))), "order", "1", "2");
  const [a, b] = ["教育・", "学校・"].map((s) => s.repeat(20_000));
  const long = place(LAW_PATH, `---\ntitle: ${a}\n---\n`);
  changes(reasonOf(runCli(editOf(long, a, b))), "title", a, b);
});

// --- 判定 JSON が切れないこと ----------------------------------------------
//
// **`process.exit()` は非同期の stdout を flush しない。** stdout がパイプのとき
// `process.stdout.write()` は非同期なので、直後に exit すると書き残しが捨てられ、
// **ちょうど 65536B(パイプバッファ)で切れる**。実測: 65409B は無事 / 次の刻みで 65536B。
//
// 切れた JSON は誰もエラーにしない。ディスパッチャの isDecision() が false を返し、
// 「判定ではない付随出力」として stdout ごと捨てて exit 0 = **ask が無音で消える**。
// このガードが防ごうとしている失敗そのものなので、境界の外側を実測で固定する。
//
// 本文の理由文は 1 本の URL につき before / after の 2 回、さらに JSON にくるまれて
// もう 1 組出るので、payload に対しておよそ 2 倍に増幅する。ここは増幅率に依存せず
// **出力が 64KB を確実に超える大きさ**を採る。

const bigUrlList = (tag, count) =>
  Array.from(
    { length: count },
    (_, i) =>
      `https://www.mext.go.jp/content/2026${tag}-mxt_syoto01-000028${String(i).padStart(4, "0")}_01.pdf`
  ).join("\n");

test("CLI: 判定が 64KB を超えても stdout が切れない", () => {
  const res = runCli(edit(bigUrlList("0423", 800), bigUrlList("0424", 800)));

  assert.equal(res.status, 0);

  // **JSON.parse を先に置く。** サイズ検査を先にすると、切断された stdout は
  // ちょうど 65536B なので「フィクスチャが小さい」と読めるメッセージで落ち、
  // **本数を増やす方向に誤誘導する**(この検査を書いた時に実際に踏んだ)。
  // 末尾の固定文も見て、切れた JSON がたまたま構文的に閉じている場合を潰す。
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.hookSpecificOutput.permissionDecision, "ask");
  assert.match(
    parsed.hookSpecificOutput.permissionDecisionReason,
    /原典で引き直してから適用すること。$/
  );

  // ここに来た時点で JSON は無傷。残る失敗は「フィクスチャが境界に届いていない」だけ。
  assert.ok(
    Buffer.byteLength(res.stdout) > 65536,
    `フィクスチャがパイプバッファ(65536B)に届いていない(${Buffer.byteLength(res.stdout)}B)。URL の本数を増やすこと`
  );
});

// stderr も同じ epilogue を通る。judgment そのものではないが、
// 理由文が途中で切れると **何を確認すればよいか分からない ask** になるので固定する。
test("CLI: 64KB を超える判定は stderr 側も切れない", () => {
  const res = runCli(edit(bigUrlList("0423", 800), bigUrlList("0424", 800)));
  assert.match(res.stderr, /原典で引き直してから適用すること。\n$/);
  assert.ok(
    Buffer.byteLength(res.stderr) > 65536,
    `フィクスチャがパイプバッファ(65536B)に届いていない(${Buffer.byteLength(res.stderr)}B)。URL の本数を増やすこと`
  );
});

// --- settings.json への登録 ------------------------------------------------
//
// ここまでのテストはフックの**中身**しか見ていない。settings.json から
// PreToolUse ブロックを丸ごと消してもすべて緑のまま通る。実際にこのファミリーでは
// 2026-08-09 に「matcher の書き間違いで 3 本のガードが数週間死んでいた」事故が
// あったので、刺さっていること自体を固定する。

const SETTINGS = path.join(__dirname, "..", "..", "settings.json");

test("settings.json: PreToolUse に Edit|Write|MultiEdit で登録されている", () => {
  const settings = JSON.parse(
    require("node:fs").readFileSync(SETTINGS, "utf8")
  );
  const blocks = settings.hooks?.PreToolUse ?? [];
  const entry = blocks
    .filter((b) => b.matcher === "Edit|Write|MultiEdit")
    .flatMap((b) => b.hooks ?? [])
    .find((h) => h.command?.includes("pre-edit-frontmatter-immutable.cjs"));
  assert.ok(
    entry,
    'PreToolUse に matcher "Edit|Write|MultiEdit" のこのフックが見つからない'
  );
  assert.equal(entry.type, "command");
  assert.match(
    entry.command,
    /^node "\$CLAUDE_PROJECT_DIR"\/\.claude\/hooks\//
  );
});

test("settings.json: branch-guard はここでは登録しない(global の dispatcher が持つ)", () => {
  // 以前はここで「branch-guard.sh の登録が失われていない」ことを固定していた。
  // 2 か所から配線されていたため、リポ内セッションでは **リポ側の登録が実行され**、
  // global 側(~/.claude/hooks/dispatch-repo-guards.cjs)に入れた分岐が効かなかった。
  // 配線を dispatcher 一本にしたので、ここに戻すと同じ状態に逆戻りする。
  const settings = JSON.parse(
    require("node:fs").readFileSync(SETTINGS, "utf8")
  );
  const found = (settings.hooks?.PreToolUse ?? [])
    .flatMap((b) => b.hooks ?? [])
    .some((h) => h.command?.includes("branch-guard.sh"));
  assert.equal(
    found,
    false,
    "branch-guard.sh をリポ側で登録し直すと dispatcher 側の判定が効かなくなる"
  );
});

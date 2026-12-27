// テストの合否を決める判定器 `scripts/assert-test-files.mjs` / `scripts/assert-test-results.mjs` を確かめる。
// 判定器が何も調べない形に変わると、判定器を通す口は、テストが落ちても全部緑になる。
//
// **この口(`npm run test:gate`)は、判定器も `node --test` の親も通さず、`node` でこのファイルを直接走らせる。**
// 判定器を通すと、判定器が壊れたときに、ここの失敗も同じ判定器が握り潰す。`node --test` の親は、
// `{ todo: true }` の付いたテストが失敗すると、その失敗も、同じファイルが返した 0 以外の終了コード
// (下の件数の照合が立てるもの)も落として exit 0 で終わる(Node 26.15.1 で実測)。
//
// 判定器を通さないので、「中身が空」「skip」で緑になる形は自分で止める。最後まで走ったテストを下で数え、
// ファイルごと空にされた形は、別の口のテスト(`GATE_TESTS` を持つもう 1 つのファイル)が件数で止める。
//
// **fixture は問題が 1 つだけ出る形にし、stderr の行を完全一致で見る。** 問題が 2 つ出る形だと、
// 片方の判定を消しても、もう片方で赤のままになる。
//
// **失敗・時間切れ・skip・todo・下限割れは、1 件と 2 件の両方で見る。** 1 件だけだと、判定を「1 件のとき
// だけ」に狭めた形が緑のままになる。

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../..");
const RESULTS = path.join(REPO, "scripts/assert-test-results.mjs");
const FILES = path.join(REPO, "scripts/assert-test-files.mjs");

// テストを足す・消すときは、別の口のテストにある同じ名前の定数も直す。
// 各テストは、本体の最後で `ran++` する。
const GATE_TESTS = 18;
let ran = 0;
const tmpDirs = [];
process.on("exit", () => {
  for (const dir of tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
  if (ran !== GATE_TESTS) {
    console.error(`[gate] ${ran} of ${GATE_TESTS} tests ran to the end`);
    process.exitCode = 1;
  }
});

// `node --test` の下で走らせると、この 2 つが判定器の中の `node --test` まで届き、テストが 1 件も走らない
const cleanEnv = { ...process.env };
delete cleanEnv.NODE_TEST_CONTEXT;
delete cleanEnv.NODE_TEST_WORKER_ID;

/** 一時ディレクトリを cwd にして判定器を走らせる */
function run(script, args, cwd, env = {}) {
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd,
    env: { ...cleanEnv, ...env },
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/** { 相対パス: 本文 } を一時ディレクトリに書く */
function fixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "assert-test-"));
  tmpDirs.push(dir);
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  }
  return dir;
}

const IMPORT = 'import test from "node:test";\n';
const PASS = `${IMPORT}test("ok", () => {});\n`;
const FAIL = 'test("ng", () => { throw new Error("x"); });\n';
const SLOW = "() => new Promise((r) => setTimeout(r, 500))";

/** 判定器の stderr のうち、判定の理由の行 */
const reason = (r) =>
  r.stderr
    .split("\n")
    .filter((line) => line.startsWith("[assert-test-"))
    .at(0);

function assertRed(r, expected) {
  assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`);
  assert.equal(reason(r), `[assert-test-results] ${expected}`);
}

function assertGreen(r, pass, floor) {
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout.trimEnd().split("\n").at(-1),
    `[assert-test-results] pass ${pass} 件(下限 ${floor})、skip / todo なし`
  );
}

const SUMMARY = ["# pass 1", "# fail 0", "# cancelled 0"];

/** 本物の `node --test` では作れない出力と終了コードを、spawnSync を差し替えて判定器に渡す */
function runWithFakeRunner(lines, status) {
  const dir = fixture({
    "stub.mjs": `import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
childProcess.spawnSync = () => (${JSON.stringify({ status, stdout: `${lines.join("\n")}\n` })});
syncBuiltinESMExports();
`,
  });
  return run(RESULTS, ["1", "*.test.mjs"], dir, {
    NODE_OPTIONS: `--import=${pathToFileURL(path.join(dir, "stub.mjs")).href}`,
  });
}

test("results: 通った件数が下限ちょうどなら exit 0 で、TAP も中継する", () => {
  const dir = fixture({
    "a.test.mjs": PASS,
    "b.test.mjs": PASS,
    "c.test.mjs": PASS,
  });
  const r = run(RESULTS, ["3", "*.test.mjs"], dir);
  assertGreen(r, 3, 3);
  assert.match(r.stdout, /^# pass 3$/m);
  ran++;
});

test("results: 通った件数が下限を 1 か 2 割ると exit 1", () => {
  const dir = fixture({ "a.test.mjs": PASS, "b.test.mjs": PASS });
  assertRed(
    run(RESULTS, ["3", "*.test.mjs"], dir),
    "pass 2 件が下限 3 を下回る"
  );
  assertRed(
    run(RESULTS, ["4", "*.test.mjs"], dir),
    "pass 2 件が下限 4 を下回る"
  );
  ran++;
});

test("results: 失敗が 1 件か 2 件あると、下限を満たしていても exit 1", () => {
  for (const n of [1, 2]) {
    const dir = fixture({
      "a.test.mjs": PASS,
      "b.test.mjs": IMPORT + FAIL.repeat(n),
    });
    assertRed(run(RESULTS, ["1", "*.test.mjs"], dir), `${n} 件が失敗`);
  }
  ran++;
});

test("results: 時間切れのテストがあると、下限を満たしていても exit 1", () => {
  const dir = fixture({
    "a.test.mjs": PASS,
    "b.test.mjs": `${IMPORT}test("slow", { timeout: 20 }, ${SLOW});\n`,
  });
  assertRed(
    run(RESULTS, ["1", "*.test.mjs"], dir),
    "1 件が時間切れなどで打ち切られた"
  );
  ran++;
});

test("results: before の時間切れで打ち切られたテストも exit 1", () => {
  const dir = fixture({
    "a.test.mjs": PASS,
    "b.test.mjs": `import { before, describe, it } from "node:test";
describe("s", () => {
  before(${SLOW}, { timeout: 20 });
  it("a", () => {});
  it("b", () => {});
});
`,
  });
  assertRed(
    run(RESULTS, ["1", "*.test.mjs"], dir),
    "2 件が時間切れなどで打ち切られた"
  );
  ran++;
});

test("results: 集計に出ない失敗(describe の after)は、終了コードで exit 1", () => {
  const dir = fixture({
    "a.test.mjs": `import { after, describe, it } from "node:test";
describe("s", () => {
  after(() => { throw new Error("after"); });
  it("a", () => {});
});
`,
  });
  const r = run(RESULTS, ["1", "*.test.mjs"], dir);
  assert.match(r.stdout, /^# fail 0\n# cancelled 0$/m);
  assertRed(r, "集計に出ない失敗で node --test が終了コード 1 で終わった");
  // シグナルで止められたときの終了コードは null になる
  assertRed(
    runWithFakeRunner(SUMMARY, null),
    "集計に出ない失敗で node --test が終了コード null で終わった"
  );
  ran++;
});

test("results: skip が 1 件か 2 件あると、下限を満たしていても exit 1", () => {
  const skipped = 'test("sk", { skip: true }, () => {});\n';
  for (const n of [1, 2]) {
    const dir = fixture({
      "a.test.mjs": PASS,
      "b.test.mjs": IMPORT + skipped.repeat(n),
    });
    assertRed(
      run(RESULTS, ["1", "*.test.mjs"], dir),
      `${n} 件が skip されている`
    );
  }
  ran++;
});

test("results: todo が 1 件か 2 件あると、下限を満たしていても exit 1", () => {
  const todo = 'test("td", { todo: true }, () => { throw new Error("x"); });\n';
  for (const n of [1, 2]) {
    const dir = fixture({
      "a.test.mjs": PASS,
      "b.test.mjs": IMPORT + todo.repeat(n),
    });
    assertRed(
      run(RESULTS, ["1", "*.test.mjs"], dir),
      `${n} 件が todo になっている`
    );
  }
  ran++;
});

test("results: glob が 0 件なら、下限割れで exit 1", () => {
  assertRed(
    run(RESULTS, ["1", "*.test.mjs"], fixture({})),
    "pass 0 件が下限 1 を下回る"
  );
  ran++;
});

test("results: 中身が空のファイルは 1 件と数え、下限割れで exit 1", () => {
  const dir = fixture({ "a.test.mjs": "" });
  assertRed(
    run(RESULTS, ["2", "*.test.mjs"], dir),
    "pass 1 件が下限 2 を下回る"
  );
  ran++;
});

test("results: テストが集計行と同じ形の行を出しても、本物の集計で判定する", () => {
  const printing = (line, rest = "") =>
    run(
      RESULTS,
      ["1", "*.test.mjs"],
      fixture({
        "a.test.mjs": `${IMPORT}test("print", () => { console.log("${line}"); });\n${rest}`,
      })
    );
  assertRed(printing("fail 0", FAIL), "1 件が失敗");
  assertRed(
    printing("cancelled 0", `test("slow", { timeout: 20 }, ${SLOW});\n`),
    "1 件が時間切れなどで打ち切られた"
  );
  assertGreen(printing("fail 1"), 1, 1);
  ran++;
});

test("results: node --test が集計を出さずに exit 0 で終わったら exit 1", () => {
  // 入れ子の実行とみなされた `node --test` は、テストを走らせず、集計行も出さずに exit 0 で終わる
  const dir = fixture({ "a.test.mjs": PASS });
  assertRed(
    run(RESULTS, ["1", "*.test.mjs"], dir, { NODE_TEST_CONTEXT: "child-v8" }),
    "TAP の集計行を読めませんでした。"
  );
  ran++;
});

test("results: pass / fail / cancelled の行が 1 つでも欠けたら exit 1", () => {
  assertGreen(runWithFakeRunner(SUMMARY, 0), 1, 1);
  for (const missing of SUMMARY) {
    assertRed(
      runWithFakeRunner(
        SUMMARY.filter((line) => line !== missing),
        0
      ),
      "TAP の集計行を読めませんでした。"
    );
  }
  ran++;
});

test("results: テストランナーの起動・中継に失敗したら exit 1", () => {
  // spawnSync の既定の上限(1 MiB)を超える出力は、ランナーの起動の失敗と同じ `error` で返る
  const dir = fixture({
    "a.test.mjs": `${PASS}console.log("x".repeat(2 * 1024 * 1024));\n`,
  });
  assertRed(
    run(RESULTS, ["1", "*.test.mjs"], dir),
    `テストランナーを起動できませんでした: spawnSync ${process.execPath} ENOBUFS`
  );
  ran++;
});

test("results: 引数が不正なら exit 2", () => {
  const dir = fixture({ "a.test.mjs": PASS });
  for (const args of [
    [],
    ["1"],
    ["0", "*.test.mjs"],
    ["1.5", "*.test.mjs"],
    ["x", "*.test.mjs"],
  ]) {
    const r = run(RESULTS, args, dir);
    assert.equal(r.status, 2, `args=${JSON.stringify(args)}`);
    assert.match(r.stderr, /^usage: assert-test-results\.mjs/m);
  }
  ran++;
});

test("実際の口と同じ引数でも、2 つの判定器が赤と緑を分ける", () => {
  // 小さい下限だけで試すと、「下限が 20 より大きければ何も調べない」形が見えない。package.json の下限と
  // glob をそのまま渡す。
  const { scripts } = JSON.parse(
    fs.readFileSync(path.join(REPO, "package.json"), "utf8")
  );
  const doors = Object.values(scripts).flatMap((script) =>
    [
      ...script.matchAll(/assert-test-results\.mjs (\d+) (["'])([^"']+)\2/g),
    ].map((m) => ({ floor: Number(m[1]), pattern: m[3] }))
  );
  assert.ok(doors.length > 0, "判定器を通す口が package.json に無い");
  for (const { floor, pattern } of doors) {
    const file = pattern.replace("*", "a");
    const head = file.endsWith(".cjs")
      ? 'const test = require("node:test");\n'
      : IMPORT;
    const withTests = (n, rest = "") =>
      fixture({
        [file]: `${head}for (let i = 0; i < ${n}; i++) test("t" + i, () => {});\n${rest}`,
      });
    const args = [String(floor), pattern];
    const enough = withTests(floor);
    assertGreen(run(RESULTS, args, enough), floor, floor);
    assertRed(
      run(RESULTS, args, withTests(floor - 1)),
      `pass ${floor - 1} 件が下限 ${floor} を下回る`
    );
    assertRed(run(RESULTS, args, withTests(floor, FAIL)), "1 件が失敗");
    assert.equal(run(FILES, [pattern], enough).status, 0, pattern);
    assert.equal(run(FILES, [pattern], fixture({})).status, 1, pattern);
  }
  ran++;
});

test("files: 1 件以上当たれば exit 0、0 件なら exit 1", () => {
  const found = run(FILES, ["*.test.mjs"], fixture({ "a.test.mjs": PASS }));
  assert.equal(found.status, 0, found.stderr);
  assert.equal(
    found.stdout,
    "[assert-test-files] 1 file(s) matched: *.test.mjs\n"
  );
  const none = run(FILES, ["*.test.mjs"], fixture({ "a.mjs": PASS }));
  assert.equal(none.status, 1);
  assert.equal(
    reason(none),
    "[assert-test-files] no test files matched: *.test.mjs"
  );
  ran++;
});

test("files: 引数が無ければ exit 2", () => {
  const r = run(FILES, [], fixture({}));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^usage: assert-test-files\.mjs/m);
  ran++;
});

# テストの口と下限 — 足し方と、残る限界

`test:workflows` / `test:hooks` / `test:content` は、`scripts/assert-test-files.mjs`(ファイルの存在)と `scripts/assert-test-results.mjs`(pass の下限と、失敗・時間切れ・skip / todo が 0 件)を通す。`node --test` は、glob が 0 件・中身が空・全件 skip のどれでも exit 0 で終わるため。この 2 本の判定器は `test:gate` が確かめる。判定器が壊れても赤になるように、判定器も `node --test` も通さず `node` で直接走らせる。

仕組みと理由は、判定器の 2 本、`scripts/__tests__/content/check-source-titles.test.mjs` の末尾、`scripts/__tests__/vrt-targets.test.mjs` の末尾のコメントにある。この文書には、下限の決め方と、CI では止まらない形を置く。

## 下限の決め方

どの口も実測ちょうどにする。余裕を取ると、離した分だけ静かに減らせる。

| 口 | 対になる定数 | npm script の完全一致 |
|---|---|---|
| `test:workflows` | `check-source-titles.test.mjs` の `WORKFLOW_TESTS` | `test:content` の側が見る |
| `test:content` | `vrt-targets.test.mjs` の `CONTENT_TESTS` | `test:workflows` の側が見る |
| `test:hooks` | 無し | 見ていない |
| `test:gate`(下限でなく、最後まで走った件数の一致) | gate のファイルと `vrt-targets.test.mjs` の `GATE_TESTS` | `test:workflows` の側が見る |

- 定数を相手側の口に置くのは、自分自身を縛ると、ファイルごと消えたときに縛りも消えるため
- 下限を、守る対象から導出しない。`test(` を数えて突き合わせるだけだと、中身を消せば数も一緒に下がる
- 口は glob で分けている。`scripts/__tests__/content/` を `test:workflows` に混ぜると、片方が減っても他方の増加で埋め合わされる
- テストのファイルを足す・消すときは、下限と定数のほかに、相手側の口にあるファイル一覧と、テストを数える対象の両方を直す。ファイル一覧だけを直すと、下限を上げ忘れても赤にならない
  - `test:workflows`: `check-source-titles.test.mjs` の、ファイル一覧の期待値と、`measured` の配列
  - `test:content`: `vrt-targets.test.mjs` の、ファイル一覧の期待値と、`own`(いまは 1 ファイルだけを数える)
  - `test:hooks`: どちらも無い

## 配線の検査がどこにあるか

| `build.yml` のステップ | 見ている口 |
|---|---|
| `test:workflows` | `test:content` |
| `test:content` | `test:workflows` |
| `test:gate` | `test:workflows` |
| `check:sources` | `test:content` |
| `Lint (oxlint)` / `Format check (oxfmt)` | `test:workflows` |
| `test:hooks` / `check:tokens` / `Type check` / `Build` | **どの口も見ていない** |

## 残る限界

CI は緑のままなので、レビューで diff を見て見つける。

### 下限と配線

- `test:hooks` / `check:tokens` / `Type check` のステップを消しても、赤にならない。`Build` は、ステップだけを消すと link-check のテストが赤になるが、直後のコメントの語に当たる偶然で、コメントごと消すと赤にならない
- `test:hooks` / `check:tokens` / `check` / `build` / `test:e2e` の npm script は固定していない。` || true` を足しても赤にならない。`e2e.yml` の `npx playwright test` に足しても同じ
- `continue-on-error` を足されたことを、`test:hooks` / `check:tokens` / `Type check` / `Build` では誰も見ていない。`test:content` では `test:content` 自身しか見ていないので、足すと job は緑のまま、この口だけが効かなくなる
- `build.yml` の `run:` のステップは、`test:gate` のほかはどれも `shell:` を差し替えて何も走らない形にできる。job に `continue-on-error`・`if: false`・`defaults.run.shell` を足す形も、見ている口が無い
- `test:gate` が赤にするのは、判定器の判定を消す・1 件ずらす・1 件のときだけに狭める形まで。gate が試していない値でだけ変わる形(失敗がちょうど 3 件のときだけ見逃す、など)は赤にならない
- `test:gate` を消す・無力にすると `test:workflows` が赤になる。判定器と gate を同時に弱める形と、gate のアサーションだけを消す形は赤にならない
- `test:hooks` にテストを足して下限を上げ忘れると、その分だけ後から静かに減らせる
- 相互固定で塞げるのは、下限か定数の片方だけを下げる形まで。テストを 1 件以上残して減らし、下限と相手側の定数も下げれば通る(ファイルの中身を 0 バイトかコメントだけにすると `Lint (oxlint)` が赤にするが、`export {};` の 1 行を残せば lint は通る)。どの手も、ガード本体への編集として diff に出る
- 両方の口のテストを同時に `export {};` だけにして下限を 1 に下げると、見張りも一緒に消える。互いを同じリポの同じ層で見ているので、リポの内側からは塞げない

### link-check

`npm ci` か build が固まった回と、手動または `concurrency` で取り消された回は、Issue が立たない(run の結果に残るだけ)。

### 書名の照合(`check:sources`)

- 発行元名を括弧の直前に置かない引用は、出典節の外では見ない。この形でしか写されていない正本は、改名しても赤にならない(件数は [`CONTRIBUTING.md`](../CONTRIBUTING.md) の「開発環境」)。括弧そのものを外す編集は、見つけないことがある
- 法令が減ったことは見ない(0 件になったときだけ落ちる)。法令 md と Highlights のエントリを同時に消すと、`src/data/` などにその法令の書名の引用が残っていなければ、`check:sources` は緑のまま通る。12 件を下回れば E2E の `e2e/official-links.spec.ts` が赤にする。この下限は固定値なので、法令を足したら一緒に上げる
- 出典節の `body-only:` マークは、公開 HTML にコメントとして残る(画面にも検索の索引にも出ない)。取り除くには rehype プラグインが要るので、残している

# EduLaw JP

日本の小学校教員向けに、教育関連法と公式解説(文科省・文化庁・厚労省・e-Gov)を法令別に整理する静的ポータル。Astro 7 + React 19 + Tailwind 4 + TypeScript。

## 設計の核

- **自前の法解釈はしない。** サイトが提供するのは「法令本文への e-Gov リンク + 公式解説の見出し整理 + 公式 URL への誘導」のみ
- 法解釈・現場助言は弁護士・行政書士の領域。本サイトはそれらへの**入口**を整理することに徹する
- 引用は **公共データ利用規約 第 1.0 版** の範囲内に限り、出典・URL・取得日を必ず明記する(引用ルールは ADR 0002、根拠の規約を公共データ利用規約へ移したのは ADR 0012)

## ブランド

- **モチーフ**: 根(root)。EduEvidence JP(葉)・EduWatch JP(双葉)と対になり、「足元から支える基盤」を象徴する
- **アクセント色**: 茶 `#6b4423`(`--color-accent`)
- **ロゴ**: `src/components/Logo.astro` に根モチーフの inline SVG(`currentColor` 継承)を実装済み。`SiteHeader` / `SiteFooter` で使用する。`public/favicon.svg` は最小ブランドマーク
- 詳細は [`docs/BRAND.md`](docs/BRAND.md)(姉妹サイト共通、edu-evidence からミラー)

## 環境

Node.js 26 系を `.tool-versions` で固定(edu-evidence ADR 0046)。[mise](https://mise.jdx.dev/) を推奨。

```bash
mise install
npm ci
npm run prepare   # Git フックを有効化(clone ごとに 1 回。.npmrc の ignore-scripts=true で npm ci は prepare を走らせない)
```

`package.json` の `engines.node` は `>=26.0.0`(edu-evidence ADR 0047)。

**Node の版を上げるときは、Cloudflare 側のビルド変数 `NODE_VERSION` も同じ値に上げる。** Workers Builds は `.tool-versions` を読むが、その版ではビルドしない(2026-11-12 実測: 24.22.2 を指定しても既定の 24.22.1 で走った)。ビルドの版を決めるのは Worker `edu-law` の `NODE_VERSION` で、`.node-version` より優先される(2026-11-13 実測: `.node-version` に 26.13.1 を置いても `NODE_VERSION` の 24.22.3 で走った)。ビルド変数は本番(`main`)とプレビュー(それ以外のブランチ)で別々に持つ。変えたら Cloudflare の API `GET /accounts/{account_id}/builds/workers/{Worker のタグ}` を読み、`production_settings.environment_variables` と `previews_base_config.environment_variables` の両方で `NODE_VERSION` が新しい版になったことを確かめる(2026-12-11 時点で Worker `edu-law` は `previews_enabled: false`。Worker Previews に切り替えたら、この確かめ方が当てはまるかを実測してから、この段落を直す)。出たばかりの版は、Workers Builds のツールのインストール段階でビルドが落ちる(2026-11 の 24.22.3 は通るまで 1 日以上かかった)。Workers Builds の npm は `package.json` の `packageManager` でしか変わらず、無ければ既定の 10.9.2 になる(`packageManager` を置く決定は edu-evidence ADR 0047)。新しい Node に同梱の npm の版(nodejs.org の `dist/index.json` の `npm` 欄)に合わせる。このため次の順で上げる。

1. ダッシュボードで `NODE_VERSION` を新しい版にし、上の API で本番とプレビューの両方の値を確かめる
2. `.tool-versions` と、`package.json` の `packageManager` を上げる PR を出し、プレビュービルドのログの `Detected the following tools from environment:` に `nodejs@<新しい版>` と `npm@<同梱の版>` が出て、成功するのを確かめる。プレビュービルドが落ちたら(段は問わない)、または版上げをやめたら(PR を出す前でも後でも)、`NODE_VERSION` を元の版に戻し、上の API で両方の値が元の版に戻ったことを確かめる。ビルドが取り消された・走らなかった・出た版が違うときは、その場でビルドをやり直して確かめるか、同じく戻す。インストールの段で落ちたなら、戻したうえで、時間を置いて手順 1 からやり直す
3. CI も通ったら PR をマージする

手順 1 から手順 2 の確認までの間に `main` へ入った変更(Dependabot の自動マージを含む)は、そのビルドも新しい版で走り、入らない版なら落ちる(デプロイのコマンドまで進まないので、配信は前のビルドのまま残る)。この間は手で `main` に入れない。

## ビルド・テスト

```bash
npm run dev      # 開発サーバー(localhost:4324。ファミリー各リポで固定・4321 は未設定プロジェクト用に空けている)
npm run build    # 本番ビルド
npm run preview  # ビルド結果のプレビュー
npm run lint     # oxlint(correctness ルール。warning でも止める。CI の required check「Build site」に含まれる)
npm run format   # oxfmt で整形(.ts/.js/.json 等。.astro / .md / .yml / .css / .html / wrangler.jsonc は対象外。ADR 0028)
npm run format:check # oxfmt の差分検査(CI の「Build site」に含まれる)
npm run check    # Astro 型チェック(同上)
npm run check:sources # 公式解説の書名が正本と 5 つの写し先で一致しているか(同上)
npm run test:hooks # .claude/hooks/ の回帰テスト(同上・下限つき)
npm run test:content # check:sources の回帰テスト(同上・下限つき)
npm run test:workflows # link-check の通知分岐・VRT の撮影対象・撮影設定・ベースライン配線・ci-summary の通知判定・dependabot-auto-merge の job の if:・cf-purge のビルドの扱い・zizmor の設定の回帰テスト(同上・下限つき)
npm run test:e2e # Playwright(a11y + 機能テスト。要: 先に npm run build)
npm run vrt      # ビジュアルリグレッションテスト(現 dist を撮影・比較。権威ある比較は CI、後述)
```

### `test:workflows` — link-check の通知分岐と VRT の撮影対象・撮影設定・ベースライン配線・ci-summary の通知判定・dependabot-auto-merge の job の if:・cf-purge のビルドの扱い・zizmor の設定

`link-check.yml` に埋め込まれた「検出をどう届けるか」の判定を固定する。**壊れても静かに壊れる** —
lychee は走り、レポートもアーティファクトに残り、job も緑のまま**通知だけ**が消える。姉妹リポ
okinawa-in-data では open な link-check Issue があると後続の検出を捨てており、2026-08-17 に
見つかった 404 が 2 日間どこにも出なかった(塞いだ後の形は okinawa-in-data の
`.github/workflows/link-check.yml`。このリポも同じコードを共有していた)。

テストはワークフローから `run:` ブロックを取り出して bash で走らせ、`gh` をスタブして渡された
引数を全部記録する。**写しを置かないので、ワークフロー側を変えるとテスト対象も変わる** —
数値や条件をテストに書き写さないこと(上限バイト数とレポートのファイル名はワークフローから
読み取っている)。シェルからは見えない YAML の配線も併せて固定している:

- 通知ステップに `continue-on-error` が**無い**こと(付くと `gh` の失敗が job に伝わらない)
- `Run lychee` に `id: lychee` が**ある**こと(消えると `exit_code` が空文字になり毎週 Issue が立つ)
- `Upload report` が job を落とさないこと(落ちると通知ステップの暗黙の `success()` が偽になる)
- `output:` とシェルが読むファイル名が一致していること
- `Run lychee` に job より **5 分以上**短い `timeout-minutes` があること。job の制限に当たると GitHub は
  job を取り消し、通知ステップの暗黙の `success()` が偽になって Issue が立たない。ステップの制限なら
  runner は Failed として扱い、`continue-on-error` が job を続けるので「could not produce a report」で
  届く。差を見るのは、前後のステップと kill を job の制限の内側に収めるため(`<` だけだと 29 / 30 でも
  通る)。**`npm ci` / build が固まった回と、手動・`concurrency` で取り消された回は、今も通知されない**
  (run の結果に残るだけ)

通知は 3 分岐。タイトルが実態と食い違わないようにしてある:

| 状況 | タイトル |
| --- | --- |
| 検出あり | `Link check found problems` |
| レポートを出せず終了 | `Link check could not produce a report` |
| 1 本も見なかった | `Link check found no links to check` |

3 つ目は `lychee-action` の `failIfEmpty`(既定 true)の経路。**lychee の終了コードを 0 のまま残して
action だけが exit 1 する**ので、`exit_code` だけを見ていると通知が skip され、`continue-on-error`
で job も緑になる＝週次チェックが恒久的に no-op になる。`steps.lychee.outcome` は
`continue-on-error` 適用**前**の結果なので、そこで拾っている。

`cf-purge-workflow.test.mjs` も同じ口。`cf-purge.yml` は Workers Builds の `build_outcome` を見て purge するかを決める。
本番に出なかったビルド(`fail` / `terminated`)と期限切れは赤、`skipped` の後は置き換えた新しいビルドを追い、ビルドを
確かめられないとき(tag を引けない・API が 401 / 403 / 404・一時的な失敗の連続・429 のまま期限)は purge してから赤で
終わる(ADR 0033。edu-watch の cf-purge とテストの移植)。`run:` を取り出して bash で走らせ、`curl`・`sleep`・`date` を
スタブに、jq は実物に通す。期限・間隔・回数はステップの `env` から読む。期限が実測の最長に届くこと(自分のビルドと、
`skipped` の後の全体)と、マージキーを使っていないことも見る。値ごとのテストは、行頭の `test(` を数える
下限の検査に合わせて、ループではなく 1 行ずつ登録している。

`zizmor-workflow.test.mjs` も同じ口。`zizmor.yml` の、検査を黙って無効にできる設定を固定する —
zizmor-action の `with:` が `advanced-security: false`・CI 用の空の設定を渡す `config:`・`collect: all` の 3 つだけ
であること、その設定(`rules: {}`)を action より前の step で書くこと、トリガーが `pull_request`・週 1 回の `schedule`・
`workflow_dispatch` であること、マージキーを使っていないこと、そして workflow 全体が決まった形であること(`env` の `ZIZMOR_OFFLINE`・`continue-on-error`・`if`・Checkout の中身も足せない)。
どれが崩れても job は緑のまま検査だけが効かなくなる。`uses:` は Dependabot が上げるので形だけを見る(同じ action の
古い SHA への差し替えは通る)。

**手元の yaml と GitHub の runner とで読みが食い違いうる書き方は、全部の workflow で落とす**(#403)。workflow の
テストは手元の `yaml` パッケージでパースした値を比べるので、yaml が同じ値に読む書き方はテストを緑のまま通る —
`runs-on: !foo ubuntu-latest`(未知のタグ。yaml は警告を出すだけで値は `ubuntu-latest`)・`timeout-minutes: !!int "5"`・
`%YAML 1.1` の下の `0b101`・コメントの中の単独 CR / U+0085 / U+2028 / U+2029(yaml はコメントの続き、runner の
YamlDotNet は改行と読む)。共通ファイル `scripts/__tests__/workflow-yaml.mjs` の `ambiguousYaml` が、yaml のエラーと
警告・明示したタグ・`%YAML` / `%TAG` ディレクティブ・行区切りに使われうる文字・タブ / LF / CR 以外の制御文字(C0・DEL・C1)・マップや
列をキーにした形・文字列でないキー(null・数値・真偽値)・エイリアスをキーにした形・キーの重複を返す。マージキーの判定(`mergeKeyPaths`)と
トリガーの読み方(`parseWorkflow` / `triggerNames`)も同じファイルに置き、各テストは写しを持たずに import する
(`*.test.mjs` ではないので、口のファイル数には入らない)。

- **当てるのは `.github/workflows/*.yml` の全部**(`zizmor-workflow.test.mjs` の末尾。1 本も無ければ赤)。テストごとに
  当てる形は取らない — テストが読んでいるのに判定を当てない workflow が残るため。全体を固定するテスト(ci-summary・
  zizmor)も、比べる前に当てる
- **判定そのものは fixture のテストで確かめる**(同じファイルの末尾。`ambiguousYaml` と `mergeKeyPaths` の 2 本)。実ファイル
  では「何も無い」ことしか見えず、判定が no-op に落ちたり条件を 1 つ外したりしても緑のまま通るため。`mergeKeyPaths` の
  `!!merge` のタグの条件だけは、yaml 2.9.1 では Symbol の条件と重なるので単独では固定できない
- **キーは文字列だけを許し、重複は自前でも比べる。** yaml はエイリアスで書いたキーの重複(`&k t: 99` と `*k : 5`)や
  `null:` と `"":` のような組を検出せず後勝ちで読む。runner の `TemplateReader` はキーを .NET の書式で文字列にして
  (null は空文字、数値は G15 書式)から、大文字小文字を区別せずに重複を判定する。そこで文字列でないキー(マップや列・エイリアスの
  キーもこれとして落ちる)は使っていること自体を落とし、文字列のキーは大文字小文字をそろえて比べる(runner 側はソースを読んだだけで、
  実行はしていない)
- **制御文字(C0・DEL・C1)のうち、行区切りとして読まれる U+0085(上の段落)を除くと、読みが食い違うのは NUL。**
  yaml はコメントの続きとして読むが、YamlDotNet の Scanner はそこで例外を投げる。ほかの制御文字は YamlDotNet も中身と
  して読むとみられるが、workflow では使わないので一緒に落とす(どちらもソースを読んだだけで、実行はしていない)
- **GitHub 側の挙動は未検証。** actions/runner の `YamlObjectReader` は未知のタグで例外を投げるが、github.com の
  サーバーが workflow を同じ実装で読むかは確かめられない(サーバー側のパーサーは公開されていない)。食い違いが
  無いことを確かめたのではなく、食い違いうる書き方を使わせない形

`test:workflows` / `test:hooks` / `test:content` は `assert-test-files.mjs` /
`assert-test-results.mjs` を通している。`node --test` は「glob が 0 件」「中身が空」「全件 skip」の
どれでも exit 0 で終わるので、守っているつもりのガードが no-op に落ちても気づけないため。

**下限の決め方は口ごとに違う。** `test:workflows` と `test:content` は実測ちょうど(余裕ゼロ)に
してある。余裕を取らないのは、離した分だけ静かに減らせるため — **テストを足したら下限も上げること**。
`test:hooks` も実測ちょうど(110)に揃えてある(以前は 50 で実測 74 と離れていた。ファイルが 1 本の間は
「全部消える」を下限 1 でも捕まえられたが、`branch-guard.test.cjs` が入って 2 本になり、その根拠が消えた。
いまは `bash-frontmatter-guard.test.cjs` を加えた 3 本)。

**口は glob で分けている。** `scripts/__tests__/*.test.mjs` の `*` は `/` を跨がないので、
`scripts/__tests__/content/` は `test:workflows` に拾われない。混ぜると 1 つの下限が両者の合計と
比べられ、片方が減っても他方が増えていれば割らない(glob を `**` に広げて下限を据え置くと、
直下のテストを `content/` の本数ぶん消しても合計は下限と同じで、**下限は割らない**。実際に赤くするのは
下限ではなく、glob の形とファイル一覧を見ているテストの方)。

**配線の検査は、守る対象と違う口に置く。** ステップを丸ごと消されると、その口で走る検査は
実行されないので赤にならない。`test:workflows` と `test:content` は互いのステップを見ており、
`check:sources` のステップは `test:content` 側から、`Lint (oxlint)` / `Format check (oxfmt)` のステップは
`test:workflows` 側から見ている。**`test:hooks` / `check:tokens` / `Type check` / `Build` のステップは、
まだどの口からも見ていない。**

**`test:workflows` と `test:content` の npm script は、互いの口から完全一致で固定してある**
(`test:hooks` と `check:tokens` は未固定)。`match` で書くと ` || true` を足すだけで恒久 no-op に
でき、下限も 1 まで静かに下げられる。自分自身を縛る形にしないのは、ファイルごと消えたときに
縛りも一緒に消えるため。固定しているのは 3 つ:

- **npm script の文字列**(完全一致)
- **口にあるテストファイルの一覧** — ファイルを足すと下限に静かな余裕が生まれる
  (実測: `scripts/__tests__/` にダミーを 3 本足しても、その口は緑のまま通った)
- **その口で走るべきテストの総数を、テスト側の定数として**。**下限を守る対象から導出しない** —
  ファイルの `test(` を数えて突き合わせる形だと、中身を消せば数も一緒に下がるので
  `中身を空にする + 下限を巻き戻す` の 2 手が素通りする(定数を置く前に実測: `vrt-targets.test.mjs`
  を 1 行のコメントに置き換えて下限を 51 にすると、**VRT のガードが丸ごと消えたまま両方の口が
  緑で通った**)

**テストを足したら、npm script の下限と相手側の定数の両方を直す。**

同じ口に `vrt-baseline.test.mjs` が同居している。VRT のベースラインを「main のコード × PR の
コンテンツ」で撮る配線(ADR 0027)も、**壊れても CI は緑のまま**だから — 運ぶ素材を 1 つ落としても、
テストは走り、多くのページは通る。一番腐りやすいのは運ぶ素材の allowlist なので、`src/` の
実ディレクトリを走査して「運ぶ・`paths` で監視する・描画に入らないと明言する」の三択を強制している。

`ci-summary-workflow.test.mjs` も同じ口。`ci-summary.yml`(PR の Actions が全部成功したときだけ
PR に @メンション付きコメントを 1 件付け、GitHub Mobile の通知を 1 回にまとめる。方針は ADR 0036)は失敗時に何もしない
設計なので、判定が崩れて通知が消えても workflow は exit 0 のまま。link-check と同じく `run:` を
取り出して bash で走らせ、`gh` はスタブに差し替える。`--jq` のフィルタは**実 jq に通す** —
`.app.slug == "github-actions"` の絞り込みが無いと Cloudflare の check-run(`workflow_run` を
起こさない)を待ち続けて通知が消えるので、フィルタを素通りさせると退行を検出できない。
重複防止の印は github-actions[bot] のコメントからだけ拾うことも見る(公開リポなので、誰でも印を先に書ける)。
印を探す取得と照合の 3 行は完全一致で固定する(fixture に例を並べるだけでは、fixture に無い項目や組み合わせで
絞り込みを緩める・狭める書き換えを塞ぎきれない。#399)。加えて、投稿まで進む 4 つの経路(PR 番号をイベントから
取るか pulls から引くか × bot のコメントが無いか有るか)でステップを走らせ、gh のスタブが記録した呼び出しから
check-runs の取得・PR 番号の取得・投稿を除くと、コメント一覧の取得 1 回(`--jq` は同じ式)だけが残ることを見る。
パスで絞らないので、別のエンドポイントから取る形も、その経路が通る分岐に足した照合も赤になる。この照合だけでは、
4 つの経路が通らない条件(コメントの長さ・環境変数など)の分岐に足した照合、固定した 3 行を `if false` などで
死んだコードにして別の照合に差し替える形、スタブを通らない呼び出し(`curl`・`command -p gh`・絶対パスの gh など)が
見えない。ステップの外からも通知は黙って止められる(`defaults.run.shell` を `bash -n {0}` に・`env` の `BASH_ENV` /
`SHELLOPTS`・`types` / `branches` の変更・`if: false` の job への `needs:` など)。経路を回して見る方式ではこれが
閉じないので、**zizmor と同じく workflow 全体を固定し**、run は `scripts/__tests__/fixtures/ci-summary/notify-run.sh` の
写しと 1 文字ずつ比べる(テストが走らせる本文も同じ写しと比べる。写しを置かない原則の例外。#401)。上の形はどれもここで
赤になる(実測。run のコメント 1 文字・env の値・ステップや job への `shell:` / `if:` / `continue-on-error:` /
`container:` / `strategy` の追加も赤)。**run を変えるときは、この fixture もコピーで直す**(手で書き写さない)。
それ以外を変えるときは、テストの期待値を直す(`workflows:` の列挙に workflow を足すときもここを直すことになる)。
YAML 側は `workflows:` の列挙が「`on:` に `pull_request` を持つ workflow の `name:`」と過不足なく
一致することも見る(PR 起動の workflow を足したのに列挙し忘れると、その完了では再判定が走らない)。
token の権限(workflow 直下は `checks: read` / `pull-requests: write` だけ、job / step には `permissions` を
置かない)と `if:`(job には起動元の `conclusion` を置かない、step には `if:` 自体を置かない — `if: false` でも
通知が黙って止まる。#340)は、字面ではなく **`yaml` でパースした結果**(マージキー `<<:` も展開)で
見る。字面だと `"permissions":` / `? permissions` のような YAML として等価な書き方も、step の `if:` や
notify より前に置いた別の job も素通りした(#273)。判定は関数に切り出し、その書き方を fixture で与えて
規則ごとに発火することも確かめている(実ファイルでは違反 0 しか見えず、判定を無効にしても緑のまま
通るため)。
YAML 側の `workflows:` の列挙と、それと突き合わせる各 workflow のトリガー・`name:` は、パース結果で読む。`on:` が読めない形と、マージキー(`<<:`)を使った workflow は落とす。マージキーを展開すると、GitHub(展開しない)と読みが食い違って黙って緑になりうるため。

`dependabot-auto-merge-workflow.test.mjs` も同じ口。job の `if:`(作成者・head のリポ・actor の 3 条件と、
zizmor の `bot-conditions` を理由つきで抑止するコメント)を行ごと固定する。抑止は条件を書き換えても残るので、
actor だけの判定に戻しても zizmor は何も出さない(1.31.1 で実測)。

**この相互固定で塞げるのは「片方だけを静かに薄める」までで、限界が 2 つある**(いずれも実測):

- **定数まで書き換えれば通る。** 2 手(中身を空にする + 下限)は赤になるが、相手側の定数も
  巻き戻す 3 手目を足すと緑に戻る。**塞いでいるのは手数ではなく、その 3 手がどれも
  ガード本体への明示的な編集として diff に出ること**
- **両方の口を同時に潰せば、見張りも一緒に消える。** 2 ファイルを空にして両方の下限を 1 に
  下げると、相互固定の見張りごと消えたまま両方 exit 0 になる。相互固定は互いを**同じリポの同じ層で**
  見ているので、この循環はリポの内側からは切れない

**VRT の撮影対象も別の口から見ている。** `scripts/__tests__/vrt-targets.test.mjs`(`test:workflows`)が
**`playwright test --list` に「何を撮るか」を列挙させ**、`vrt/targets.mjs` の配列と突き合わせる
(実測 0.5 秒。ブラウザも webServer も起動しない)。併せてテンプレートとの 1 対 1 対応・
`vrt.yml` の起動 paths と 2 ビルド比較ステップ・`npm run vrt` の指す config も見る。

VRT 自身は required check ではなく、`vrt.yml` の `paths` に載る PR でしか起動しないので、
**その中にガードを置くと VRT が走ったときしか働かない**。撮影が減っても表向きは何も起きない —
落ちるテストが 80 件から 40 件になるだけで、`npm run vrt` の終了コードは 0 のまま。
**ソースを正規表現で読む形は 1 度書いて捨てた**: コメント行にダミーの `path:` を書いて件数を保つ /
projects を削除ではなくコメントアウトする / `test.skip(` でなく `test["skip"](` と書く、の
いずれでも素通りした(実測)。

**撮影件数を減らさずに中身を薄める経路は、列挙では見えないので値そのものを固定する。**
`scripts/__tests__/vrt-targets.test.mjs` が見ているのは以下:

- **`hide` セレクタで本文を隠す** — 全件に `hide: "main"` を付けても件数は 1 枚も減らず、`home` の PNG が
  1,072,845 B → 71,031 B になってなお緑だった(実測)。`vrt/targets.mjs` の `hide` 付きエントリを
  一覧で固定し、更新履歴のリスト 1 件だけを許す
- **`fullPage` を落とす** — ビューポート内(1280x800 / 390x844)しか撮らなくなるが件数は変わらない。
  config の `expect.toHaveScreenshot` には置けない値なので `vrt/targets.mjs` の `shotOptions` に
  データとして持ち、spec はそれを渡す
- **断面を潰す** — mobile の viewport を desktop と同じにする / `colorScheme` を 4 つとも light にすると、
  80 件を撮ったまま同じ画像を 2 度撮るだけになる。`use` に `storageState` / `javaScriptEnabled: false` /
  `launchOptions` を置いても同じ(localStorage が先に勝つ / `data-theme` を立てる JS が止まる)。
  キーを追いかけず、`use`・project・`webServer`・config のキー集合を丸ごと固定する(viewport も
  `colorScheme` も `--list` の JSON に入らない)
- **比較設定を緩める** — `threshold` / `maxDiffPixels` / `maxDiffPixelRatio`。**config を import して
  評価済みの値を見る**(`--list --reporter=json` に `expect` は入らない)。正規表現ではキーを消したのか
  コメントアウトしたのかを区別できないため
- **実行環境で分岐させる** — `VRT_DIST` は config が元から読んでいる変数なので、「CI では少し
  緩める」形の三項演算子が自然な修正として紛れ込みうる。ガードが走る「Build site」では
  `VRT_DIST` が無く厳格な値が見え、実際に撮る VRT ジョブでは緩い値が使われる。
  **config を 3 つの環境(未設定 / `dist-main` / `dist-pr`)で読み直し、`webServer.command` の dist 名を
  除いた config 全体が同じことを見る**(`shard` / `grepInvert` / `webServer.cwd` の三項演算子も同じ口)
- **比較そのものを消す** — `ignoreSnapshots` / `updateSnapshots` を 1 行足すだけで `toHaveScreenshot`
  が no-op になる。project 単位の `expect` も上位を上書きするので、どちらも `expect` 配下だけを
  見ていると素通りした(実測)
- **ワークフローの撮影ステップを細工する** — 比較側に `--update-snapshots` / `-u` / `--project` /
  `--ignore-snapshots` を足す、`VRT_DIST` を `dist-main` に向ける、`if:` / `shell:` / `env:` を足す、
  3 つ目の撮影ステップを挟む。撮影 2 ステップのキー集合・`env` 本文・`run` のトークン列を完全一致で
  固定し、`VRT_DIST` / `playwright test` を持つステップがその 2 つだけであることを見る
- **撮影ステップの外側から同じビルドを撮らせる** — job / workflow レベルの `env:` / `defaults:`、
  前段で dist を差し替えるステップ、`Checkout PR` の `ref:`、Build baseline の worktree を `HEAD` に、
  `rsync src/` / `git checkout -- src` の 1 行追加、name の無いステップ。workflow / job / 全ステップの
  キー集合・ステップ名の並び・1 行 `run` の完全一致・`uses:` の action 名・dist に触るステップの集合を
  固定し、Build baseline の `rsync|cp|mv|ln|rm|tar|git` 行の列挙と Report baseline mode の heredoc 外の
  行の形は `vrt-baseline.test.mjs` が見る
- **起動条件を狭める** — `paths` 末尾の `- "!**"`(綴り違いを含む)/ `branches` の変更 /
  `paths-ignore` / `types`。`on` と `on.pull_request` のキー集合・`branches: [main]`・否定 path が
  `!src/pages/changelog.astro` だけであることを固定する(肯定の path は正典が `vrt.yml` なので写さない)

**残る穴は `vrt/pages.spec.ts` の書き方そのもの。** 固定できるのは値であって、呼び出し側の
書き方ではない。実測できた形が 4 つある — ①`toHaveScreenshot` の第 2 引数は config を上書き
するので、`{ ...shotOptions, threshold: 0.2 }` と書けば `shotOptions` を使ったまま比較を骨抜きに
できる(1/255 の色差を注入した dist が 1 passed)②実行時 skip(`test.skip(条件, …)`)は `--list` に
出ないので、CI でだけ全件 skip する形が緑のまま通る ③`shotOptions` を widen して再エクスポート
するファイルを作り、import 元を差し替える ④`page.emulateMedia({ colorScheme: "light" })` を 1 行
足すと、config の 4 projects はそのままなのに `-dark` の断面が light に化ける(ガードは緑のまま、
ダークの 38 枚が全部赤くなる ＝ 撮っているものが変わっている)。**列挙が尽きている保証は無い**ので、
spec 冒頭に「ここに値を書き足さない」と置いてある。

同じ理由で、**ガードが走る時点に存在しないものから値を作る経路**も見えない(VRT ジョブ内にしか
無いディレクトリの `existsSync` など)。環境変数までは上の 3 環境比較で塞いでいる。

## アクセシビリティ検査(a11y)

`e2e/a11y.spec.ts` が **dist の全ページ**を axe にかける(`.github/workflows/e2e.yml` が PR ごとに実行)。

- **ページ一覧は dist から動的に列挙する**。姉妹リポ(evi / watch)は代表 9 / 5 ページのハードコードだが、
  このリポは法令とガイドが増えていく前提なので、追加したページが黙って対象から漏れる方式は採らない
- **ライト / ダークの双方を検査する**。ダーク側だけで落ちる配色(dark 変種の付け忘れ)を取り逃がさないため。
  導入時に実際、トップの CTA ボタン(白文字 on アクセント = 2.51:1)と更新履歴ラベル(-700 系 = 2.94〜3.53:1)が
  ダーク側だけで落ちた
- **既定の幅と 375px の双方を検査する**。押せる大きさ(target-size)の違反は狭い幅でだけ出ることがある
- **既知違反の allowlist は置いていない**。姉妹 2 リポは持っているが中身は空で、実際に許容しているものが無い。
  空の allowlist は「後で足せる穴」でしかないので、許容が必要になった時点で理由とともに作る
- 判定は critical / serious のみ。moderate 以下は落とさない

## 機能テスト(E2E)

`e2e/` の残り 8 本。a11y と同じワークフローで走る。

- **`search.spec.ts`** — pagefind が「置いてある」ではなく「引ける」ことを見る。
  検索は `npm run build` 後段の `npx pagefind --site dist` が dist/pagefind/ を作り、
  ページ側の script がそれを読む。**索引の生成が飛んでも UI は入力欄を描いたまま
  0 件を返すだけ**なので、ページの表示だけを見るテストでは壊れていることに気づけない
  (姉妹リポ edu-evidence の検索テストは実際そこまでしか見ていない)。
  モバイルメニューの検索欄からの送信も見る — 送信が最初に出すリクエストのパスが `/search/` で
  あること(スラッシュが落ちると本番は 307 を返す。#349)。到着後の URL では見ない。
  E2E のサーバー(`serve`)はリダイレクトせず 200 を返すので今は到着後でも捕まるが、
  本番と同じくクエリを保ったままリダイレクトするようになると素通りする
- **`navigation.spec.ts`** — 主要導線と、**件数表示が実態と一致すること**。
  「対象の N 法令」は約束そのものなので、宣言と実際の法令数がずれたら記載の誤りになる。
  404 は 2026-08-05 に直した不具合(存在しない URL でトップがそのまま出ていた)の再発防止
- **`official-links.spec.ts`** — 12 法令すべてに e-Gov へのリンクがあること、
  別タブで開く外部リンクが `rel="noopener"` を持つこと。
  **このサイトの機能要件は外部リンクが正しいことそのもの**なので、付随的な品質ではない。
  リンク先の生死は週次の link-check(lychee)が見る
- **`guide-jsonld.spec.ts`** — ガイド 12 本すべてに Article の JSON-LD(著者・発行者・URL)が
  あり、headline が `<title>` と一致すること。`dist/guides/` を列挙して全件見る(ガイドは 1 本ずつ
  手書きの `.astro` なので 1 ページでは代表できない)。日付は載せていない — ガイドに公開日・更新日の
  フィールドが無く、本文の「取得日」は公式資料を取得した日で記事の日付ではなく、changelog の `add` も
  節の追加で付くので公開日の意味を保証しない(`src/lib/article-json-ld.ts`)。同じファイルで、Layout が全ページに
  載せる `Organization` のキー集合も固定している — 姉妹サイトとの関係は書かない(ADR 0030)。入れ子の
  `Organization`(ガイドの `Article.publisher`)も集めて、許すキーの部分集合であることを見る。全 `Organization` の
  `url` が自サイトのホストであることと、JSON-LD の全ノードの `@type` がサイトが書く 6 種に収まることも見る(#255)。
  さらに全ノードを型ごとのキー集合で検査し(`@type` の無いノードは赤)、`sameAs` 以外の URL 値が自サイトを指すことを
  見る。`@context` は文字列 1 形でトップレベルのみ、`sameAs` は http(s) の URL 文字列の配列に固定し、他のキーの配列はオブジェクトの並びに限る(#259 / #263)。法令詳細はガイドと別テンプレート(`Article` / `Person` を持たず、`ListItem.item` が法令 URL を指す)なので、そちらも 1 ページ開く(#257)
- **`print.spec.ts`** — `global.css` の `@media print` が効いていること(ADR 0029)。ダークで印刷しても
  配色がライトに戻り、sticky ヘッダー・ナビ・戻るボタン・スキップリンク・読了バーが消え、外部リンクに URL が併記され、
  フッターのライセンス表示は残り、下線がリンクの文字色になり、見出し直後と li / 法令行の途中で改ページせず、
  320px でも横に溢れないこと。**ダークで見る** — 配色の戻し忘れはライトでは検出できない。法令ページと
  ガイド 1 本ずつで代表し、発行元バッジの色はトップで見る。**メニューボタンとモバイルメニューは 320px の
  断面で見る** — 1280px では `lg:hidden` で元から消えていて、印刷側の規則を落としても通る
- **`links-and-theme.spec.ts`** — 本文リンクの色が地の文と違い、下線と背景の比が両テーマで 3:1 以上であること、
  ホバーとフォーカスで線を左端から引き直すこと、フッターなどの下線が一括指定に戻っていないこと(ADR 0037)、
  フッターと、main の中の見出し・ナビ・ヘッダーのリンクは変えていないこと、
  OS と逆のテーマを選んでもブラウザの部品の `color-scheme` がサイトのテーマに従い、印刷ではライトに戻ること、
  ダークの検索結果の線とボタンがテーマの色であること(Pagefind の変数を `:root` に置くと
  後から読まれる `pagefind-ui.css` に負ける)
- **`theme-and-focus.spec.ts`** — テーマの切替で OS と同じ色へ戻すと保存が消えること(ADR 0038)、強制カラーで検索欄の
  輪郭が残ること、戻るボタンを押した後にフォーカスが残らないこと、読了バーが支援技術に値を流さないこと、検索を
  読み込めないときの文、ナビの現在地(自身のページは `page`、下層は `true`)、モバイルメニューのフォーカスと
  テーマの切替のラベル、指の端末でのナビの大きさ、外部リンクの「↗」だけが次の行に落ちないこと
- **`headers.spec.ts`** — `_headers` の CSP に `frame-ancestors 'none'` と `form-action 'self'` があること。
  手元の配信は `_headers` を適用しないので、`dist/_headers` を読む

### 検索テストを書くときの注意

pagefind は**日本語を分割して部分一致させる**ので、和文の造語では 0 件にならない。
「ぬりかべこんにゃくざむらい」で 11 件返る(実測)。0 件を確かめたいときは索引に無いことが
確実な ASCII 列(`zzqqxwv`)を使う。また 1 ページにつき本文と見出しアンカーで複数の結果が
出るため、件数を固定値で書かない。

## frontmatter 不変性ガード

`.claude/hooks/pre-edit-frontmatter-immutable.cjs` が Edit / Write / MultiEdit を検査し、
読者に見せる事実が変わるときだけ確認を挟む(`permissionDecision: "ask"`。ブロックではない)。

| 対象 | 見るもの |
| --- | --- |
| `src/content/laws/*.md` | 保護フィールド(`title` / `order` / `eGovUrl` / `officialExplanations[].url` / `lastVerified` / `publishedAt` / `retrievedAt`)+ URL 集合 + e-Gov 法令 ID |
| `src/pages/**/*.astro` | URL 集合 + e-Gov 法令 ID(ガイドに ID が 20 箇所直書きされているため) |

`.astro` は `---` の中身が JS で `title:` がデータとして頻出するので、保護フィールドは
法令エントリにだけ当てる。自サイト URL と `schema.org` は除外する。
**e-Gov の法令 ID は URL とは別に単独でも追跡する** — `418AC0000000120` の末尾 1 桁だけを
書き換える Edit は断片に `https://` を含まず、URL 集合にも `eGovUrl:` の行にも現れないため。
Write は差分を持たないのでディスク上の現物と突き合わせ、**読めない場合は素通りさせず確認を出す**
(新規作成 = ENOENT だけ通す)。

**このサイトでは URL と識別子そのものが商品**なのに、既存の検査系はどれも誤りを構造的に検出できない:
e-Gov の法令 ID は不透明(`418AC0000000120` = 教育基本法)で、1 文字違えば別の実在法令を指し、
週次 link-check(lychee)は 200 を返す。`astro check` は型が正しく、e2e / vrt は正常に描画される。
`lastVerified` が黙って進めば stale-check は「未確認を確認済み」と報告する。

**Bash での書き換えは Edit のフックを通らない。** 法令の `lastVerified` / `publishedAt` / 公式解説の
`url` を python3 で書き換えたセッションが実際にあり、確認は一度も出なかった(姉妹リポ edu-evidence の
同名ガードを移植して塞いだ)。`.claude/hooks/bash-frontmatter-guard.cjs` が Bash の前後で同じ保護値を見る:

- **事前 ask(補助)**: コマンドが書き換えの形(`sed -i` / `perl -i` / インタプリタの書き込み / `tee` /
  リダイレクト / `mv`・`cp` の宛先 / `git checkout|restore|apply`)で、対象のパスを含むときに確認を出す。
  拡張子は見ない(`git checkout -- src/pages` のようなディレクトリ単位も拾う)。**`src/pages` は
  このリポに向いたときだけ**(コマンドがリポ名を含む・cwd がこのリポの中) — `src/pages` を持つ
  リポはほかにもあり、ユーザー環境のグローバルなディスパッチャ経由では全セッションの Bash を見るため。
  cwd が前の Bash の `cd` を反映するかは確かめていない(取りこぼしうる)
- **事後照合(本命)**: Pre で全 worktree の法令とページの保護値を控え、Post / PostToolUseFailure で
  比べて、変化を Claude とユーザーの両方へ出す。窓の取り方は上の Write 判定と同じ。事後なので取り消しは
  しない。`run_in_background` の Bash は Post が起動時に走るので照合が空振りする(事前 ask だけが効く)。
  同じ Bash でこのガードが二重に走る(このリポの配線とディスパッチャ)ときは、Pre が走った回数だけ Post が
  控えを読めるよう印を置く(1 本目の Post が控えを消して 2 本目が「未検証」と誤って警告していた)
- 抽出の定数と関数は Edit 用の複製(require するとディスパッチャの sha256 照合の外で走るため)。
  一致はテストが実データ全件と合成入力で固定している。何が起きても exit 0(ディスパッチャ経由では
  exit 2 が全 Bash の停止になる)

回帰テストは `.claude/hooks/__tests__/` に置き、`npm run test:hooks` で走る。
`node --test` は **0 件マッチ・中身が空・全件 skip のいずれでも exit 0** で終わるので、
前段に `scripts/assert-test-files.mjs`(ファイルの存在)、後段に
`scripts/assert-test-results.mjs`(pass の下限と skip / todo 0)を噛ませてある。
下限は実測ちょうどなので、テストを増やしたら下限も上げること(据え置くと、増やした分だけ静かに減らせる)。

## 書名一致ガード(`check:sources`)

公式解説の書名は、正本のほかに**独立して 5 箇所へ写されている**。

| 場所 | 形 | 照合 |
| --- | --- | --- |
| frontmatter `officialExplanations[].title` | `[slug].astro` が `発行元『title』` で描画する | — (正本) |
| 本文末尾の `## 出典` 節 | md に `発行元『書名』(取得日: …)` と直接書いてある | 全引用 |
| frontmatter `summary` | サイト自身の散文の中に `発行元「書名」` | 発行元名付き |
| 法令 md 本文(出典節の外) | 散文とリンク文言 | 発行元名付き |
| `src/pages/index.astro` の Highlights | 構造(`title` + `href`) | `[0]` と完全一致 |
| `src/data/*.ts` ほか `src/` 全体 | 散文の中に `発行元『書名』` | 発行元名付き |

**どれか 1 箇所だけ直すと静かにずれる。** 2026-08-25 に実際に出た: #190 が frontmatter の
13 件を発行元の表記に揃えたが、出典節が同じ書名を独立に持っていることを見落とし、出典節 6 件 +
本文リンク 1 件が旧表記のまま本番へ出た。#191 で追随し(併せて #190 とは無関係の版表記 1 件も
直している)、#194 でさらに `## 出典` 節の外に残っていた**11 件**
(Highlights 5 / `scenes.ts` 1 / `changelog.ts` 3 / `summary` 2)を直した。
**`astro check` も e2e 90 件も週次 link-check も通り、表示も正常**なので、マージ後に公開 URL を
人手で 2 値判定するまで誰も気づけなかった。

`scripts/check-source-titles.mjs` が全箇所を frontmatter の `title` と突き合わせる。

- **『』だけでなく「」も見る。** 児童虐待防止法は関係省庁連名通知の名前を「」で引用しており、
  それは `officialExplanations` にも載っている。入れ子は両向きに実在する
  (`『「子ども虐待…」の全部改正』` と `「保護者…へ 『児童虐待の根絶に向けて』」`)ので、
  深さを数えていちばん外側だけを取る
- **出典節の外では「発行元名プレフィックス」で書名を同定する。** `発行元『書名』` /
  `発行元「書名」` の形(直前が `src/data/publishers.ts` の `PUBLISHER_LABELS` の値)だけを見る。
  括弧引用を全部拾うと UI ラベル・ページ名・法令名まで対象になり、**例外が 89 件**必要になる
  (実測: 発行元名の判定だけを外すと 89 件が赤)。しかも `法令`(児童福祉法の公式解説)や
  `学校安全` のように**普通名詞と同じ書名**が散文で直せない赤になる。逆に括弧を無視した
  全文走査も使えない — 正本ユニーク 32 件を `src/`(法令 md を除く 36 本)へ逐語で当てると
  **172 件**ヒットし、**うち 145 件は `法令` が普通名詞として出ているだけ**
- **例外はその引用と同じ範囲でマークする。** 法令 md は範囲ごと(出典節 / `summary` 行 / 本文)、
  `src/` 側はファイル単位。語は `body-only:` の 1 つで、構文だけ言語に合わせる —
  md 本文 `<!-- body-only: 書名 -->` / YAML 行末 `# body-only: 書名` / JS・TS と `.astro` の
  frontmatter `// body-only: 書名`。現在 15 件(出典節 3 / `summary` 2 / `src` 側 10)で、
  実データの一覧は `check-source-titles.test.mjs` の `EXPECTED_MARKS` が固定している
- **allowlist を別ファイルに置かない。** 書名を消したときにマークだけが残る経路を作らないため。
  「frontmatter に在る書名を指すマーク(昇格後の消し忘れ)」と「どの引用とも一致しないマーク
  (消し忘れの残骸)」をどちらも赤にする
- **公開 HTML に残るのは md 出典節のマークだけ**(不可視・pagefind の索引にも入らない)。
  取り除くには rehype プラグインが要るので、残す方を採っている。YAML と JS のコメントは
  ビルドで消える(`summary` の描画に混ざらないことは dist で実測済み)
- **Highlights は `officialExplanations[0]` と完全一致で縛る。** ADR 0009 第三基準と ADR 0026
  そのもの。**この検査が赤くなったとき、代表解説を変えたいなら `officialExplanations` の
  並び順を先に変える**(トップの配列を直接書き換えない)。slug の重複なし・全法令の被覆・
  実在する法令であることも見るので、**法令が増えても Highlights が 7 件のまま取り残される経路**
  も塞がっている
- **照合先の範囲は場所で違う。** 法令 md(出典節・`summary`・本文)はその法令自身の
  `officialExplanations` と、`src/` 側は全法令の正本と照らす
- **素通りに落ちる主要な経路を塞いである。** 3 群に分かれる:
  - 配線 — 対象ファイル 0 件・法令 md 0 件・`publishers.ts` / `index.astro` の欠落
  - 法令 md の解析 — 出典節が無い / 2 つある・引用が 1 件も無い(コメントアウトを含む)・閉じていない
    括弧・frontmatter / `officialExplanations` / `summary` の欠落・エントリ 0 件・エントリ数と
    `title` 数の不一致・ブロックスカラー・複数行スカラー
  - Highlights — 読めない 6 形(配列名の rename / `as const` の除去 / `satisfies` 化 / 空配列 /
    `title` 欠落 / 引用符の変更)
- **走査しない拡張子だけを列挙している**(現在 `.css` のみ)。知らない拡張子は既定で走査に入るので、
  `.tsx` を新設して書名を置いても検査から漏れない
- **残る盲点は 3 つ。** いずれも実測して受け入れている:
  - **発行元名が括弧の直前に隙間なく無い引用**は、出典節の外では見ない。`文部科学省は「…」`
    のように助詞を挟む形が現にある。括弧そのものを外す編集も見ない
  - **正本 33 件のうち 5 件は改名しても無反応**(著作権法 4 / 児童虐待防止法 1。残り 28 件は
    どこかが赤になる)。**この 5 件のうち 4 件は同じ法令 md の本文にリンク文言として逐語で
    写されている** — 写しが無いのではなく、発行元名を伴わない形なので検査に入らない
  - **法令が 12 → 11 に減ったことは見ていない**(0 件になったときだけ落ちる)。法令 md と
    Highlights のエントリを同時に消すと緑のまま通る(実測。12 件を下回れば E2E の
    `official-links.spec.ts` が赤にする)
- 回帰テストは `scripts/__tests__/content/` に置き、`npm run test:content` で走る。
  検査の各経路と、**プロセスの exit code**(CI が読むのはここだけ)、npm script と
  `build.yml` への配線を固定している

## 対象法令 — 12 法令

現場照会頻度順に以下を対象とする:

1. 学校教育法
2. 教育職員免許法
3. いじめ防止対策推進法
4. 児童虐待防止法
5. 著作権法 35 条
6. 個人情報保護法(学校現場関連)
7. 児童福祉法
8. 教育公務員特例法
9. 地方公務員法
10. 学校保健安全法
11. 教育基本法
12. 教育機会確保法

今後の追加候補: 子どもの権利条約、判例。

## ビジュアルリグレッションテスト(VRT)

共有レイアウト(`src/layouts/`)・コンポーネント(`src/components/`)・`global.css` の改修による視覚回帰を、目視に頼らず差分画像で検出する仕組み(ADR 0023、edu-evidence ADR 0024 のミラー。**ADR 0023 に載る設定値・対象 URL・ポートは導入時のもので、現行は以下**。判定を完全一致にしリトライを外しダークも撮る決定は ADR 0034)。**ピクセル一致は VRT、コントラストは `e2e/a11y.spec.ts` が見る。別系統なので、片方が捕まえたものをもう片方が捕まえるとは限らない** — 省庁バッジの色変更(#160)は a11y が検出し、VRT は取り逃がしていた:

- **設定**: `playwright.vrt.config.ts`(`testDir: vrt/`、desktop 1280 / mobile 390 × ライト / ダークの 4 projects、`threshold: 0`、`maxDiffPixels: 0`、`retries: 0`、アニメーション無効)。**`maxDiffPixelRatio` は外した**(理由は次項)。**`scripts/__tests__/vrt-targets.test.mjs` が config を import して、`expect.toHaveScreenshot` の 4 キー・projects の viewport・`retries`・`ignoreSnapshots` / `updateSnapshots` を固定している**。**spec 側からの上書きは見ていない**(残る穴。前掲)
- **残る盲点**: pixelmatch の `includeAA`(既定 false・Playwright は上書きしない)により、アンチエイリアスと判定された画素は `threshold: 0` でも差分に数えない。**エッジだけが変わる変更は通る**
- **設定値は 2 つあり、どちらも 0 にしている**。`maxDiffPixelRatio`(比率)は許容量が総ピクセル数に
  比例して長いページほど甘くなるので使わない(0.001 での許容は mobile `/search` 462px 〜
  desktop `/laws` 7063px で約 15 倍の開き。#194 の `/scenes` は差分 1036px に対して許容 5636px で通った)。
  `threshold`(Playwright が pixelmatch に渡す色差の許容・既定 0.2)は未満の色差を差分として
  **数えない**ので、比率をいくら下げても色だけの変更は捕まらない(#160 の省庁バッジ。11px の文字
  4 個と小さかったからではない)。**「閾値」と一語で書かず、どちらかを名指しすること**
- **ノイズは先に測ってある**。ローカル(macOS)で同一ソースを 2 回ビルドして撮り比べると差分は 0。
  **CI(Linux)は 0 ではない** — `home` の連続 2 枚は高さが 5〜9px 揺れる(#194 / #195 の run で観測)。
  吸収しているのは Playwright の安定化ループ(連続 2 枚が一致するまで撮り直す)で、**その収束条件も
  上の 2 つで決まる**。揺れの観測はどちらも旧設定(比率 0.001)下のもので、完全一致にした後は
  #197 で 3 回まわして**両ステップとも 38 件全通過・収束失敗 0 件**(当時は 2 projects)。
  **ダークを足した 76 件でもノイズは 0** — ローカルは同一ソースを 2 回ビルドして 76 件全通過、
  **CI も #202 の run でベースライン 76 passed(2.4 分)/ 比較 76 passed(2.6 分)・収束失敗 0**。
  内訳の実測値は `playwright.vrt.config.ts` のコメント
- **リトライは入れない**。安定化ループでも収まらなかった問題まで握り潰すことになる
- ADR 0023 が挙げている「CI で揺れが残る場合は該当ページを viewport clip / mask にフォールバックする」は、`fullPage` を固定した今は required check を赤にする。取るなら `vrt/targets.mjs` の `shotOptions` と `scripts/__tests__/vrt-targets.test.mjs` を同時に直すこと(ADR 0034 の訂正表)
- **対象**: `vrt/pages.spec.ts` がテンプレート代表 20 URL(トップ / about / 検索 / 場面ハブ / 法令一覧・詳細 / ガイド一覧 + 個別ガイド 12 本 / 404)をフルページ撮影 = 4 projects(desktop / mobile × ライト / ダーク)で 80 件。**ダークは `data-theme` を直接立てず `colorScheme` で与える** — `Layout.astro` の起動スクリプトが localStorage → `prefers-color-scheme` の順に見て `data-theme` を決めるので、エミュレーションを使えばその経路ごと撮れる。左上の画素で実測すると light は `#faf9f5`、dark は `#16181d`(= `--color-bg` のダーク値)。**代表 URL が静かに減る経路は `scripts/__tests__/vrt-targets.test.mjs` が見ている**(上の「配線の検査は、守る対象と違う口に置く」)。件数は下限ではなく **20 に固定**してあるので、テンプレートを追加して代表 URL を 1 行追記したら、**あちらの件数とこの行の両方を直すことになる**(実際に `/search` の追加と `/changelog` の除外で 2 世代ぶん古いまま残っていた)。**`/changelog` は入れない** — PR ごとに 1 件増えるので、内容の追加だけで毎回赤になり、**本当の崩れが埋もれる**(トップの「最近の更新」も撮影前にリストだけ隠す。理由は `vrt/targets.mjs` 冒頭)
- **ゲート**: `.github/workflows/vrt.yml` が `pull_request` の `paths` で描画に効くパスに限定起動する。`src/content/**` だけの PR では走らない(`workflow_dispatch` で手動実行可)。`src/data/**` はベースラインへ運ぶ素材なので `paths` には無い(ADR 0027)。依存の更新でも起動する。**ただし gate にはならない** — VRT は required check ではなく、`dependabot-auto-merge.yml` の `gh pr merge --auto` は required しか待たないので、非 major の bump は VRT が赤くてもマージされ、多くは VRT の結果が出る前にマージされる(required は Build site と Playwright E2E〈ADR 0032〉。2026-09-18〜10-19 の Dependabot PR 35 件のうち、E2E が VRT より後に終わったのは 5 件。VRT は **5 分 58 秒**かかる。ダークを足して撮影が倍になった分がそのまま job に乗り、以前の 3〜4 分から伸びた)。得られるのは事後に差分画像が残ることだけ。**列挙の正典は同ファイルで、ここには写さない** — 写すと片方だけが古くなる(現に #153 / #159 の 2 世代ぶんずれていた)。除外の否定パターンは、打ち消す相手の肯定パターンより後ろに置く(最後に当たったパターンで決まる)
- **比較方式(案A + コンテンツ中立)**: CI 内で main と PR を両方ビルドし、同一 Linux 環境で撮影・比較する。ベースライン PNG はコミットしない(`vrt/__screenshots__/` は gitignore)。システムフォント描画の macOS↔Linux 差を回避するため。
  **main 側は「main のコード × PR のコンテンツ」でビルドする**(`src/content` / `src/data` / `src/content.config.ts` を運ぶ)。他ファイルの法令・ガイド修正が波及しただけの赤を消すため(ADR 0027)。運ぶ素材の allowlist と degraded 経路は `scripts/__tests__/vrt-baseline.test.mjs` が固定している
- **逃がし**: コンテンツ側の値の描画幅をわざと変えるときは、Actions から VRT を `workflow_dispatch` で `neutral: false` にして手動実行し、素の main ベースラインと撮り比べる
- **ローカル**: `npm run vrt` で現在の `dist` を撮影・比較できる。権威ある 2 ビルド差分は CI 側
- **required check 非対象**: `paths` で限定起動するため required には含めない(required にすると起動しなかった PR が塞がる)。マージ可否は編集者判断

## ホスティング

Cloudflare Workers の静的アセット配信(Workers Builds が GitHub `main` を監視して自動デプロイ)。
設定は `wrangler.jsonc`。2026-08-05 に Cloudflare Pages から移行した(edu-evidence ADR 0032)。
ドメイン: `law.edu-evidence.org`(`edu-evidence.org` サブドメイン)
セキュリティヘッダー: `public/_headers`(Workers でもそのまま解釈される)
リダイレクト: `public/_redirects`(同上)
ボット設定: `public/robots.txt`

**Cloudflare のメールアドレス難読化は Workers では効かない**。Pages 配信時は `mailto:`
が `/cdn-cgi/l/email-protection#…` に置換されていたが、Workers では生のアドレスが出る。
不具合ではなく Scrape Shield の仕様で、受容すると決めている(edu-evidence ADR 0032)。

## 連絡先

`law@edu-evidence.org`(個人 Gmail に転送)。具体的な転送先アドレスは Cloudflare Email Routing 管理画面に保持し、リポジトリ・README・docs に記載しない(spam リスク回避)。

## コンテキスト管理

主要な決定と進行状態は会話ではなくファイルに残す:

- **主要な意思決定** → [`docs/decisions/`](docs/decisions/)(ADR、不変)
- **現在のセッションの作業状態** → `.claude/state/active.md`(生きたチェックポイント、git 追跡外)
- **運用方針の全体** → [`docs/context-management.md`](docs/context-management.md)

`.claude/hooks/pre-compact.sh` と `post-compact.sh` が圧縮時に active.md を dump / 再読込リマインダーを出すよう登録されている(`.claude/settings.json`)。

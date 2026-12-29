# EduLaw JP

日本の小学校教員向けに、教育関連法と公式解説(文科省・文化庁・厚労省・e-Gov)を法令別に整理する静的ポータル。Astro 7 + React 19 + Tailwind 4 + TypeScript。

## 設計の核

- **自前の法解釈はしない。** サイトが提供するのは「法令本文への e-Gov リンク + 公式解説の見出し整理 + 公式 URL への誘導」のみ
- 法解釈・現場助言は弁護士・行政書士の領域。本サイトはそれらへの**入口**を整理することに徹する
- 引用は **公共データ利用規約 第 1.0 版** の範囲内に限り、出典・URL・取得日を必ず明記する(引用ルールは ADR 0002、根拠の規約を公共データ利用規約へ移したのは ADR 0012)

## ブランド

- **モチーフ**は根(root)、**アクセント色**は茶 `#6b4423`(`--color-accent`)。ロゴは `src/components/Logo.astro` の inline SVG で、`currentColor` を継承する
- 詳細は [`docs/BRAND.md`](docs/BRAND.md)(姉妹サイト共通、edu-evidence からミラー)

## 環境

Node.js 26 系を `.tool-versions` で固定(edu-evidence ADR 0046)。`package.json` の `engines.node` は `>=26.0.0`(同 ADR 0047)。[mise](https://mise.jdx.dev/) を推奨。

```bash
mise install
npm ci
npm run prepare   # Git フックを有効化(clone ごとに 1 回。.npmrc の ignore-scripts=true で npm ci は prepare を走らせない)
```

**Node の版(`.tool-versions`・`packageManager`・`NODE_VERSION`)か Workers Builds のビルド変数を変えるときと、Worker Previews に切り替えるときは、先に [`docs/node-upgrade.md`](docs/node-upgrade.md) を読む。版を上げるときは、その順で進める。** `.tool-versions` を上げても、Cloudflare のビルドの版は変わらない。順を誤ると本番のビルドが落ちうる。手順の途中に、手で `main` に入れてはいけない期間がある(範囲は同文書)。

## ビルド・テスト

```bash
npm run dev      # 開発サーバー(localhost:4324。ファミリー各リポで固定・4321 は未設定プロジェクト用に空けている)
npm run build    # 本番ビルド
npm run preview  # ビルド結果のプレビュー
npm run lint     # oxlint(correctness ルール。warning でも止める)
npm run format   # oxfmt で整形(.ts/.js/.json 等。.astro / .md / .yml / .css / .html / wrangler.jsonc は対象外。ADR 0028)
npm run format:check # oxfmt の差分検査
npm run check    # Astro 型チェック
npm run check:tokens # デザイントークンの規約
npm run check:sources # 公式解説の書名が正本と 5 つの写し先で一致しているか
npm run test:gate # テストの合否を決める判定器(scripts/assert-test-*.mjs)のテスト
npm run test:hooks # .claude/hooks/ の回帰テスト(下限つき)
npm run test:content # check:sources の回帰テスト(下限つき)
npm run test:workflows # .github/workflows/ の判定・配線と、VRT の撮影対象・設定の回帰テスト(下限つき)
npm run test:e2e # Playwright(a11y + 機能テスト。要: 先に npm run build)
npm run vrt      # ビジュアルリグレッションテスト(現 dist を撮影・比較。権威ある比較は CI、後述)
```

`lint` から `test:workflows` までのうち、整形する `format` 以外は CI の「Build site」に含まれる。required check は「Build site」と「Playwright E2E」(ADR 0032)。

### workflow・検査・テストを変えるとき(`test:workflows` / `test:content` / `test:hooks`)

- workflow には、壊れても job が緑のまま、通知・purge・検査だけが消えるものがある。変える前に、対応する `scripts/__tests__/*.test.mjs` の冒頭と該当箇所のコメントを読む
- workflow の `run:` を取り出して走らせるテストに、数値や条件を書き写さない(例外は各テストのコメントにある)
- `ci-summary.yml` は workflow 全体をテストが固定している。`run:` を変えるときは `scripts/__tests__/fixtures/ci-summary/notify-run.sh` もコピーで直し(手で書き写さない)、それ以外を変えるときはテストの期待値を直す
- **テストを足したら下限も上げる。** `test:workflows` と `test:content` は、`package.json` の下限と、相手側の口のテストにある定数の両方を直す。新しいファイルに足すときは、相手側の口にあるファイル一覧と、テストを数える対象も直す(場所は [`docs/test-gates.md`](docs/test-gates.md)。数える対象に足さないと、下限を上げ忘れても赤にならない)。`test:hooks` の下限には対になる定数が無く、上げ忘れても赤にならない
- `test:workflows` と `test:content` のテストは、ループで登録せず、行頭の `test(` で 1 件ずつ書く。ループで足した分は下限の検査に数えられず、赤にもならない
- **配線の検査は、守る対象と違う口に置く。** 同じ口に置くと、ステップごと消されたときに検査も走らない。VRT の撮影を見張る検査も `vrt/` の中に置かない(VRT が走ったときしか働かない)
- workflow の YAML のマージキー・トリガー・読みが食い違いうる書き方の判定は `scripts/__tests__/workflow-yaml.mjs` にある。各テストは写しを持たずに import する
- 下限・判定器(`scripts/assert-test-*.mjs`)・`build.yml` のステップには、弱めても CI が赤にならない形がある。変える前に [`docs/test-gates.md`](docs/test-gates.md) を読む
- `e2e/` のテストを変える・足すときは、同じファイルのコメントを先に読む(全ページを両テーマ・2 つの幅で見る理由、違反の allowlist を置かない理由、検索で 0 件を確かめる語の選び方など)

## 法令・ガイドの値

**このサイトでは URL と識別子そのものが商品**なのに、別の実在するページを指す誤りは、既存の検査では見つからない。e-Gov の法令 ID は 1 文字違うだけで別の実在法令を指すことがあり、それでも link-check は 200 を受け取り、`astro check` も E2E も通る。`lastVerified` が黙って進めば、stale-check は未確認のページを確認済みと扱う。

- `.claude/hooks/` のガードが見るのは、法令(`src/content/laws/*.md`)の frontmatter の `title`・`order`・`eGovUrl`・`url`・`lastVerified`・`publishedAt`・`retrievedAt` と、法令とページ(`src/pages/**/*.astro`)にある URL・法令 ID(`edu-evidence.org` と `schema.org` の URL は、サブドメインも含めて除く。ただし、ページで定数から組み、定数の中身を決められないものは除けない)。Edit・Write では、値の変化を見つけると確認を出す(ブロックではない)。Bash では、書き換えの形のコマンドに事前の確認を出し、走った後に値の変化を知らせる(取り消しはしない)。`run_in_background` の Bash では、事後の照合が効かない
- **確認が出なくても、値が変わっていない証拠にはならない。** 本文の取得日と、出典節・`summary` の書名は見ない。Edit・Write では、同じファイルの中で値の組み合わせだけが変わる編集(本文やページの 2 つのリンク先の入れ替え、`publishedAt` を別の解説へ移す)と、Write での新規作成を見つけない。読む書き方の目安と、見えないことがある変化の例は `pre-edit-frontmatter-immutable.cjs` の冒頭にある。Bash で取りこぼす形は `bash-frontmatter-guard.cjs` の冒頭にある
- **確認に並んだ値が、全部変わったとは限らない。** 法令の frontmatter のキーは、変わっていない値も含めて全部、項目の名前つきで並ぶ。URL・法令 ID は、名前を決められないもの、同じ名前で値の違うもの、名前だけが変わったもの(書名やリンクの文字を変え、別の URL も変えたとき)が、変わっていなくても並ぶ。解説を足すか消すと、後ろの項目の番号(`#N`)がずれる。ページで `${定数}/…` に使う定数の名前と同じ語を、コメントなど別の形で書き足すか消すと、その定数で組む URL が、触っていないものも並ぶことがある。本物の変化が混ざることもあるので、`before` と `after` を 1 本ずつ照らす
- `lastVerified` を動かしてよい条件と棚卸しの手順は [`docs/freshness-audit.md`](docs/freshness-audit.md)

### 公式解説の書名(`check:sources`)

- 書名の正本は frontmatter の `officialExplanations[].title`。本文末尾の `## 出典` 節・frontmatter の `summary`・法令 md の本文・トップの Highlights(`src/pages/index.astro`)・`src/data/*.ts` ほか `src/` 全体にも、独立して写されている。**書名を変えたら写しも全部直す。** `check:sources` が緑でも、そろった証拠にはならない(出典節と Highlights の外では、発行元名を括弧の直前に置かない写しを見ない)
- Highlights の代表解説を変えるときは、`officialExplanations` の並び順を先に変える(トップの配列を直接書き換えない。ADR 0009・0026)
- `check:sources` が照合する引用(出典節では全部、ほかでは発行元名を括弧の直前に隙間なく置いたもの)で、`officialExplanations` に載せない名前には、引用と同じ範囲に `body-only:` マークを置く。照合しない引用に置いたマークは赤になる。例外の一覧を別ファイルに作らない。書き方は [`CONTRIBUTING.md`](CONTRIBUTING.md) の「開発環境」

## 対象法令 — 12 法令

一覧は [`README.md`](README.md) の「対象法令」。並びは現場照会頻度順。法令を足す・減らすときは、[`docs/test-gates.md`](docs/test-gates.md) の「書名の照合」を先に読む(E2E にある法令の件数の下限は固定値なので、足したら一緒に上げる)。今後の追加候補: 子どもの権利条約、判例。

## ビジュアルリグレッションテスト(VRT)

`.github/workflows/vrt.yml` が main と PR を両方ビルドし、同じ環境で撮り比べる(ADR 0023・0027・0034)。ADR 0023 に載る設定値・対象 URL・ポートは導入時のもので、現行の値は `playwright.vrt.config.ts` と `vrt/targets.mjs` にある。ベースラインの PNG はコミットしない。

- **`vrt.yml` が自動で走るのは、`paths` に当たる PR だけ。** `src/content/` や `src/data/` だけの変更では起動しない。限定起動なので required check に含めない(含めると、起動しなかった PR が塞がる)。赤でもマージは止まらず、マージ可否は編集者が判断する。非 major の依存の更新は、多くが VRT の結果が出る前に自動でマージされる
- `paths` の一覧をほかの文書に写さない。除外の否定パターンは、打ち消す相手の肯定パターンより後ろに置く(最後に当たったパターンで決まる)
- ピクセルの一致は VRT、コントラストは `e2e/a11y.spec.ts` が見る。片方が捕まえたものを、もう片方が捕まえるとは限らない
- テンプレートを足したら、`vrt/targets.mjs` に代表 URL を 1 行足す。`/changelog` は入れない(理由は同ファイルの冒頭)
- ベースラインは「main のコード × PR のコンテンツ」で撮る。コンテンツ側の値の描画幅をわざと変えるときは、Actions から VRT を `workflow_dispatch` で `neutral: false` にして手動実行する
- 判定を緩めない・リトライを入れない(ADR 0034)。`threshold`(色差)と `maxDiffPixelRatio`(比率)は別の値なので、「閾値」と一語で書かず、どちらかを名指しする
- `vrt/pages.spec.ts` で `toHaveScreenshot` の引数を上書きしない。実行時の `test.skip`・`emulateMedia` を足さず、`shotOptions` の import 元も差し替えない。比較が効かなくなったり、撮るものが変わったりしても、required check は赤にならない(理由は同ファイルの冒頭)

## ホスティング

Cloudflare Workers の静的アセット配信(Workers Builds が GitHub `main` を監視して自動デプロイ。設定は `wrangler.jsonc`、edu-evidence ADR 0032)。
ドメイン: `law.edu-evidence.org`(`edu-evidence.org` サブドメイン)
セキュリティヘッダー: `public/_headers`
リダイレクト: `public/_redirects`
ボット設定: `public/robots.txt`

`mailto:` が生のアドレスで出るのは不具合ではなく、受容すると決めている(edu-evidence ADR 0032)。

## 連絡先

`law@edu-evidence.org`(個人 Gmail に転送)。具体的な転送先アドレスは Cloudflare Email Routing 管理画面に保持し、リポジトリ・README・docs に記載しない(spam リスク回避)。

## コンテキスト管理

主要な決定と進行状態は会話ではなくファイルに残す(方針は [`docs/context-management.md`](docs/context-management.md)):

- **主要な意思決定** → [`docs/decisions/`](docs/decisions/)(ADR、不変)
- **現在のセッションの作業状態** → `.claude/state/active.md`(git 追跡外)

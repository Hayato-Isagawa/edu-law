// サイト更新履歴の正本データ(docs/decisions/0017)。
// /changelog/(表示)・/rss.xml(配信)・トップ「最近の更新」はここから導出する。
export type ChangeType = "add" | "update" | "fix" | "remove";

export interface ChangelogLink {
  label: string;
  href: string;
}

export interface ChangelogItem {
  type: ChangeType;
  text: string;
  links?: ChangelogLink[];
}

export interface ChangelogEntry {
  date: string;
  items: ChangelogItem[];
}

// dark 変種は必須。-700 系はダーク背景でコントラストが 2.94〜3.53 しかなく、
// 小さい文字(12px)の基準 4.5:1 を満たさない。-400 系で 6.21〜10.31 になる。
export const typeLabel: Record<ChangeType, { label: string; color: string }> = {
  add: { label: "追加", color: "text-emerald-700 dark:text-emerald-400" },
  update: { label: "更新", color: "text-amber-700 dark:text-amber-400" },
  fix: { label: "修正", color: "text-rose-700 dark:text-rose-400" },
  remove: { label: "削除", color: "text-[var(--color-sub)]" },
};

export const changelogEntries: ChangelogEntry[] = [
  {
    date: "2026-12-27",
    items: [
      {
        type: "update",
        text: "労働安全衛生のガイドに、令和10年4月から50人未満の学校でもストレスチェックが義務になることの案内を加えました。カスタマーハラスメント対策のガイドには、文部科学省の学校設置者向けガイドラインと、総務省の通知・ポイント集への案内を加えました",
        links: [
          {
            label: "労働安全衛生管理体制",
            href: "/guides/occupational-safety-health/",
          },
          {
            label: "カスタマーハラスメント対策",
            href: "/guides/customer-harassment/",
          },
        ],
      },
    ],
  },
  {
    date: "2026-12-26",
    items: [
      {
        type: "update",
        text: "こども性暴力防止法のガイドを施行後の内容に改め、関連システムが稼働するまでの代替方策と、当面適用されるガイドラインへの案内を加えました。懲戒・分限処分のガイドでは、文部科学省と総務省の調査へのリンクを令和7年度版に改めました",
        links: [
          {
            label: "こども性暴力防止法",
            href: "/guides/child-sexual-violence-prevention/",
          },
          {
            label: "懲戒・分限処分",
            href: "/guides/disciplinary-disposition/",
          },
        ],
      },
      {
        type: "fix",
        text: "学校事故のガイドから、日本スポーツ振興センターの災害共済給付の制度案内と給付対象範囲のページに辿り着けなくなっていた問題を修正しました。給付金額のページへのリンクも加えました",
        links: [
          { label: "学校事故の補償と責任", href: "/guides/school-accident/" },
        ],
      },
      {
        type: "update",
        text: "働き方改革、非正規の教員、妊娠・出産・育児との両立の 3 つのガイドを、いまの制度と資料に合わせて改めました。勤務時間の上限の指針は令和8年4月から適用されている版へ、部分休業は令和7年10月施行の改正の通知へ案内し、総務省の事務処理マニュアルは最新の版が載る公式ページへのリンクに変えました",
        links: [
          { label: "働き方改革", href: "/guides/work-style-reform/" },
          { label: "非正規の教員", href: "/guides/non-regular-teachers/" },
          {
            label: "妊娠・出産・育児との両立",
            href: "/guides/childcare-work-balance/",
          },
        ],
      },
    ],
  },
  {
    date: "2026-11-25",
    items: [
      {
        type: "fix",
        text: "一度切り替えたライト / ダークの表示を、端末の設定に合わせる状態へ戻せるようにしました。検索を読み込めなかったときの案内も直しました。スマートフォンのメニューでは、テーマの切替に文字を添え、開いたらすぐ検索できるようにしました",
      },
    ],
  },
  {
    date: "2026-11-24",
    items: [
      {
        type: "fix",
        text: "本文のリンクに色を付け、下線をはっきり見えるようにしました。ダークモードの検索結果に白い線が出ていたことも直しました",
      },
    ],
  },
  {
    date: "2026-10-21",
    items: [
      {
        type: "update",
        text: "個人情報保護法ページに、令和8年の改正法についての個人情報保護委員会の案内ページへのリンクを加えました。改正法の条文・概要と、政令・ガイドライン等の検討状況をここからたどれます",
        links: [
          {
            label: "個人情報保護法",
            href: "/laws/personal-information-protection-act/",
          },
        ],
      },
    ],
  },
  {
    date: "2026-10-18",
    items: [
      {
        type: "update",
        text: "いじめ防止対策推進法ページに、文部科学省のいじめ対策の案内ページへのリンクを加えました。通知・事例集・研修資料の一覧をここからたどれます",
        links: [
          {
            label: "いじめ防止対策推進法",
            href: "/laws/bullying-prevention-act/",
          },
        ],
      },
    ],
  },
  {
    date: "2026-10-17",
    items: [
      {
        type: "update",
        text: "教育公務員特例法ページに、令和7年の給特法等改正の施行に向けた文部科学省の通知(2025年9月26日)を加えました",
        links: [
          {
            label: "教育公務員特例法",
            href: "/laws/educational-public-service-special-act/",
          },
        ],
      },
      {
        type: "update",
        text: "児童福祉法ページの令和7年改正の案内に、施行日(面会通信制限は2025年10月20日、一時保護委託者の登録制度は2026年10月1日)を加えました",
        links: [{ label: "児童福祉法", href: "/laws/child-welfare-act/" }],
      },
    ],
  },
  {
    date: "2026-10-06",
    items: [
      {
        type: "update",
        text: "いじめ防止対策推進法ページに令和8年3月の通知を、教育公務員特例法ページに令和7年の給特法等改正の公布通知を加えました",
        links: [
          {
            label: "いじめ防止対策推進法",
            href: "/laws/bullying-prevention-act/",
          },
          {
            label: "教育公務員特例法",
            href: "/laws/educational-public-service-special-act/",
          },
        ],
      },
      {
        type: "add",
        text: "2026年12月25日に施行されるこども性暴力防止法について、こども家庭庁・文部科学省などの公的な情報の所在をまとめたガイドを公開しました。場面から探すにも「児童生徒への性暴力の防止」を加えました",
        links: [
          {
            label: "こども性暴力防止法",
            href: "/guides/child-sexual-violence-prevention/",
          },
        ],
      },
    ],
  },
  {
    date: "2026-10-05",
    items: [
      {
        type: "update",
        text: "著作権法ページの講習会資料(10月末で掲載終了)を、文化庁が常設で公開している教員向け資料『学校における教育活動と著作権』に差し替えました",
        links: [{ label: "著作権法", href: "/laws/copyright-act/" }],
      },
      {
        type: "update",
        text: "著作権法ページに運用指針の正誤情報の掲載先を、児童虐待防止法ページに手引き概要の版を書き添えました",
        links: [
          { label: "著作権法", href: "/laws/copyright-act/" },
          {
            label: "児童虐待防止法",
            href: "/laws/child-abuse-prevention-act/",
          },
        ],
      },
    ],
  },
  {
    date: "2026-10-04",
    items: [
      {
        type: "update",
        text: "カスタマーハラスメント対策のガイドで、義務化の施行を「予定」としていた記述を、2026年10月1日の施行に合わせて更新しました",
        links: [
          {
            label: "カスタマーハラスメント",
            href: "/guides/customer-harassment/",
          },
        ],
      },
    ],
  },
  {
    date: "2026-09-18",
    items: [
      {
        type: "update",
        text: "著作権法ページの著作権講習会の講義資料を、令和8年度版(2026年8月・授業目的公衆送信補償金制度の活用と留意点)に差し替えました",
        links: [{ label: "著作権法", href: "/laws/copyright-act/" }],
      },
      {
        type: "fix",
        text: "教育機会確保法ページのリーフレット「『教育機会確保法』って何?」のリンク先を、文部科学省の通知一覧が現在案内している URL に揃えました(内容は同じ発出のものです)。地方公務員法ページの総務省「地方公務員制度等」の案内文も、掲載されている項目名に合わせて直しました",
        links: [
          {
            label: "教育機会確保法",
            href: "/laws/education-opportunity-assurance-act/",
          },
          { label: "地方公務員法", href: "/laws/local-public-service-act/" },
        ],
      },
    ],
  },
  {
    date: "2026-09-17",
    items: [
      {
        type: "update",
        text: "教育機会確保法ページに、不登校児童生徒への支援に関する文部科学省の通知 2 本(令和5年11月・令和6年8月)への入口を加えました",
        links: [
          {
            label: "教育機会確保法",
            href: "/laws/education-opportunity-assurance-act/",
          },
        ],
      },
    ],
  },
  {
    date: "2026-09-16",
    items: [
      {
        type: "update",
        text: "学校教育法ページに、幼稚園と特別支援学校幼稚部の職員による虐待の通告義務(令和7年10月施行)についての公式ガイドラインへの入口を加えました",
        links: [{ label: "学校教育法", href: "/laws/school-education-act/" }],
      },
    ],
  },
  {
    date: "2026-09-15",
    items: [
      {
        type: "add",
        text: "印刷用のスタイルを追加しました。法令ページやガイドを印刷すると、ナビゲーションを省き、外部リンクの URL を併記した配布用の体裁になります",
      },
    ],
  },
  {
    date: "2026-08-29",
    items: [
      {
        type: "fix",
        text: "トップページの一覧に並ぶ省庁ラベル(MEXT・CFA)が、うすい下地に沈んで読みづらかったのを直しました",
      },
      {
        type: "update",
        text: "児童虐待防止法ページで案内するこども家庭庁の手引きを、令和7年12月に全部改正された最新版に差し替えました。あわせて文部科学省の手引き案内と大臣メッセージを現行のものに揃え、令和7年4月に成立した改正児童福祉法の案内も加えました",
        links: [
          {
            label: "児童虐待防止法",
            href: "/laws/child-abuse-prevention-act/",
          },
        ],
      },
    ],
  },
  {
    date: "2026-08-26",
    items: [
      {
        type: "update",
        text: "トップページで、対象の全 12 法令それぞれの代表的な公式解説を一覧できるようにしました。これまでは 7 法令ぶんしか出ていませんでした",
      },
      {
        type: "fix",
        text: "トップページの児童福祉法の代表解説を、その法令ページに載っている公式案内に差し替えました。トップで見た資料を法令ページで探せるようになります",
        links: [{ label: "児童福祉法", href: "/laws/child-welfare-act/" }],
      },
    ],
  },
  {
    date: "2026-08-25",
    items: [
      {
        type: "fix",
        text: "公式解説の名称を、発行元が実際に使っている名称に揃えました。リンク先のページで同じ見出しを探せるようになります。あわせて「子ども基本法」の表記を正式名称の「こども基本法」に直しました",
      },
      {
        type: "update",
        text: "児童福祉法のページに、令和7年4月に成立した改正(一時保護の登録制度、一時保護中の児童への面会通信制限)の公式案内を追加しました。著作権法のページには、授業目的公衆送信補償金制度をまとめた文化庁の案内ページを加えています",
      },
    ],
  },
  {
    date: "2026-08-09",
    items: [
      {
        type: "fix",
        text: "ダークモードで「全19件の場面を見る」ボタンの文字と、更新履歴の「追加・更新・修正」ラベルが背景に沈んで読みづらかったのを直しました。トップページの省庁ラベル(MEXT・CFA)の色も濃くしました",
      },
    ],
  },
  {
    date: "2026-08-08",
    items: [
      {
        type: "fix",
        text: "Safari でお気に入り・ブックマークに登録したときに、サイトのアイコンが出ず空白になっていたのを直しました",
      },
    ],
  },
  {
    date: "2026-08-05",
    items: [
      {
        type: "fix",
        text: "存在しない URL を開いたときに、トップページがそのまま表示されて「見つからなかった」と分からない状態になっていました。専用のページを出すようにしました",
      },
    ],
  },
  {
    date: "2026-08-04",
    items: [
      {
        type: "fix",
        text: "カスタマーハラスメントのガイドから、厚生労働省の対策企業マニュアルに辿り着けなくなっていた問題を修正しました",
        links: [
          {
            label: "カスタマーハラスメント",
            href: "/guides/customer-harassment/",
          },
        ],
      },
    ],
  },
  {
    date: "2026-07-18",
    items: [
      {
        type: "add",
        text: "サイト内の法令・ガイド・場面をキーワードで検索できるようにしました",
      },
      {
        type: "fix",
        text: "ダークモードの検索ページで、検索アイコン・案内文字・入力欄・検索結果が背景に沈んで読みづらかった問題を修正しました",
        links: [{ label: "検索", href: "/search/" }],
      },
    ],
  },
  {
    date: "2026-07-15",
    items: [
      {
        type: "update",
        text: "SNS やチャットでリンクを共有したときのプレビュー画像を、姉妹サイト共通のデザインに刷新しました",
      },
    ],
  },
  {
    date: "2026-07-12",
    items: [
      {
        type: "add",
        text: "「このサイトについて」(about)に運営者の紹介(元小学校教諭・現場経験約 10 年)を追加しました。誰が整理しているサイトかを確認できます",
        links: [{ label: "このサイトについて", href: "/about/" }],
      },
    ],
  },
  {
    date: "2026-06-24",
    items: [
      {
        type: "add",
        text: "「このサイトについて」(about)に、姉妹サイト(EduEvidence JP・EduWatch JP)との関係を「1 本の木」として紹介する説明を追加しました",
      },
    ],
  },
  {
    date: "2026-06-22",
    items: [
      {
        type: "add",
        text: "メニューに姉妹サイトへの導線を追加しました。教育エビデンスの EduEvidence JP と教育ニュースの EduWatch JP へ、サイト内から直接たどれます",
      },
    ],
  },
  {
    date: "2026-06-18",
    items: [
      {
        type: "add",
        text: "「学校の保健・安全」の場面カテゴリを新設し、感染症対策・健康診断と学校安全計画・危機管理から、学校保健安全法と文部科学省の公式解説を引けるようにしました",
        links: [
          { label: "場面から探す", href: "/scenes/#school-health-safety" },
        ],
      },
    ],
  },
  {
    date: "2026-06-17",
    items: [
      {
        type: "add",
        text: "「不登校への対応」の場面を新設し、教育機会確保法のページを法令一覧に追加しました。不登校児童生徒への対応について、教育機会確保法に基づく国・学校の責務と、文部科学省の基本指針・支援通知の所在を 1 ページで確認できます",
        links: [
          { label: "不登校への対応", href: "/scenes/#students" },
          {
            label: "教育機会確保法",
            href: "/laws/education-opportunity-assurance-act/",
          },
        ],
      },
    ],
  },
  {
    date: "2026-06-15",
    items: [
      {
        type: "update",
        text: "サイトの構成を見直し、いじめ・保護者対応・著作物の授業利用・公務災害・働き方などの「場面」から、関連する法令と公式解説・ガイドを引ける「場面から探す」を新設しました。困りごとから必要な情報にたどり着きやすくしました",
        links: [{ label: "場面から探す", href: "/scenes/" }],
      },
    ],
  },
  {
    date: "2026-06-11",
    items: [
      {
        type: "update",
        text: "サイトの更新を追いやすく改善しました。トップページに「最近の更新」を追加し、RSS フィードは更新履歴(何が変わったか)を配信する方式に変更し、更新履歴の各項目に該当ページへのリンクを追加しました",
      },
    ],
  },
  {
    date: "2026-06-10",
    items: [
      {
        type: "update",
        text: "「教師を守る」のガイド 10 本を「保護者・外部への対応」「心身の健康と安全」「勤務条件と身分」の 3 グループに整理しました。入口ページとガイド一覧の両方で、目的のガイドを見つけやすくしました",
        links: [
          { label: "教師を守る", href: "/scenes/" },
          { label: "ガイド一覧", href: "/guides/" },
        ],
      },
    ],
  },
  {
    date: "2026-06-09",
    items: [
      {
        type: "update",
        // body-only: いじめの重大事態の調査に関するガイドライン
        text: "いじめ防止対策推進法ページで案内する文部科学省『いじめの重大事態の調査に関するガイドライン』を、最新の令和6年8月改訂版に更新しました",
        links: [
          {
            label: "いじめ防止対策推進法",
            href: "/laws/bullying-prevention-act/",
          },
        ],
      },
      {
        type: "update",
        text: "児童虐待防止法ページで案内する文部科学省『学校・教育委員会等向け虐待対応の手引き』を、最新の令和8年5月改訂版に更新しました",
        links: [
          {
            label: "児童虐待防止法",
            href: "/laws/child-abuse-prevention-act/",
          },
        ],
      },
    ],
  },
  {
    date: "2026-06-08",
    items: [
      {
        type: "add",
        text: "保護者対応をめぐる自治体の動向に、川崎市・北海道七飯町の各教育委員会の公式情報への導線を追加しました。東京都とあわせて、家庭・地域と学校の関係づくりに関する各自治体の指針を確認できます",
        links: [{ label: "保護者対応", href: "/guides/parent-response/" }],
      },
    ],
  },
  {
    date: "2026-05-28",
    items: [
      {
        type: "add",
        text: "教育基本法のページを法令一覧に追加しました。教育の目的・理念や国・地方公共団体の責務など教育の基本について、文部科学省『教育基本法資料室へようこそ！』の公式解説や e-Gov 法令本文への入口を 1 ページで確認できます",
        links: [{ label: "教育基本法", href: "/laws/basic-act-on-education/" }],
      },
    ],
  },
  {
    date: "2026-05-27",
    items: [
      {
        type: "add",
        text: "学校保健安全法のページを法令一覧に追加しました。健康診断・感染症による出席停止・学校環境衛生(学校保健)や、学校安全計画・危機管理マニュアル(学校安全)について、文部科学省の公式解説や e-Gov 法令本文への入口を 1 ページで確認できます",
        links: [
          {
            label: "学校保健安全法",
            href: "/laws/school-health-and-safety-act/",
          },
        ],
      },
      {
        type: "add",
        text: "地方公務員法のページを法令一覧に追加しました。公立学校の教員を含む地方公務員の任用・給与・分限・懲戒・服務などの根本基準について、総務省「地方公務員制度等」の公式解説や e-Gov 法令本文への入口を 1 ページで確認できます",
        links: [
          { label: "地方公務員法", href: "/laws/local-public-service-act/" },
        ],
      },
      {
        type: "add",
        text: "教育公務員特例法のページを法令一覧に追加しました。研修・資質向上(令和4年改正の研修記録、免許更新制の発展的解消)をめぐる文部科学省の指針・ガイドラインや e-Gov 法令本文への入口を 1 ページで確認できます",
        links: [
          {
            label: "教育公務員特例法",
            href: "/laws/educational-public-service-special-act/",
          },
        ],
      },
      {
        type: "update",
        text: "「子供への指導・対応」を独立したページにまとめ、「教師を守る」と対になる入口にしました。トップの 2 つの入口が同じ動きで開き、目的の一覧へたどり着きやすくなりました",
        links: [{ label: "子供への指導・対応", href: "/scenes/#students" }],
      },
    ],
  },
  {
    date: "2026-05-26",
    items: [
      {
        type: "add",
        text: "「教職員へのカスタマーハラスメント対策と雇用主の措置義務をめぐる公的な情報」ガイドページを公開しました。ハラスメント防止が事業主(公立学校では設置者)の雇用管理上の措置義務であること、2026年10月に施行が予定されるカスタマーハラスメント対策の義務化について、厚生労働省・総務省・e-Gov 等の公的な情報の所在を 1 ページで確認できます",
        links: [
          {
            label: "カスタマーハラスメント対策",
            href: "/guides/customer-harassment/",
          },
        ],
      },
      {
        type: "add",
        // body-only: 学校における労働安全衛生管理体制の整備のために(第3版)
        text: "「学校の労働安全衛生管理体制(衛生管理者・産業医ほか)をめぐる公的な情報」ガイドページを公開しました。衛生管理者・産業医・衛生委員会・衛生推進者の選任や面接指導・ストレスチェックの体制について、文部科学省『学校における労働安全衛生管理体制の整備のために(第3版)』・e-Gov 等の公的な情報の所在を 1 ページで確認できます",
        links: [
          {
            label: "労働安全衛生管理体制",
            href: "/guides/occupational-safety-health/",
          },
        ],
      },
      {
        type: "add",
        // body-only: 会計年度任用職員制度の運用に係る事務処理マニュアル
        text: "「非正規の教員(臨時的任用・会計年度任用)の任用と勤務条件をめぐる公的な情報」ガイドページを公開しました。臨時的任用職員・会計年度任用職員の任用・勤務条件・給付について、総務省『会計年度任用職員制度の運用に係る事務処理マニュアル』・文部科学省・e-Gov 等の公的な情報の所在を 1 ページで確認できます",
        links: [
          { label: "非正規の教員", href: "/guides/non-regular-teachers/" },
        ],
      },
      {
        type: "add",
        // body-only: 地方公務員 両立支援パスポート
        text: "「教員の妊娠・出産・育児と仕事の両立をめぐる公的な情報」ガイドページを公開しました。産前産後休暇・育児休業・部分休業などの制度について、総務省『地方公務員 両立支援パスポート』・e-Gov 等の公的な情報の所在を 1 ページで確認できます",
        links: [
          {
            label: "妊娠・出産・育児との両立",
            href: "/guides/childcare-work-balance/",
          },
        ],
      },
      {
        type: "add",
        text: "「教師を守る」入口ページを公開しました。保護者対応・メンタルヘルス・公務災害・働き方改革・懲戒分限処分・学校事故の各ガイドへの導線を 1 ページにまとめ、教師自身を守る制度の入口をまとめて見渡せます",
        links: [{ label: "教師を守る", href: "/scenes/" }],
      },
    ],
  },
  {
    date: "2026-05-25",
    items: [
      {
        type: "add",
        text: "「学校管理下の事故の補償と責任をめぐる公的な情報」ガイドページを公開しました。学校管理下で児童生徒が事故にあったときの災害共済給付、文部科学省の学校事故対応指針、関わる法令の所在を 1 ページで確認できます",
        links: [
          { label: "学校事故の補償と責任", href: "/guides/school-accident/" },
        ],
      },
      {
        type: "add",
        text: "「教員の公務災害(認定と補償)をめぐる公的な情報」ガイドページを公開しました。公務上の負傷や過労による疾患の公務災害認定、補償の種類、認定請求の手続について、地方公務員災害補償基金等の公的な情報の所在を 1 ページで確認できます",
        links: [{ label: "公務災害", href: "/guides/occupational-injury/" }],
      },
    ],
  },
  {
    date: "2026-05-24",
    items: [
      {
        type: "add",
        text: "「教員の懲戒・分限処分と不服申立てをめぐる公的な情報」ガイドページを公開しました。懲戒・分限処分の状況や各自治体の処分基準、不利益処分を受けたときの人事委員会への審査請求について、文部科学省・総務省・人事委員会等の公的な情報の所在を 1 ページで確認できます",
        links: [
          {
            label: "懲戒・分限処分",
            href: "/guides/disciplinary-disposition/",
          },
        ],
      },
      {
        type: "update",
        text: "トップページとガイド一覧を「子供への指導・対応」「教師を守る」の 2 つの入口に整理しました。目的に合わせて、関連法令と公的な支援のどちらの入口から探すかを選べます",
        links: [{ label: "ガイド一覧", href: "/guides/" }],
      },
      {
        type: "add",
        text: "「教員の長時間労働と働き方改革をめぐる国の方針」ガイドページを公開しました。勤務時間の上限に関する指針・給特法・取り組み事例など、働き方改革をめぐる公的な方針と資料の所在を 1 ページで確認できます",
        links: [{ label: "働き方改革", href: "/guides/work-style-reform/" }],
      },
      {
        type: "add",
        text: "「教員のメンタルヘルスと休職・復職をめぐる公的な支援と相談先」ガイドページを公開しました。心の不調による休職・復職、ストレスチェック、公務災害の認定について、文部科学省・厚生労働省・地方公務員災害補償基金等の公的な支援と相談先の所在を 1 ページで確認できます",
        links: [
          {
            label: "メンタルヘルスと休職・復職",
            href: "/guides/teacher-mental-health/",
          },
        ],
      },
      {
        type: "add",
        text: "「保護者対応をめぐる公的な支援と相談先」ガイドページを公開しました。保護者からの過剰な苦情や不当な要求について、文部科学省・教育委員会・スクールロイヤー等の公的な支援と相談先の所在を 1 ページで確認できます",
        links: [{ label: "保護者対応", href: "/guides/parent-response/" }],
      },
    ],
  },
  {
    date: "2026-05-21",
    items: [
      {
        type: "add",
        text: "「日本の法令階層」ガイドページを公開しました。法律から告示・通達までの 7 種別を、制定主体・根拠条文・e-Gov 法令検索リンクとあわせて整理しました。教師が現場で出会う通知・指針・指導要領が法体系のどこに位置するかを確認できます",
        links: [{ label: "日本の法令階層", href: "/guides/legal-hierarchy/" }],
      },
    ],
  },
];

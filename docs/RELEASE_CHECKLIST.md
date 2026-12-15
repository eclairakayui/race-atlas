# Phase 8.2 公開前の品質確認

## データ更新記録

表示する日付は、開催情報を収録した更新記録に基づく。中央・地方ダートグレードは2026年12月14日、地方独自重賞・海外は12月15日（日本時間）。データ更新時にローカルの各区分の記録と照合レポートを確認し、`src/atlas/catalog-updates.ts` の年度別情報を更新する。フッターは対象年度に記録された最も新しい日を表示し、パネルには区分別の日付と主な出典を表示する。

## 公開条件

- JRAの利用案内は公式サイトの掲載物の権利と映像等の二次利用を案内している。公開するカタログ項目、リンク方法、出典表示と、元資料の取得・加工・公開に適用される条件を提供元ごとに確認する。iCalendar・PDF・HTMLの原本は作業用キャッシュで扱う。 [JRA ご利用に際して](https://www.jra.go.jp/use/) · [JRA資料の収録記録](DATA_SOURCES.md)
- NARの利用規約には、掲載情報の転載・複製に関する制限とリンク時の案内がある。FAQは競走成績等の二次利用と提供契約の相談窓口を案内している。公開先と提供項目が決まった段階で、整理した開催情報の公開可否、個別資料へのリンク、必要な手続きを確認する。 [NAR利用規約](https://www.keiba.go.jp/terms.html) · [NAR 二次利用FAQ](https://www.keiba.go.jp/qa.html)
- 海外競走の条件・参考日程と、詳細に掲載する選定用の海外遠征出走記録について、JRAおよび各開催主催者の条件を確認する。JBISとJRA-VANはPhase 7.1では調査対象。いずれも閲覧や個人利用とデータの加工・再配布に異なる条件がある。戦績の試行原本・正規化JSON・実績統計JSONはローカルで保持する。 [海外の資料・収集手順](OVERSEAS_COLLECTION.md) · [JBIS 利用規約](https://www.jbis.or.jp/terms/) · [JRA-VANの再配布案内](https://developer.jra-van.jp/t/topic/899) · [戦績情報源の調査](ROTATION_DATA_SOURCES.md)

この確認は公開許諾の取得とは別工程。公開予定の項目と出典、提供形式、利用条件を記録してから配信する。

## 本番ビルドの再現

Node.jsと既存の依存関係で `npm run build` を実行する。Windows PowerShellでChromeの本番確認を実行する手順は以下のとおり。

```powershell
$env:ATLAS_PRODUCTION = '1'
$env:ATLAS_BROWSER = 'chrome'
npm.cmd run test:browser -- release-quality --workers=2
```

テスト内のローカル静的サーバーは `dist/` を `/race-atlas/` 配下でファイルとして配信する。ルート書き換えやSPAフォールバックは使わない。成果物のファイル構成・カタログの一致・作業用ファイルの混入を確認し、ブラウザーでは直接URL、リロード、操作、PNG出力を検証する。

## Phase 8.2の検証結果

| 環境 | 結果 |
| --- | --- |
| Chrome | 開発サーバーで18件、本番ビルドで5件成功 |
| Edge | 本番ビルドで5件成功 |
| iPhone相当 | Chrome・Edgeのタッチエミュレーションで375×812pxの縦向きと844×390pxの横向きを確認 |
| Firefox・WebKit・iPhone実機 | 検証環境なし |

本番ビルドでは、サブディレクトリでのアセット読み込み、直接URL・再読み込みと不正なパラメーター、検索と詳細、クリップボード失敗時の手動コピー、出典リンク、見出しの固定を確認した。190競走のPNGはChromeのPCで1231×8192px。タッチエミュレーションでの保存、縮小再試行、再試行時のエラー表示も検証した。

ローカルの静的サーバーでの単発計測（ネットワーク速度制限なし）。ホバーは表示待ちの130msを含む。フィルター変更は地方独自重賞と海外競走の表示を変更する2操作の合計。

| 環境 | 初回表示 | カテゴリー切り替え | フィルター変更 | 検索 | ホバー |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome | 916ms | 123ms | 322ms | 159ms | 388ms |
| Edge | 1882ms | 201ms | 394ms | 203ms | 460ms |

190競走の格付けバッジの文字と背景のコントラスト比は最小5.93:1。本番成果物は2,481,038バイト、個別にgzip圧縮した合計は198,335バイト。614競走・152接続・92路線と所属を含むカタログは変更前とバイト単位で一致した。成果物にPhase 7.1の生戦績・試行データ・作業用キャッシュは含まれていない。カードの詳細・主要海外競走の判定で使うPhase 5の遠征実績データは従来どおりクライアントに含まれるため、カタログと併せて公開条件を確認する。

## v1.0.0 公開チェックリスト

- [x] バージョン、変更履歴、リリースノート草案、コンパスSVG・PNG、Apple Touch Icon、1200×630px OGP画像を整備した。
- [x] Python 42件、Vitest 58件、Playwright開発版（Chrome）18件、本番ビルドの静的配信（Chrome・Edge）各5件が成功した。375px縦向き・844px横向きのタッチエミュレーション、URL、設定保存、PNG、公開URLを設定した場合のOGPを確認した。
- [x] 型チェック、本番ビルド、カタログ検証、`npm run validate:release` が成功した。カタログのSHA-256は実装前と同じ `04e97cb5a0c32f39398685d5cba9607094830a5c1e1def5fab53653050c1102c`。
- [ ] 公開データの範囲、加工・再配布・個別リンクの条件、必要な許諾を提供元ごとに確定する。条件が未確定のデータを含むリポジトリとサイトは公開しない。 [提供元別の確認結果](PUBLIC_DATA_REVIEW.md)
- [x] 独自ソースコードにオープンソースライセンスを付与しない方針をREADMEに反映。配信する依存ライブラリのライセンス文面を `third-party-notices.txt` に同梱する。
- [ ] GitHubのオーナー、`race-atlas` のリポジトリ、公開範囲を決める。ローカルGitは初回コミット前でリモートなし。Git作者は利用者が決める。
- [ ] Firefox・Safari/WebKit・iPhone実機を確認する。iOSのダウンロードとクリップボードを重点的に確認する。
- [ ] GitHubの実環境でActions、公開URL、HTTPS、共有プレビューを確認した後、リリースノートにURLと日付を追記して `v1.0.0` を発行する。

## GitHub Pagesの設定

1. 上記の公開範囲を決め、正式なGitHubリポジトリと既定ブランチ `main` を用意する。最初の公開リポジトリへのpushの前に、`git status --short`、`git diff --cached --name-only`、`npm run validate:release` で追加対象を確認する。
2. リポジトリの **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選ぶ。Actionsが許可され、`github-pages` 環境から `main` を配信できることを確認する。ビルドは `contents: read`、配信ジョブは `pages: write` と `id-token: write` を使う。 [GitHub Pagesの公式手順](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
3. 公開承認後に限り、承認された `catalog.json` と `overseas-years.json` を `release-data/` に配置する。**Settings → Secrets and variables → Actions → Variables** で `ATLAS_APPROVED_DATA_SHA256` に2ファイルの承認済みSHA-256を設定し、`RACE_ATLAS_PUBLISH` を `true` にする。次回の公開データ更新も内容とハッシュを再承認する。
4. **Actions → GitHub Pages → Run workflow** から `main` を選ぶか、以降は `main` の更新で実行する。承認済みハッシュとの一致、テストと公開検査に成功した `dist/` を配信する。`configure-pages` の実URLからcanonical、OGP画像とTwitter Cardの絶対URLを生成する。

完全データのローカル閲覧には `npm run dev` または `npm run build` を使う。公開候補のローカル検証はPowerShellで以下を実行する。最後のコマンドは、利用可能なChromeを使う場合の例。

```powershell
npm.cmd run data:public:candidate
$env:ATLAS_RELEASE_DIR = '.jra-work/public-candidate'
npm.cmd run build:public
npm.cmd run validate:release
$env:ATLAS_PRODUCTION = '1'
$env:ATLAS_PUBLIC_BUILD = '1'
$env:ATLAS_BROWSER = 'chrome'
npm.cmd run test:browser -- release-quality --workers=2
```

`ATLAS_PUBLIC_URL` を設定しないビルドには、canonicalとOGP画像の絶対URLを埋め込まない。公開データが未承認・未配置のリポジトリでは、単体テスト・公開用型チェック・リポジトリ監査のみを実行できる。

## 公開リポジトリの範囲

ソース、ロゴ、公開承認後のカタログと年度別集計、スキーマ、更新・分析コード、架空データのテストと運用文書を公開候補に含める。`data/` の作業用データは、独自の海外重要度ポリシーを除きGit対象外。公式原本、生戦績、取得記録、照合・補正、詳細レポート、作業用スクリーンショット、認証情報・鍵・環境変数、テストやビルドの出力もローカルに保持する。`.gitignore` と `validate:release` で確認する。

## Phase 8.3.1の検証結果

- 完全データのSHA-256はPhase 8.3と一致。公開候補とも、614競走・614年度別情報・152接続・92路線・1,362所属の件数が一致し、競走ID・接続・所属のキーも一致した。
- 完全データなしの公開候補ファイル一式から型チェックと本番ビルドが成功した。公開候補の海外集計に個票の項目を加えた場合と、公開データが未配置の場合は、公開データ検証で拒否された。
- Python 42件、Vitest 60件、公開候補の静的配信でChrome・Edge各5件が成功した。リポジトリ候補と `dist/` を検査し、対象外の原本・生戦績・個別遠征記録と、検査対象パターンに該当する秘密情報・個人連絡先の混入は検出されなかった。
- GitHub Actionsは設定と配信前条件をローカルで確認した。GitHub上の配信、Firefox、Safari／WebKit、iPhone実機の検証は公開前の確認事項とする。

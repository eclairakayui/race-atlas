# Race Atlas

Race Atlas は、中央・地方・海外の競走を開催時期と距離別に閲覧できる競馬路線図です。v1.0.0の2027年カタログには、中央210件、地方ダートグレード46件、地方独自重賞274件、海外84件の計614競走と、152件の接続情報を収録しています。基本12カテゴリーとテーマ別67路線から閲覧できます。当面は個人利用版として運用します。Race AtlasはJRA・NAR・海外競馬主催者の公式サービスではありません。

## 開発環境

画面はReact・TypeScript・Vite、データはJSON、取得・加工はPythonを使用しています。アプリの開発にはNode.js 24以上とnpmが必要です。データ更新にはPython 3.12以上が必要です。JRA資料の取り込みとPythonテストでは `python -m pip install -r requirements-jra.txt` で依存関係を用意します。

```sh
npm ci
npm run dev
```

依存関係の初回セットアップ後は `npm run dev` で起動できます。Viteが表示するURLを開きます。

初期画面は古馬芝牡馬・混合です。牡馬・混合カテゴリーからは牝馬限定と確認できる競走を除きます。月を縦、開催距離を横に並べたマトリクスをスクロールして閲覧します。PC ではカードにポインターを重ねると前走・次走候補が表示されます。スマートフォンではカードをタップすると関連競走、開催条件、公式資料を確認できます。

地方競走の初期表示はダートグレード競走のみです。「地方独自重賞を含める」を選ぶと、地方独自重賞も表示対象になります。地方重賞のテーマでは所属競走を直接表示します。「開催地区」で複数地区を選べます。過年度の参考競走は参考表示フィルターで切り替えられます。

「競走名を検索」では、現在の絞り込みに関わらず正式名・略称・別名・旧称・海外の現地名で検索できます。全角・半角や英字の大文字・小文字は同じ名前として扱います。候補を開くと基本カテゴリーに移動し、該当カードと競走詳細を表示します。絞り込みで隠れていたカードは詳細を閉じるまで一時表示します。

格付けフィルターでは、OPとリステッド競走が初期状態で非表示です。両方を個別に表示できます。閲覧年度、基本カテゴリー・テーマ、表示フィルターはブラウザーに保存されます。「リセット」は表示フィルターを初期値に戻します。共有URLを開いた際はURLの有効な指定が優先され、共有URLを開いた時点では保存済み設定に上書きしません。

| 開く画面 | URLの例 |
| --- | --- |
| 古馬ダート牡馬・混合 | `?year=2027&category=adult-dirt` |
| 3歳ダート三冠 | `?year=2027&theme=theme-dg-classic` |
| ジャパンダートクラシック詳細 | `?year=2027&race=nar-0033` |

「共有URLをコピー」で開催区分・国や地区・格付け・参考表示なども含めたURLを取得できます。競走詳細にも共有ボタンがあります。「PNG保存」は表示対象の全競走をスクロール範囲外も含めて描画し、年度・路線名・凡例付きの画像をダウンロードします。出力はデスクトップ相当の幅で、ブラウザー側で生成します。

| コマンド | 用途 |
| --- | --- |
| `npm run dev` | 開発サーバーを起動 |
| `npm test` | Vitest を一度実行 |
| `npm run test:watch` | 変更時にテストを再実行 |
| `npm run test:browser` | Playwright でデスクトップとスマートフォン相当を検証 |
| `npm run typecheck` | アプリ、検証 CLI、テストを型チェック |
| `npm run validate:data` | `data/catalog.json` の構造と参照整合性を確認 |
| `npm run validate:release -- --repo-only` | Git追加候補の作業用データ・秘密情報・連絡先の混入検査 |
| `npm run data:public:candidate` | ローカルの完全データから公開候補を `.jra-work/` 内に生成 |
| `npm run build:public` / `npm run validate:release` | 公開データからビルドし、配信ファイルと公開用カタログを確認 |
| `npm run validate:data -- path/to/catalog.json` | 指定したカタログ全体を検証 |
| `npm run build` | 型チェック後に静的ファイルを `dist/` に出力 |
| `npm run preview` | ビルド結果をローカルで確認 |
| `npm run data:jra:fetch` | 2027 年の公式資料をキャッシュに取得 |
| `npm run data:jra:build` | カタログ候補、差分、照合結果を生成 |
| `npm run data:jra:verify` | 本番カタログと公式一覧を競走単位で照合 |
| `npm run data:nar:fetch` | NAR 年間一覧と照合資料を取得 |
| `npm run data:nar:build` | ダートグレード競走の候補、差分、照合結果を生成 |
| `npm run data:nar:verify` | 本番と NAR・JRA 公式資料を照合 |
| `npm run data:local:fetch` | 全国・各地区の公式資料を取得 |
| `npm run data:local:build` | 地方独自重賞の候補、差分、照合結果を生成 |
| `npm run data:local:verify` | 本番データと地方独自重賞の照合結果を再生成して比較 |
| `npm run data:overseas:fetch` | JRA の海外遠征記録と現地公式資料を取得 |
| `npm run data:overseas:build` | 海外競走・出走実績・候補の差分を生成 |
| `npm run data:overseas:verify` | 本番カタログと出走実績の再生成結果を照合 |
| `npm run data:rotation:normalize-pilot` | 保存済みJRA馬個票から検証用の戦績JSONを生成 |
| `npm run data:rotation:analyze` | 確認済みの実出走と隣接根拠から独立した集計JSONを生成 |
| `npm run data:routes:build` | 路線の候補、差分、確認用レポートを生成 |
| `npm run data:routes:verify` | 本番の路線・所属・接続を照合 |
| `npm run test:data` | Python のオフラインテストを実行 |

## データの更新と取り扱い

競走名、日程、格付け、競走条件はJRAの競馬番組、NARのダートグレード・重賞一覧、各地方・海外主催者の公式番組などから確認しています。海外競走の選定にはJRA・NARの海外遠征記録も使用しています。収録元と更新日は画面の「データと出典」、個別の根拠は競走詳細で確認できます。根拠のある接続を表示しており、実出走頻度の統計は公開していません。 [JRA競馬番組](https://www.jra.go.jp/keiba/program/2027/index.html) · [NARダートグレード](https://www.keiba.go.jp/dirtgraderace/) · [NAR重賞一覧](https://www.keiba.go.jp/gradedrace/schedule.html) · [海外の取得元](docs/OVERSEAS_COLLECTION.md)

開催日・月、競馬場、馬場、距離、格付けは確定値を優先し、過年度の参考値を括弧で示します。当年度の開催未確認、条件未確定、格付け審査待ちはカードのアイコンと競走詳細で確認できます。正式な開催情報は主催者の最新発表を確認してください。 [2026年の参考配置と更新](docs/REFERENCE_PLACEMENTS.md)

更新時は対象区分の `fetch` で公式資料をローカルの `.jra-work/` に取得し、`build` で候補と差分を生成します。各収集手順に従って確認したうえで反映し、`verify` と `npm run validate:data` を実行してください。取得元の利用条件は更新の前にも確認してください。

## ディレクトリ構成

| パス | 内容 |
| --- | --- |
| `src/main.tsx` | React の起動画面 |
| `src/atlas/` | 閲覧カテゴリー、距離区分、マトリクス、競走詳細 |
| `src/domain/` | TypeScript のデータモデルと検証処理 |
| `schemas/` | JSON Schema Draft 2020-12 |
| `data/` | ローカル専用の完全カタログ、競走ID対応表、年度別の資料・補正、路線定義。重要度の手動指定ポリシーのみソースに同梱 |
| `release-data/` | 公開承認後に追加する競走データと海外遠征の年度別集計 |
| `scripts/` | カタログ・公開成果物の検証と、競走情報の取り込み・照合・分析処理 |
| `tests/` | 検証テストとテスト専用の架空データ |
| `docs/` | 仕様、データモデル、ロードマップ |
| `public/`、`branding/` | 公開用ロゴ・アイコン・OGP画像とOGPのSVG原稿 |
| `.github/workflows/` | 本番ビルド、テスト、GitHub Pages配信 |

## ライセンスと公開手順

Race Atlas独自のソースコードには、オープンソースライセンスを付与していません。依存ライブラリは、それぞれのライセンスと著作権表示に従います。第三者資料の転載やデータの再配布は提供元の条件に従います。 [公開データの利用条件](docs/PUBLIC_DATA_REVIEW.md)

公開先はGitHub Pagesを予定しています。利用条件の確認、GitHubの設定、配信の確認手順は[公開チェックリスト](docs/RELEASE_CHECKLIST.md)にまとめています。 [変更履歴](CHANGELOG.md) · [v1.0.0リリースノート草案](docs/RELEASE_NOTES_1.0.0.md)

## ドキュメント

- [基本仕様](docs/SPEC.md)
- [データモデル](docs/DATA_MODEL.md)
- [JRA 公式資料](docs/DATA_SOURCES.md)
- [JRA 収集・更新手順](docs/DATA_COLLECTION.md)
- [NAR 収集・更新手順](docs/NAR_COLLECTION.md)
- [地方独自重賞の資料・更新手順](docs/LOCAL_STAKES_COLLECTION.md)
- [戦績の情報源・利用条件の調査](docs/ROTATION_DATA_SOURCES.md)
- [戦績・実走統計データモデル](docs/ROTATION_MODEL.md)
- [海外競走の収集・更新手順](docs/OVERSEAS_COLLECTION.md)
- [路線体系](docs/ROUTE_TAXONOMY.md)
- [路線分類・再生成](docs/ROUTE_CLASSIFICATION.md)
- [接続の登録方針](docs/CONNECTION_POLICY.md)
- [路線図の操作・実装](docs/ROUTE_VIEWER.md)
- [公開前の品質確認とデータ利用条件](docs/RELEASE_CHECKLIST.md)
- [開発計画](docs/ROADMAP.md)

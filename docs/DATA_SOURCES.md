# JRA データの取得元

対象年度は 2027 年。2026 年 12 月 14 日（日本時間）の取得では、[資料定義](../data/jra/2027/sources.json) の 39 件すべてが HTTP 200 だった。[取得スナップショット](../data/jra/2027/source-snapshot.json) は URL、取得日時（UTC）、SHA-256、バイト数、取得結果、提供された場合の更新ヘッダーを保持する。

| 資料 | 使い方 |
| --- | --- |
| [JRA 2027年 重賞レース一覧](https://www.jra.go.jp/datafile/seiseki/replay/2027/jyusyo.html) | 公表された開催日・競馬場・性齢・馬場・距離・格付け・略称の主資料 |
| [重賞競走一覧・グレード別](https://www.jra.go.jp/keiba/program/2027/pdf/jusyo_2.pdf) | 競走単位の独立照合、正式名称、負担重量、昇格申請注記 |
| [重賞競走一覧・関東・関西別](https://www.jra.go.jp/keiba/program/2027/pdf/jusyo_1.pdf) | 表本文が図形化されているため、必要な出走資格を原表で目視確認 |
| [関東の競走詳細](https://www.jra.go.jp/keiba/program/2027/pdf/jusyo_kanto.pdf)・[関西の競走詳細](https://www.jra.go.jp/keiba/program/2027/pdf/jusyo_kansai.pdf) | 抽出できる文字に明示された除外条件を補完 |
| [リステッド競走一覧](https://www.jra.go.jp/keiba/program/2027/pdf/listed.pdf) | 本表と申請中の別表を別に抽出。夏・秋欄は前年の実施例との注記がある |
| [競馬番組一覧](https://www.jra.go.jp/keiba/program/2027/index.html)・[春季番組の発表](https://www.jra.go.jp/news/202611/112201.html) | 春季開催別 PDF 19 件を取得。日付、開催、条件、OP 選定を確認 |
| [2027年度競馬番組等 HTML](https://www.jra.go.jp/news/202611/111701.html)・[PDF](https://www.jra.go.jp/keiba/program/2027/pdf/bangumi.pdf) | 年度方針、リステッドの扱い、格付け申請の背景 |
| [開催日割および重賞競走](https://www.jra.go.jp/news/202609/092805.html)・[重賞競走の主な変更点](https://www.jra.go.jp/keiba/program/2027/pdf/henkou.pdf) | 名称変更、移設、開催日・条件の変更、昇格申請の根拠 |
| [重賞 iCalendar](https://www.jra.go.jp/keiba/common/calendar/ics2027.html) | ZIP から開催日、競馬場、格付けを抽出して照合。開催中止等による変更は反映しない版 |
| [競馬番組一般事項](https://www.jra.go.jp/keiba/program/2027/pdf/bangumi_ippan.pdf)・[GⅠのステップ競走資料](https://www.jra.go.jp/keiba/program/2027/pdf/kakuchi.pdf) | 用語、負担重量、出走資格の解釈と OP 選定の参照資料 |
| [チャーチルダウンズカップの歴史](https://www.jra.go.jp/keiba/thisweek/2026/0404_2/race.html) | 旧名称の確認に使用 |

開催別 PDF、概要資料、春季の出走資格資料の個別 URL は資料定義に記載している。原本は利用条件を踏まえて作業用キャッシュに保存する。iCalendar の配布ページには再配布等の制限があるため、原本 ZIP はリポジトリに含めない。

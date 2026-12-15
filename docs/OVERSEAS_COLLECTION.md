# 海外競走の更新

JRAの各年の海外遠征記録から、現地日付、競走名、国・地域、馬名、調教師名、過年度の格付けを抽出する。取消・除外を取り除き、競走の同一性・現地日付・馬名で重複を抑止する。JRA資料は所属馬の記録なので、生産国から調教国を推定しない。地方所属馬は個別に確認したNARの出走記録を追加する。 [JRA海外遠征の記録](https://www.jra.go.jp/keiba/overseas/historia/2026.html) · [NARマンダリンヒーロー遠征記録](https://www.keiba.go.jp/mandarinhero.html)

## 更新コマンド

```sh
npm run data:overseas:fetch
npm run data:overseas:build
npm run data:overseas:build -- --apply
npm run data:overseas:verify
```

取得記録に元URL、取得時刻（UTC）、最終URL、HTTPステータス、SHA-256を記録し、取得したバイト列を `.jra-work/overseas/2027/` に保存する。配布元が更新された場合は `--refresh`、資料を指定する場合は `--only <資料ID>` を使う。内容を見直した資料のハッシュを年度別の `reviewed.json` に記録する。手動確認の補正は取得処理から独立している。 [収集元](../data/overseas/2027/sources.json) · [取得時の記録](../data/overseas/2027/source-snapshot.json) · [確認・補正データ](../data/overseas/2027/reviewed.json)

元資料のバイト列がキャッシュにあれば `--snapshot data/overseas/2027/source-snapshot.json` で同じ入力を再生できる。ATCとQRECの2資料は取得スクリプトからアクセスできず、公式資料をブラウザーで確認した日時・URL・理由を別に記録した。同じ確認済み補正を使うと同じ結果が生成される。

`build` は `.jra-work/overseas-reports/2027/` に候補、出走実績、差分、照合結果を出力する。適用時に参照整合性・スキーマ・直前のカタログハッシュを検査する。既知項目を失う変更・削除は通常の更新では停止する。中央・地方・他年度のデータは保全し、海外競走の当年分と海外テーマへの追加所属・接続を生成する。

## データの読み方

Phase 5.5では [過年度資料で照合した値](../data/overseas/2027/historical.json) を、2027年の開催条件から独立させた。参考競走は初期表示に含まれ、「過年度実績による参考競走を表示」で切り替えられる。参考月・参考距離・参考格付けはカードに明示する。開催月や距離の変更幅が大きい場合は注記を残し、該当軸は未確定枠に置く。参考競走数は路線ごとに表示する。

2027年の番組が公表された競走は、同じ `os-…` ID の行を [当年度確認データの `editions`](../data/overseas/2027/reviewed.json) に追加する。公表資料の取得記録と確認済みハッシュを記録したうえで `build` の差分を確認し、`--apply` で反映する。同じIDの過年度資料と遠征実績は引き継がれ、年度別開催情報は1行のまま更新される。路線所属には当年と参考の両方で登録済みのテーマを引き継ぐ。

- [永続ID表](../data/overseas/race-ids.json) は国・地域、現地競走名と日本語名を記録する。豪州のクイーンエリザベスステークスはランドウィックのGⅠとフレミントンのGⅢを分ける。スポンサー名・格付けが変更された同一競走は、照合して同じIDを使う。
- [出走実績](../data/overseas/history.json) を2027年の開催条件から分離する。競走IDが付いていない候補も、国・地域＋競走キーで追跡できる。
- `Race.overseas` は現地名と収録理由、`RaceEdition.gradeJurisdiction` は格付けの確認区分、`distanceOrigin` は原表記と公称・換算の区別を記録する。1マイル＝1609.344m、1ハロン＝201.168m、1ヤード＝0.9144m。公称メートル値がある場合は列配置に優先する。
- 条件未公表の競走には、当年度の公式開催情報で確認できた月・会場を記録する。基本路線の所属には、根拠を確認できた年齢・馬場・距離の分類用情報を使う。明示的な暫定所属は根拠年度を表示する。南半球産馬のみ若い年齢を受け付ける場合は、出走資格欄で区別する。収録状況と選定理由は [選定一覧](../data/overseas/2027/candidates.json) に記録する。
- JRAの発売・指定一覧は名称確認と参考調査に使う。収録判断には、日本調教馬の出走実績、公式番組、主要開催との関係を使う。 [JRA海外競走一覧](https://www.jra.go.jp/keiba/overseas/racelist/) · [農林水産大臣指定競走](https://jra.jp/keiba/overseas/racelist/release.html)

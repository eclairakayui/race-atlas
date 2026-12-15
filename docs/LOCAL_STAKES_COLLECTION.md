# 地方独自重賞の収集と更新

収録対象は8地区のサラブレッド系地方独自重賞。対象期間は暦年の1月から12月とする。地区の番組編成要領は適用期間を確認し、年度をまたぐ資料は該当競走日に合わせて使う。ばんえい、ダートグレード、準重賞、特別、一般OPのうち根拠を確認した収録候補は照合結果に記録する。

## 公式資料

全国のNAR重賞一覧の開催日、競馬場、距離、格付けを同じ月のNAR日程表PDFと競走単位で照合する。PDFから出走資格・交流区分も取得する。芝の競走は資料の「芝」で識別する。地区の情報と照合するときは、公式名、競馬場、開催日を使って冠名のある競走を対応付ける。[NAR 重賞競走一覧](https://www.keiba.go.jp/gradedrace/schedule.html) · [NAR 日程表ダウンロード](https://www.keiba.go.jp/RaceScheduleList/RaceScheduleListTop.html) · [盛岡競馬場](https://www.keiba.go.jp/guide/03/)

南関東は2027年の年間公式日程と照合する。岩手・金沢・佐賀の年度別公式資料、名古屋・兵庫の重賞番組、高知の番組編成要領などは、賞金、交流区分、トライアル条件の補完に用いる。地区資料のURLと取得日時・SHA-256は[資料一覧](../data/local/2027/sources.json)と[取得記録](../data/local/2027/source-snapshot.json)に記録する。

## 日程の更新

Python の依存関係は `requirements-jra.txt` にある。以下のコマンドは依存関係を導入済みの環境から実行する。

```sh
npm run data:local:fetch
npm run data:local:build -- --snapshot data/local/2027/source-snapshot.json
npm run data:local:verify -- --snapshot data/local/2027/source-snapshot.json
```

`fetch` は取得した原資料を `.jra-work/local/2027/` にハッシュ単位で保存する。再取得する資料を `--only <資料ID> --refresh` で指定できる。固定スナップショットを使う場合は記録済みのハッシュと同じ原資料が必要になる。公式ページが更新済みで以前の原資料が手元にない場合は、新版の資料を確認してスナップショットを更新する。

1. 新しい月の公式日程が出たら、`sources.json` の確認済み月とPDFを追加し、原資料を取得する。公式関係の資料が変更された場合は、新旧を比較して `reviewed.json` の確認結果と `sourceHashes` を更新する。
2. `build` を実行し、`.jra-work/local-reports/2027/` の照合、差分、候補カタログを確認する。未解決の競走IDがあれば `race-ids.candidate.json` を確認し、`race-ids.json` に反映する。改称は同一性を確認し、`reviewed.json` の別名対応で元IDへ結び付ける。地区を巡回する競走には共通の識別キーを使う。
3. 公開用の `source-snapshot.json` を確認した取得記録で更新する。確認した入力を `npm run data:local:build -- --snapshot data/local/2027/source-snapshot.json --apply` で公開し、`verify` と `npm run validate:data` を実行する。取得・照合・参照整合性の失敗時に公開カタログは更新されない。登録済み競走の削除や当年度の既知項目の欠落を確認して適用する場合は `--allow-loss` を明示する。

参考競走の開催情報が当年の公式一覧に掲載されると、同じ競走IDの年度情報に公表された項目を設定する。過年度の月・距離・格付けは `historicalReference` に保持する。廃止・休止が公式資料で確認できた場合は、出典を添えて `reviewed.json` の `excluded` に記録する。

## 地区三冠・公式シリーズと接続

地区三冠・全国シリーズはテーマ別路線の所属と根拠資料で管理する。地方独自重賞の基本路線は競走条件から生成し、地方独自重賞を対象とするテーマ別路線は基本カテゴリーの表示設定に関わらず閲覧できる。

`reviewed.json` に確認した接続を記録し、JBC指定競走は公式表から取得する。前哨戦、優先出走権、出走馬選定での成績参照を別の種類で保存する。前年度の制度は根拠年度を表示する。未収録の接続元候補は競走ID参照を作らず候補欄に記録する。

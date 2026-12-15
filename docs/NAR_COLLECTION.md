# ダートグレード競走の更新

2027 年は NAR の年別 HTML を競走一覧の起点に使う。全年の地方開催分を JRA のダート主要競走 PDF と照合し、同 PDF の縦結合された年齢欄を行ごとに補う。1〜3 月の負担重量と暫定格付けは NAR の PDF を照合する。地方主催者名は NAR の主催者一覧と開催場から年度別に記録する。中央開催の15件は既存の JRA レコードと照合する。 [NAR 年間一覧](https://www.keiba.go.jp/dirtgraderace/2027/racelist/index.html) · [JRA 地方交流一覧](https://www.jra.go.jp/keiba/program/2027/pdf/bangumi/kouryu.pdf) · [NAR 1〜3 月の一覧](https://www.keiba.go.jp/pdf/uploads/20251110_01_02.pdf) · [NAR 主催者一覧](https://www.keiba.go.jp/about/outline/qa_basic1.html)

## コマンド

Node.js と Python の依存関係は README を参照。PowerShell では、仮想環境を有効にするか `.venv/Scripts/python.exe` で `scripts/nar_collect.py` を起動できる。

```sh
npm run data:nar:fetch
npm run data:nar:build
npm run data:nar:build -- --apply
npm run data:nar:verify
```

取得内容は `.jra-work/nar/2027/` に SHA-256 名で保存する。インデックスに取得時刻（UTC）、元 URL、最終 URL、ハッシュ、HTTP ステータスを記録する。再取得には `--refresh`、個別取得には `--only <資料ID>` を使う。今回確認したインデックスは [source-snapshot.json](../data/nar/2027/source-snapshot.json)。同じバイト列を保存したキャッシュがあれば `--snapshot data/nar/2027/source-snapshot.json` を指定して再現できる。

`build` は `.jra-work/nar-reports/2027/` の候補、差分、検証レポートを生成する。`--apply` は公式一覧の比較、スキーマ、参照整合性が通った候補をロック下で置換する。欠損資料、取得ハッシュの不一致、照合エラーで更新は失敗する。既知の値を失う変更や行の削除を適用するには、差分の確認後に `--allow-loss` を追加する。当年の NAR 管理レコードと追加8テーマの当年接続を生成し、既存のJRA競走、Phase 2の接続、他年度と対象外の競走を引き継ぐ。

## IDと根拠の更新

- [race-ids.json](../data/nar/race-ids.json) で永続 ID を管理する。名称は NFKC 正規化と明示的な別名で照合し、未解決名を自動採番しない。
- [sources.json](../data/nar/2027/sources.json) は公式資料の取得先と参照用資料を管理する。
- [reviewed.json](../data/nar/2027/reviewed.json) に公式資料を読み合わせた接続と未収録候補を収録する。色付きの体系図は紙面を目視確認し、優先出走権と選定時の成績重視を区別した。資料のハッシュが変わった場合は該当箇所を再確認する。 [NAR 2026年三冠体系図](https://www.keiba.go.jp/pdf/association/20260330_01_01.pdf#page=6)
- `Race.organizer` は開催区分。地方主催者の実体は任意の `RaceEdition.organizerName` に保存する。`gradeProvisional` は公表された暫定格付け、`gradeReview` は昇格・新規格付けの審査を表す。優先出走条件は `scope` と全体の着順上限 `maxFinish`、所属区分などの該当馬のうち何頭かを示す `topEligible` を保持する。

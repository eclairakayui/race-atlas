# データモデル

`data/catalog.json` は 4 コレクションをまとめた検証単位。複数年度のデータを同じカタログに含められる。カタログの `schemaVersion` は現在 `1`。`$schema` はエディターでスキーマを参照するための任意項目。

正確な必須項目、列挙値、書式は [JSON Schema](../schemas/catalog.schema.json) を参照。アプリと検証 CLI は [TypeScript 型](../src/domain/catalog.ts) を共有する。

| コレクション | モデル | 一意キー |
| --- | --- | --- |
| `races` | `Race` | `id` |
| `editions` | `RaceEdition` | `year` + `raceId` |
| `routes` | `Route` | `id` |
| `connections` | `Connection` | `year` + `routeId` + `fromRaceId` + `toRaceId` + `kind` |

## Race

永続 ID、正式名称 `name`、略称 `shortName`、別名 `aliases`、主催区分 `organizer`、開催国 `country` を持つ。主催区分は `jra`、`local`、`overseas`。国コードは ISO 3166-1 alpha-2 を使い、スキーマでは大文字 2 文字の書式を検証する。

Phase 1 で、公式資料で確認した旧名称の専用欄 `formerNames` を任意項目として追加した。新規の JRA データでは `aliases` に同時期の表記違いを入れる。略称は JRA 一覧の表記を優先し、確認できる略称がなければ正式名称を使う。旧データの `aliases` も引き続き読み込める。ID の割り当てと異表記の照合には [JRA 競走 ID 対応表](../data/jra/race-ids.json) を使う。

競走 ID と路線 ID は小文字英数字とハイフンの識別子。同一競走の追跡には ID を使う。名称の違いだけで ID を変えず、同一性は公式資料を確認して判断する。別々の ID に同じ競走を登録した場合の検出には公式一覧との照合が必要になる。

海外競走では任意の `overseas.localName` に現地名、`overseas.selectionReason` に収録理由を記録する。国・地域と名称を [海外競走ID対応表](../data/overseas/race-ids.json) で照合する。日本調教馬の出走実績は [年度別開催条件と独立したデータ](../data/overseas/history.json) に保持する。

## RaceEdition

年度ごとの開催情報。開催日 `date` は開催地の暦日を `YYYY-MM-DD` で表し、年度と一致させる。競馬場 `venue`、格付け `grade`、馬場 `surface`、距離 `distanceMeters`、年齢 `age`、性別 `sexes`、負担重量 `weight`、所属・出走資格 `eligibility` を保持する。年度当時の正式名称を残す場合は `officialName` に記録し、省略時は `Race.name` を表示名として使う。

日が未確定で当年度の月だけ公表された場合には、任意項目 `scheduledMonth` に 1〜12 を記録できる。公表資料の URL が必要で、開催日が既知の場合はその月と一致させる。月も未確認の場合は開催時期未確定枠に表示する。

馬場は `turf`、`dirt`、`jump`。距離の単位はメートル。年齢は下限 `min` と任意の上限 `max` で表す。性別は出走可能な区分を `female`、`male`、`gelding` から列挙する。格付け、競馬場、負担重量、所属・出走資格は文字列で原資料の表現を保持できる。複雑な条件は出走資格に記録する。

開催条件の各項目は次の状態を持つ。

| `state` | 意味 | `value` |
| --- | --- | --- |
| `known` | 資料から値を確認できた | 必須 |
| `pending` | 公表や確定を待っている | 省略 |
| `unknown` | 現時点の資料で値を特定できない | 省略 |
| `notApplicable` | 項目がその競走に適用されない | 省略 |

`publicationStatus` は年度開催全体の公開状況で、`pending`（未確定）、`provisional`（暫定公表）、`confirmed`（確定情報の公表済み）を表す。項目ごとの状態と別に管理するため、一部の項目が未公表でも表現できる。`sourceUrls` には参照した HTTP(S) URL を記録する。暫定・確定公表済みの場合や、年度の正式名称または `known` の項目がある場合には少なくとも 1 件必要。

Phase 1 で格付け申請中を表す任意の `gradeReview` を追加した。`requestedGrade` に申請先格付けを置き、`status` は `pending` とする。公表済みの格付けは `grade` に保持できるため、申請と承認の区別を保って集計できる。JRA の格付けは `GI`、`GII`、`GIII`、`JGI`、`JGII`、`JGIII`、`L`、`OP` に正規化する。既存のバージョン 1 カタログを許容する。

Phase 1 の `eligibility` は資料から確認できる資格区分や除外条件を記録する。指定・特指、国際・混合の定義や個別の優先出走条件は JRA の一般事項と各競走の原資料を参照する。

海外開催には任意の `gradeJurisdiction` と `distanceOrigin` がある。前者は国際・現地国内の格付け区分を記録し、後者は公表時の表記、数値・単位、公称値か換算値かを記録する。公称メートル値が確認できた場合は `distanceMeters` に優先して採用する。[海外データの更新と表示](OVERSEAS_COLLECTION.md)

地方独自重賞は `localStakes` に開催地区、交流区分、1着本賞金（円）、公式シリーズを記録する。格付けは地区の公表表記を保存する。過年度の開催日・主催者・出走資格・交流区分・負担重量・賞金・シリーズは `historicalReference` に保存する。月内の並び順は参考日付を利用できる。接続の `selectionReference` はJBC指定競走など、成績が出走馬選定に使われる関係を表す。 [地方独自重賞の更新と表示](LOCAL_STAKES_COLLECTION.md)

Phase 5.5では海外開催に任意の `historicalReference` を追加した。対象年度、公式出典、確認できた開催月・競馬場・馬場・距離・格付け・年齢・性別条件、年度間の差異の注記を保持する。参考年度は開催年度より前で、開催日の日付全体は保存しない。2027年開催未確認の競走は `publicationStatus: pending` とし、当年開催の各項目を未確定、当年の `sourceUrls` を空にして、過年度出典は参考情報の側に置く。開催が公表された競走にも参考情報を保持できる。表示は当年の公表値を優先する。参考情報から決めた路線所属は `provisional` と根拠年度で管理する。

## Route

路線 ID、路線名 `name`、親路線 ID `parentId`、説明 `description`、分類条件 `criteria`、年度別の所属 `memberships` を保持する。親のない路線の `parentId` は `null`。複数の路線が同じ年度の競走を参照できる。

分類条件には年齢、性別、馬場、距離区分（`sprint`、`mile`、`middle`、`long`）があり、`null` はその軸で分類を限定しないことを表す。`memberships` に記載された各組は同じ年度の `RaceEdition` を参照する。親路線への所属は必要な場合に明示する。

Phase 2 の路線は `kind` の `basic` / `thematic` で種別を表す。所属の `classification` に主・副、方法、確認状況、理由、出典、必要に応じて根拠年度と季節を記録する。`role` は `target`（目標）、`prep`（前哨）、`participant`（所属）で、同じ競走でも路線ごとに設定できる。公式シリーズの `seriesStatus` は年度別の照合状況を表す。所属保留は任意の `routeClassificationHolds` に年度、競走 ID、理由を保持する。Phase 0 の路線・所属形式も引き続き読み込める。 [路線分類](ROUTE_CLASSIFICATION.md)

## Connection

同一年度の 2 競走を `fromRaceId` と `toRaceId` で方向付きに結ぶ。`routeId` は関係を記録する路線で、接続元はその路線の所属競走とする。路線転向と海外遠征では路線外の競走を接続先にできる。ほかの種類では接続先も同じ路線に所属する。

| `kind` | 意味 |
| --- | --- |
| `officialTrial` | 公式トライアル |
| `priorityEntry` | 優先出走権 |
| `majorRotation` | 主要ローテーション |
| `otherRotation` | その他のローテーション |
| `routeSwitch` | 別路線への転向 |
| `overseasCampaign` | 海外遠征 |

同じ 2 競走でも、異なる種類の関係を個別に登録できる。`evidence` に具体的な根拠を記録し、`sourceUrls` に確認に使った資料を記録する。`verificationStatus` は `unverified` または `verified`。検証済みの関係には少なくとも 1 件の URL が必要。

Phase 2 で資料の対象年度を示す `sourceYears` と、優先出走対象を表す `entryConditions` を任意項目として追加した。`entryConditions` は適用範囲、着順上限、条件を複数件保持できる。前後の開催日が分かる同年度の接続は、接続元が先に実施されることを検証する。 [接続の登録方針](CONNECTION_POLICY.md)

## 検証

`npm run validate:data` は JSON Schema による構造の検証後、一意キー、参照先、年度、年齢範囲、親路線の循環、自己接続、路線所属、出典要件を確認する。エラーはカタログ内の位置とともに出力する。公式性、根拠の妥当性、収録範囲、別 ID の同一競走については公式資料との照合が必要になる。

Phase 0 では年度をまたぐ接続や同一競走の同一年内の複数開催を表現する要件を未確定とする。必要になった段階で年度または開催を特定するキーを拡張し、既存データの移行手順を決める。

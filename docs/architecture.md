# 5/3/1 トレーニング管理アプリの仕組み（v2.0：総合トレーニングログ対応）

この文書は、現在の実装の構成と処理の流れを説明します。要件は [spec.md](./spec.md)、起動方法は [README.md](../README.md) を参照してください。

## 目次

1. [システム概要と設計方針](#1-システム概要と設計方針)
2. [ディレクトリ・ファイル構成と各モジュールの責務](#2-ディレクトリファイル構成と各モジュールの責務)
3. [モジュール依存関係とデータフロー](#3-モジュール依存関係とデータフロー)
4. [データモデルと永続化](#4-データモデルと永続化localstorage)
5. [主要ユースケース別の処理フロー](#5-主要ユースケース別の処理フロー)
6. [テスト戦略と品質担保](#6-テスト戦略と品質担保)
7. [保守・機能追加ガイド](#7-保守機能追加ガイド変更箇所の早見表)

---

## 1. システム概要と設計方針

5/3/1法の記録、任意の種目のフリー記録、カレンダー、推移グラフをまとめたアプリです。サーバーはなく、データはブラウザの中だけに保存します。

### 技術スタック

| 項目 | 内容 |
| --- | --- |
| 言語 | HTML5 / CSS3 / Vanilla JavaScript（フレームワークなし。ビルド手順もなし） |
| モジュール | ES Modules（`<script type="module">`、`import` / `export`） |
| 外部ライブラリ | なし（ブラウザ標準APIのみ） |
| グラフ | 標準のSVG |
| 保存 | `localStorage` |
| テスト | Node.js標準の `node --test` と `node:assert/strict` |
| PWA | [manifest.json](../manifest.json) とiOS向けメタタグによる、ホーム画面への追加と全画面表示に対応。**Service Workerはないため、オフライン起動は保証されません** |

### 層の分け方

| 層 | ファイル | 役割 |
| --- | --- | --- |
| 計算・集計 | `logic.js`、`calendar.js`、`chart.js`、`timer.js` | 引数から結果を返す。保存や画面の状態を持たない |
| 状態の永続化 | `storage.js` | `localStorage` の読み書き、旧形式の変換、JSONの入出力、種目の追加と削除 |
| 画面・DOM制御 | `ui.js`、`chartUi.js`、`calendarUi.js`、`freeUi.js`、`exerciseUi.js`、`timerUi.js`、`dom.js` | 入力の受け取り、表示の更新、ブラウザ機能の利用 |

境界には次の2つの例外があります。

- `chart.js` は、データ整形と座標計算が純粋関数ですが、`renderChart()` だけはSVG要素を組み立ててDOMに書き込みます。
- `storage.js` の `migrateData()`、`addExercise()`、`archiveExercise()` は、保存領域に触れない純粋なデータ操作です。

### 分離している理由とメリット

- **ブラウザなしで検証できる**: 重量、推定1RM、日付、グラフの座標などの間違えやすい計算を `node --test` で確認できます。
- **影響範囲が狭い**: 画面の見た目を変えても計算は変わりません。計算を直せば、それを使うすべての画面に反映されます。
- **保存先を差し替えられる**: `createStorage(storage)` は保存先を引数で受け取るため、テストではモックを使えます。
- **データを安全に扱える**: 更新関数は元のオブジェクトを書き換えず、新しいデータを返します。検証に失敗した場合は、元のデータがそのまま残ります。

---

## 2. ディレクトリ・ファイル構成と各モジュールの責務

```text
project-root/
├── index.html        # 画面の骨組み。src/ui.js を読み込む
├── style.css         # モバイルファーストのスタイル
├── manifest.json     # ホーム画面に追加するための設定
├── package.json      # ES Modules指定と test コマンド
├── src/              # アプリ本体（JavaScript）
├── tests/            # 単体テスト
├── icons/            # アプリアイコンと、タイマー終了ポップアップの画像
└── docs/             # 仕様書とこの文書
```

### Webフロントエンドの予備知識

| 用語 | このアプリでの使い方 |
| --- | --- |
| ES Modules | ファイルが1つのモジュールです。`export` した関数を、別のファイルが `import` して使います。`file://` で直接開くと動かないため、ローカルサーバー経由で開きます |
| DOM操作 | HTMLの要素をJavaScriptから読み書きします。`$('id')` で要素を取得し、`textContent`、`value`、`hidden`、`replaceChildren()` で表示を更新します |
| イベントリスナー | `addEventListener()` で「ボタンが押されたら、この関数を呼ぶ」と登録します |
| `data-*` 属性 | `data-week="2"` のようにHTMLに値を持たせ、`event.target.dataset.week` で読みます |
| SVG描画 | 線（`line`、`polyline`）、点（`circle`）、文字（`text`）などの図形要素を `document.createElementNS()` で作って並べます |
| XSS対策 | 入力値は `textContent` で設定し、HTMLとして解釈させません |

### 画面の構成（[index.html](../index.html)）

下部のタブ（`role="tab"`）で、対応するパネル（`role="tabpanel"`）を切り替えます。

| タブ | パネルID | 担当モジュール |
| --- | --- | --- |
| 5/3/1（ワークアウト／TM管理） | `panel-workout` | `ui.js`、`timerUi.js` |
| フリー記録 | `panel-free` | `freeUi.js` |
| カレンダー | `panel-calendar` | `calendarUi.js` |
| 種目管理 | `panel-exercises` | `exerciseUi.js` |
| 履歴・設定（推移グラフ、5/3/1の履歴、バックアップ） | `panel-history` | `chartUi.js`、`ui.js` |

[style.css](../style.css) は、色（CSS変数）、カード、下部タブ、グラフ、カレンダーの見た目を定義します。タップ領域を確保し、ノッチ用のセーフエリア（`env(safe-area-inset-*)`）にも対応しています。

### 計算・集計と永続化

| ファイル | 役割 | 主な公開関数・定数 |
| --- | --- | --- |
| [logic.js](../src/logic.js) | 5/3/1の計算、記録の作成、3指標の集計、データ検証 | `calculateWorkoutSets` `calculatePlates` `roundWeight` `estimate1RM` `updateTrainingMax` `advanceCycle` `createWorkoutLog` `upsertLog` `removeLog` `createLogId` `createFreeLog` `groupExercisesByBodyPart` `calculateDailyStats` `generateSummary` `validateData` `parseImportData` `parseNonNegativeNumber` `formatLocalDate` / `BODY_PARTS` `DEFAULT_SETTINGS` `DATA_VERSION` `SCHEMA_VERSION` |
| [storage.js](../src/storage.js) | 保存と読み込み、旧形式の変換、JSON入出力、種目の追加と削除 | `createStorage` `createInitialData` `migrateData` `findSourceLog` `addExercise` `archiveExercise` `exportData` / `STORAGE_KEY` `TIMER_KEY` `CORRUPTED_BACKUP_KEY` |
| [chart.js](../src/chart.js) | グラフ用データの整形、座標計算、SVG描画 | `buildChartSeries` `summarizeSeries` `groupChartExercises` `getPeriodRange` `filterByRange` `getChartMessage` `calculateChartLayout` `formatMetricValue` `renderChart` / `METRICS` `CHART_SIZE` `PLOT_AREA` |
| [calendar.js](../src/calendar.js) | 月間カレンダーの生成、日付ごとの集計 | `createMonthGrid` `summarizeLogsByDate` `getLogsByDate` `formatDateKey` `parseDateKey` `getWeekday` `shiftMonth` |
| [timer.js](../src/timer.js) | タイマーの入力検証、残り時間、終了音データの生成 | `parseRestSeconds` `isValidRestSeconds` `getRemainingSeconds` `formatDuration` `isValidTimer` `createShortcutUrl` `createAlarmWav` / `DEFAULT_REST_SECONDS` `MIN_REST_SECONDS` `MAX_REST_SECONDS` `SHORTCUT_NAME` |

`createStorage()` が返すオブジェクトは、`load` `save` `importData` `loadTimer` `saveTimer` を持ちます。

### 画面・DOM制御

| ファイル | 役割 | 公開関数 → 戻り値 |
| --- | --- | --- |
| [ui.js](../src/ui.js) | 起動、各モジュールの接続、`commit()`、タブ切り替え、5/3/1、履歴、バックアップ | なし（エントリーポイント） |
| [chartUi.js](../src/chartUi.js) | 推移グラフの種目・指標・期間の選択とサマリー | `initChart({ getData })` → `{ render }` |
| [calendarUi.js](../src/calendarUi.js) | カレンダーと選択日の記録の表示、削除の受付 | `initCalendar({ getData, deleteLog })` → `{ render }` |
| [freeUi.js](../src/freeUi.js) | フリー記録のセット入力、保存、削除 | `initFreeLog({ getData, commit, showToast })` → `{ render, reset, refreshDate }` |
| [exerciseUi.js](../src/exerciseUi.js) | 種目一覧、追加と削除 | `initExercises({ getData, commit, showToast, onChange })` → `{ render }` |
| [timerUi.js](../src/timerUi.js) | タイマー操作、通知、音声、Wake Lock（画面消灯の防止） | `initRestTimer({ store, getSettings, saveSettings, showToast })` → `{ renderSettings }` |
| [dom.js](../src/dom.js) | 共通のDOM操作 | `$(id)`、`createElement(tag, { text, className }, ...children)` |

`ui.js` の主な内部関数は次のとおりです。

| 分類 | 関数 |
| --- | --- |
| 保存と通知 | `commit` `showToast` `showWarning` |
| 5/3/1 | `renderWorkout` `updateResult` `buildCurrentLog` `saveWorkout` `copySummary` |
| TMとサイクル | `renderTmList` `changeTrainingMax` `confirmAndAdvanceCycle` |
| 履歴と削除 | `renderHistory` `deleteLog` `deleteWorkoutLog` |
| バックアップ | `downloadBackup` `importBackup` `showImportError` |
| 画面全体 | `renderAll` `selectTab` `selectView` `bindEvents` |

---

## 3. モジュール依存関係とデータフロー

### 依存関係

矢印は「`import` して使う」向きです（`index.html` と `localStorage` との線を除く）。

```mermaid
flowchart TD
  HTML["index.html"] -->|"type=module で読み込む"| UI

  subgraph screen["画面・DOM制御"]
    UI["ui.js"]
    CHARTUI["chartUi.js"]
    CALUI["calendarUi.js"]
    FREEUI["freeUi.js"]
    EXUI["exerciseUi.js"]
    TIMERUI["timerUi.js"]
    DOMJS["dom.js"]
  end

  subgraph calc["計算・集計"]
    LOGIC["logic.js"]
    CHART["chart.js"]
    CAL["calendar.js"]
    TIMER["timer.js"]
  end

  subgraph persist["永続化"]
    STORAGE["storage.js"]
  end

  UI --> CHARTUI
  UI --> CALUI
  UI --> FREEUI
  UI --> EXUI
  UI --> TIMERUI
  UI --> DOMJS
  UI --> LOGIC
  UI --> STORAGE

  CHARTUI --> CHART
  CHARTUI --> LOGIC
  CHARTUI --> DOMJS
  CALUI --> CAL
  CALUI --> LOGIC
  CALUI --> DOMJS
  FREEUI --> LOGIC
  FREEUI --> DOMJS
  EXUI --> LOGIC
  EXUI --> STORAGE
  EXUI --> DOMJS
  TIMERUI --> TIMER
  TIMERUI --> LOGIC

  CHART --> LOGIC
  LOGIC --> TIMER
  STORAGE --> LOGIC
  STORAGE --> TIMER
  STORAGE -.->|"読み書き"| LS[("localStorage")]
```

`*Ui.js` は `ui.js` を `import` しません。必要な処理（`getData`、`commit` など）は、`ui.js` が初期化時に引数で渡します。これにより、循環した依存を避けています。

### データの流れ

アプリのデータは `ui.js` の変数 `data` に1つだけ持ちます。変更はすべて `commit()` を通ります（インポートを除く）。

```mermaid
flowchart LR
  USER["ユーザー操作"] --> HANDLER["各画面の<br/>イベントハンドラ"]
  HANDLER --> NEXT["logic.js / storage.js などで<br/>次のデータ next を作る"]
  NEXT --> VALID["commit():<br/>validateData(next)"]
  VALID --> MEM["data = migrateData(next)"]
  MEM --> SAVE["store.save(data)"]
  SAVE --> LS[("localStorage")]
  SAVE --> RENDER["chart.render() と<br/>各画面の再描画"]
```

- 検証に失敗した場合、`commit()` は `data` を変えずに `false` を返します。
- 保存に失敗した場合（容量不足など）、画面には変更を残し、警告でJSONエクスポートを促します。このときも `commit()` は `true` を返します。
- `commit()` はグラフを毎回描き直します。他の画面の再描画は、呼び出し元が行います。

### 画面だけが持つ状態（保存しない）

| 状態 | 管理場所 |
| --- | --- |
| 選択中の5/3/1種目と週、チェック・レップ数・メモの下書き（`drafts`） | `ui.js` |
| グラフの種目・指標・期間 | `chartUi.js` |
| カレンダーの表示月と選択日 | `calendarUi.js` |
| フリー記録の入力中のセット、種目の絞り込み | `freeUi.js` |

これらは再読み込みすると初期値に戻ります。

### 起動時

```mermaid
flowchart TD
  START["ui.js を実行"] --> STORE["createStorage() → store.load()"]
  STORE -->|"ok"| MIG["migrateData() した保存データ"]
  STORE -->|"empty / corrupted / unavailable"| INIT["createInitialData()"]
  MIG --> MODS["initChart / initFreeLog / initExercises<br/>initCalendar / initRestTimer"]
  INIT --> MODS
  MODS --> BIND["bindEvents()"]
  BIND --> ALL["renderAll()"]
  ALL --> WARN["corrupted / unavailable なら警告を表示"]
```

`load()` は読み込むだけで、アプリデータを保存しません（破損時の退避を除く）。

---

## 4. データモデルと永続化（`localStorage`）

### 保存キー

| キー | 内容 |
| --- | --- |
| `w531_tracker_data_v2` | アプリデータ全体（JSON文字列） |
| `w531_tracker_data_v2_corrupted` | 読み込みに失敗した元の文字列の退避先 |
| `w531_tracker_timer_v1` | 実行中のタイマー `{ "endAt", "duration" }`。バックアップには含めない |

`localStorage` はオリジン（プロトコル、ホスト、ポート）ごとに別です。URLやポートを変えると、別のデータになります。

### 全体の構造（`schemaVersion: 2`）

以下は、検証に通る実際の形の例です。

```json
{
  "version": 2,
  "schemaVersion": 2,
  "settings": {
    "barWeight": 20,
    "roundingUnit": 2.5,
    "availablePlates": [20, 15, 10, 5, 2.5, 1.25],
    "restSeconds": 120,
    "backgroundAlarm": true,
    "useSystemTimer": false
  },
  "cycle": 1,
  "lifts": {
    "bench": { "name": "ベンチプレス", "tm": 90, "increment": 2.5 },
    "squat": { "name": "スクワット", "tm": 95, "increment": 5 },
    "deadlift": { "name": "デッドリフト", "tm": 125, "increment": 5 },
    "ohp": { "name": "ショルダープレス", "tm": 50, "increment": 2.5 },
    "incline": { "name": "インクラインベンチプレス", "tm": 65, "increment": 2.5 }
  },
  "logs": [
    {
      "id": "log-20261229-001",
      "date": "2026-12-29",
      "cycle": 1,
      "week": 1,
      "liftKey": "bench",
      "tmAtTime": 90,
      "amrapWeight": 77.5,
      "amrapReps": 8,
      "estimated1RM": 98.2,
      "memo": ""
    }
  ],
  "exercises": [
    { "id": "bench", "name": "ベンチプレス", "bodyPart": "胸", "is531Target": true },
    { "id": "squat", "name": "スクワット", "bodyPart": "脚", "is531Target": true },
    { "id": "deadlift", "name": "デッドリフト", "bodyPart": "背中", "is531Target": true },
    { "id": "ohp", "name": "ショルダープレス", "bodyPart": "肩", "is531Target": true },
    { "id": "incline", "name": "インクラインベンチプレス", "bodyPart": "胸", "is531Target": true },
    { "id": "custom-001", "name": "アームカール", "bodyPart": "腕", "is531Target": false, "archived": true }
  ],
  "workoutLogs": [
    {
      "id": "log-20261229-001",
      "date": "2026-12-29",
      "exerciseId": "bench",
      "mode": "531",
      "meta531": { "cycle": 1, "week": 1, "tm": 90 },
      "sets": [
        { "weight": 57.5, "reps": 5, "isWarmup": false, "isAmrap": false },
        { "weight": 67.5, "reps": 5, "isWarmup": false, "isAmrap": false },
        { "weight": 77.5, "reps": 8, "isWarmup": false, "isAmrap": true }
      ],
      "note": ""
    },
    {
      "id": "log_20261229_001",
      "date": "2026-12-29",
      "exerciseId": "custom-001",
      "mode": "free",
      "meta531": null,
      "sets": [{ "weight": 20, "reps": 10, "isWarmup": false, "isAmrap": false }],
      "note": ""
    }
  ]
}
```

| 項目 | 説明 |
| --- | --- |
| `version` / `schemaVersion` | どちらも `2` 固定 |
| `settings` | バー重量、丸め単位、プレート、タイマー設定。タイマーの3項目は省略可 |
| `cycle` | 現在のサイクル番号 |
| `lifts` | 5/3/1種目のTM（Training Max）とサイクルごとの増分。キーは種目ID |
| `logs` | **5/3/1記録の正本**。Deload（Week 4）では `amrapWeight`、`amrapReps`、`estimated1RM` が `null` |
| `exercises` | 全種目のマスター。`bodyPart` は `胸` `背中` `脚` `肩` `腕` `体幹` `その他` |
| `workoutLogs` | 5/3/1とフリーを同じ形にした統一ログ。カレンダーとグラフが読む |

IDの形式は、5/3/1記録が `log-YYYYMMDD-001`、フリー記録が `log_YYYYMMDD_001`、追加した種目が `custom-001` です。

### `logs` と `workoutLogs` の関係

- `workoutLogs` の `mode: "531"` は、`migrateData()` が `logs` から**毎回作り直します**。直接編集しても次の保存で失われます。
- `mode: "free"` の記録は `workoutLogs` にしかありません。こちらは保持されます。
- `workoutLogs` は「`logs` と同じ順の5/3/1記録」の後に「フリー記録」を並べます。`findSourceLog()` はこの位置を使って元の記録を特定します。

> **注意**: `logs` はAMRAP以外のセットの実績を持ちません。`migrateData()` は、当時のTMと週から**予定の重量・回数**を復元します。この計算には現在の丸め単位、バー重量、`logic.js` のセット構成を使います。ウォームアップは復元しません。

### 旧形式（v1）からの自動マイグレーション

ここでいう旧形式は、`schemaVersion`、`exercises`、`workoutLogs` がすべてないデータです。保存キー名と `version: 2` は現在と同じで、`version: 1` のデータは受け付けません。

`migrateData()` は次の処理をします。何度適用しても結果は変わりません。

1. 初期種目と `lifts` の種目のうち、`exercises` にないものを `is531Target: true` で追加する（部位が不明な種目は `その他`）。
2. `logs` を `mode: "531"` の統一ログに変換し、既存のフリー記録と並べる。
3. `schemaVersion: 2` を設定する。`lifts` と `logs` は変更しない。

適用されるのは、読み込み、保存、エクスポート、インポート、`commit()`、初期データ生成のときです。読み込みだけでは `localStorage` のデータを書き換えず、次の保存で新形式になります。

### 種目の論理削除（`archived`）

`archiveExercise()` は種目を消さずに `archived: true` にします。過去の記録は残ります。

| 場面 | 削除済み種目の扱い |
| --- | --- |
| 種目一覧、フリー記録の選択欄 | 表示しない |
| フリー記録の新規保存 | 拒否する |
| 推移グラフの選択欄 | 記録があれば「（アーカイブ済）」を付けて表示 |
| カレンダー、フリー記録の一覧 | 種目名を通常どおり表示 |

5/3/1種目（`is531Target: true`）は削除できません。削除済み種目と同じ名前は追加できますが、新しいIDになります。削除を取り消す画面はありません。

### 読み込みとバリデーション

`store.load()` の結果は `status` で区別します。

| `status` | 状況 | 動作 |
| --- | --- | --- |
| `ok` | 正常 | 変換して使う |
| `empty` | 保存データなし | 初期データを使う |
| `corrupted` | JSON構文またはスキーマが不正 | 元の文字列の退避を試み、初期データを使う |
| `unavailable` | 保存領域を利用できない | 初期データを使う |

`validateData()` は、読み込み、保存、エクスポート、インポートで共通に使います。主な検査内容は次のとおりです。

- `version`、`cycle`、`settings`、`lifts` の型と範囲
- `logs` の各項目。日付は実在する `YYYY-MM-DD`、`week` は1〜4、`liftKey` は `lifts` に存在すること
- `exercises` のIDが重複せず、部位が定義済みであること
- `workoutLogs` の `exerciseId` が存在し、`mode` が `531` か `free` であること
- `531` の記録には `meta531` があり、`free` の記録では `null` か省略であること
- 各セットの重量が0以上、回数が0以上の整数であること

### JSONエクスポート／インポート

- **エクスポート**: 画面上の `data` を `exportData()` が検証・変換し、`w531-backup-YYYY-MM-DD.json` としてダウンロードします。不正なデータは出力しません。
- **インポート**: 次の順で処理します。どの段階で失敗しても、既存データは変わりません。

```mermaid
flowchart TD
  FILE["ファイルを選択"] --> PARSE["parseImportData() で検証"]
  PARSE -->|"不正"| ERR["エラーを表示（最大5件と残り件数）"]
  PARSE -->|"正常"| CONFIRM["上書きの確認"]
  CONFIRM --> IMPORT["store.importData()<br/>再検証 → migrateData() → 保存"]
  IMPORT -->|"失敗"| ERR
  IMPORT -->|"成功"| APPLY["data を差し替え、下書きと入力を初期化<br/>→ renderAll()"]
```

インポートは追記ではなく、全データの上書きです。

> **注意**: 同じアプリを複数のタブで開くと、タブ間でデータは同期されず、後から保存した側で上書きされます。

---

## 5. 主要ユースケース別の処理フロー

### 5.1 5/3/1記録の保存（Cycle / Week / TM連動）

```mermaid
flowchart TD
  OP["操作: 種目と週を選び、<br/>AMRAP回数とメモを入力して保存"] --> H["ui.js: saveWorkout()<br/>（save-log ボタンの click）"]
  H --> CHECK{"AMRAPのある週で<br/>回数が不正？"}
  CHECK -->|"はい"| ERR["エラー通知して終了"]
  CHECK -->|"いいえ"| BUILD["buildCurrentLog()<br/>→ createWorkoutLog()"]
  BUILD --> UP["upsertLog()"]
  UP --> COMMIT["commit()<br/>検証 → migrateData() → 保存 → グラフ更新"]
  COMMIT --> RE["updateResult() / renderHistory()"]
```

記録には、保存時点の次の値が入ります。後からTMやサイクルを変えても、過去の記録は変わりません。

| 値 | 取得元 | 変わるタイミング |
| --- | --- | --- |
| Cycle | `data.cycle` | 「次のサイクルへ進む」だけ（Week 4の後に自動では進まない） |
| Week | `selectedWeek`（保存されない） | 週ボタン。再読み込みとサイクル進行で1に戻る |
| TM | `data.lifts[種目].tm` | TM管理での編集、サイクル進行 |

- **週や種目の切り替え**: `renderWorkout()` が `calculateWorkoutSets()` で重量を再計算し、`updateResult()` が推定1RMとSNSサマリーを更新します。
- **TMの編集**: `changeTrainingMax()` → `updateTrainingMax()` → `commit()`。その種目の下書きを破棄して再描画します。
- **サイクル進行**: `confirmAndAdvanceCycle()` → `advanceCycle()` → 確認 → `commit()`。全5/3/1種目のTMに増分を加え、週を1に戻して `renderAll()` します。
- **再保存**: 同じ下書きを同じ日に保存すると同じIDを更新します。回数もメモも変わらなければボタンは「記録済み」になります。下書きはメモリ上にあるため、再読み込み後の保存は新しい記録になります。
- **削除**: 履歴の「削除」→ 確認 → `deleteLog()` → `removeLog()` → `commit()`。

### 5.2 種目追加・フリー記録の保存

これらのイベントハンドラは `ui.js` ではなく、各画面のモジュールにあります。`ui.js` は `commit` を渡しています。

**種目追加**

```mermaid
flowchart TD
  OP["操作: 種目名と部位を入力して「追加」"] --> H["exerciseUi.js: add()<br/>（exercise-form の submit）"]
  H --> ADD["storage.js: addExercise()<br/>空欄・部位・同名を検査し、IDを採番"]
  ADD -->|"RangeError"| ERR["エラー通知"]
  ADD --> COMMIT["ui.js: commit()<br/>保存 → グラフの選択肢を更新"]
  COMMIT --> RE["種目一覧を再描画<br/>onChange() → freeLog.render()"]
```

種目の削除は、確認 → `archiveExercise()` → `commit()` → 同じ再描画です。

**フリー記録の保存**

```mermaid
flowchart TD
  OP["操作: 日付と種目を選び、<br/>セットを入力して「記録を保存」"] --> H["freeUi.js: save()<br/>（free-save ボタンの click）"]
  H --> CREATE["logic.js: createFreeLog()<br/>空行を除き、入力を検査"]
  CREATE -->|"RangeError"| ERR["エラー通知"]
  CREATE --> COMMIT["ui.js: commit()<br/>workoutLogs の末尾に追加して保存 → グラフ更新"]
  COMMIT --> RE["入力欄を初期化し、<br/>選択日の記録を再描画"]
```

- 重量は0以上（自重は0）、回数は1以上の整数で、アップ以外のセットが1つ以上必要です。
- 「＋セット追加」は、直前の行の重量と回数をコピーします。
- 削除は、確認 → `workoutLogs` から対象を除く → `commit()` です。IDが重複し得るため、IDではなくオブジェクトそのもので特定します。

### 5.3 カレンダー表示と日別ログの表示・削除

```mermaid
flowchart TD
  TAB["操作: カレンダータブを開く"] --> SEL["ui.js: selectTab() → calendar.render()"]
  SEL --> MONTH["月の表示:<br/>createMonthGrid() / summarizeLogsByDate()"]
  SEL --> DAY["選択日の表示:<br/>getLogsByDate()"]
  TAP["操作: 日付をタップ"] --> CLICK["calendarUi.js: calendar-grid の click"]
  CLICK --> DAY
  DAY --> DEL["操作: 「削除」→ 確認"]
  DEL --> UIDEL["ui.js: deleteWorkoutLog()"]
  UIDEL -->|"mode = 531"| L531["findSourceLog() → deleteLog()<br/>logs から削除"]
  UIDEL -->|"mode = free"| LFREE["workoutLogs から削除"]
  L531 --> COMMIT["commit()"]
  LFREE --> COMMIT
  COMMIT --> RE["calendarUi.js: render()"]
```

- 「前月」「次月」は `shiftMonth()` で表示月だけを変え、選択日は変えません。「今月」は今日を選択します。
- 記録がある日には、5/3/1（丸）とフリー（四角）のマークを付けます。

**タイムゾーン対策**

`new Date("YYYY-MM-DD")` はUTCの0時と解釈されるため、端末の時刻として読むと日付がずれることがあります。次の方針で防いでいます。

| 対象 | 方法 |
| --- | --- |
| 保存と比較 | 日付は `"YYYY-MM-DD"` の文字列のまま扱う |
| 今日の日付 | `formatLocalDate()` が端末の年・月・日を使う（`toISOString()` は使わない） |
| 曜日と月の計算 | `calendar.js` が `Date.UTC()` で作り、`getUTC*()` で読む |
| グラフの日数計算 | `chart.js` もUTCにそろえる |
| 日付をまたいだ場合 | 画面に戻ったときなどの `render()` で、今日を選んでいれば新しい今日へ移す |

### 5.4 推移グラフ（全種目・3指標）

グラフは「履歴・設定」タブにあります。

```mermaid
flowchart TD
  OP["操作: 種目・指標・期間を選ぶ"] --> H["chartUi.js: change / click ハンドラ"]
  OTHER["起動・保存・削除・種目追加<br/>インポート・画面への復帰"] --> R
  H --> R["chartUi.js: render()"]
  R --> OPT["groupChartExercises()<br/>部位ごとの選択肢"]
  R --> SERIES["buildChartSeries()<br/>→ logic.js: calculateDailyStats()"]
  SERIES --> SUM["summarizeSeries()<br/>最新値・自己ベスト・記録日数"]
  SERIES --> CHART["chart.js: renderChart()<br/>getPeriodRange() → filterByRange()"]
  CHART --> MSG{"表示する<br/>データがある？"}
  MSG -->|"ない"| TEXT["案内文を表示"]
  MSG -->|"ある"| SVG["calculateChartLayout() → SVGを作成"]
```

**3指標の定義**

| 指標（`data-metric`） | 画面の表示 | 集計値（`calculateDailyStats`） | 1日の値 |
| --- | --- | --- | --- |
| `maxRm` | 最大RM | `max1RM` | 推定1RM（Epley式、小数第1位）の最大 |
| `maxWeight` | 最大挙上量 | `maxWeight` | 重量の最大 |
| `totalVolume` | 合計挙上量 | `totalVolume` | 重量×回数の合計 |

- 対象は、`isWarmup !== true` で、重量と回数が0より大きいセットです。自重（0kg）のセットは集計しません。
- 同じ日の5/3/1とフリーの記録は合算し、1日を1点にします。Deloadのメインセットも含みます。
- 5/3/1のAMRAP以外のセットは予定値のため、最大RMは履歴の「推定1RM」と異なることがあります。

**表示のルール**

- 期間は1週間・1ヶ月・3ヶ月・半年・1年・全期間（初期値）です。サマリーは期間に関係なく全期間が対象です。
- 横軸は日数に比例します。全期間で記録が1日分だけの場合は中央に描きます。
- 数値ラベルは、期間内が6点以下なら重ならない範囲で各点に、7点以上なら最新値だけに表示します。
- 縦軸の目盛りが長い場合（1万kg以上など）は、左の余白を広げます。
- SVGは `viewBox="0 0 320 200"` で作り、CSSで画面幅に合わせて拡大縮小します。

### 5.5 補足：インターバルタイマーとSNSコピー

- **タイマー**: `timerUi.js` が、終了予定時刻との差で残り時間を求めます。状態を別キーに保存するため、再読み込み後も再開します。秒数と通知の設定は `settings` に保存します。
  - 終了音は、開始時に `createAlarmWav()` で「無音＋ビープ音」を作って再生予約します。「ロック中も音で知らせる」がONの場合、他アプリの音楽が止まります。
  - iOSでは「iPhoneの標準タイマー」も選べます。ショートカットAppを呼び出すため、音は予約しません。
- **SNSコピー**: `copySummary()` はClipboard APIを使い、使えない場合は選択コピーを試します。

---

## 6. テスト戦略と品質担保

```sh
node --test      # または npm test
```

### `node --test` で確認する範囲

| テスト | 主な内容 |
| --- | --- |
| [logic.test.js](../tests/logic.test.js) | 丸め、セット重量、プレート、推定1RM、TMとサイクル、記録の作成、サマリー、日別集計、フリー記録の入力検査、データ検証 |
| [storage.test.js](../tests/storage.test.js) | 読み書き、破損時の退避、タイマーの保存、JSON入出力、旧形式の変換、`logs` と `workoutLogs` の整合、種目の追加と削除 |
| [chart.test.js](../tests/chart.test.js) | 3指標の系列、選択肢、期間、案内文、座標と目盛り、SVG出力、0件・1件・大きな値 |
| [calendar.test.js](../tests/calendar.test.js) | 月の生成、年またぎ、うるう年、タイムゾーン、日付ごとの集計 |
| [timer.test.js](../tests/timer.test.js) | 秒数の入力範囲、残り時間、復元の判定、ショートカットURL、WAVデータ |

- 保存先はモックを使います。
- SVG出力のテストは、必要なDOM操作だけを持つ代用の `document` を使います。見た目は確認できません。

### ブラウザで確認する範囲

`ui.js`、`*Ui.js`、`dom.js`、`index.html`、`style.css`、`manifest.json` には自動テストがありません。関係する変更をしたら、ローカルサーバーで開いて確認します。

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

この起動方法はMacからのアクセス専用です。iPhoneでは、iPhoneから開けるURL（HTTPSを推奨）で確認します。

| 環境 | 確認項目 |
| --- | --- |
| Mac（Chrome） | タブ切り替え、保存・削除と各画面の連動、グラフの表示、エクスポートとインポート、ブラウザ通知、コンソールエラーがないこと |
| iPhone（Safari） | 片手で押せるタップ領域、狭い画面でのはみ出し、数値キーボードと日付入力、セーフエリア、コピー |
| iPhone（タイマー） | ロック中・他アプリ使用中の終了音、標準タイマーの呼び出し、画面消灯の防止（HTTPSなど安全な接続が必要） |
| iPhone（ホーム画面） | 追加と全画面表示、Safari版と保存データが別であること |

### 変更時の完了条件

1. `node --test` がすべて成功する。
2. 画面を変えた場合は、ブラウザで操作してコンソールエラーがないことを確認する。
3. 仕様が変わる場合は、[spec.md](./spec.md) とこの文書を更新する。

---

## 7. 保守・機能追加ガイド（変更箇所の早見表）

矢印の順（データに近い層から画面へ）に直すと、手戻りが少なくなります。

### 早見表

| やりたいこと | 修正するファイルと順序 |
| --- | --- |
| 集計指標を足す | `logic.js`（`calculateDailyStats`）→ `chart.js`（`METRICS`）→ `index.html`（`#chart-metric`）→ `style.css`（`.segmented.metrics` の列数）→ テスト |
| グラフの期間を足す | `chart.js`（`PERIODS`）→ `index.html`（`#chart-period`）→ `style.css` → `chart.test.js` |
| タブを足す | `index.html`（パネルとタブ）→ 新しい `xxUi.js` → `ui.js`（初期化と再描画）→ `style.css` |
| フリー記録の入力項目を足す | `logic.js`（`createFreeLog`、`SET_RULES` か `WORKOUT_LOG_RULES`）→ `index.html` / `freeUi.js` → `calendarUi.js`（表示）→ `style.css`（`.set-row`）→ テスト |
| 保存項目を足す | `logic.js`（検証ルール）→ `storage.js`（初期値と変換）→ 記録を作る関数 → 画面 → テスト |
| 5/3/1の週構成や重量計算を変える | `logic.js`（`WARMUP_SCHEME` `MAIN_SCHEMES` `roundWeight`）→ `index.html`（週ボタン）→ テスト |
| 初期の5/3/1種目を足す | `storage.js`（`INITIAL_LIFTS` `BUILTIN_BODY_PARTS`）→ 既存データの `lifts` への追加処理 → テスト |
| 部位を足す | `logic.js`（`BODY_PARTS`）→ テスト。選択欄は自動で増える |
| タイマーを変える | `timer.js` → `timerUi.js` → `index.html` → `timer.test.js`。設定項目は `logic.js` も |

### 集計指標を足すときの手順

1. `calculateDailyStats()` の戻り値に項目を足す。
2. `METRICS` に `title`、`statKey`、`minStep`、`flatPadding`（必要なら `fractionDigits`）を足す。
3. `index.html` に `data-metric="キー名"` のボタンを足す。`chartUi.js` は変更不要です。
4. `logic.test.js` と `storage.test.js` は、集計結果をオブジェクト全体で比較しているため、期待値を更新する。`chart.test.js` にもケースを足す。
5. 単位がkg以外の場合は、`chartUi.js` のサマリーと、`chart.js` の軸ラベル・説明文の `kg` も直す。

### タブを足すときの手順

1. `index.html` に `<section class="panel" role="tabpanel" ... hidden>` と、`<button role="tab" aria-controls="...">` を足す。
2. 画面の処理を `initXxx()` として新しいモジュールにまとめる。
3. `ui.js` で初期化し、`renderAll()` に再描画を足す。開くたびに更新する場合は `selectTab()` にも足す。
4. 下部タブは自動で均等に並ぶ。6個以上にする場合は、320px幅で文字が収まるか確認する。

### 保存項目を足すときの注意

- **旧データを壊さない**: 新しい項目は省略を許可し、読むときに初期値を使う（例: `getSettings().restSeconds ?? DEFAULT_SETTINGS.restSeconds`）。必須にすると、既存データが「破損」扱いになります。
- **5/3/1記録の項目は `logs` に持たせる**: `workoutLogs` だけに足すと、次の `migrateData()` で消えます。`createWorkoutLog()` と `toWorkoutLog()` の両方を直してください。
- **フリー記録の項目は `createFreeLog()` に足す**: この関数は項目を列挙して記録を作るため、足さないと保存されません。
- **互換性のない変更**: `SCHEMA_VERSION` を上げる場合は、`validateData()` が旧版も受け付けるようにし、`migrateData()` に変換を足す。`STORAGE_KEY` と `DATA_VERSION` は変えない。

### その他の注意

- **週構成の変更は過去の記録にも影響する**: 5/3/1の統一ログは現在のセット構成から復元するため、カレンダーとグラフの過去の値も変わります。
- **初期種目の追加は既存ユーザーに注意**: `migrateData()` は種目マスターには追加しますが、`lifts`（TM）には追加しません。そのままでは、5/3/1の種目欄に出ず、削除もできない種目になります。

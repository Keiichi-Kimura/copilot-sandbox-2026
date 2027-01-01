# 5/3/1 トレーニング管理アプリの仕組み

このアプリは、ブラウザだけで動くトレーニング管理アプリです。画面操作は `ui.js`（5/3/1・履歴）、`freeUi.js`（フリー記録）、`exerciseUi.js`（種目管理）、`calendarUi.js`（カレンダー）、計算とデータ検証は `logic.js`、カレンダーの日付計算と集計は `calendar.js`、保存は `storage.js`、グラフは `chart.js`（描画）と `chartUi.js`（画面操作）、インターバルタイマーは `timer.js`（計算）と `timerUi.js`（画面・通知）に分かれています。要件は [spec.md](./spec.md) を参照してください。

## ファイル構成

| ファイル | 役割 |
| --- | --- |
| [index.html](../index.html) | 画面の骨組み。入力欄、ボタン、表示先を定義し、CSSと `ui.js` を読み込む。 |
| [style.css](../style.css) | 色、カード、タブ、グラフ、スマートフォン向けの表示を定義する。 |
| [src/logic.js](../src/logic.js) | セット重量・プレート・推定1RMの計算、記録の作成・更新、データ検証を行う。 |
| [src/storage.js](../src/storage.js) | 初期データの生成、保存データの読み書き、JSONの入出力を行う。 |
| [src/chart.js](../src/chart.js) | 記録を指標ごとのグラフ用データに整形し、座標とSVGを作成する。 |
| [src/chartUi.js](../src/chartUi.js) | 推移グラフの種目・指標・期間の選択と、サマリーを表示する。 |
| [src/timer.js](../src/timer.js) | タイマーの入力検証、残り時間、表示形式、終了音データの生成を行う。 |
| [src/timerUi.js](../src/timerUi.js) | タイマーの画面操作、通知、音声再生、Wake Lockを制御する。 |
| [src/ui.js](../src/ui.js) | 他のモジュールをつなぎ、5/3/1・履歴画面とタブ切り替えを制御する。 |
| [src/freeUi.js](../src/freeUi.js) | フリー記録のセット入力、保存、選択日の記録の表示と削除を行う。 |
| [src/exerciseUi.js](../src/exerciseUi.js) | 部位ごとの種目一覧、種目の追加と削除を行う。 |
| [src/calendar.js](../src/calendar.js) | 月間カレンダーの生成と、日付ごとの記録の集計・抽出を行う。 |
| [src/calendarUi.js](../src/calendarUi.js) | カレンダーと選択日の記録の表示、記録の削除を行う。 |
| [src/dom.js](../src/dom.js) | 画面モジュール共通のDOM操作を定義する。 |
| [tests/timer.test.js](../tests/timer.test.js) | タイマーの入力範囲、残り時間、復元判定、終了音データをテストする。 |
| [tests/logic.test.js](../tests/logic.test.js) | 計算、記録操作、入力・スキーマ検証などをテストする。 |
| [tests/storage.test.js](../tests/storage.test.js) | モックの保存領域を使い、読み書き、破損時の処理、JSON入出力をテストする。 |
| [tests/chart.test.js](../tests/chart.test.js) | グラフの指標ごとのデータ、選択肢、期間、メッセージ、座標計算、SVG出力をテストする。 |
| [tests/calendar.test.js](../tests/calendar.test.js) | 月間カレンダーの生成と、日付ごとの集計・抽出をテストする。 |
| [docs/spec.md](./spec.md) | 要件、データ構造、設計方針を定義する。 |
| [docs/architecture.md](./architecture.md) | この解説ドキュメント。 |
| [README.md](../README.md) | 起動方法、テスト方法、iPhoneのホーム画面への追加方法を説明する。 |
| [package.json](../package.json) | Node.jsでES Modulesを使う設定とテストコマンドを定義する。 |
| [manifest.json](../manifest.json) | ホーム画面からの起動方法とアイコンを定義する。 |
| [icons/](../icons/) | アプリアイコンのSVGとPNGを格納する。 |
| [.github/copilot-instructions.md](../.github/copilot-instructions.md) / [.gitignore](../.gitignore) | 開発支援の指示とGitの追跡対象外を定義する。 |

## データの流れ

### データと状態

- アプリデータ `data` は `version`、`settings`（バー重量・丸め単位・プレート・タイマー秒数と通知の設定）、`cycle`、`lifts`、`logs` と、`schemaVersion: 2` で追加した `exercises`（種目マスター）、`workoutLogs`（統一ログ）からなるオブジェクトです。`lifts` は5/3/1種目ごとの名前・TM（Training Max）・サイクルの増分を持ちます。初期値は `createInitialData()` を参照してください。
- 5/3/1の記録は `logs` が正です。`workoutLogs` の `mode: "531"` は、読み込み・保存・入出力のたびに `migrateData()` が `logs` から作り直します（`mode: "free"` は保持します）。画面のメモリ上の `data` も、`commit()` が `migrateData()` を通してそろえます。フリー記録は `workoutLogs` に直接追加・削除します。`logs` はメインセットを持たないため、当時のTMと週から予定の重量・回数を復元します。
- `ui.js` の `data` は実行中の画面が使う状態です。`selectedLiftKey`、`selectedWeek` もメモリ上で管理します。グラフの種目・指標・期間は `chartUi.js` がメモリ上で管理します。
- `drafts` は種目と週ごとのチェック状態、レップ数、メモ、今回保存した記録を保持します。**チェック状態と未保存の下書きは `logs` に保存されず、再読み込みで消えます。**
- 永続データは `localStorage` の `w531_tracker_data_v2` にJSON文字列として保存します。サーバーへの送信や端末間の自動同期はありません。

### 起動時

```mermaid
flowchart TD
  HTML["index.html: type=module で ui.js を読み込む"] --> UI["ui.js: モジュールを読み込んで実行"]
  UI --> CS["storage.js: createStorage()"]
  CS --> LOAD["storage.js: store.load()"]
  LOAD --> PARSE["logic.js: parseImportData() → validateData()"]
  LOAD --> INIT["storage.js: createInitialData()<br/>未保存・破損・利用不可の場合"]
  LOAD --> STATE["ui.js: data と選択状態を初期化"]
  PARSE --> STATE
  INIT --> STATE
  STATE --> BIND["ui.js: bindEvents()"]
  BIND --> ALL["ui.js: renderAll()"]
  ALL --> WORKOUT["renderWorkout() → calculateWorkoutSets()<br/>→ createSetItem() → formatPlates()"]
  WORKOUT --> RESULT["updateResult() → buildCurrentLog()<br/>→ createWorkoutLog() / generateSummary()"]
  ALL --> TM["renderTmList()"]
  ALL --> HISTORY["renderHistory()"]
  ALL --> CHART["chartUi.js: render() → chart.js: renderChart()"]
```

保存がない初回起動では初期データを返しますが、その時点では書き込みません。破損データは元の文字列の `w531_tracker_data_v2_corrupted` への退避を試み、初期データで起動して警告します。保存領域を利用できない場合も初期データで起動し、警告します。

### ボタン押下時の例：週の切り替え

```mermaid
flowchart TD
  CLICK["index.html: Week ボタンを押す"] --> HANDLER["ui.js: bindEvents() で登録した click ハンドラー"]
  HANDLER --> SELECT["data-week を読み selectedWeek を更新"]
  SELECT --> RENDER["renderWorkout()"]
  RENDER --> SETS["logic.js: calculateWorkoutSets()<br/>→ roundWeight()"]
  RENDER --> ITEMS["ui.js: createSetItem() → formatPlates()<br/>→ logic.js: calculatePlates()"]
  RENDER --> UPDATE["ui.js: updateResult()"]
  UPDATE --> LOG["buildCurrentLog() → logic.js: createWorkoutLog()<br/>→ calculateWorkoutSets() / estimate1RM()"]
  UPDATE --> SUMMARY["logic.js: generateSummary()"]
  SUMMARY --> DOM["推定1RM・サマリー・保存ボタンを更新"]
```

`estimate1RM()` はAMRAPの実績レップ数がある場合に呼ばれます。週の切り替え自体は保存しません。種目選択も `renderWorkout()`、グラフの種目・指標・期間の選択は `chartUi.js` の `render()`、タブのボタンは `selectTab()` を呼びます。サイクル更新は確認後に `confirmAndAdvanceCycle()` → `advanceCycle()` → `commit()`、コピーは `copySummary()` を通ります。

### 記録保存時

```mermaid
flowchart TD
  CLICK["index.html: 記録を保存ボタン"] --> SAVE["ui.js: saveWorkout()"]
  SAVE --> CHECK{"AMRAP週で<br/>レップ数が不正？"}
  CHECK -- はい --> ERROR["showToast() でエラー表示"]
  CHECK -- いいえ --> BUILD["buildCurrentLog()"]
  BUILD --> ID["logic.js: formatLocalDate() / createLogId()<br/>同日保存済みなら既存IDを再利用"]
  BUILD --> LOG["logic.js: createWorkoutLog()<br/>→ calculateWorkoutSets() / estimate1RM()"]
  LOG --> UPSERT["logic.js: upsertLog()<br/>同じIDを更新、なければ追加"]
  UPSERT --> COMMIT["ui.js: commit() → logic.js: validateData()"]
  COMMIT --> STORE["storage.js: store.save()<br/>→ validateData() → localStorage.setItem()"]
  STORE --> FEEDBACK["ui.js: 保存結果を通知"]
  COMMIT --> CHART["chartUi.js: render() → chart.js: renderChart()"]
  FEEDBACK --> REFRESH["updateResult() / renderHistory()"]
```

Week 1〜3ではAMRAPの実績レップ数に0以上の整数が必要です。Deload（Week 4）はAMRAPがなく、関連値は `null` です。同じ下書きから同日に再保存すると同じIDを更新し、日付が変われば新しいIDを作ります。保存内容は日付、サイクル、週、種目、当時のTM、AMRAP重量・回数、推定1RM、メモです。

`commit()` は検証後、まずメモリ上の `data` を更新してから保存を試みます。保存領域への書き込みが失敗しても画面上の変更は残り、警告とJSONエクスポートの案内が表示されます。再読み込み前に退避が必要です。

### 履歴・グラフ・バックアップ

- `renderHistory()` は記録を新しい日付順に表示します。削除ボタンは確認後に `deleteLog()` → `removeLog()` → `commit()` を呼び、再描画します。
- グラフは、すべての保存・削除・種目追加が通る `commit()` と、`renderAll()` が `chartUi.js` の `render()` を呼んで更新します。
- `chartUi.js` は `calculateDailyStats()` の結果を指標ごとの系列にし、選択肢・サマリー・グラフを描画します。`renderChart()` は選択期間で絞り、記録が0件または期間内が0件なら案内を表示します。記録が1日分だけの場合は中央に点を描きます。
- 終了日は通常今日ですが、未来の記録があればその日です。横軸は日数に比例し、6点以下は重ならない数値を表示、7点以上は最新値だけを表示します。
- `downloadBackup()` は現在のメモリ上のデータを `exportData()` で検証してJSONにし、ダウンロードします。`importBackup()` はファイルを読み、`parseImportData()` で検証し、上書き確認後に `store.importData()` で保存します。不正なファイルや保存失敗時は既存データを変更せずエラーを表示します。

### カレンダー

- `calendarUi.js` はカレンダータブを開くたびに `workoutLogs` から描画し直します。日付は `"YYYY-MM-DD"` の文字列のまま比較し、曜日や月の計算は年・月・日の整数から行うため、タイムゾーンでずれません。
- 削除は `ui.js` の `deleteWorkoutLog()` が行います。5/3/1の記録は `findSourceLog()` で元の `logs` を特定して削除し、フリー記録は `workoutLogs` から削除します。

### インターバルタイマー

- `ui.js` が `initRestTimer()` を呼んで初期化します。秒数と音の設定は `settings` に保存し、実行中の状態（終了予定時刻と秒数）は別キー `w531_tracker_timer_v1` に保存します。
- 残り時間は毎回、終了予定時刻との差で求めます。バックグラウンドで更新が止まってもずれず、再読み込み後も再開できます。
- ブラウザがバックグラウンドのJavaScriptを止めるため、終了音は開始時に `createAlarmWav()` で「秒数分の無音＋ビープ音」を作り、`<audio>` で再生して予約します。設定がONなら `navigator.audioSession.type` を `playback`、OFFなら `ambient` にします（対応ブラウザのみ）。`playback` では他アプリの音楽が止まり、終了後も再開しません。
- iOSで通知方法を「iPhoneの標準タイマー」にした場合は音を予約せず、`createShortcutUrl()` のURLでショートカットを呼び出します。
- 終了時はアイコン（[rest-done.svg](../icons/rest-done.svg)）付きのポップアップ（`<dialog>`）を表示します。画面が非表示かフォーカス外で許可があれば、ブラウザ通知も出します（iOSでは使いません）。
- 再読み込みで復元したタイマーは、ユーザー操作がないため終了音を予約できません。ポップアップは表示します。

## 主要な関数の入力と出力

以下の `data` はアプリデータ、`log` は1件の記録、`settings` は重量設定です。`void` は戻り値を利用しない処理を表します。UI内の関数はモジュール外に公開されていません。

### [logic.js](../src/logic.js)

DOMや保存領域に依存しない計算・データ操作です。主要な更新関数は元データを直接変更せず、新しいオブジェクトを返します。

| 関数 | 入力 → 出力 |
| --- | --- |
| `roundWeight(weight, roundingUnit?, minWeight?)` | 重量・丸め単位・下限 → 丸め後の重量。 |
| `calculateWorkoutSets(tm, week, settings?)` | TM・週・設定 → `{ warmup, main }`。各セットは割合、回数、AMRAPの有無、重量を持つ。 |
| `calculatePlates(totalWeight, barWeight?, availablePlates?)` | 総重量・バー重量・使用可能なプレート → 片側の `{ weight, count }` 配列。表現できない端数は切り捨てる。 |
| `estimate1RM(weight, reps)` | 重量・実績回数 → Epley式による推定1RM。0回・1回は重量そのもの。 |
| `updateTrainingMax(data, liftKey, tm)` | データ・種目キー・新TM → 指定種目を更新したデータ。 |
| `advanceCycle(data)` | データ → 全種目に増分を加え、サイクルを進めたデータ。 |
| `parseNonNegativeNumber(text)` | 入力文字列 → 0以上の有限数値、または不正・空欄なら `null`。 |
| `formatLocalDate(date?)` | 日時（省略時は現在） → 端末のローカル日付 `YYYY-MM-DD`。 |
| `createLogId(logs, date)` | 既存記録・日付 → 日付ごとの連番ID。 |
| `createWorkoutLog(data, input)` | データ・ID・日付・種目・週・実績回数・メモ → 当時のTMや推定1RMを含む記録。未入力またはDeloadでは推定1RMが `null`。 |
| `upsertLog(data, log)` | データ・記録 → 同じIDを置換、または新規追加したデータ。 |
| `removeLog(data, log)` | データ・その `logs` に含まれる記録オブジェクト → その記録を除いたデータ。同一IDの別記録は残す。 |
| `generateSummary(log, liftName, settings?)` | 記録・種目名・設定 → SNS用の改行区切りテキスト。 |
| `calculateDailyStats(workoutLogs, exerciseId)` | 統一ログ・種目ID → 日付昇順の `{ date, max1RM, maxWeight, totalVolume }` 配列。アップセットと重量・回数が0以下のセットは除き、同じ日は合算する。 |
| `validateData(data)` | 任意の値 → `{ valid, errors }`。バージョン、設定、種目、記録などを検証する。`schemaVersion` 導入前の形式も受け付ける。 |
| `parseImportData(text)` | JSON文字列 → `{ valid, errors, data }`。構文または検証エラー時の `data` は `null`。 |

### [storage.js](../src/storage.js)

| 関数 | 入力 → 出力 |
| --- | --- |
| `createInitialData()` | なし → 呼び出しごとに独立した初期データ。 |
| `migrateData(data)` | 検証済みデータ → `schemaVersion: 2` のデータ。何度適用しても同じ結果になる。 |
| `findSourceLog(data, workoutLog)` | データ・5/3/1の統一ログ → 元になった `logs` の記録。フリー記録は `undefined`。 |
| `addExercise(data, { name, bodyPart })` | データ・種目名・部位 → ユーザー種目を追加したデータ。 |
| `archiveExercise(data, exerciseId)` | データ・種目ID → ユーザー種目を `archived: true` にしたデータ。5/3/1種目は例外。 |
| `exportData(data)` | データ → `{ ok, errors, text }`。検証成功時は整形済みJSON、不正時は `text: null`。 |
| `createStorage(storage?)` | `getItem` / `setItem` を持つ保存先（省略時はブラウザの `localStorage`） → `load`、`save`、`importData`、`loadTimer`、`saveTimer` を持つオブジェクト。テストではモックを渡せる。 |
| `store.loadTimer(now?)` / `store.saveTimer(timer)` | 現在時刻 → 実行中タイマーまたは `null` / タイマーまたは `null` → `void`。 |
| `store.load()` | なし → `{ data, status, errors }`。状態は `ok`、`empty`、`corrupted`、`unavailable` のいずれか。 |
| `store.save(data)` | データ → `{ ok, errors }`。検証後にJSONとして保存する。 |
| `store.importData(text)` | JSON文字列 → `{ ok, errors, data }`。検証と保存の両方に成功した場合のみ `data` を返す。 |

### [calendar.js](../src/calendar.js)

月は1〜12、日付は `YYYY-MM-DD` です。

| 関数 | 入力 → 出力 |
| --- | --- |
| `formatDateKey(year, month, day)` / `parseDateKey(dateKey)` | 年・月・日 / 日付文字列 → 日付文字列 / `{ year, month, day }`。 |
| `getWeekday(year, month, day)` / `shiftMonth(year, month, delta)` | 日付 / 年月と月数 → 0（日）〜6（土） / `{ year, month }`。 |
| `createMonthGrid(year, month)` | 年月 → 日曜始まりの週の配列。各日は `{ date, day, inMonth }`。 |
| `summarizeLogsByDate(workoutLogs)` | 統一ログ → 日付ごとの `{ count, has531, hasFree }` の `Map`。 |
| `getLogsByDate(workoutLogs, date)` | 統一ログ・日付 → その日の記録。 |

### [chart.js](../src/chart.js)

| 関数 | 入力 → 出力 |
| --- | --- |
| `buildChartSeries(workoutLogs, exerciseId, metric)` | 統一ログ・種目ID・指標（`maxRm` / `maxWeight` / `totalVolume`） → 日付昇順の `{ date, value }` 配列（1日1件）。 |
| `formatMetricValue(value, metric)` | 値・指標 → 3桁区切りの文字列。最大RMは小数第1位まで。 |
| `summarizeSeries(series)` | 全データ → `{ latest, best, days }`、空なら `null`。 |
| `groupChartExercises(exercises, workoutLogs)` | 種目マスター・統一ログ → 部位ごとの選択肢。削除済み種目は記録がある場合だけ含む。 |
| `getPeriodRange(series, period, today)` | 日付昇順のデータ・期間・今日 → `{ start, end }`。不正な期間は例外。 |
| `filterByRange(series, range)` | データ・開始日と終了日 → 両端を含む期間内の配列。 |
| `getChartMessage(totalCount, visibleCount)` | 全期間の件数・期間内件数 → 案内文、または描画可能なら `null`。 |
| `calculateChartLayout(series, range, metric)` | 期間内データ・期間・指標 → 描画領域、点、横軸・縦軸の目盛り座標、空なら `null`。 |
| `renderChart(container, series, options)` | 描画先・全データ・種目名・指標・期間・今日 → `void`。案内文またはSVGを描画する。 |

### [chartUi.js](../src/chartUi.js)

| 関数 | 入力 → 出力 |
| --- | --- |
| `initChart({ getData })` | 現在のデータを返す関数 → `{ render }`。種目・指標・期間の操作を登録する。 |

### [timer.js](../src/timer.js) / [timerUi.js](../src/timerUi.js)

| 関数 | 入力 → 出力 |
| --- | --- |
| `isValidRestSeconds(value)` / `parseRestSeconds(text)` | 値 / 入力文字列 → 10〜600の整数かどうか / 秒数または `null`。 |
| `getRemainingSeconds(endAt, now)` / `formatDuration(seconds)` | 終了予定時刻と現在時刻 / 秒数 → 残り秒数 / `m:ss`。 |
| `isValidTimer(timer, now)` | 保存値と現在時刻 → 復元できるかどうか。 |
| `createShortcutUrl(seconds)` | 秒数 → 標準タイマーを開始するショートカットのURL。 |
| `createAlarmWav(delaySeconds)` | 秒数 → 無音の後にビープ音が鳴るWAVのバイト列。 |
| `initRestTimer({ store, getSettings, saveSettings, showToast })` | 依存する処理 → `{ renderSettings }`。イベントを登録し、実行中タイマーを再開する。 |

### [ui.js](../src/ui.js)

| 関数 | 入力 → 出力・副作用 |
| --- | --- |
| `getDraft()` / `findUpdatableLog(draft)` | 現在の選択 / 下書き → 種目・週ごとの下書き / 当日に更新可能な記録または `null`。 |
| `hasAmrap()` / `parseReps(text)` | 現在の選択 / 入力文字列 → AMRAPの有無 / 0以上の整数または `null`。 |
| `buildCurrentLog()` | 現在の選択と下書き → 表示・保存用の記録。 |
| `formatPlates(weight)` / `createSetItem(set, key, draft)` | 重量 / セット情報・キー・下書き → プレート表示文字列 / チェックボックス付きのDOM要素。 |
| `renderWorkout()` / `updateResult()` | 現在の状態 → `void`。セット一覧 / 推定1RM・サマリー・保存ボタンを更新する。 |
| `saveWorkout()` / `commit(next, message)` | 現在の入力 / 更新データと成功メッセージ → `void` / 画面に反映したかの真偽値。`commit` は保存失敗でも有効なデータを画面に残す。 |
| `copySummary()` | 現在のサマリー → コピーを試み、結果を通知する非同期処理。 |
| `changeTrainingMax(liftKey, input)` / `renderTmList()` | 種目キーと入力欄 / 現在のデータ → TMを検証・更新 / TM入力欄を描画する。 |
| `confirmAndAdvanceCycle()` | 現在のデータ → 確認後にサイクルを更新・再描画する。 |
| `createHistoryItem(log)` / `deleteLog(log)` | 記録 → 履歴のDOM要素 / 記録の削除と再描画。 |
| `renderHistory()` | 現在の記録 → 5/3/1の履歴を描画する。 |
| `downloadBackup()` / `importBackup(input)` | 現在のデータ / ファイル入力欄 → JSONダウンロード / 検証・確認後のインポート。後者は非同期処理。 |
| `renderAll()` / `selectTab(selected)` / `bindEvents()` | 現在の状態 / 選択タブ / なし → 画面全体を描画 / タブを切り替え / イベントを登録する。 |
| `createElement(tag, options, ...children)` | タグ名・文字列やクラス名・子要素 → DOM要素。 |
| `showToast(message, isError?)` / `showWarning(message)` / `showImportError(errors)` | メッセージやエラー → 通知・警告・インポートエラーを画面に表示する。 |

## ブラウザ開発の補足

- **ES Modules**: [index.html](../index.html) の `<script type="module" src="src/ui.js">` が入口です。[logic.js](../src/logic.js) などは `export` で関数を公開し、[ui.js](../src/ui.js) は `import` して呼び出します。[storage.js](../src/storage.js) も `logic.js` の検証関数を読み込みます。起動は [README.md](../README.md) のようにローカルサーバー経由で行います。
- **DOM操作**: DOMはHTMLをJavaScriptから操作するための画面の構造です。[ui.js](../src/ui.js) の `$()` は `document.getElementById()` で要素を取得し、`textContent`、`value`、`hidden`、`replaceChildren()` で表示を更新します。`createElement()` は入力文字列をHTMLとして解釈させず `textContent` に設定します。[chart.js](../src/chart.js) の `createSvg()` は `document.createElementNS()` でSVG要素を作ります。
- **イベントリスナー**: [ui.js](../src/ui.js) の `bindEvents()` は `addEventListener()` でクリックや入力の処理を登録します。週ボタンは親要素でクリックを受け取り、押された要素の `data-week` を `event.target.dataset` から読みます。動的に作るチェックボックスや削除ボタンには、生成時にリスナーを付けます。
- **localStorageとJSON**: [storage.js](../src/storage.js) の `load()` は `getItem()`、`save()` は `setItem()` を使います。保存できるのは文字列なので `JSON.stringify()` で変換し、読み込み時は [logic.js](../src/logic.js) の `parseImportData()` が `JSON.parse()` と検証を行います。ブラウザの設定や容量によって読み書きできない場合があります。
- **非同期処理**: [ui.js](../src/ui.js) の `copySummary()` と `importBackup()` は `async` / `await` でコピーやファイル読み込みの完了を待ちます。コピーにClipboard APIを使えない場合は選択コピーも試みます。
- **テスト**: [package.json](../package.json) の設定により `npm test`、または `node --test` でNode.js標準テストを実行します。計算と保存・グラフのデータ処理を画面から分離することで、ブラウザを起動せずに検証できます。画面全体の自動テストは現在の `tests/` にはありません。

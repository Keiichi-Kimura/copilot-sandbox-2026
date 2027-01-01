// DOM操作とイベント処理。計算は logic.js、永続化は storage.js に任せる。

import {
  advanceCycle,
  calculatePlates,
  calculateWorkoutSets,
  createLogId,
  createWorkoutLog,
  formatLocalDate,
  generateSummary,
  parseImportData,
  parseNonNegativeNumber,
  removeLog,
  updateTrainingMax,
  upsertLog,
  validateData,
} from './logic.js';
import { initCalendar } from './calendarUi.js';
import { renderChart } from './chart.js';
import { $, createElement } from './dom.js';
import { initExercises } from './exerciseUi.js';
import { initFreeLog } from './freeUi.js';
import {
  CORRUPTED_BACKUP_KEY,
  createStorage,
  exportData,
  findSourceLog,
  migrateData,
} from './storage.js';
import { initRestTimer } from './timerUi.js';

const TOAST_DURATION_MS = 3000;
const MAX_SHOWN_ERRORS = 5;

const store = createStorage();
const loaded = store.load();
let { data } = loaded;
let selectedLiftKey = Object.keys(data.lifts)[0];
let chartLiftKey = selectedLiftKey;
let chartPeriod = 'all';
let selectedWeek = 1;
// 種目を行き来してもチェックや入力が消えないよう、種目と週ごとに保持する
const drafts = new Map();
let toastTimer;

function showToast(message, isError = false) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.toggle('is-error', isError);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, TOAST_DURATION_MS);
}

function showWarning(message) {
  $('warning').textContent = message;
  $('warning').hidden = false;
}

/**
 * データを反映して保存する。
 *
 * @param {object} next 更新後のデータ
 * @param {string} message 成功時の通知
 * @returns {boolean} 画面に反映した場合 true
 */
function commit(next, message) {
  if (!validateData(next).valid) {
    showToast('入力値が不正なため保存できません', true);
    return false;
  }
  // 5/3/1の操作は logs だけを更新するため、画面上の workoutLogs もここでそろえる
  data = migrateData(next);
  const { ok, errors } = store.save(data);
  if (ok) {
    $('warning').hidden = true;
    showToast(message);
  } else {
    // 保存できなくても画面には残し、エクスポートで退避できるようにする
    showWarning(`${errors.join(' ')}。再読み込み前にJSONをエクスポートしてください。`);
    showToast('保存できませんでした', true);
  }
  return true;
}

const draftKey = () => `${selectedLiftKey}:${selectedWeek}`;

function getDraft() {
  if (!drafts.has(draftKey())) {
    drafts.set(draftKey(), { checked: new Set(), reps: '', memo: '', saved: null });
  }
  return drafts.get(draftKey());
}

const hasAmrap = () =>
  calculateWorkoutSets(data.lifts[selectedLiftKey].tm, selectedWeek, data.settings)
    .main.some((set) => set.isAmrap);

function parseReps(text) {
  const reps = parseNonNegativeNumber(text);
  return Number.isInteger(reps) ? reps : null;
}

// 日付が変わった後の保存は、前の記録を上書きせず新しい記録にする
function findUpdatableLog(draft) {
  return draft.saved?.date === formatLocalDate() ? draft.saved : null;
}

function buildCurrentLog() {
  const draft = getDraft();
  const previous = findUpdatableLog(draft);
  const date = formatLocalDate();
  return createWorkoutLog(data, {
    id: previous?.id ?? createLogId(data.logs, date),
    date,
    liftKey: selectedLiftKey,
    week: selectedWeek,
    amrapReps: parseReps(draft.reps),
    memo: draft.memo,
  });
}

function formatPlates(weight) {
  const { barWeight, availablePlates } = data.settings;
  const plates = calculatePlates(weight, barWeight, availablePlates);
  if (plates.length === 0) return 'バーのみ';
  return `片側: ${plates.map((p) => `${p.weight}kg×${p.count}`).join(' + ')}`;
}

function createSetItem(set, key, draft) {
  const checkbox = createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = draft.checked.has(key);
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) draft.checked.add(key);
    else draft.checked.delete(key);
  });

  const reps = `${set.reps}${set.isAmrap ? '+' : ''}`;
  const description = createElement('span', {},
    createElement('span', { className: 'set-main', text: `${set.weight}kg × ${reps}` }),
    createElement('span', {
      className: 'set-plates',
      text: `${set.percent}% ・ ${formatPlates(set.weight)}`,
    }),
  );
  return createElement('li', {}, createElement('label', {}, checkbox, description));
}

// 入力のたびに呼ぶため、フォーカスが外れないようセット一覧は作り直さない
function updateResult() {
  const draft = getDraft();
  const log = buildCurrentLog();
  const previous = findUpdatableLog(draft);
  const isUnchanged = previous !== null
    && previous.amrapReps === log.amrapReps
    && previous.memo === log.memo;

  $('estimate').textContent = log.estimated1RM === null ? '-' : `${log.estimated1RM.toFixed(1)}kg`;
  $('summary').value = generateSummary(log, data.lifts[selectedLiftKey].name, data.settings);
  $('save-log').disabled = isUnchanged;
  $('save-log').textContent = isUnchanged ? '記録済み' : previous ? '記録を更新' : '記録を保存';
}

function renderWorkout() {
  const draft = getDraft();
  const { tm } = data.lifts[selectedLiftKey];
  const { warmup, main } = calculateWorkoutSets(tm, selectedWeek, data.settings);

  $('lift-select').value = selectedLiftKey;
  for (const button of $('week-selector').children) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.week) === selectedWeek));
  }
  $('tm-label').textContent = `TM ${tm}kg / バー ${data.settings.barWeight}kg`;
  $('warmup-sets').replaceChildren(
    ...warmup.map((set, i) => createSetItem(set, `warmup-${i}`, draft)),
  );
  $('main-sets').replaceChildren(
    ...main.map((set, i) => createSetItem(set, `main-${i}`, draft)),
  );
  $('amrap-area').hidden = !hasAmrap();
  $('amrap-reps').value = draft.reps;
  $('memo').value = draft.memo;
  updateResult();
}

function saveWorkout() {
  if (hasAmrap() && parseReps(getDraft().reps) === null) {
    showToast('AMRAPのレップ数を0以上の整数で入力してください', true);
    $('amrap-reps').focus();
    return;
  }
  const log = buildCurrentLog();
  if (commit(upsertLog(data, log), '記録を保存しました')) {
    getDraft().saved = log;
    updateResult();
    renderHistory();
  }
}

async function copySummary() {
  updateResult();
  const summary = $('summary');
  let copied;
  try {
    await navigator.clipboard.writeText(summary.value);
    copied = true;
  } catch {
    // HTTPで開いた場合などは Clipboard API が使えないため、選択コピーを試す
    summary.select();
    summary.setSelectionRange(0, summary.value.length);
    copied = document.execCommand('copy');
  }
  if (copied) showToast('コピーしました');
  else showToast('コピーできません。テキストを長押ししてコピーしてください', true);
}

function changeTrainingMax(liftKey, input) {
  const tm = parseNonNegativeNumber(input.value);
  const { name, tm: currentTm } = data.lifts[liftKey];
  if (tm === null) {
    input.value = currentTm;
    showToast('TMは0以上の数値で入力してください', true);
    return;
  }
  if (tm === currentTm) return;

  if (commit(updateTrainingMax(data, liftKey, tm), `${name}のTMを保存しました`)) {
    // 重量が変わるため、この種目のチェックと入力は作り直す
    for (const key of drafts.keys()) {
      if (key.startsWith(`${liftKey}:`)) drafts.delete(key);
    }
    renderWorkout();
  }
}

function renderTmList() {
  const rows = Object.entries(data.lifts).map(([liftKey, lift]) => {
    const input = createElement('input');
    input.type = 'number';
    input.inputMode = 'decimal';
    input.min = '0';
    input.step = 'any';
    input.value = lift.tm;
    input.addEventListener('change', () => changeTrainingMax(liftKey, input));

    const label = createElement('span', {},
      createElement('span', { text: lift.name }),
      createElement('span', { className: 'muted', text: ` (+${lift.increment}kg)` }),
    );
    return createElement('label', { className: 'tm-row' }, label, input);
  });
  $('tm-list').replaceChildren(...rows);
}

function confirmAndAdvanceCycle() {
  const next = advanceCycle(data);
  const changes = Object.entries(next.lifts)
    .map(([key, lift]) => `${lift.name}: ${data.lifts[key].tm} → ${lift.tm}kg`);
  if (!confirm(`サイクル${next.cycle}へ進みますか？\n\n${changes.join('\n')}`)) return;

  if (commit(next, `サイクル${next.cycle}へ進みました`)) {
    drafts.clear();
    selectedWeek = 1;
    renderAll();
  }
}

function createHistoryItem(log) {
  const deload = log.week === 4 ? ' (Deload)' : '';
  const result = log.amrapReps === null
    ? `TM ${log.tmAtTime}kg`
    : `${log.amrapWeight}kg × ${log.amrapReps} ・ 推定1RM ${log.estimated1RM.toFixed(1)}kg`;
  const { name } = data.lifts[log.liftKey];
  const body = createElement('div', {},
    createElement('p', {
      className: 'muted',
      text: `${log.date} ・ サイクル${log.cycle} / Week ${log.week}${deload}`,
    }),
    createElement('p', { text: name }),
    createElement('p', { text: result }),
  );
  if (log.memo) body.append(createElement('p', { className: 'muted', text: log.memo }));

  const deleteButton = createElement('button', { text: '削除', className: 'danger' });
  deleteButton.type = 'button';
  deleteButton.setAttribute('aria-label', `${log.date} ${name}の記録を削除`);
  deleteButton.addEventListener('click', () => {
    if (confirm(`この記録を削除しますか？\n\n${log.date} ${name}\n${result}`)) deleteLog(log);
  });
  return createElement('li', {}, body, deleteButton);
}

function deleteLog(log) {
  if (!commit(removeLog(data, log), '記録を削除しました')) return;
  // 削除した記録を「記録済み」扱いのままにせず、もう一度保存できるようにする
  for (const draft of drafts.values()) {
    if (draft.saved === log) draft.saved = null;
  }
  updateResult();
  renderHistory();
}

// カレンダーからの削除。5/3/1の記録は logs が正のため、元の記録を削除する
function deleteWorkoutLog(workoutLog) {
  if (workoutLog.mode === '531') {
    deleteLog(findSourceLog(data, workoutLog));
    return;
  }
  const workoutLogs = data.workoutLogs.filter((item) => item !== workoutLog);
  if (commit({ ...data, workoutLogs }, '記録を削除しました')) freeLog.render();
}

function updateChart() {
  $('chart-lift-select').value = chartLiftKey;
  for (const button of $('chart-period').children) {
    button.setAttribute('aria-pressed', String(button.dataset.period === chartPeriod));
  }
  renderChart($('chart-container'), data.logs, {
    liftKey: chartLiftKey,
    liftName: data.lifts[chartLiftKey].name,
    period: chartPeriod,
    today: formatLocalDate(),
  });
}

// 記録が変わる操作（保存・削除・インポート）はすべてここを通り、グラフも更新される
function renderHistory() {
  // 新しい日付を上にする。同じ日は後から保存したものを上にする
  const logs = [...data.logs].reverse().sort((a, b) => b.date.localeCompare(a.date));
  $('history-empty').hidden = logs.length > 0;
  $('history-list').replaceChildren(...logs.map(createHistoryItem));
  updateChart();
}

function downloadBackup() {
  const { ok, text } = exportData(data);
  if (!ok) {
    showToast('エクスポートできません', true);
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = createElement('a');
  link.href = url;
  link.download = `w531-backup-${formatLocalDate()}.json`;
  link.click();
  // 直後に破棄するとSafariでダウンロードに失敗することがある
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showImportError(errors) {
  const shown = errors.slice(0, MAX_SHOWN_ERRORS);
  if (errors.length > shown.length) shown.push(`ほか${errors.length - shown.length}件`);
  $('import-error').textContent = ['インポートできませんでした。既存データは変更していません。', ...shown]
    .join('\n');
  $('import-error').hidden = false;
}

async function importBackup(input) {
  const [file] = input.files;
  // 同じファイルを選び直しても change が発生するようにする
  input.value = '';
  if (!file) return;
  $('import-error').hidden = true;

  let text;
  try {
    text = await file.text();
  } catch {
    showImportError(['ファイルを読み込めません']);
    return;
  }
  // 不正なファイルでは確認を出さないよう、先に検証する
  const parsed = parseImportData(text);
  if (!parsed.valid) {
    showImportError(parsed.errors);
    return;
  }
  if (!confirm('現在のデータをすべて上書きします。よろしいですか？')) return;

  const result = store.importData(text);
  if (!result.ok) {
    showImportError(result.errors);
    return;
  }
  data = result.data;
  drafts.clear();
  freeLog.reset();
  if (!Object.hasOwn(data.lifts, selectedLiftKey)) {
    [selectedLiftKey] = Object.keys(data.lifts);
  }
  $('warning').hidden = true;
  renderAll();
  showToast('インポートしました');
}

function renderAll() {
  $('cycle-label').textContent = `サイクル ${data.cycle}`;
  for (const id of ['lift-select', 'chart-lift-select']) {
    $(id).replaceChildren(
      ...Object.entries(data.lifts).map(([key, lift]) => new Option(lift.name, key)),
    );
  }
  // インポートで表示中の種目がなくなる場合がある
  if (!Object.hasOwn(data.lifts, chartLiftKey)) [chartLiftKey] = Object.keys(data.lifts);
  renderWorkout();
  renderTmList();
  renderHistory();
  exercisesView.render();
  freeLog.render();
  calendar.render();
  restTimer.renderSettings();
}

function selectTab(selected) {
  for (const tab of document.querySelectorAll('[role="tab"]')) {
    const isSelected = tab === selected;
    tab.setAttribute('aria-selected', String(isSelected));
    $(tab.getAttribute('aria-controls')).hidden = !isSelected;
  }
  // 他のタブで変更した記録を反映する
  if (selected.id === 'tab-calendar') calendar.render();
  window.scrollTo(0, 0);
}

// 5/3/1タブ内の「ワークアウト」「TM管理」を切り替える
function selectView(view) {
  for (const button of $('view-switch').children) {
    const isSelected = button.dataset.view === view;
    button.setAttribute('aria-pressed', String(isSelected));
    $(`view-${button.dataset.view}`).hidden = !isSelected;
  }
}

function bindEvents() {
  for (const tab of document.querySelectorAll('[role="tab"]')) {
    tab.addEventListener('click', () => selectTab(tab));
  }
  $('view-switch').addEventListener('click', (event) => {
    const { view } = event.target.dataset;
    if (view) selectView(view);
  });
  $('lift-select').addEventListener('change', (event) => {
    selectedLiftKey = event.target.value;
    renderWorkout();
  });
  $('chart-lift-select').addEventListener('change', (event) => {
    chartLiftKey = event.target.value;
    updateChart();
  });
  $('chart-period').addEventListener('click', (event) => {
    const { period } = event.target.dataset;
    if (!period) return;
    chartPeriod = period;
    updateChart();
  });
  $('week-selector').addEventListener('click', (event) => {
    const { week } = event.target.dataset;
    if (!week) return;
    selectedWeek = Number(week);
    renderWorkout();
  });
  $('amrap-reps').addEventListener('input', (event) => {
    getDraft().reps = event.target.value;
    updateResult();
  });
  $('memo').addEventListener('input', (event) => {
    getDraft().memo = event.target.value;
    updateResult();
  });
  $('save-log').addEventListener('click', saveWorkout);
  $('copy-summary').addEventListener('click', copySummary);
  $('advance-cycle').addEventListener('click', confirmAndAdvanceCycle);
  $('export-data').addEventListener('click', downloadBackup);
  $('import-file').addEventListener('change', (event) => importBackup(event.target));
  // タブを開いたまま日付が変わっても、表示を当日に合わせる
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    updateResult();
    updateChart();
    freeLog.refreshDate();
    calendar.render();
  });
}

const freeLog = initFreeLog({ getData: () => data, commit, showToast });
const exercisesView = initExercises({
  getData: () => data,
  commit,
  showToast,
  onChange: () => freeLog.render(),
});
const calendar = initCalendar({ getData: () => data, deleteLog: deleteWorkoutLog });

const restTimer = initRestTimer({
  store,
  getSettings: () => data.settings,
  saveSettings: (patch) => commit(
    { ...data, settings: { ...data.settings, ...patch } },
    'タイマー設定を保存しました',
  ),
  showToast,
});
bindEvents();
renderAll();

if (loaded.status === 'corrupted') {
  showWarning('保存データが破損していたため、初期データで起動しました。'
    + `元のデータはキー ${CORRUPTED_BACKUP_KEY} への退避を試みています。`);
} else if (loaded.status === 'unavailable') {
  showWarning('このブラウザでは保存できません。再読み込みすると入力内容は失われます。');
}

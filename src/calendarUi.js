// カレンダー画面の描画と操作。日付の計算と集計は calendar.js に任せる。

import {
  createMonthGrid,
  getLogsByDate,
  getWeekday,
  parseDateKey,
  shiftMonth,
  summarizeLogsByDate,
} from './calendar.js';
import { $, createElement } from './dom.js';
import { formatLocalDate } from './logic.js';

const WEEKDAY_NAMES = ['日', '月', '火', '水', '木', '金', '土'];
const DELOAD_WEEK = 4;

const modeName = (log) => (log.mode === '531' ? '5/3/1' : 'フリー');

function formatSetLabel({ weight, reps, isWarmup, isAmrap }) {
  const labels = [isWarmup && 'アップ', isAmrap && 'AMRAP'].filter(Boolean);
  return { text: `${weight}kg × ${reps}`, labels };
}

function formatDateTitle(date) {
  const { year, month, day } = parseDateKey(date);
  return `${year}年${month}月${day}日（${WEEKDAY_NAMES[getWeekday(year, month, day)]}）`;
}

/**
 * カレンダー画面を初期化する。
 *
 * @param {object} options 依存する処理
 * @param {() => object} options.getData 現在のアプリデータを返す
 * @param {(log: object) => void} options.deleteLog 統一ログの記録を削除して保存する
 * @returns {{render: () => void}} 再描画。日付が変わっていれば「今日」も更新する
 */
export function initCalendar({ getData, deleteLog }) {
  let today = formatLocalDate();
  let selected = today;
  let shown = parseDateKey(today);

  // 別の日を選んでいなければ、日付が変わったときに選択と表示月も今日へ移す
  function syncToday() {
    const now = formatLocalDate();
    if (now === today) return;
    if (selected === today) {
      const previous = parseDateKey(today);
      if (shown.year === previous.year && shown.month === previous.month) {
        shown = parseDateKey(now);
      }
      selected = now;
    }
    today = now;
  }

  function createDayCell(cell, summary) {
    // 隣の月の日は、押し間違いを防ぐため空白にする
    if (!cell.inMonth) return createElement('span');

    const marks = createElement('span', { className: 'calendar-marks' });
    if (summary?.has531) marks.append(createElement('span', { className: 'mark mark-531' }));
    if (summary?.hasFree) marks.append(createElement('span', { className: 'mark mark-free' }));

    const button = createElement('button', { className: 'calendar-day' },
      createElement('span', { className: 'calendar-number', text: String(cell.day) }),
      marks,
    );
    button.type = 'button';
    button.dataset.date = cell.date;
    if (cell.date === today) button.setAttribute('aria-current', 'date');
    const modes = [summary?.has531 && '5/3/1', summary?.hasFree && 'フリー'].filter(Boolean);
    const record = summary ? `記録${summary.count}件（${modes.join('・')}）` : '記録なし';
    button.setAttribute('aria-label', `${formatDateTitle(cell.date)} ${record}`);
    return button;
  }

  // 作り直すとフォーカスが外れるため、選択の切り替えは属性だけを更新する
  function updateSelection() {
    for (const button of $('calendar-grid').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.date === selected));
    }
  }

  function renderMonth() {
    const summaries = summarizeLogsByDate(getData().workoutLogs);
    $('calendar-title').textContent = `${shown.year}年${shown.month}月`;
    $('calendar-grid').replaceChildren(
      ...createMonthGrid(shown.year, shown.month)
        .flat()
        .map((cell) => createDayCell(cell, summaries.get(cell.date))),
    );
    updateSelection();
  }

  function createSetItem(set) {
    const { text, labels } = formatSetLabel(set);
    return createElement('li', {},
      createElement('span', { text }),
      ...labels.map((label) => createElement('span', { className: 'badge', text: label })),
    );
  }

  function confirmAndDelete(log, name) {
    const sets = log.sets
      .map((set) => {
        const { text, labels } = formatSetLabel(set);
        return [...labels, text].join(' ');
      })
      .join(' / ');
    const message = `この記録を削除しますか？\n\n${log.date} ${name}（${modeName(log)}）\n${sets}`;
    if (!confirm(message)) return;
    deleteLog(log);
    render();
  }

  function createLogCard(log, name) {
    const button = createElement('button', { text: '削除', className: 'danger' });
    button.type = 'button';
    button.setAttribute('aria-label', `${log.date} ${name}の${modeName(log)}記録を削除`);
    button.addEventListener('click', () => confirmAndDelete(log, name));

    const card = createElement('li', { className: 'log-card' },
      createElement('div', { className: 'log-head' },
        createElement('div', {},
          createElement('p', { className: 'log-name', text: name }),
          createElement('span', {
            className: `badge mode-${log.mode}`,
            text: modeName(log),
          }),
        ),
        button,
      ),
    );
    if (log.mode === '531') {
      const { cycle, week, tm } = log.meta531;
      const deload = week === DELOAD_WEEK ? ' (Deload)' : '';
      card.append(createElement('p', {
        className: 'muted',
        text: `Cycle ${cycle} ・ Week ${week}${deload} ・ TM ${tm}kg`,
      }));
    }
    card.append(createElement('ol', { className: 'log-sets' }, ...log.sets.map(createSetItem)));
    if (log.note) card.append(createElement('p', { className: 'muted log-note', text: log.note }));
    return card;
  }

  function renderDay() {
    const { exercises, workoutLogs } = getData();
    // 削除済み（archived）の種目も含めて名前を引く
    const names = new Map(exercises.map((exercise) => [exercise.id, exercise.name]));
    const logs = getLogsByDate(workoutLogs, selected);
    $('calendar-day-title').textContent = `${formatDateTitle(selected)}の記録`;
    $('calendar-empty').hidden = logs.length > 0;
    $('calendar-logs').replaceChildren(
      ...logs.map((log) => createLogCard(log, names.get(log.exerciseId))),
    );
  }

  function render() {
    syncToday();
    renderMonth();
    renderDay();
  }

  function showMonth(delta) {
    shown = shiftMonth(shown.year, shown.month, delta);
    renderMonth();
  }

  $('calendar-prev').addEventListener('click', () => showMonth(-1));
  $('calendar-next').addEventListener('click', () => showMonth(1));
  $('calendar-today').addEventListener('click', () => {
    syncToday();
    selected = today;
    shown = parseDateKey(today);
    render();
  });
  $('calendar-grid').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    selected = button.dataset.date;
    updateSelection();
    renderDay();
  });

  return { render };
}

// フリー記録画面の描画と操作。入力の検証と記録の組み立ては logic.js に任せる。

import { $, createElement } from './dom.js';
import {
  BODY_PARTS,
  createFreeLog,
  formatLocalDate,
  groupExercisesByBodyPart,
} from './logic.js';

function createNumberInput(className, inputMode, step, value) {
  const input = createElement('input', { className });
  input.type = 'number';
  input.inputMode = inputMode;
  input.min = '0';
  input.step = step;
  input.value = value;
  return input;
}

// type="number" は解釈できない入力の value が空になるため、未入力と区別する
const readNumber = (input) => (input.validity.badInput ? 'invalid' : input.value);

const formatSet = ({ weight, reps, isWarmup }) =>
  `${isWarmup ? 'アップ ' : ''}${weight}kg × ${reps}`;

/**
 * フリー記録画面を初期化する。
 *
 * @param {object} options 依存する処理
 * @param {() => object} options.getData 現在のアプリデータを返す
 * @param {(next: object, message: string) => boolean} options.commit データを反映して保存する
 * @param {(message: string, isError?: boolean) => void} options.showToast 通知の表示
 * @returns {{render: () => void, reset: () => void, refreshDate: () => void}}
 *   再描画、入力欄の初期化、日付が変わったときの更新
 */
export function initFreeLog({ getData, commit, showToast }) {
  let exerciseId = '';
  let today = formatLocalDate();

  const rows = () => [...$('free-sets').children];

  // 行を増減するたびに、読み上げ用の番号と削除ボタンの状態をそろえる
  function updateRows() {
    const items = rows();
    items.forEach((row, index) => {
      const number = `${index + 1}セット目`;
      row.querySelector('.set-weight').setAttribute('aria-label', `${number}の重量(kg)`);
      row.querySelector('.set-reps').setAttribute('aria-label', `${number}の回数`);
      row.querySelector('.set-warmup').setAttribute('aria-label', `${number}はアップ`);
      const remove = row.querySelector('button');
      remove.setAttribute('aria-label', `${number}を削除`);
      remove.disabled = items.length === 1;
    });
  }

  function addRow({ weight = '', reps = '' } = {}) {
    const warmup = createElement('input', { className: 'set-warmup' });
    warmup.type = 'checkbox';
    const remove = createElement('button', { text: '×', className: 'danger' });
    remove.type = 'button';
    const row = createElement('li', { className: 'set-row' },
      createNumberInput('set-weight', 'decimal', '0.5', weight),
      createNumberInput('set-reps', 'numeric', '1', reps),
      createElement('label', { className: 'set-warmup-area' }, warmup),
      remove,
    );
    remove.addEventListener('click', () => {
      row.remove();
      updateRows();
    });
    $('free-sets').append(row);
    updateRows();
  }

  function copyLastRow() {
    const last = rows().at(-1);
    addRow({
      weight: last.querySelector('.set-weight').value,
      reps: last.querySelector('.set-reps').value,
    });
  }

  function resetInputs() {
    $('free-sets').replaceChildren();
    addRow();
    $('free-note').value = '';
  }

  function deleteLog(log, label) {
    if (!confirm(`この記録を削除しますか？\n\n${label}`)) return;
    const data = getData();
    // インポートしたデータはIDが重複し得るため、記録そのもので特定する
    const workoutLogs = data.workoutLogs.filter((item) => item !== log);
    if (commit({ ...data, workoutLogs }, '記録を削除しました')) renderLogs();
  }

  function createLogItem(log, name) {
    const sets = log.sets.map(formatSet).join(' / ');
    const body = createElement('div', {},
      createElement('p', { text: name }),
      createElement('p', { className: 'muted', text: sets }),
    );
    if (log.note) body.append(createElement('p', { className: 'muted', text: log.note }));

    const button = createElement('button', { text: '削除', className: 'danger' });
    button.type = 'button';
    button.setAttribute('aria-label', `${log.date} ${name}の記録を削除`);
    button.addEventListener('click', () => deleteLog(log, `${log.date} ${name}\n${sets}`));
    return createElement('li', {}, body, button);
  }

  function renderLogs() {
    const { exercises, workoutLogs } = getData();
    const date = $('free-date').value;
    const names = new Map(exercises.map((exercise) => [exercise.id, exercise.name]));
    // 保存した直後の記録が見えるよう、新しいものを上にする
    const logs = workoutLogs.filter((log) => log.mode === 'free' && log.date === date).reverse();
    $('free-logs-empty').hidden = logs.length > 0;
    $('free-logs').replaceChildren(
      ...logs.map((log) => createLogItem(log, names.get(log.exerciseId))),
    );
  }

  function renderExerciseOptions() {
    const part = $('free-body-part').value;
    const groups = groupExercisesByBodyPart(getData().exercises)
      .filter((group) => part === '' || group.bodyPart === part);
    const select = $('free-exercise');
    select.replaceChildren(...groups.map(({ bodyPart, exercises }) => {
      const group = createElement('optgroup', {},
        ...exercises.map(({ id, name }) => new Option(name, id)));
      group.label = bodyPart;
      return group;
    }));

    const ids = groups.flatMap((group) => group.exercises.map(({ id }) => id));
    if (!ids.includes(exerciseId)) exerciseId = ids[0] ?? '';
    select.value = exerciseId;
    select.disabled = ids.length === 0;
    $('free-save').disabled = ids.length === 0;
    $('free-exercise-empty').hidden = ids.length > 0;
  }

  function render() {
    renderExerciseOptions();
    renderLogs();
  }

  function save() {
    const data = getData();
    let log;
    try {
      log = createFreeLog(data, {
        date: $('free-date').value,
        exerciseId,
        note: $('free-note').value,
        sets: rows().map((row) => ({
          weight: readNumber(row.querySelector('.set-weight')),
          reps: readNumber(row.querySelector('.set-reps')),
          isWarmup: row.querySelector('.set-warmup').checked,
        })),
      });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      showToast(error.message, true);
      return;
    }
    const { name } = data.exercises.find((exercise) => exercise.id === log.exerciseId);
    const next = { ...data, workoutLogs: [...data.workoutLogs, log] };
    if (!commit(next, `${name}の記録を保存しました`)) return;
    // 続けて押しても同じ記録が二重に保存されないようにする
    resetInputs();
    renderLogs();
  }

  // 入力を始めた後は、記録する日が勝手に変わらないようにする
  function refreshDate() {
    const previous = today;
    today = formatLocalDate();
    const isUntouched = rows().every((row) =>
      [...row.querySelectorAll('input[type="number"]')].every((input) => input.value === ''))
      && $('free-note').value === '';
    if ($('free-date').value !== previous || !isUntouched || previous === today) return;
    $('free-date').value = today;
    renderLogs();
  }

  $('free-date').value = today;
  $('free-body-part').replaceChildren(
    new Option('すべて', ''),
    ...BODY_PARTS.map((part) => new Option(part)),
  );
  resetInputs();

  $('free-date').addEventListener('change', renderLogs);
  $('free-body-part').addEventListener('change', renderExerciseOptions);
  $('free-exercise').addEventListener('change', (event) => {
    exerciseId = event.target.value;
  });
  $('free-add-set').addEventListener('click', copyLastRow);
  $('free-save').addEventListener('click', save);

  return { render, reset: resetInputs, refreshDate };
}

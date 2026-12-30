// 種目管理画面の描画と操作。データの更新は storage.js の関数に任せる。

import { $, createElement } from './dom.js';
import { BODY_PARTS, groupExercisesByBodyPart } from './logic.js';
import { addExercise, archiveExercise } from './storage.js';

/**
 * 種目管理画面を初期化する。
 *
 * @param {object} options 依存する処理
 * @param {() => object} options.getData 現在のアプリデータを返す
 * @param {(next: object, message: string) => boolean} options.commit データを反映して保存する
 * @param {(message: string, isError?: boolean) => void} options.showToast 通知の表示
 * @param {() => void} options.onChange 種目が増減したときの処理
 * @returns {{render: () => void}} 種目一覧の再描画
 */
export function initExercises({ getData, commit, showToast, onChange }) {
  function archive(exercise) {
    if (!confirm(`「${exercise.name}」を削除しますか？\n\n過去の記録は残ります。`)) return;
    if (!commit(archiveExercise(getData(), exercise.id), '種目を削除しました')) return;
    render();
    onChange();
  }

  function createItem(exercise) {
    const name = createElement('div', {}, createElement('p', { text: exercise.name }));
    if (exercise.is531Target) {
      const badge = createElement('span', { className: 'badge', text: '5/3/1' });
      return createElement('li', {}, name, badge);
    }
    const button = createElement('button', { text: '削除', className: 'danger' });
    button.type = 'button';
    button.setAttribute('aria-label', `${exercise.name}を削除`);
    button.addEventListener('click', () => archive(exercise));
    return createElement('li', {}, name, button);
  }

  function render() {
    const groups = groupExercisesByBodyPart(getData().exercises)
      .map(({ bodyPart, exercises }) => createElement('section', {},
        createElement('h3', { text: bodyPart }),
        createElement('ul', { className: 'history' }, ...exercises.map(createItem)),
      ));
    $('exercise-list').replaceChildren(...groups);
  }

  function add(event) {
    event.preventDefault();
    let next;
    try {
      next = addExercise(getData(), {
        name: $('exercise-name').value,
        bodyPart: $('exercise-body-part').value,
      });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      showToast(error.message, true);
      return;
    }
    if (!commit(next, `${next.exercises.at(-1).name}を追加しました`)) return;
    $('exercise-name').value = '';
    render();
    onChange();
  }

  $('exercise-body-part').replaceChildren(...BODY_PARTS.map((part) => new Option(part)));
  $('exercise-form').addEventListener('submit', add);

  return { render };
}

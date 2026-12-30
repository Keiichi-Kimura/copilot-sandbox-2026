// 画面操作の各モジュールで共通のDOM操作。

export const $ = (id) => document.getElementById(id);

// インポートしたデータをHTMLとして解釈させないため、文字列は textContent で入れる
export function createElement(tag, { text, className } = {}, ...children) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  element.append(...children);
  return element;
}

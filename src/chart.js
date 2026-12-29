// 推定1RM推移のSVG折れ線グラフ。データ整形と座標計算は、テストできるようDOMに依存させない。

// 375px幅の画面でほぼ等倍になる大きさ
export const CHART_SIZE = Object.freeze({ width: 320, height: 200 });
export const PLOT_AREA = Object.freeze({ left: 44, right: 312, top: 32, bottom: 160 });

const MIN_POINTS = 2;
// 両端の点の数値や日付が、縦軸の目盛りや画面端と重ならないための内側の余白
const INSET_X = 20;
const MIN_DATE_GAP = 56;
// これより点が多いと数値同士が重なるため、最新値だけを表示する
const MAX_LABELED_POINTS = 6;
// 差がごくわずかな値でも、目盛りが同じ表示にならないようにする下限
const MIN_Y_STEP = 0.5;
const FLAT_RANGE_PADDING = 2.5;
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * 指定した種目の推定1RMを日付の昇順に並べる。推定1RMがない記録（Deload）は除く。
 *
 * @param {object[]} logs ワークアウト記録
 * @param {string} liftKey 種目キー
 * @returns {{date: string, value: number}[]} 同じ日の記録は保存順
 */
export function buildChartSeries(logs, liftKey) {
  return logs
    .filter((log) => log.liftKey === liftKey && log.estimated1RM !== null)
    .map((log) => ({ date: log.date, value: log.estimated1RM }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * グラフを描けない件数の場合の案内文を返す。
 *
 * @param {{value: number}[]} series グラフ用データ
 * @returns {string | null} グラフを描ける場合は null
 */
export function getChartMessage(series) {
  if (series.length >= MIN_POINTS) return null;
  const current = series.length === 0
    ? '推定1RMの記録はまだありません。'
    : `現在の記録は1件（推定1RM ${series[0].value.toFixed(1)}kg）です。`;
  return `${current}2件以上記録すると推移グラフが表示されます（Deloadは除く）。`;
}

// 目盛り幅を 1, 2, 2.5, 5 の10のべき乗倍にそろえる
function niceStep(rawStep) {
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  return [1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= rawStep) * magnitude;
}

function buildYTicks(values) {
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min = Math.max(min - FLAT_RANGE_PADDING, 0);
    max += FLAT_RANGE_PADDING;
  }
  const step = Math.max(niceStep((max - min) / 3), MIN_Y_STEP);
  const first = Math.floor(min / step);
  const count = Math.ceil(max / step) - first + 1;
  return Array.from({ length: count }, (_, i) => Number(((first + i) * step).toFixed(3)));
}

// 両端を優先し、間の日付は重ならない間隔があり、表示が重複しないものだけ残す
function pickDateTicks(points) {
  const first = points[0];
  const last = points.at(-1);
  const ticks = [first];
  for (const point of points.slice(1, -1)) {
    const previous = ticks.at(-1);
    if (point.x - previous.x >= MIN_DATE_GAP && last.x - point.x >= MIN_DATE_GAP
      && point.date !== previous.date && point.date !== last.date) {
      ticks.push(point);
    }
  }
  if (last.date !== ticks.at(-1).date) ticks.push(last);
  return ticks;
}

/**
 * SVG上の座標と目盛りを計算する。同じ日の点が重ならないよう、横軸は記録順の等間隔にする。
 *
 * @param {{date: string, value: number}[]} series 日付昇順のデータ
 * @returns {{points: object[], xTicks: object[], yTicks: object[]} | null}
 *   2件未満の場合は null
 */
export function calculateChartLayout(series) {
  if (series.length < MIN_POINTS) return null;

  const tickValues = buildYTicks(series.map((item) => item.value));
  const yMin = tickValues[0];
  const yMax = tickValues.at(-1);
  const toY = (value) => PLOT_AREA.bottom
    - ((value - yMin) / (yMax - yMin)) * (PLOT_AREA.bottom - PLOT_AREA.top);

  const startX = PLOT_AREA.left + INSET_X;
  const stepX = (PLOT_AREA.right - INSET_X - startX) / (series.length - 1);
  const points = series.map(({ date, value }, i) => ({
    date,
    value,
    x: startX + stepX * i,
    y: toY(value),
    showValue: series.length <= MAX_LABELED_POINTS || i === series.length - 1,
  }));

  // 年をまたぐ場合だけ年を付ける（YY/MM/DD または MM/DD）
  const labelStart = series[0].date.slice(0, 4) === series.at(-1).date.slice(0, 4) ? 5 : 2;
  return {
    points,
    xTicks: pickDateTicks(points)
      .map(({ x, date }) => ({ x, label: date.slice(labelStart).replaceAll('-', '/') })),
    yTicks: tickValues.map((value) => ({ value, y: toY(value) })),
  };
}

function createSvg(tag, attributes, text) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  if (text !== undefined) element.textContent = text;
  return element;
}

function createChartSvg({ points, xTicks, yTicks }, description) {
  const svg = createSvg('svg', {
    viewBox: `0 0 ${CHART_SIZE.width} ${CHART_SIZE.height}`,
    role: 'img',
    'aria-label': description,
  });

  for (const { value, y } of yTicks) {
    svg.append(
      createSvg('line', {
        class: 'chart-grid', x1: PLOT_AREA.left, x2: PLOT_AREA.right, y1: y, y2: y,
      }),
      createSvg('text', { x: PLOT_AREA.left - 6, y: y + 4, 'text-anchor': 'end' }, value),
    );
  }
  for (const { x, label } of xTicks) {
    svg.append(createSvg('text', { x, y: PLOT_AREA.bottom + 16, 'text-anchor': 'middle' }, label));
  }
  svg.append(
    createSvg('text', { x: 2, y: 12 }, '重量(kg)'),
    createSvg('text', {
      x: (PLOT_AREA.left + PLOT_AREA.right) / 2,
      y: CHART_SIZE.height - 4,
      'text-anchor': 'middle',
    }, '日付'),
    createSvg('polyline', {
      class: 'chart-line',
      points: points.map(({ x, y }) => `${x},${y}`).join(' '),
    }),
  );

  const radius = points.length > 30 ? 2 : 3.5;
  for (const { x, y } of points) {
    svg.append(createSvg('circle', { class: 'chart-dot', cx: x, cy: y, r: radius }));
  }
  // 数値は線や点に隠れないよう最後に描く
  for (const { x, y, value } of points.filter((point) => point.showValue)) {
    svg.append(createSvg('text', {
      class: 'chart-value', x, y: y - 8, 'text-anchor': 'middle',
    }, value.toFixed(1)));
  }
  return svg;
}

/**
 * コンテナに推移グラフ、または案内文を描画する。
 *
 * @param {HTMLElement} container 描画先
 * @param {object[]} logs ワークアウト記録
 * @param {string} liftKey 種目キー
 * @param {string} liftName 種目名
 */
export function renderChart(container, logs, liftKey, liftName) {
  const series = buildChartSeries(logs, liftKey);
  const message = getChartMessage(series);
  if (message !== null) {
    const paragraph = document.createElement('p');
    paragraph.className = 'chart-message';
    paragraph.textContent = message;
    container.replaceChildren(paragraph);
    return;
  }
  const latest = series.at(-1);
  const description = `${liftName}の推定1RM推移。${series.length}件、`
    + `最新は${latest.date}の${latest.value.toFixed(1)}kg`;
  container.replaceChildren(createChartSvg(calculateChartLayout(series), description));
}

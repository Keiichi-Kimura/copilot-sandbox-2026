// 種目ごとの指標推移のSVG折れ線グラフ。データ整形と座標計算は、テストできるようDOMに依存させない。

import { BODY_PARTS, calculateDailyStats } from './logic.js';

// 375px幅の画面でほぼ等倍になる大きさ
export const CHART_SIZE = Object.freeze({ width: 320, height: 200 });
// left は最小値。縦軸の目盛りが長い場合は広げる
export const PLOT_AREA = Object.freeze({ left: 44, right: 312, top: 32, bottom: 160 });

const KG_SCALE = { minStep: 0.5, flatPadding: () => 2.5 };

// statKey は calculateDailyStats の項目名。minStep は目盛りが同じ表示にならないようにする下限、
// flatPadding は値が1種類だけの場合に上下へ取る幅
export const METRICS = Object.freeze({
  maxRm: Object.freeze({ title: '推定1RM', statKey: 'max1RM', fractionDigits: 1, ...KG_SCALE }),
  maxWeight: Object.freeze({ title: '最大挙上量', statKey: 'maxWeight', ...KG_SCALE }),
  totalVolume: Object.freeze({
    title: '合計挙上量',
    statKey: 'totalVolume',
    // 数千kgになるため、値に比例した幅にする
    minStep: 1,
    flatPadding: (value) => Math.max(value * 0.1, 10),
  }),
});

// 両端の点の数値や日付が、縦軸の目盛りや画面端と重ならないための内側の余白
const INSET_X = 20;
// これより点が多いと数値が読みにくくなるため、最新値だけを表示する
const MAX_LABELED_POINTS = 6;
// 数値ラベル1つが占める大きさの目安
const VALUE_LABEL = Object.freeze({ minWidth: 36, height: 13 });
// 11pxの文字1つ分の幅の目安。DOMなしで余白を決められるように概算する
const DIGIT_WIDTH = 7;
const PUNCTUATION_WIDTH = 3.5;
// 縦軸の目盛りラベルと、グラフ領域・SVG左端との間隔
const Y_LABEL_GAP = 6;
const Y_LABEL_MARGIN = 2;
const MS_PER_DAY = 86_400_000;
const PERIODS = Object.freeze({
  '1w': { days: 7 },
  '1m': { months: 1 },
  '3m': { months: 3 },
  '6m': { months: 6 },
  '1y': { months: 12 },
  all: {},
});
const SVG_NS = 'http://www.w3.org/2000/svg';

function getMetric(metric) {
  if (!Object.hasOwn(METRICS, metric)) {
    throw new RangeError(`指標が不正です: ${metric}`);
  }
  return METRICS[metric];
}

/**
 * 指標の値を3桁区切りの文字列にする（単位は付けない）。
 *
 * @param {number} value 値(kg)
 * @param {'maxRm' | 'maxWeight' | 'totalVolume'} metric 指標
 * @returns {string} 例: "3,500"。最大RMは小数第1位まで表示する
 */
export function formatMetricValue(value, metric) {
  const { fractionDigits } = getMetric(metric);
  return value.toLocaleString('ja-JP', fractionDigits === undefined
    ? {}
    : { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits });
}

/**
 * 指定した種目の指標を日付の昇順に並べる。集計の対象と方法は calculateDailyStats に従う。
 *
 * @param {object[]} workoutLogs 統一ログ
 * @param {string} exerciseId 種目ID
 * @param {'maxRm' | 'maxWeight' | 'totalVolume'} metric 指標
 * @returns {{date: string, value: number}[]} 1日につき1件
 */
export function buildChartSeries(workoutLogs, exerciseId, metric) {
  const { statKey } = getMetric(metric);
  return calculateDailyStats(workoutLogs, exerciseId)
    .map((day) => ({ date: day.date, value: day[statKey] }));
}

/**
 * 全期間の最新値・最高値・記録日数を返す。
 *
 * @param {{value: number}[]} series 日付昇順の全データ
 * @returns {{latest: number, best: number, days: number} | null} データがない場合は null
 */
export function summarizeSeries(series) {
  if (series.length === 0) return null;
  return {
    latest: series.at(-1).value,
    best: series.reduce((best, { value }) => Math.max(best, value), 0),
    days: series.length,
  };
}

/**
 * グラフの選択肢を部位ごとにまとめる。削除済みの種目は、記録がある場合だけ含める。
 *
 * @param {{id: string, name: string, bodyPart: string, archived?: boolean}[]} exercises
 *   種目マスター
 * @param {{exerciseId: string}[]} workoutLogs 統一ログ
 * @returns {{bodyPart: string, options: {id: string, name: string, label: string}[]}[]}
 *   部位の定義順。選択肢がない部位は含まない
 */
export function groupChartExercises(exercises, workoutLogs) {
  const logged = new Set(workoutLogs.map((log) => log.exerciseId));
  const visible = exercises.filter((item) => !item.archived || logged.has(item.id));
  return BODY_PARTS
    .map((bodyPart) => ({
      bodyPart,
      options: visible
        .filter((item) => item.bodyPart === bodyPart)
        .map(({ id, name, archived }) => (
          { id, name, label: archived ? `${name}（アーカイブ済）` : name }
        )),
    }))
    .filter((group) => group.options.length > 0);
}

const toDayNumber = (date) => Date.parse(`${date}T00:00:00Z`) / MS_PER_DAY;
const fromDayNumber = (day) => new Date(day * MS_PER_DAY).toISOString().slice(0, 10);

// 移動先の月に同じ日がない場合は月末にする（例: 3/31の1ヶ月前は2月末）
function subtractMonths(date, months) {
  const [year, month, day] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  const result = new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastDay)));
  return result.toISOString().slice(0, 10);
}

/**
 * 横軸にする期間を返す。終了日は今日で、今日より後の記録があればその日まで広げる。
 *
 * @param {{date: string}[]} series 日付昇順のデータ
 * @param {'1w' | '1m' | '3m' | '6m' | '1y' | 'all'} period 期間
 * @param {string} today YYYY-MM-DD
 * @returns {{start: string, end: string}} 全期間の開始日は最初の記録の日
 */
export function getPeriodRange(series, period, today) {
  if (!Object.hasOwn(PERIODS, period)) {
    throw new RangeError(`期間が不正です: ${period}`);
  }
  const latest = series.at(-1)?.date;
  const end = latest > today ? latest : today;
  const { days, months } = PERIODS[period];
  if (days) return { start: fromDayNumber(toDayNumber(end) - days), end };
  if (months) return { start: subtractMonths(end, months), end };
  return { start: series[0]?.date ?? end, end };
}

/**
 * 期間内（開始日と終了日を含む）のデータだけを返す。
 *
 * @param {{date: string}[]} series グラフ用データ
 * @param {{start: string, end: string}} range 期間
 * @returns {object[]} 期間内のデータ
 */
export function filterByRange(series, { start, end }) {
  return series.filter(({ date }) => date >= start && date <= end);
}

/**
 * グラフを描かない場合の案内文を返す。
 *
 * @param {number} totalCount 全期間の件数
 * @param {number} visibleCount 選択した期間内の件数
 * @returns {string | null} グラフを描く場合は null
 */
export function getChartMessage(totalCount, visibleCount) {
  if (totalCount === 0) return '記録がありません（アップと0kgのセットは集計しません）。';
  return visibleCount === 0 ? '選択した期間に記録はありません。期間を広げてください。' : null;
}

// 目盛り幅を 1, 2, 2.5, 5 の10のべき乗倍にそろえる
function niceStep(rawStep) {
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  return [1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= rawStep) * magnitude;
}

function buildYTicks(values, { minStep, flatPadding }) {
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    const padding = flatPadding(max);
    min = Math.max(min - padding, 0);
    max += padding;
  }
  const step = Math.max(niceStep((max - min) / 3), minStep);
  const first = Math.floor(min / step);
  const count = Math.ceil(max / step) - first + 1;
  return Array.from({ length: count }, (_, i) => Number(((first + i) * step).toFixed(3)));
}

// 期間の日数を均等に区切った日付を目盛りにする
function buildDateTicks(startDay, endDay, toX) {
  const span = endDay - startDay;
  // 年をまたぐ場合は YY/MM/DD と長くなるため、目盛りを減らす
  const multiYear = fromDayNumber(startDay).slice(0, 4) !== fromDayNumber(endDay).slice(0, 4);
  const intervals = Math.min(span, multiYear ? 2 : 3);
  return Array.from({ length: intervals + 1 }, (_, i) => {
    const day = startDay + (intervals === 0 ? 0 : Math.round((span * i) / intervals));
    const label = fromDayNumber(day).slice(multiYear ? 2 : 5).replaceAll('-', '/');
    return { x: toX(day), label };
  });
}

const estimateTextWidth = (text) => [...text].reduce(
  (width, char) => width + (char === ',' || char === '.' ? PUNCTUATION_WIDTH : DIGIT_WIDTH),
  0,
);

const valueLabelWidth = (label) => Math.max(estimateTextWidth(label), VALUE_LABEL.minWidth);

// 6件以下は新しい点から順に、重ならない数値だけを表示する。7件以上は最新値のみ
function selectValueLabels(points) {
  const shown = [points.at(-1)];
  if (points.length <= MAX_LABELED_POINTS) {
    for (const point of points.slice(0, -1).reverse()) {
      const overlaps = shown.some((other) => Math.abs(point.x - other.x)
          < (valueLabelWidth(point.label) + valueLabelWidth(other.label)) / 2
        && Math.abs(point.y - other.y) < VALUE_LABEL.height);
      if (!overlaps) shown.push(point);
    }
  }
  return new Set(shown);
}

/**
 * SVG上の座標と目盛りを計算する。横軸は日数に比例させる。
 *
 * @param {{date: string, value: number}[]} series 期間内の日付昇順のデータ
 * @param {{start: string, end: string}} range 横軸の期間
 * @param {'maxRm' | 'maxWeight' | 'totalVolume'} metric 指標
 * @returns {{plot: object, points: object[], xTicks: object[], yTicks: object[]} | null}
 *   plot は描画領域。データがない場合は null
 */
export function calculateChartLayout(series, range, metric) {
  if (series.length === 0) return null;

  const format = (value) => formatMetricValue(value, metric);
  const tickValues = buildYTicks(series.map((item) => item.value), getMetric(metric));
  // 目盛りは端数がなければ整数で表示する
  const tickLabels = tickValues.map((value) => value.toLocaleString('ja-JP'));
  const plot = {
    ...PLOT_AREA,
    left: Math.max(
      PLOT_AREA.left,
      Math.ceil(Math.max(...tickLabels.map(estimateTextWidth))) + Y_LABEL_GAP + Y_LABEL_MARGIN,
    ),
  };
  const yMin = tickValues[0];
  const yMax = tickValues.at(-1);
  const toY = (value) => plot.bottom
    - ((value - yMin) / (yMax - yMin)) * (plot.bottom - plot.top);

  const startDay = toDayNumber(range.start);
  const endDay = toDayNumber(range.end);
  const labels = series.map((item) => format(item.value));
  // 端の点の数値が長い場合も、目盛りや画面端にはみ出さないようにする
  const inset = Math.max(INSET_X, Math.ceil(Math.max(...labels.map(estimateTextWidth)) / 2) + 2);
  const startX = plot.left + inset;
  const width = plot.right - inset - startX;
  // 期間が1日だけの場合は中央に置く
  const toX = (day) => startX
    + width * (startDay === endDay ? 0.5 : (day - startDay) / (endDay - startDay));

  const positions = series.map(({ date, value }, i) => (
    { date, value, label: labels[i], x: toX(toDayNumber(date)), y: toY(value) }
  ));
  const labeled = selectValueLabels(positions);
  return {
    plot,
    points: positions.map((point) => ({ ...point, showValue: labeled.has(point) })),
    xTicks: buildDateTicks(startDay, endDay, toX),
    yTicks: tickValues.map((value, i) => ({ value, label: tickLabels[i], y: toY(value) })),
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

function createChartSvg({ plot, points, xTicks, yTicks }, title, description) {
  const svg = createSvg('svg', {
    viewBox: `0 0 ${CHART_SIZE.width} ${CHART_SIZE.height}`,
    role: 'img',
    'aria-label': description,
  });

  for (const { label, y } of yTicks) {
    svg.append(
      createSvg('line', { class: 'chart-grid', x1: plot.left, x2: plot.right, y1: y, y2: y }),
      createSvg('text', { x: plot.left - Y_LABEL_GAP, y: y + 4, 'text-anchor': 'end' }, label),
    );
  }
  for (const { x, label } of xTicks) {
    svg.append(createSvg('text', { x, y: plot.bottom + 16, 'text-anchor': 'middle' }, label));
  }
  svg.append(
    createSvg('text', { x: 2, y: 12 }, `${title}(kg)`),
    createSvg('text', {
      x: (plot.left + plot.right) / 2,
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
  for (const { x, y, label } of points.filter((point) => point.showValue)) {
    svg.append(createSvg('text', {
      class: 'chart-value', x, y: y - 8, 'text-anchor': 'middle',
    }, label));
  }
  return svg;
}

/**
 * コンテナに推移グラフ、または案内文を描画する。
 *
 * @param {HTMLElement} container 描画先
 * @param {{date: string, value: number}[]} series buildChartSeries で作った全期間のデータ
 * @param {{exerciseName: string, metric: string, period: string, today: string}} options
 *   表示する種目の名前、指標、期間
 */
export function renderChart(container, series, { exerciseName, metric, period, today }) {
  const { title } = getMetric(metric);
  const range = getPeriodRange(series, period, today);
  const visible = filterByRange(series, range);
  const message = getChartMessage(series.length, visible.length);
  if (message !== null) {
    const paragraph = document.createElement('p');
    paragraph.className = 'chart-message';
    paragraph.textContent = message;
    container.replaceChildren(paragraph);
    return;
  }
  const latest = visible.at(-1);
  const description = `${exerciseName}の${title}推移（${range.start}から${range.end}）。`
    + `${visible.length}日分、最新は${latest.date}の${formatMetricValue(latest.value, metric)}kg`;
  // 記録が1日分だけの場合は、端に寄らないようその日を中央にする
  const xRange = series.length === 1 ? { start: latest.date, end: latest.date } : range;
  const layout = calculateChartLayout(visible, xRange, metric);
  container.replaceChildren(createChartSvg(layout, title, description));
}

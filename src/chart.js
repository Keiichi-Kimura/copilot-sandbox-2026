// 推定1RM推移のSVG折れ線グラフ。データ整形と座標計算は、テストできるようDOMに依存させない。

// 375px幅の画面でほぼ等倍になる大きさ
export const CHART_SIZE = Object.freeze({ width: 320, height: 200 });
export const PLOT_AREA = Object.freeze({ left: 44, right: 312, top: 32, bottom: 160 });

const MIN_POINTS = 2;
// 両端の点の数値や日付が、縦軸の目盛りや画面端と重ならないための内側の余白
const INSET_X = 20;
// これより点が多いと数値が読みにくくなるため、最新値だけを表示する
const MAX_LABELED_POINTS = 6;
// 数値ラベル1つが占める大きさの目安
const VALUE_LABEL = Object.freeze({ width: 36, height: 13 });
const MS_PER_DAY = 86_400_000;
const PERIODS = Object.freeze({
  '1w': { days: 7 },
  '1m': { months: 1 },
  '3m': { months: 3 },
  '6m': { months: 6 },
  '1y': { months: 12 },
  all: {},
});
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
 * @param {{value: number}[]} series 種目の全データ
 * @param {number} visibleCount 選択した期間内の件数
 * @returns {string | null} グラフを描く場合は null
 */
export function getChartMessage(series, visibleCount) {
  if (series.length >= MIN_POINTS) {
    return visibleCount === 0 ? '選択した期間に記録はありません。期間を広げてください。' : null;
  }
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

// 6件以下は新しい点から順に、重ならない数値だけを表示する。7件以上は最新値のみ
function selectValueLabels(points) {
  const shown = [points.at(-1)];
  if (points.length <= MAX_LABELED_POINTS) {
    for (const point of points.slice(0, -1).reverse()) {
      const overlaps = shown.some((other) => Math.abs(point.x - other.x) < VALUE_LABEL.width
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
 * @returns {{points: object[], xTicks: object[], yTicks: object[]} | null}
 *   データがない場合は null
 */
export function calculateChartLayout(series, range) {
  if (series.length === 0) return null;

  const tickValues = buildYTicks(series.map((item) => item.value));
  const yMin = tickValues[0];
  const yMax = tickValues.at(-1);
  const toY = (value) => PLOT_AREA.bottom
    - ((value - yMin) / (yMax - yMin)) * (PLOT_AREA.bottom - PLOT_AREA.top);

  const startDay = toDayNumber(range.start);
  const endDay = toDayNumber(range.end);
  const startX = PLOT_AREA.left + INSET_X;
  const width = PLOT_AREA.right - INSET_X - startX;
  // 期間が1日だけの場合は中央に置く
  const toX = (day) => startX
    + width * (startDay === endDay ? 0.5 : (day - startDay) / (endDay - startDay));

  const positions = series.map(({ date, value }) => (
    { date, value, x: toX(toDayNumber(date)), y: toY(value) }
  ));
  const labeled = selectValueLabels(positions);
  return {
    points: positions.map((point) => ({ ...point, showValue: labeled.has(point) })),
    xTicks: buildDateTicks(startDay, endDay, toX),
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
 * @param {{liftKey: string, liftName: string, period: string, today: string}} options
 *   表示する種目と期間
 */
export function renderChart(container, logs, { liftKey, liftName, period, today }) {
  const series = buildChartSeries(logs, liftKey);
  const range = getPeriodRange(series, period, today);
  const visible = filterByRange(series, range);
  const message = getChartMessage(series, visible.length);
  if (message !== null) {
    const paragraph = document.createElement('p');
    paragraph.className = 'chart-message';
    paragraph.textContent = message;
    container.replaceChildren(paragraph);
    return;
  }
  const latest = visible.at(-1);
  const description = `${liftName}の推定1RM推移（${range.start}から${range.end}）。`
    + `${visible.length}件、最新は${latest.date}の${latest.value.toFixed(1)}kg`;
  container.replaceChildren(createChartSvg(calculateChartLayout(visible, range), description));
}

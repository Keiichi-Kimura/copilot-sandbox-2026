// 推移グラフの選択と表示。集計とSVGの生成は chart.js に任せる。

import {
  buildChartSeries,
  formatMetricValue,
  groupChartExercises,
  renderChart,
  summarizeSeries,
} from './chart.js';
import { $, createElement } from './dom.js';
import { formatLocalDate } from './logic.js';

/**
 * 推移グラフを初期化する。
 *
 * @param {object} options 依存する処理
 * @param {() => object} options.getData 現在のアプリデータを返す
 * @returns {{render: () => void}} 選択肢、サマリー、グラフの再描画
 */
export function initChart({ getData }) {
  let exerciseId = '';
  let metric = 'maxRm';
  let period = 'all';

  // 記録や種目の増減で選択肢が変わるため、毎回作り直す
  function renderOptions() {
    const { exercises, workoutLogs } = getData();
    const groups = groupChartExercises(exercises, workoutLogs);
    const select = $('chart-exercise');
    select.replaceChildren(...groups.map(({ bodyPart, options }) => {
      const group = createElement('optgroup', {},
        ...options.map(({ id, label }) => new Option(label, id)));
      group.label = bodyPart;
      return group;
    }));

    const options = groups.flatMap((group) => group.options);
    // 初回や、インポートで表示中の種目がなくなった場合は先頭を選ぶ
    if (!options.some((option) => option.id === exerciseId)) exerciseId = options[0]?.id ?? '';
    select.value = exerciseId;
    return options.find((option) => option.id === exerciseId)?.name ?? '';
  }

  function renderSummary(series) {
    const summary = summarizeSeries(series);
    const format = (value) => `${formatMetricValue(value, metric)}kg`;
    $('chart-latest').textContent = summary ? format(summary.latest) : '-';
    $('chart-best').textContent = summary ? format(summary.best) : '-';
    $('chart-days').textContent = `${summary?.days ?? 0}日`;
  }

  function setPressed(id, key, value) {
    for (const button of $(id).children) {
      button.setAttribute('aria-pressed', String(button.dataset[key] === value));
    }
  }

  function render() {
    const exerciseName = renderOptions();
    setPressed('chart-metric', 'metric', metric);
    setPressed('chart-period', 'period', period);
    const series = buildChartSeries(getData().workoutLogs, exerciseId, metric);
    renderSummary(series);
    renderChart($('chart-container'), series, {
      exerciseName, metric, period, today: formatLocalDate(),
    });
  }

  $('chart-exercise').addEventListener('change', (event) => {
    exerciseId = event.target.value;
    render();
  });
  $('chart-metric').addEventListener('click', (event) => {
    const { metric: selected } = event.target.dataset;
    if (!selected) return;
    metric = selected;
    render();
  });
  $('chart-period').addEventListener('click', (event) => {
    const { period: selected } = event.target.dataset;
    if (!selected) return;
    period = selected;
    render();
  });

  return { render };
}

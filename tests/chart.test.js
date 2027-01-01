import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import {
  CHART_SIZE,
  PLOT_AREA,
  buildChartSeries,
  calculateChartLayout,
  filterByRange,
  formatMetricValue,
  getChartMessage,
  getPeriodRange,
  groupChartExercises,
  renderChart,
  summarizeSeries,
} from '../src/chart.js';
import { createInitialData, migrateData } from '../src/storage.js';

const METRIC_KEYS = ['maxRm', 'maxWeight', 'totalVolume'];

const createLog = (date, sets, exerciseId = 'bench', mode = 'free') => ({
  date,
  exerciseId,
  mode,
  sets: sets.map(([weight, reps, isWarmup = false]) => ({ weight, reps, isWarmup })),
});

// 同じ日に5/3/1（Week 1・AMRAP 8回）とフリー記録がある実データの形
const createMixedLogs = () => {
  const data = createInitialData();
  return migrateData({
    ...data,
    logs: [{
      id: 'log-20261229-001',
      date: '2026-12-29',
      cycle: 1,
      week: 1,
      liftKey: 'bench',
      tmAtTime: 80,
      amrapWeight: 67.5,
      amrapReps: 8,
      estimated1RM: 85.5,
      memo: '',
    }],
    workoutLogs: [createLog('2026-12-29', [[100, 1], [40, 20, true], [60, 10]])],
  }).workoutLogs;
};

const createSeries = (values) => values.map((value, i) => ({
  date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
  value,
}));

const layoutOf = (series, metric = 'maxRm') => calculateChartLayout(
  series,
  { start: series[0].date, end: series.at(-1).date },
  metric,
);

describe('buildChartSeries', () => {
  test('同じ日の5/3/1とフリー記録を指標ごとに1件へ集計する', () => {
    const logs = createMixedLogs();
    const valueOf = (metric) => buildChartSeries(logs, 'bench', metric);

    // 5/3/1: 52.5×5, 60×5, 67.5×8 / フリー: 100×1, 60×10（アップは除く）
    assert.deepEqual(valueOf('maxRm'), [{ date: '2026-12-29', value: 100 }]);
    assert.deepEqual(valueOf('maxWeight'), [{ date: '2026-12-29', value: 100 }]);
    assert.deepEqual(valueOf('totalVolume'), [{ date: '2026-12-29', value: 1802.5 }]);
  });

  test('日付の昇順に並べ、他の種目と集計対象外だけの日を除く', () => {
    const logs = [
      createLog('2027-01-05', [[90, 3]]),
      createLog('2026-12-01', [[80, 5]]),
      createLog('2026-12-02', [[0, 10], [60, 5, true]]),
      createLog('2026-12-03', [[120, 5]], 'squat'),
    ];
    assert.deepEqual(buildChartSeries(logs, 'bench', 'maxRm'), [
      { date: '2026-12-01', value: 93.3 },
      { date: '2027-01-05', value: 99 },
    ]);
    assert.deepEqual(buildChartSeries([], 'bench', 'totalVolume'), []);
  });

  test('不正な指標は例外', () => {
    assert.throws(() => buildChartSeries([], 'bench', 'max1RM'), RangeError);
  });
});

describe('formatMetricValue / summarizeSeries', () => {
  test('3桁区切りにし、最大RMは小数第1位まで表示する', () => {
    assert.equal(formatMetricValue(100, 'maxRm'), '100.0');
    assert.equal(formatMetricValue(61.25, 'maxWeight'), '61.25');
    assert.equal(formatMetricValue(3500, 'totalVolume'), '3,500');
    assert.equal(formatMetricValue(12345.5, 'totalVolume'), '12,345.5');
  });

  test('最新値・最高値・日数を返し、データがなければ null', () => {
    assert.deepEqual(summarizeSeries(createSeries([3000, 4200, 3500])), {
      latest: 3500, best: 4200, days: 3,
    });
    assert.equal(summarizeSeries([]), null);
  });
});

describe('groupChartExercises', () => {
  test('部位順にまとめ、削除済みの種目は記録がある場合だけ含める', () => {
    const exercise = (id, bodyPart, archived) => ({ id, name: id, bodyPart, archived });
    const exercises = [
      exercise('curl', '腕'),
      exercise('bench', '胸'),
      exercise('dips', '胸', true),
      exercise('fly', '胸', true),
    ];
    const groups = groupChartExercises(exercises, [createLog('2026-12-01', [[10, 5]], 'dips')]);

    assert.deepEqual(groups.map((group) => [group.bodyPart, group.options.map((o) => o.label)]), [
      ['胸', ['bench', 'dips（アーカイブ済）']],
      ['腕', ['curl']],
    ]);
  });
});

describe('getChartMessage', () => {
  test('0件は「記録がありません」、1件以上は null', () => {
    assert.match(getChartMessage(0, 0), /記録がありません/);
    assert.equal(getChartMessage(1, 1), null);
    assert.equal(getChartMessage(2, 1), null);
  });

  test('期間内が0件なら案内文', () => {
    assert.match(getChartMessage(2, 0), /選択した期間に記録はありません/);
  });
});

describe('getPeriodRange / filterByRange', () => {
  const series = [{ date: '2024-05-01', value: 80 }, { date: '2026-12-01', value: 90 }];
  const startOf = (period, today) => getPeriodRange(series, period, today).start;

  test('今日から各期間を遡る', () => {
    const today = '2026-12-30';
    assert.deepEqual(
      ['1w', '1m', '3m', '6m', '1y', 'all'].map((period) => startOf(period, today)),
      ['2026-12-23', '2026-11-30', '2026-09-30', '2026-06-30', '2025-12-30', '2024-05-01'],
    );
    assert.equal(getPeriodRange(series, 'all', today).end, today);
  });

  test('月末・うるう年・年またぎを扱う', () => {
    assert.equal(startOf('1m', '2027-03-31'), '2027-02-28');
    assert.equal(startOf('1m', '2028-03-31'), '2028-02-29');
    assert.equal(startOf('1y', '2028-02-29'), '2027-02-28');
    assert.equal(startOf('1w', '2027-01-03'), '2026-12-27');
  });

  test('今日より後の記録があれば、その日を終了日にする', () => {
    assert.deepEqual(getPeriodRange(series, '1w', '2026-11-01'), {
      start: '2026-11-24', end: '2026-12-01',
    });
  });

  test('記録0件の全期間は今日だけ、不正な期間は例外', () => {
    assert.deepEqual(getPeriodRange([], 'all', '2026-12-30'), {
      start: '2026-12-30', end: '2026-12-30',
    });
    assert.throws(() => getPeriodRange(series, '2w', '2026-12-30'), RangeError);
  });

  test('開始日と終了日の記録は含み、範囲外は除く', () => {
    const dates = ['2026-12-22', '2026-12-23', '2026-12-30', '2026-12-31'];
    const visible = filterByRange(
      dates.map((date) => ({ date })),
      { start: '2026-12-23', end: '2026-12-30' },
    );
    assert.deepEqual(visible.map((item) => item.date), ['2026-12-23', '2026-12-30']);
  });
});

describe('calculateChartLayout', () => {
  const assertInsidePlot = (layout) => {
    for (const { x, y } of layout.points) {
      assert.ok(x > PLOT_AREA.left && x < CHART_SIZE.width, `x=${x}`);
      assert.ok(y >= PLOT_AREA.top && y <= PLOT_AREA.bottom, `y=${y}`);
    }
  };

  test('データがなければ null', () => {
    const range = { start: '2026-01-01', end: '2026-01-08' };
    assert.equal(calculateChartLayout([], range, 'maxRm'), null);
  });

  test('数千kg以上は目盛りを3桁区切りにし、ラベル幅に応じて左余白を広げる', () => {
    const small = layoutOf(createSeries([3000, 3500]), 'totalVolume');
    const large = layoutOf(createSeries([100_000, 250_000]), 'totalVolume');

    assert.ok(small.yTicks.some((t) => t.label === '3,000'));
    assert.equal(small.plot.left, PLOT_AREA.left);
    assert.ok(large.plot.left > PLOT_AREA.left);
    for (const { plot, points, yTicks } of [small, large]) {
      // 目盛りの文字は右端を plot.left - 6 に合わせるため、1文字約6.5pxでも左端に収まる
      for (const { label } of yTicks) assert.ok(plot.left - 6 - label.length * 6.5 >= 0, label);
      for (const { x, label } of points) assert.ok(x - label.length * 3 >= plot.left, label);
    }
  });

  test('1件だけの合計挙上量は、値に比例した目盛り幅で中央に置く', () => {
    const { plot, points, yTicks } = layoutOf(createSeries([3500]), 'totalVolume');

    assert.equal(points[0].y, (plot.top + plot.bottom) / 2);
    assert.deepEqual(yTicks.map((t) => t.label), ['3,000', '3,250', '3,500', '3,750', '4,000']);
  });

  test('横位置は日数に比例し、重いほど上に置く', () => {
    const layout = layoutOf([
      { date: '2026-01-01', value: 80 },
      { date: '2026-01-02', value: 100 },
      { date: '2026-01-11', value: 90 },
    ]);
    const [a, b, c] = layout.points;

    assert.ok(Math.abs((c.x - b.x) - (b.x - a.x) * 9) < 1e-9);
    assert.ok(b.y < c.y && c.y < a.y);
    assert.deepEqual(layout.yTicks.map((t) => t.value), [80, 90, 100]);
    assertInsidePlot(layout);
  });

  test('期間の端ではなく記録の日付の位置に置く', () => {
    const range = { start: '2026-01-01', end: '2026-01-11' };
    const layout = calculateChartLayout([{ date: '2026-01-06', value: 88 }], range, 'maxRm');
    const [first, last] = [layout.xTicks[0], layout.xTicks.at(-1)];

    assert.equal(layout.points[0].x, (first.x + last.x) / 2);
    assert.equal(layout.points[0].showValue, true);
  });

  test('同じ日だけの場合は中央に置き、重ならない数値だけを出す', () => {
    const layout = layoutOf([
      { date: '2026-12-29', value: 88 },
      { date: '2026-12-29', value: 88 },
    ]);
    assert.equal(layout.points[0].x, layout.points[1].x);
    assert.ok(Number.isFinite(layout.points[0].x));
    assert.deepEqual(layout.points.map((p) => p.showValue), [false, true]);
    assert.deepEqual(layout.xTicks.map((t) => t.label), ['12/29']);
  });

  for (const [name, values] of Object.entries({
    '同じ値': [88, 88],
    'すべて0kg': [0, 0],
    '差が極小': [88.7, 88.70001],
    '大きな値': [100, 1000],
  })) {
    test(`有限の座標と重複しない目盛りを返す: ${name}`, () => {
      const layout = layoutOf(createSeries(values));
      const ticks = layout.yTicks.map((t) => t.value);

      assertInsidePlot(layout);
      assert.equal(new Set(ticks).size, ticks.length);
      assert.ok(ticks[0] >= 0 && ticks.length >= 2 && ticks.length <= 6, ticks.join());
    });
  }

  test('6件までは各点、7件以上は最新値だけに数値を出す', () => {
    const shown = (count) => layoutOf(createSeries(Array(count).fill(90)))
      .points.filter((p) => p.showValue).length;
    assert.equal(shown(6), 6);
    assert.equal(shown(7), 1);
  });

  test('近い日付で重なる数値は、新しい方を優先して省く', () => {
    const layout = layoutOf([
      { date: '2026-01-01', value: 90 },
      { date: '2026-12-01', value: 90 },
      { date: '2026-12-02', value: 90 },
    ]);
    assert.deepEqual(layout.points.map((p) => p.showValue), [true, false, true]);
  });

  test('どの期間の長さでも日付ラベルは両端を含み、重ならない', () => {
    for (const days of [1, 2, 3, 4, 5, 7, 30, 92, 366, 1000]) {
      for (const start of ['2026-01-01', '2026-12-31']) {
        const end = new Date(Date.parse(`${start}T00:00:00Z`) + days * 86_400_000)
          .toISOString().slice(0, 10);
        const { xTicks } = calculateChartLayout(
          [{ date: start, value: 90 }],
          { start, end },
          'maxRm',
        );

        assert.ok(xTicks.length >= 2);
        assert.equal(new Set(xTicks.map((t) => t.label)).size, xTicks.length);
        xTicks.slice(1).forEach((tick, i) => {
          const minGap = tick.label.length > 5 ? 56 : 40;
          assert.ok(tick.x - xTicks[i].x >= minGap, `${start}から${days}日`);
        });
      }
    }
  });

  test('年をまたぐ場合は日付ラベルに年を付ける', () => {
    const layout = layoutOf([
      { date: '2026-12-29', value: 88 },
      { date: '2027-01-05', value: 90 },
    ]);
    assert.deepEqual(
      [layout.xTicks[0].label, layout.xTicks.at(-1).label],
      ['26/12/29', '27/01/05'],
    );
  });
});

describe('renderChart', () => {
  // SVGの組み立てに使うDOM操作だけを持つ代用品
  const createElement = (tag) => ({
    tag,
    attributes: {},
    children: [],
    textContent: '',
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
  });
  let originalDocument;
  before(() => {
    originalDocument = globalThis.document;
    globalThis.document = { createElement, createElementNS: (_, tag) => createElement(tag) };
  });
  after(() => {
    globalThis.document = originalDocument;
  });

  const render = (series, metric, period = 'all') => {
    const container = createElement('div');
    renderChart(container, series, {
      exerciseName: 'ベンチプレス', metric, period, today: '2026-12-31',
    });
    return container.children[0];
  };
  const childrenOf = (svg, tag) => svg.children.filter((child) => child.tag === tag);
  const textsOf = (svg) => childrenOf(svg, 'text').map((child) => child.textContent);
  const valuesOf = (svg) => childrenOf(svg, 'text')
    .filter((child) => child.attributes.class === 'chart-value')
    .map((child) => child.textContent);

  for (const [metric, title, values] of [
    ['maxRm', '推定1RM', ['100.0']],
    ['maxWeight', '最大挙上量', ['100']],
    ['totalVolume', '合計挙上量', ['1,802.5']],
  ]) {
    test(`混在した1日分の記録を中央の1点で描く: ${metric}`, () => {
      const svg = render(buildChartSeries(createMixedLogs(), 'bench', metric), metric);
      const [dot, ...others] = childrenOf(svg, 'circle');

      assert.equal(svg.tag, 'svg');
      assert.equal(others.length, 0);
      assert.equal(Number(dot.attributes.cx), (PLOT_AREA.left + PLOT_AREA.right) / 2);
      // 目盛りを切りのよい値にするため、縦位置はわずかにずれる
      const middle = (PLOT_AREA.top + PLOT_AREA.bottom) / 2;
      assert.ok(Math.abs(Number(dot.attributes.cy) - middle) < 10, dot.attributes.cy);
      assert.ok(textsOf(svg).includes(`${title}(kg)`));
      assert.deepEqual(valuesOf(svg), values);
      assert.match(svg.attributes['aria-label'], new RegExp(`${title}推移.*1日分.*${values[0]}kg`));
    });
  }

  test('数千kgの複数日は、3桁区切りの数値と折れ線を描く', () => {
    const svg = render(createSeries([3500, 4200]), 'totalVolume');

    assert.deepEqual(valuesOf(svg), ['3,500', '4,200']);
    assert.ok(textsOf(svg).includes('4,000'));
    assert.equal(childrenOf(svg, 'polyline')[0].attributes.points.split(' ').length, 2);
    assert.doesNotMatch(JSON.stringify(svg), /NaN|Infinity/);
  });

  for (const metric of METRIC_KEYS) {
    test(`0件は「記録がありません」、期間外だけなら案内文: ${metric}`, () => {
      const empty = render([], metric);
      assert.equal(empty.tag, 'p');
      assert.match(empty.textContent, /記録がありません/);

      const outside = render(createSeries([90]), metric, '1w');
      assert.match(outside.textContent, /選択した期間に記録はありません/);
    });
  }
});

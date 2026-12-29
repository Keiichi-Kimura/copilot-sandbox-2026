import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  CHART_SIZE,
  PLOT_AREA,
  buildChartSeries,
  calculateChartLayout,
  filterByRange,
  getChartMessage,
  getPeriodRange,
} from '../src/chart.js';

const createLog = (date, estimated1RM, liftKey = 'bench') => ({ date, estimated1RM, liftKey });

const createSeries = (values) => values.map((value, i) => ({
  date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
  value,
}));

const layoutOf = (series) => calculateChartLayout(
  series,
  { start: series[0].date, end: series.at(-1).date },
);

describe('buildChartSeries', () => {
  test('履歴0件は空配列', () => {
    assert.deepEqual(buildChartSeries([], 'bench'), []);
  });

  test('1件はそのまま返す', () => {
    assert.deepEqual(
      buildChartSeries([createLog('2026-12-29', 88.7)], 'bench'),
      [{ date: '2026-12-29', value: 88.7 }],
    );
  });

  test('日付の昇順に並べ、同じ日は保存順で全件残し、元の配列は変えない', () => {
    const logs = [
      createLog('2026-12-29', 90),
      createLog('2027-01-05', 95),
      createLog('2026-12-01', 85),
      createLog('2026-12-29', 87),
    ];
    const original = structuredClone(logs);

    assert.deepEqual(buildChartSeries(logs, 'bench').map((p) => [p.date, p.value]), [
      ['2026-12-01', 85],
      ['2026-12-29', 90],
      ['2026-12-29', 87],
      ['2027-01-05', 95],
    ]);
    assert.deepEqual(logs, original);
  });

  test('他の種目と推定1RMがない記録（Deload）を除き、0kgは残す', () => {
    const logs = [
      createLog('2026-12-01', 100, 'squat'),
      createLog('2026-12-02', null),
      createLog('2026-12-03', 0),
    ];
    assert.deepEqual(buildChartSeries(logs, 'bench'), [{ date: '2026-12-03', value: 0 }]);
  });
});

describe('getChartMessage', () => {
  test('0件と1件は案内文、2件以上は null', () => {
    assert.match(getChartMessage([], 0), /まだありません.*2件以上/);
    assert.match(getChartMessage(createSeries([88]), 1), /1件（推定1RM 88\.0kg）.*2件以上/);
    assert.equal(getChartMessage(createSeries([88, 90]), 2), null);
  });

  test('2件以上あれば期間内が1件でも描画し、0件は案内文', () => {
    assert.equal(getChartMessage(createSeries([88, 90]), 1), null);
    assert.match(getChartMessage(createSeries([88, 90]), 0), /選択した期間に記録はありません/);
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
    assert.equal(calculateChartLayout([], { start: '2026-01-01', end: '2026-01-08' }), null);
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
    const layout = calculateChartLayout([{ date: '2026-01-06', value: 88 }], range);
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
        const { xTicks } = calculateChartLayout([{ date: start, value: 90 }], { start, end });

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

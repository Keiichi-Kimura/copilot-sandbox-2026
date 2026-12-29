import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  CHART_SIZE,
  PLOT_AREA,
  buildChartSeries,
  calculateChartLayout,
  getChartMessage,
} from '../src/chart.js';

const createLog = (date, estimated1RM, liftKey = 'bench') => ({ date, estimated1RM, liftKey });

const createSeries = (values) => values.map((value, i) => ({
  date: `2026-01-${String(i + 1).padStart(2, '0')}`,
  value,
}));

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
    assert.match(getChartMessage([]), /まだありません.*2件以上/);
    assert.match(getChartMessage(createSeries([88])), /1件（推定1RM 88\.0kg）.*2件以上/);
    assert.equal(getChartMessage(createSeries([88, 90])), null);
  });
});

describe('calculateChartLayout', () => {
  const assertInsidePlot = (layout) => {
    for (const { x, y } of layout.points) {
      assert.ok(x > PLOT_AREA.left && x < CHART_SIZE.width, `x=${x}`);
      assert.ok(y >= PLOT_AREA.top && y <= PLOT_AREA.bottom, `y=${y}`);
    }
  };

  test('0件と1件は null', () => {
    assert.equal(calculateChartLayout([]), null);
    assert.equal(calculateChartLayout(createSeries([88])), null);
  });

  test('左から右へ並べ、重いほど上に置く', () => {
    const layout = calculateChartLayout(createSeries([80, 100, 90]));
    const [a, b, c] = layout.points;

    assert.ok(a.x < b.x && b.x < c.x);
    assert.ok(b.y < c.y && c.y < a.y);
    assert.deepEqual(layout.yTicks.map((t) => t.value), [80, 90, 100]);
    assert.deepEqual(layout.xTicks.map((t) => t.label), ['01/01', '01/02', '01/03']);
    assertInsidePlot(layout);
  });

  test('同じ日の記録も重ならず、日付ラベルは1つにする', () => {
    const layout = calculateChartLayout([
      { date: '2026-12-29', value: 88 },
      { date: '2026-12-29', value: 90 },
    ]);
    assert.ok(layout.points[0].x < layout.points[1].x);
    assert.deepEqual(layout.xTicks.map((t) => t.label), ['12/29']);
  });

  for (const [name, values] of Object.entries({
    '同じ値': [88, 88],
    'すべて0kg': [0, 0],
    '差が極小': [88.7, 88.70001],
    '大きな値': [100, 1000],
  })) {
    test(`有限の座標と重複しない目盛りを返す: ${name}`, () => {
      const layout = calculateChartLayout(createSeries(values));
      const ticks = layout.yTicks.map((t) => t.value);

      assertInsidePlot(layout);
      assert.equal(new Set(ticks).size, ticks.length);
      assert.ok(ticks[0] >= 0 && ticks.length >= 2 && ticks.length <= 6, ticks.join());
    });
  }

  test('6件までは全点、7件以上は最新値だけに数値を出す', () => {
    const shown = (count) => calculateChartLayout(createSeries(Array(count).fill(90)))
      .points.filter((p) => p.showValue).length;
    assert.equal(shown(6), 6);
    assert.equal(shown(7), 1);
  });

  test('件数が多くても日付ラベルは重ならず、両端を表示する', () => {
    for (const count of [5, 6, 7, 28, 200]) {
      const { points, xTicks } = calculateChartLayout(createSeries(Array(count).fill(90)));
      assert.equal(xTicks[0].x, points[0].x);
      assert.equal(xTicks.at(-1).x, points.at(-1).x);
      xTicks.slice(1).forEach((tick, i) => assert.ok(tick.x - xTicks[i].x >= 56, `${count}件`));
    }
  });

  test('年をまたぐ場合は日付ラベルに年を付ける', () => {
    const layout = calculateChartLayout([
      { date: '2026-12-29', value: 88 },
      { date: '2027-01-05', value: 90 },
    ]);
    assert.deepEqual(layout.xTicks.map((t) => t.label), ['26/12/29', '27/01/05']);
  });
});

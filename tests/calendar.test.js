import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  createMonthGrid,
  formatDateKey,
  getLogsByDate,
  getWeekday,
  parseDateKey,
  shiftMonth,
  summarizeLogsByDate,
} from '../src/calendar.js';

const inMonthDays = (grid) => grid.flat().filter((cell) => cell.inMonth);

describe('createMonthGrid', () => {
  it('日曜始まりの7列で、前後の月の日付で埋める（12月→1月の年またぎ）', () => {
    // 2027-01-01 は金曜日
    const grid = createMonthGrid(2027, 1);
    assert.equal(grid.length, 6);
    assert.ok(grid.every((week) => week.length === 7));
    assert.deepEqual(grid[0].map((cell) => cell.date), [
      '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31',
      '2027-01-01', '2027-01-02',
    ]);
    assert.deepEqual(grid[0].map((cell) => cell.inMonth),
      [false, false, false, false, false, true, true]);
    assert.deepEqual(grid.at(-1).at(-1), { date: '2027-02-06', day: 6, inMonth: false });
    assert.equal(inMonthDays(grid).length, 31);
  });

  it('12月の末尾は翌年の1月になる', () => {
    const last = createMonthGrid(2026, 12).at(-1);
    assert.deepEqual(last.map((cell) => cell.date).slice(-3),
      ['2026-12-31', '2027-01-01', '2027-01-02']);
  });

  it('うるう年の2月は29日まで', () => {
    const days = inMonthDays(createMonthGrid(2028, 2));
    assert.equal(days.length, 29);
    assert.equal(days.at(-1).date, '2028-02-29');
  });

  it('平年の2月は28日まで。日曜始まりなら余白なしの4週になる', () => {
    // 2026-02-01 は日曜日
    const grid = createMonthGrid(2026, 2);
    assert.equal(grid.length, 4);
    assert.ok(grid.flat().every((cell) => cell.inMonth));
    assert.equal(grid.at(-1).at(-1).date, '2026-02-28');
  });

  it('月が1〜12でない場合は例外', () => {
    assert.throws(() => createMonthGrid(2027, 0), RangeError);
    assert.throws(() => createMonthGrid(2027, 13), RangeError);
  });

  it('端末のタイムゾーンが変わっても同じ日付になる', () => {
    const original = process.env.TZ;
    try {
      for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
        process.env.TZ = zone;
        assert.equal(inMonthDays(createMonthGrid(2027, 1))[0].date, '2027-01-01');
        assert.equal(getWeekday(2027, 1, 1), 5);
      }
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });
});

describe('日付キーと月の移動', () => {
  it('ゼロ埋めした文字列と整数を相互に変換する', () => {
    assert.equal(formatDateKey(2027, 1, 2), '2027-01-02');
    assert.deepEqual(parseDateKey('2027-01-02'), { year: 2027, month: 1, day: 2 });
  });

  it('年をまたいで前後の月へ移動する', () => {
    assert.deepEqual(shiftMonth(2027, 1, -1), { year: 2026, month: 12 });
    assert.deepEqual(shiftMonth(2026, 12, 1), { year: 2027, month: 1 });
  });
});

describe('日付ごとの集計と抽出', () => {
  const logs = [
    { id: 'a', date: '2027-01-02', mode: '531' },
    { id: 'b', date: '2027-01-03', mode: 'free' },
    { id: 'c', date: '2027-01-02', mode: 'free' },
    { id: 'd', date: '2027-01-04', mode: '531' },
  ];

  it('同じ日の5/3/1とフリーをまとめる', () => {
    const days = summarizeLogsByDate(logs);
    assert.deepEqual(days.get('2027-01-02'), { count: 2, has531: true, hasFree: true });
    assert.deepEqual(days.get('2027-01-03'), { count: 1, has531: false, hasFree: true });
    assert.deepEqual(days.get('2027-01-04'), { count: 1, has531: true, hasFree: false });
    assert.equal(days.size, 3);
  });

  it('指定日の記録を両方のモードとも元の順で抽出する', () => {
    assert.deepEqual(getLogsByDate(logs, '2027-01-02').map((log) => log.id), ['a', 'c']);
  });

  it('記録が空なら、集計も抽出も空になる', () => {
    assert.equal(summarizeLogsByDate([]).size, 0);
    assert.deepEqual(getLogsByDate([], '2027-01-02'), []);
  });
});

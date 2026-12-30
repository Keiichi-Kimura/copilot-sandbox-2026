import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  createAlarmWav,
  createShortcutUrl,
  formatDuration,
  getRemainingSeconds,
  isValidTimer,
  parseRestSeconds,
} from '../src/timer.js';

describe('parseRestSeconds', () => {
  test('10〜600秒の整数を受け付ける', () => {
    assert.equal(parseRestSeconds('10'), 10);
    assert.equal(parseRestSeconds('120'), 120);
    assert.equal(parseRestSeconds('600'), 600);
  });

  test('範囲外・空欄・整数でない入力は null', () => {
    for (const text of ['9', '601', '0', '-30', '', ' ', '90.5', '1e2', '0x20', 'abc']) {
      assert.equal(parseRestSeconds(text), null, text);
    }
  });
});

describe('残り時間', () => {
  test('1秒未満は切り上げ、終了後は0', () => {
    assert.equal(getRemainingSeconds(120_000, 0), 120);
    assert.equal(getRemainingSeconds(120_000, 119_001), 1);
    assert.equal(getRemainingSeconds(120_000, 120_000), 0);
    assert.equal(getRemainingSeconds(120_000, 500_000), 0);
  });

  test('m:ss 形式にする', () => {
    assert.equal(formatDuration(0), '0:00');
    assert.equal(formatDuration(65), '1:05');
    assert.equal(formatDuration(600), '10:00');
  });
});

describe('isValidTimer', () => {
  test('実行中と終了済みのタイマーは復元できる', () => {
    assert.equal(isValidTimer({ endAt: 120_000, duration: 120 }, 0), true);
    assert.equal(isValidTimer({ endAt: 120_000, duration: 120 }, 999_000), true);
  });

  test('壊れた値や、設定秒数より先に終わる値は復元しない', () => {
    const invalid = [
      null,
      'timer',
      {},
      { endAt: 'soon', duration: 120 },
      { endAt: 1000, duration: 5 },
      { endAt: 121_000, duration: 120 },
    ];
    for (const timer of invalid) {
      assert.equal(isValidTimer(timer, 0), false, JSON.stringify(timer));
    }
  });
});

describe('createShortcutUrl', () => {
  test('日本語のショートカット名と秒数をURLに入れる', () => {
    const url = createShortcutUrl(90);
    const params = new URL(url).searchParams;

    assert.ok(url.startsWith('shortcuts://run-shortcut?'));
    assert.equal(params.get('name'), 'インターバルタイマー');
    assert.equal(params.get('input'), 'text');
    assert.equal(params.get('text'), '90');
  });
});

describe('createAlarmWav', () => {
  test('指定秒数が無音で、その後に音が入る', () => {
    const bytes = createAlarmWav(10);
    const view = new DataView(bytes.buffer);
    const sampleRate = view.getUint32(24, true);
    const data = bytes.subarray(44);

    assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), 'RIFF');
    assert.equal(view.getUint32(4, true), bytes.length - 8);
    assert.equal(view.getUint32(40, true), data.length);
    assert.ok(data.subarray(0, 10 * sampleRate).every((sample) => sample === 128));
    assert.ok(data.subarray(10 * sampleRate).some((sample) => sample !== 128));
  });
});

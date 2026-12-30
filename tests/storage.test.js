import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  CORRUPTED_BACKUP_KEY,
  STORAGE_KEY,
  TIMER_KEY,
  createInitialData,
  createStorage,
  exportData,
} from '../src/storage.js';

const createMockStorage = (initial = {}) => {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)),
  };
};

const throwError = () => {
  throw new Error('storage error');
};

const createSavedData = () => ({ ...createInitialData(), cycle: 3 });

const storageWithSavedData = () =>
  createMockStorage({ [STORAGE_KEY]: JSON.stringify(createSavedData()) });

// 構文は正しいがスキーマに合わない入力を含む
const INVALID_TEXTS = {
  '空文字': '',
  '壊れたJSON': '{"version": 2,',
  'null': 'null',
  '空配列': '[]',
  'versionが違う': JSON.stringify({ ...createSavedData(), version: 1 }),
  'liftsがない': JSON.stringify({ ...createSavedData(), lifts: undefined }),
  '文字列に変換できないweek': JSON.stringify({
    ...createSavedData(),
    logs: [{ week: { toString: null, valueOf: null } }],
  }),
};

describe('load', () => {
  test('保存済みデータを読み込む', () => {
    const result = createStorage(storageWithSavedData()).load();
    assert.deepEqual(result, { data: createSavedData(), status: 'ok', errors: [] });
  });

  test('初回起動は初期データを返し、何も書き込まない', () => {
    const mock = createMockStorage();
    const result = createStorage(mock).load();

    assert.deepEqual(result, { data: createInitialData(), status: 'empty', errors: [] });
    assert.equal(mock.items.size, 0);
  });

  for (const [name, text] of Object.entries(INVALID_TEXTS)) {
    test(`破損データは退避して初期データを返す: ${name}`, () => {
      const mock = createMockStorage({ [STORAGE_KEY]: text });
      const result = createStorage(mock).load();

      assert.equal(result.status, 'corrupted');
      assert.ok(result.errors.length > 0);
      assert.deepEqual(result.data, createInitialData());
      assert.equal(mock.items.get(STORAGE_KEY), text);
      assert.equal(mock.items.get(CORRUPTED_BACKUP_KEY), text);
    });
  }

  test('退避に失敗しても初期データを返す', () => {
    const mock = createMockStorage({ [STORAGE_KEY]: '{broken' });
    const result = createStorage({ ...mock, setItem: throwError }).load();
    assert.equal(result.status, 'corrupted');
    assert.deepEqual(result.data, createInitialData());
  });

  test('保存領域が使えなくても初期データを返す', () => {
    for (const storage of [null, { getItem: throwError }]) {
      const result = createStorage(storage).load();
      assert.equal(result.status, 'unavailable');
      assert.deepEqual(result.data, createInitialData());
    }
  });

  test('初期データの変更は次の生成に影響しない', () => {
    const data = createInitialData();
    data.lifts.bench.tm = 999;
    data.settings.availablePlates.pop();

    assert.equal(createInitialData().lifts.bench.tm, 90);
    assert.equal(createInitialData().settings.availablePlates.length, 6);
  });
});

describe('save', () => {
  test('保存したデータを読み込める', () => {
    const storage = createStorage(createMockStorage());
    assert.deepEqual(storage.save(createSavedData()), { ok: true, errors: [] });
    assert.deepEqual(storage.load().data, createSavedData());
  });

  test('不正なデータは保存せず、既存データを残す', () => {
    const mock = storageWithSavedData();
    const before = mock.items.get(STORAGE_KEY);
    const invalid = createSavedData();
    invalid.lifts.bench.tm = NaN;

    for (const data of [invalid, null, undefined]) {
      assert.equal(createStorage(mock).save(data).ok, false);
    }
    assert.equal(mock.items.get(STORAGE_KEY), before);
  });

  test('書き込みの例外はエラー結果になる', () => {
    for (const storage of [null, { setItem: throwError }]) {
      const result = createStorage(storage).save(createSavedData());
      assert.equal(result.ok, false);
      assert.ok(result.errors.length > 0);
    }
  });
});

describe('loadTimer / saveTimer', () => {
  test('保存したタイマーを復元し、null で消去する', () => {
    const storage = createStorage(createMockStorage());
    const timer = { endAt: 120_000, duration: 120 };

    storage.saveTimer(timer);
    assert.deepEqual(storage.loadTimer(0), timer);
    storage.saveTimer(null);
    assert.equal(storage.loadTimer(0), null);
  });

  test('未保存・破損・利用不可の場合は例外を出さず null を返す', () => {
    const broken = createMockStorage({ [TIMER_KEY]: '{broken' });
    for (const storage of [createMockStorage(), broken, null, { getItem: throwError }]) {
      assert.equal(createStorage(storage).loadTimer(0), null);
    }
    assert.doesNotThrow(() => createStorage({ setItem: throwError }).saveTimer(null));
  });
});

describe('exportData / importData', () => {
  test('エクスポートした文字列を別の環境にインポートできる', () => {
    const { ok, text } = exportData(createSavedData());
    assert.equal(ok, true);

    const storage = createStorage(createMockStorage());
    assert.deepEqual(storage.importData(text), { ok: true, errors: [], data: createSavedData() });
    assert.deepEqual(storage.load().data, createSavedData());
  });

  test('不正なデータはエクスポートしない', () => {
    const result = exportData({ ...createSavedData(), cycle: 0 });
    assert.equal(result.ok, false);
    assert.equal(result.text, null);
  });

  for (const [name, text] of Object.entries(INVALID_TEXTS)) {
    test(`不正なインポートは既存データを破壊しない: ${name}`, () => {
      const mock = storageWithSavedData();
      const before = [...mock.items];
      const result = createStorage(mock).importData(text);

      assert.equal(result.ok, false);
      assert.equal(result.data, null);
      assert.ok(result.errors.length > 0);
      assert.deepEqual([...mock.items], before);
    });
  }

  test('インポート時の保存失敗は既存データを残してエラーを返す', () => {
    const mock = storageWithSavedData();
    const before = mock.items.get(STORAGE_KEY);
    const storage = createStorage({ ...mock, setItem: throwError });
    const result = storage.importData(JSON.stringify(createInitialData()));

    assert.equal(result.ok, false);
    assert.equal(result.data, null);
    assert.equal(mock.items.get(STORAGE_KEY), before);
  });
});

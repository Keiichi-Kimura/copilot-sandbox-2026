import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  calculateDailyStats,
  createWorkoutLog,
  removeLog,
  upsertLog,
  validateData,
} from '../src/logic.js';
import {
  CORRUPTED_BACKUP_KEY,
  STORAGE_KEY,
  TIMER_KEY,
  addExercise,
  archiveExercise,
  createInitialData,
  createStorage,
  exportData,
  findSourceLog,
  migrateData,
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

// schemaVersion 導入前に保存された形式
const createLegacyData = () => {
  const { schemaVersion, exercises, workoutLogs, ...data } = createInitialData();
  const base = { date: '2026-12-29', cycle: 1, liftKey: 'bench', tmAtTime: 80, memo: '' };
  return {
    ...data,
    logs: [
      {
        ...base,
        id: 'log-20261229-001',
        week: 1,
        amrapWeight: 67.5,
        amrapReps: 8,
        estimated1RM: 85.5,
        memo: '好調',
      },
      {
        ...base,
        id: 'log-20261229-002',
        week: 4,
        amrapWeight: null,
        amrapReps: null,
        estimated1RM: null,
      },
    ],
  };
};

const freeEntry = {
  id: 'log_20261229_free',
  date: '2026-12-29',
  exerciseId: 'bench',
  mode: 'free',
  meta531: null,
  sets: [{ weight: 100, reps: 1, isWarmup: false, isAmrap: false }],
  note: '',
};

const loadText = (data) =>
  createStorage(createMockStorage({ [STORAGE_KEY]: JSON.stringify(data) })).load();

describe('旧形式からのマイグレーション', () => {
  test('元の記録を保ったまま workoutLogs に変換し、読み込み時は書き込まない', () => {
    const legacy = createLegacyData();
    const mock = createMockStorage({ [STORAGE_KEY]: JSON.stringify(legacy) });
    const { data, status } = createStorage(mock).load();

    assert.equal(status, 'ok');
    assert.equal(mock.items.get(STORAGE_KEY), JSON.stringify(legacy));
    assert.equal(data.schemaVersion, 2);
    for (const key of ['version', 'settings', 'cycle', 'lifts', 'logs']) {
      assert.deepEqual(data[key], legacy[key], key);
    }
    const set = (weight, reps, isAmrap = false) => ({ weight, reps, isWarmup: false, isAmrap });
    assert.deepEqual(data.workoutLogs[0], {
      id: 'log-20261229-001',
      date: '2026-12-29',
      exerciseId: 'bench',
      mode: '531',
      meta531: { cycle: 1, week: 1, tm: 80 },
      sets: [set(52.5, 5), set(60, 5), set(67.5, 8, true)],
      note: '好調',
    });
    // Deloadは推定1RMがなくても、セットの記録は残る
    assert.deepEqual(data.workoutLogs[1].sets, [set(32.5, 5), set(40, 5), set(47.5, 5)]);
    assert.deepEqual(validateData(data), { valid: true, errors: [] });
  });

  test('何度適用・保存・読込しても結果が変わらない', () => {
    const once = migrateData(createLegacyData());
    assert.deepEqual(migrateData(once), once);

    const storage = createStorage(createMockStorage());
    storage.save(once);
    storage.save(storage.load().data);
    assert.deepEqual(storage.load().data, once);
  });

  test('種目マスターに初期種目と lifts の種目を登録する', () => {
    const legacy = createLegacyData();
    legacy.lifts = {
      bench: { ...legacy.lifts.bench, name: 'ベンチ' },
      row: { name: 'ロウ', tm: 60, increment: 2.5 },
    };
    const { exercises } = migrateData(legacy);

    assert.deepEqual(
      exercises.map(({ id, name, bodyPart, is531Target }) => [id, name, bodyPart, is531Target]),
      [
        ['bench', 'ベンチ', '胸', true],
        ['squat', 'スクワット', '脚', true],
        ['deadlift', 'デッドリフト', '背中', true],
        ['ohp', 'ショルダープレス', '肩', true],
        ['incline', 'インクラインベンチプレス', '胸', true],
        ['row', 'ロウ', 'その他', true],
      ],
    );
  });

  test('旧形式のバックアップは変換してインポートする', () => {
    const storage = createStorage(createMockStorage());
    const result = storage.importData(JSON.stringify(createLegacyData()));

    assert.equal(result.ok, true);
    assert.deepEqual(result.data, migrateData(createLegacyData()));
    assert.deepEqual(storage.load().data, result.data);
  });
});

describe('既存UIの操作と workoutLogs の整合', () => {
  const addLog = (data) => upsertLog(data, createWorkoutLog(data, {
    id: 'log-20261230-001',
    date: '2026-12-30',
    liftKey: 'bench',
    week: 1,
    amrapReps: 5,
  }));

  test('logs の追加・更新・削除を反映し、フリー記録は残す', () => {
    const storage = createStorage(createMockStorage());
    let data = { ...createInitialData(), workoutLogs: [freeEntry] };

    data = addLog(data);
    storage.save(data);
    data = storage.load().data;
    assert.deepEqual(data.workoutLogs.map((log) => log.mode), ['531', 'free']);

    data = upsertLog(data, { ...data.logs[0], memo: '更新' });
    storage.save(data);
    data = storage.load().data;
    assert.deepEqual(data.workoutLogs.map((log) => log.note), ['更新', '']);

    storage.save(removeLog(data, data.logs[0]));
    assert.deepEqual(storage.load().data.workoutLogs, [freeEntry]);
  });

  test('エクスポートは保存前の logs の変更も含める', () => {
    const { text } = exportData(addLog(createInitialData()));
    assert.equal(JSON.parse(text).workoutLogs.length, 1);
  });

  test('IDが重複していても、統一ログから元の logs の記録を特定する', () => {
    const added = addLog(createInitialData());
    const data = migrateData({
      ...added,
      logs: [added.logs[0], { ...added.logs[0] }],
      workoutLogs: [freeEntry],
    });

    assert.equal(findSourceLog(data, data.workoutLogs[1]), data.logs[1]);
    assert.equal(findSourceLog(data, data.workoutLogs[2]), undefined);
    assert.equal(findSourceLog(data, { ...data.workoutLogs[0] }), undefined);
  });

  test('同じ日の5/3/1とフリーの記録を合算して集計する', () => {
    const data = migrateData({ ...addLog(createInitialData()), workoutLogs: [freeEntry] });

    // TM 90: 57.5×5, 67.5×5, 77.5×5 にフリーの100×1を加える
    assert.deepEqual(calculateDailyStats(data.workoutLogs, 'bench'), [
      { date: '2026-12-29', max1RM: 100, maxWeight: 100, totalVolume: 100 },
      { date: '2026-12-30', max1RM: 90.4, maxWeight: 77.5, totalVolume: 1012.5 },
    ]);
    const sameDay = data.workoutLogs.map((log) => ({ ...log, date: '2026-12-30' }));
    assert.deepEqual(calculateDailyStats(sameDay, 'bench'), [
      { date: '2026-12-30', max1RM: 100, maxWeight: 100, totalVolume: 1112.5 },
    ]);
  });
});

describe('addExercise / archiveExercise', () => {
  test('種目を追加し、アーカイブしても記録とともに保存できる', () => {
    const initial = createInitialData();
    const added = addExercise(initial, { name: ' アームカール ', bodyPart: '腕' });
    assert.deepEqual(added.exercises.at(-1), {
      id: 'custom-001',
      name: 'アームカール',
      bodyPart: '腕',
      is531Target: false,
    });
    assert.deepEqual(initial, createInitialData());

    const withLog = { ...added, workoutLogs: [{ ...freeEntry, exerciseId: 'custom-001' }] };
    const archived = archiveExercise(withLog, 'custom-001');
    assert.equal(archived.exercises.at(-1).archived, true);
    assert.equal(withLog.exercises.at(-1).archived, undefined);
    // アーカイブ済みのIDは再利用しない
    const next = addExercise(archived, { name: 'ディップス', bodyPart: '胸' });
    assert.equal(next.exercises.at(-1).id, 'custom-002');

    const storage = createStorage(createMockStorage());
    assert.equal(storage.save(next).ok, true);
    assert.deepEqual(storage.load().data, next);
  });

  test('不正な入力、5/3/1種目や未知の種目の削除は例外', () => {
    const data = createInitialData();
    for (const name of ['', '  ', undefined]) {
      assert.throws(() => addExercise(data, { name, bodyPart: '腕' }), RangeError);
    }
    assert.throws(() => addExercise(data, { name: 'カール', bodyPart: '首' }), RangeError);
    assert.throws(() => addExercise(data, { name: 'ベンチプレス', bodyPart: '胸' }), RangeError);
    assert.throws(() => archiveExercise(data, 'bench'), RangeError);
    assert.throws(() => archiveExercise(data, 'curl'), RangeError);
  });
});

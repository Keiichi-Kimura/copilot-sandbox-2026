import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  advanceCycle,
  calculateDailyStats,
  calculatePlates,
  calculateWorkoutSets,
  createFreeLog,
  createLogId,
  createWorkoutLog,
  estimate1RM,
  formatLocalDate,
  generateSummary,
  groupExercisesByBodyPart,
  parseImportData,
  parseNonNegativeNumber,
  removeLog,
  roundWeight,
  updateTrainingMax,
  upsertLog,
  validateData,
} from '../src/logic.js';

const createData = () => ({
  version: 2,
  settings: { barWeight: 20, roundingUnit: 2.5, availablePlates: [20, 15, 10, 5, 2.5, 1.25] },
  cycle: 1,
  lifts: {
    bench: { name: 'ベンチプレス', tm: 81.5, increment: 2.5 },
    squat: { name: 'スクワット', tm: 91, increment: 5 },
  },
  logs: [createLog()],
});

const createLog = (overrides = {}) => ({
  id: 'log-20261229-001',
  date: '2026-12-29',
  cycle: 1,
  week: 1,
  liftKey: 'bench',
  tmAtTime: 81.5,
  amrapWeight: 70,
  amrapReps: 8,
  estimated1RM: 88.7,
  memo: '',
  ...overrides,
});

const summarize = (sets) => sets.map((s) => [s.weight, s.reps, s.isAmrap]);

describe('roundWeight', () => {
  test('最も近い2.5kg単位に丸め、中間値は切り上げる', () => {
    assert.equal(roundWeight(61.2), 60);
    assert.equal(roundWeight(61.25), 62.5);
    assert.equal(roundWeight(69.275), 70);
    assert.equal(roundWeight(0), 0);
  });

  test('浮動小数点誤差で中間値が切り捨てられない', () => {
    // 0.35 / 0.1 は 3.4999999999999996 になる
    assert.equal(roundWeight(0.35, 0.1), 0.4);
  });

  test('下限を適用する', () => {
    assert.equal(roundWeight(12, 2.5, 20), 20);
  });

  test('不正な値は例外', () => {
    for (const value of [-1, NaN, Infinity, null, undefined, '60']) {
      assert.throws(() => roundWeight(value), RangeError);
    }
    assert.throws(() => roundWeight(60, 0), RangeError);
  });
});

describe('calculateWorkoutSets', () => {
  const expectedMain = {
    1: [[65, 5, false], [75, 5, false], [85, 5, true]],
    2: [[70, 3, false], [80, 3, false], [90, 3, true]],
    3: [[75, 5, false], [85, 3, false], [95, 1, true]],
    4: [[40, 5, false], [50, 5, false], [60, 5, false]],
  };

  for (const [week, expected] of Object.entries(expectedMain)) {
    test(`Week ${week} のウォームアップとメインセット`, () => {
      // TM=100なら重量が割合と一致する
      const { warmup, main } = calculateWorkoutSets(100, Number(week));
      assert.deepEqual(summarize(warmup), [[40, 5, false], [50, 5, false], [60, 3, false]]);
      assert.deepEqual(summarize(main), expected);
    });
  }

  test('小数のTMを丸める', () => {
    const { main } = calculateWorkoutSets(81.5, 1);
    assert.deepEqual(main.map((s) => s.weight), [52.5, 60, 70]);
  });

  test('バー重量未満はバー重量になる', () => {
    for (const tm of [0, 30]) {
      assert.equal(calculateWorkoutSets(tm, 1).warmup[0].weight, 20);
    }
  });

  test('範囲外の週や不正なTMは例外', () => {
    for (const week of [0, 5, 1.5, null]) {
      assert.throws(() => calculateWorkoutSets(100, week), RangeError);
    }
    assert.throws(() => calculateWorkoutSets(-1, 1), RangeError);
    assert.throws(() => calculateWorkoutSets(NaN, 1), RangeError);
  });
});

describe('calculatePlates', () => {
  test('片側の構成を大きいプレートから算出する', () => {
    assert.deepEqual(calculatePlates(70), [{ weight: 20, count: 1 }, { weight: 5, count: 1 }]);
    assert.deepEqual(calculatePlates(22.5), [{ weight: 1.25, count: 1 }]);
  });

  test('同じプレートを複数枚使う', () => {
    assert.deepEqual(calculatePlates(140), [{ weight: 20, count: 3 }]);
  });

  test('バー重量以下は空配列', () => {
    for (const weight of [0, 10, 20]) {
      assert.deepEqual(calculatePlates(weight), []);
    }
  });

  test('並び順に依存せず、表現できない端数は切り捨てる', () => {
    assert.deepEqual(calculatePlates(47, 20, [2.5, 10]), [
      { weight: 10, count: 1 },
      { weight: 2.5, count: 1 },
    ]);
    assert.deepEqual(calculatePlates(100, 20, []), []);
  });

  test('不正な値は例外', () => {
    assert.throws(() => calculatePlates(-5), RangeError);
    assert.throws(() => calculatePlates(60, NaN), RangeError);
    assert.throws(() => calculatePlates(60, 20, [0]), RangeError);
  });
});

describe('estimate1RM', () => {
  test('Epley式を小数第1位に丸める', () => {
    assert.equal(estimate1RM(70, 8), 88.7);
    assert.equal(estimate1RM(100, 10), 133.3);
  });

  test('0回と1回は挙上重量を返す', () => {
    assert.equal(estimate1RM(70, 0), 70);
    assert.equal(estimate1RM(70, 1), 70);
  });

  test('不正な値は例外', () => {
    assert.throws(() => estimate1RM(70, -1), RangeError);
    assert.throws(() => estimate1RM(70, 2.5), RangeError);
    assert.throws(() => estimate1RM(70, null), RangeError);
    assert.throws(() => estimate1RM(-70, 5), RangeError);
  });
});

describe('TMとサイクルの更新', () => {
  test('advanceCycle は全種目に増分を加え、元データを変更しない', () => {
    const data = createData();
    const next = advanceCycle(data);
    assert.equal(next.cycle, 2);
    assert.equal(next.lifts.bench.tm, 84);
    assert.equal(next.lifts.squat.tm, 96);
    assert.deepEqual(data, createData());
  });

  test('updateTrainingMax は指定種目だけを変更する', () => {
    const data = createData();
    const next = updateTrainingMax(data, 'bench', 85);
    assert.equal(next.lifts.bench.tm, 85);
    assert.equal(next.lifts.squat.tm, 91);
    assert.deepEqual(data, createData());
  });

  test('updateTrainingMax は未知の種目と不正なTMを拒否する', () => {
    assert.throws(() => updateTrainingMax(createData(), 'curl', 40), RangeError);
    assert.throws(() => updateTrainingMax(createData(), 'toString', 40), RangeError);
    assert.throws(() => updateTrainingMax(createData(), 'bench', -1), RangeError);
  });
});

describe('記録の作成', () => {
  const input = { id: 'log-20261230-001', date: '2026-12-30', liftKey: 'bench', week: 1 };

  test('AMRAPの重量と推定1RMを持つ、検証に通る記録を作る', () => {
    const data = createData();
    const log = createWorkoutLog(data, { ...input, amrapReps: 8 });

    assert.equal(log.tmAtTime, 81.5);
    assert.equal(log.amrapWeight, 70);
    assert.equal(log.estimated1RM, 88.7);
    assert.equal(validateData(upsertLog(data, log)).valid, true);
  });

  test('AMRAPが未入力なら推定1RMはnullで、0回は記録できる', () => {
    assert.equal(createWorkoutLog(createData(), input).estimated1RM, null);
    assert.equal(createWorkoutLog(createData(), { ...input, amrapReps: 0 }).estimated1RM, 70);
  });

  test('DeloadはAMRAP項目をすべてnullにする', () => {
    const data = createData();
    const log = createWorkoutLog(data, { ...input, week: 4, amrapReps: 5 });

    assert.deepEqual([log.amrapWeight, log.amrapReps, log.estimated1RM], [null, null, null]);
    assert.equal(validateData(upsertLog(data, log)).valid, true);
  });

  test('upsertLog は同じIDを置き換え、新しいIDを追加する', () => {
    const data = createData();
    assert.deepEqual(upsertLog(data, createLog({ memo: '更新' })).logs, [createLog({ memo: '更新' })]);
    assert.equal(upsertLog(data, createLog({ id: 'other' })).logs.length, 2);
    assert.deepEqual(data, createData());
  });

  test('removeLog はIDが重複していても指定した記録だけを削除する', () => {
    const first = createLog();
    const second = createLog({ memo: '同じID' });
    const data = { ...createData(), logs: [first, second] };

    assert.deepEqual(removeLog(data, second).logs, [first]);
    assert.equal(data.logs.length, 2);
    assert.deepEqual(removeLog(createData(), createLog()).logs, [createLog()]);
    assert.deepEqual(removeLog({ ...data, logs: [] }, first).logs, []);
  });

  test('createLogId は日付ごとに最大の連番の次を返す', () => {
    const logs = [createLog({ id: 'log-20261229-003' }), createLog({ id: 'imported' })];
    assert.equal(createLogId([], '2026-12-29'), 'log-20261229-001');
    assert.equal(createLogId(logs, '2026-12-29'), 'log-20261229-004');
    assert.equal(createLogId(logs, '2026-12-30'), 'log-20261230-001');
  });

  test('formatLocalDate は端末の日付をゼロ埋めする', () => {
    assert.equal(formatLocalDate(new Date(2026, 0, 5, 0, 30)), '2026-01-05');
  });

  test('parseNonNegativeNumber は空欄や不正な値をnullにする', () => {
    assert.equal(parseNonNegativeNumber('0'), 0);
    assert.equal(parseNonNegativeNumber('81.5'), 81.5);
    for (const value of ['', ' ', '-1', 'abc', 'Infinity', null, undefined]) {
      assert.equal(parseNonNegativeNumber(value), null, String(value));
    }
  });
});

describe('generateSummary', () => {
  test('日付、サイクル/週、種目、実績、推定1RMを出力する', () => {
    assert.equal(
      generateSummary(createLog(), 'ベンチプレス'),
      [
        '📅 2026-12-29',
        'サイクル1 / Week 1',
        'ベンチプレス',
        '・52.5kg × 5',
        '・60kg × 5',
        '・70kg × 8 (AMRAP)',
        '推定1RM: 88.7kg',
      ].join('\n'),
    );
  });

  test('AMRAPが0回でも実績として出力する', () => {
    const text = generateSummary(createLog({ amrapReps: 0, estimated1RM: 70 }), 'ベンチプレス');
    assert.match(text, /70kg × 0 \(AMRAP\)/);
    assert.match(text, /推定1RM: 70\.0kg/);
  });

  test('Deloadは推定1RMを省略する', () => {
    const log = createLog({ week: 4, amrapWeight: null, amrapReps: null, estimated1RM: null });
    const text = generateSummary(log, 'ベンチプレス');
    assert.match(text, /Week 4 \(Deload\)/);
    assert.doesNotMatch(text, /AMRAP|推定1RM/);
  });
});

describe('validateData / parseImportData', () => {
  test('正しいデータと履歴0件を受け付ける', () => {
    assert.deepEqual(validateData(createData()), { valid: true, errors: [] });
    assert.equal(validateData({ ...createData(), logs: [] }).valid, true);
  });

  test('AMRAP項目のnullはDeloadだけ認める', () => {
    const empty = { amrapWeight: null, amrapReps: null, estimated1RM: null };
    const validate = (week) =>
      validateData({ ...createData(), logs: [createLog({ week, ...empty })] }).valid;
    assert.equal(validate(4), true);
    assert.equal(validate(1), false);
  });

  const invalidCases = {
    'versionが違う': (d) => { d.version = 1; },
    'cycleが0': (d) => { d.cycle = 0; },
    'settingsがない': (d) => { delete d.settings; },
    '丸め単位が0': (d) => { d.settings.roundingUnit = 0; },
    'プレートに負数': (d) => { d.settings.availablePlates = [-5]; },
    'タイマー秒数が範囲外': (d) => { d.settings.restSeconds = 601; },
    'タイマー秒数がnull': (d) => { d.settings.restSeconds = null; },
    '終了音の設定が文字列': (d) => { d.settings.backgroundAlarm = 'true'; },
    '標準タイマーの設定が数値': (d) => { d.settings.useSystemTimer = 1; },
    'liftsが空': (d) => { d.lifts = {}; },
    'TMが文字列': (d) => { d.lifts.bench.tm = '80'; },
    'logsが配列でない': (d) => { d.logs = {}; },
    'logがnull': (d) => { d.logs = [null]; },
    '実在しない日付': (d) => { d.logs[0].date = '2026-02-30'; },
    'weekが範囲外': (d) => { d.logs[0].week = 5; },
    'weekが文字列': (d) => { d.logs[0].week = '1'; },
    '未知の種目': (d) => { d.logs[0].liftKey = 'curl'; },
  };

  for (const [name, corrupt] of Object.entries(invalidCases)) {
    test(`拒否する: ${name}`, () => {
      const data = createData();
      corrupt(data);
      const result = parseImportData(JSON.stringify(data));
      assert.equal(result.valid, false);
      assert.equal(result.data, null);
      assert.ok(result.errors.length > 0);
    });
  }

  test('壊れたJSONやオブジェクト以外は例外を投げずに拒否する', () => {
    for (const text of ['', '{broken', 'null', '[]', '1']) {
      assert.equal(parseImportData(text).valid, false, text);
    }
  });

  test('正しいJSONはデータを返す', () => {
    assert.deepEqual(parseImportData(JSON.stringify(createData())).data, createData());
  });
});

const createSet = (weight, reps, overrides = {}) =>
  ({ weight, reps, isWarmup: false, isAmrap: false, ...overrides });

const createWorkoutEntry = (overrides = {}) => ({
  id: 'log_20261230_0001',
  date: '2026-12-30',
  exerciseId: 'bench',
  mode: 'free',
  meta531: null,
  sets: [createSet(60, 5)],
  note: '',
  ...overrides,
});

describe('calculateDailyStats', () => {
  test('同じ日の5/3/1とフリーを合算し、日付の昇順で返す', () => {
    const logs = [
      createWorkoutEntry({ date: '2026-12-31', sets: [createSet(62.5, 3)] }),
      createWorkoutEntry({ mode: '531', sets: [createSet(70, 8)] }),
      createWorkoutEntry({ sets: [createSet(80, 1), createSet(60, 10)] }),
      createWorkoutEntry({ exerciseId: 'squat', sets: [createSet(200, 5)] }),
    ];
    assert.deepEqual(calculateDailyStats(logs, 'bench'), [
      // 推定1RMは70×8、最大挙上量は80、合計は560+80+600
      { date: '2026-12-30', max1RM: 88.7, maxWeight: 80, totalVolume: 1240 },
      { date: '2026-12-31', max1RM: 68.8, maxWeight: 62.5, totalVolume: 187.5 },
    ]);
  });

  test('アップセットと、重量・回数が0以下のセットを除く', () => {
    const sets = [
      createSet(200, 5, { isWarmup: true }),
      createSet(150, 0),
      createSet(150, -1),
      createSet(0, 10),
      // isWarmup の省略はメインセットとして扱う
      { weight: 50, reps: 2 },
    ];
    assert.deepEqual(calculateDailyStats([createWorkoutEntry({ sets })], 'bench'), [
      { date: '2026-12-30', max1RM: 53.3, maxWeight: 50, totalVolume: 100 },
    ]);
  });

  test('対象セットがない日や記録がない種目は含めない', () => {
    const logs = [
      createWorkoutEntry({ sets: [] }),
      createWorkoutEntry({ sets: [createSet(40, 5, { isWarmup: true })] }),
    ];
    assert.deepEqual(calculateDailyStats(logs, 'bench'), []);
    assert.deepEqual(calculateDailyStats([], 'bench'), []);
  });
});

describe('validateData (schemaVersion 2)', () => {
  const createUnifiedData = () => ({
    ...createData(),
    schemaVersion: 2,
    exercises: [
      { id: 'bench', name: 'ベンチプレス', bodyPart: '胸', is531Target: true },
      { id: 'custom-001', name: 'カール', bodyPart: '腕', is531Target: false, archived: true },
    ],
    workoutLogs: [
      createWorkoutEntry({ mode: '531', meta531: { cycle: 1, week: 1, tm: 80 } }),
      createWorkoutEntry({ exerciseId: 'custom-001', meta531: undefined }),
    ],
  });

  test('5/3/1とフリーの記録、アーカイブ済み種目の記録を受け付ける', () => {
    assert.deepEqual(validateData(createUnifiedData()), { valid: true, errors: [] });
  });

  const invalidCases = {
    'schemaVersionがない': (d) => { delete d.schemaVersion; },
    '未対応のschemaVersion': (d) => { d.schemaVersion = 3; },
    'exercisesがない': (d) => { delete d.exercises; },
    'workoutLogsがない': (d) => { delete d.workoutLogs; },
    '種目がnull': (d) => { d.exercises.push(null); },
    '種目IDの重複': (d) => { d.exercises.push({ ...d.exercises[0] }); },
    '未知の部位': (d) => { d.exercises[0].bodyPart = '首'; },
    '記録がnull': (d) => { d.workoutLogs.push(null); },
    '未知の種目': (d) => { d.workoutLogs[0].exerciseId = 'curl'; },
    '未知のmode': (d) => { d.workoutLogs[0].mode = '5x5'; },
    '5/3/1にmeta531がない': (d) => { d.workoutLogs[0].meta531 = null; },
    'フリーにmeta531がある': (d) => { d.workoutLogs[1].meta531 = { cycle: 1, week: 1, tm: 80 }; },
    'setsが配列でない': (d) => { d.workoutLogs[0].sets = {}; },
    'セットの重量が文字列': (d) => { d.workoutLogs[0].sets[0].weight = '60'; },
    'セットの回数が負数': (d) => { d.workoutLogs[0].sets[0].reps = -1; },
  };

  for (const [name, corrupt] of Object.entries(invalidCases)) {
    test(`拒否する: ${name}`, () => {
      const data = createUnifiedData();
      corrupt(data);
      const result = parseImportData(JSON.stringify(data));
      assert.equal(result.valid, false);
      assert.ok(result.errors.length > 0);
    });
  }
});

describe('groupExercisesByBodyPart', () => {
  test('部位の定義順にまとめ、削除済みと空の部位を除く', () => {
    const exercises = [
      { id: 'a', bodyPart: '脚' },
      { id: 'b', bodyPart: '胸' },
      { id: 'c', bodyPart: '腕', archived: true },
      { id: 'd', bodyPart: '胸', archived: false },
    ];
    assert.deepEqual(
      groupExercisesByBodyPart(exercises)
        .map((group) => [group.bodyPart, group.exercises.map(({ id }) => id)]),
      [['胸', ['b', 'd']], ['脚', ['a']]],
    );
  });
});

describe('createFreeLog', () => {
  const data = {
    exercises: [
      { id: 'bench', archived: false },
      { id: 'custom-001', archived: true },
    ],
    workoutLogs: [{ id: 'log_20261230_002' }, { id: 'log-20261230-009' }],
  };
  const set = (weight, reps, isWarmup = false) => ({ weight, reps, isWarmup });
  const input = (overrides) => ({
    date: '2026-12-30', exerciseId: 'bench', sets: [set('60', '5')], ...overrides,
  });

  test('空の行を除いて記録にする。自重の0kgも保存する', () => {
    const log = createFreeLog(data, input({
      sets: [set('40', '10', true), set('', ''), set('62.5', '5'), set('0', '12')],
      note: ' 好調 ',
    }));
    const saved = (weight, reps, isWarmup = false) => (
      { weight, reps, isWarmup, isAmrap: false }
    );
    assert.deepEqual(log, {
      id: 'log_20261230_003',
      date: '2026-12-30',
      exerciseId: 'bench',
      mode: 'free',
      meta531: null,
      sets: [saved(40, 10, true), saved(62.5, 5), saved(0, 12)],
      note: '好調',
    });
  });

  const invalidCases = {
    '日付が空': { date: '' },
    '実在しない日付': { date: '2026-02-30' },
    '未知の種目': { exerciseId: 'curl' },
    '削除済みの種目': { exerciseId: 'custom-001' },
    'セットがない': { sets: [] },
    '全行が空': { sets: [set('', '')] },
    'アップのみ': { sets: [set('40', '5', true)] },
    '重量だけ': { sets: [set('60', '')] },
    '回数だけ': { sets: [set('', '5')] },
    '回数が0': { sets: [set('60', '0')] },
    '回数が小数': { sets: [set('60', '2.5')] },
    '重量が負数': { sets: [set('-1', '5')] },
    '解釈できない入力': { sets: [set('60', '5'), set('invalid', '')] },
  };

  for (const [name, overrides] of Object.entries(invalidCases)) {
    test(`拒否する: ${name}`, () => {
      assert.throws(() => createFreeLog(data, input(overrides)), RangeError);
    });
  }
});

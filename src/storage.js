// データの保存・読込・入出力。テストでモックを差し込めるよう、Storageは引数で受け取る。

import {
  BODY_PARTS,
  DATA_VERSION,
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  calculateWorkoutSets,
  parseImportData,
  validateData,
} from './logic.js';
import { isValidTimer } from './timer.js';

export const STORAGE_KEY = 'w531_tracker_data_v2';
// 実行中のタイマーは端末の一時状態のため、バックアップ対象のデータと分ける
export const TIMER_KEY = 'w531_tracker_timer_v1';
// 破損したデータは次の保存で上書きされるため、復旧できるように退避する
export const CORRUPTED_BACKUP_KEY = `${STORAGE_KEY}_corrupted`;

const INITIAL_LIFTS = {
  bench: { name: 'ベンチプレス', tm: 90, increment: 2.5 },
  squat: { name: 'スクワット', tm: 95, increment: 5 },
  deadlift: { name: 'デッドリフト', tm: 125, increment: 5 },
  ohp: { name: 'ショルダープレス', tm: 50, increment: 2.5 },
  incline: { name: 'インクラインベンチプレス', tm: 65, increment: 2.5 },
};

const BUILTIN_BODY_PARTS = {
  bench: '胸',
  squat: '脚',
  deadlift: '背中',
  ohp: '肩',
  incline: '胸',
};

/**
 * 初回起動時のアプリデータを生成する。
 *
 * @returns {object} 呼び出しごとに独立した初期データ
 */
export function createInitialData() {
  return migrateData({
    version: DATA_VERSION,
    settings: {
      ...DEFAULT_SETTINGS,
      availablePlates: [...DEFAULT_SETTINGS.availablePlates],
    },
    cycle: 1,
    lifts: structuredClone(INITIAL_LIFTS),
    logs: [],
  });
}

// 旧形式の記録はメインセットを保存していないため、当時のTMと週から予定の重量・回数を復元する
function toWorkoutLog(log, settings) {
  const { main } = calculateWorkoutSets(log.tmAtTime, log.week, settings);
  return {
    id: log.id,
    date: log.date,
    exerciseId: log.liftKey,
    mode: '531',
    meta531: { cycle: log.cycle, week: log.week, tm: log.tmAtTime },
    sets: main.map(({ weight, reps, isAmrap }) => ({
      weight: isAmrap ? log.amrapWeight : weight,
      reps: isAmrap ? log.amrapReps : reps,
      isWarmup: false,
      isAmrap,
    })),
    note: log.memo,
  };
}

/**
 * 種目マスターと統一ログを補った新しいデータを返す。何度適用しても結果は変わらない。
 *
 * 5/3/1の記録は logs を正とし、workoutLogs の mode "531" は毎回 logs から作り直す。
 * そのため logs で追加・更新・削除した内容がそのまま反映される。mode "free" は保持する。
 *
 * @param {object} data validateData を通過したアプリデータ
 * @returns {object} schemaVersion 2 のデータ。lifts と logs は変更しない
 */
export function migrateData(data) {
  const exercises = data.exercises ?? [];
  const knownIds = new Set(exercises.map((exercise) => exercise.id));
  const missing = Object.entries({ ...INITIAL_LIFTS, ...data.lifts })
    .filter(([id]) => !knownIds.has(id))
    .map(([id, lift]) => ({
      id,
      name: lift.name,
      bodyPart: Object.hasOwn(BUILTIN_BODY_PARTS, id) ? BUILTIN_BODY_PARTS[id] : 'その他',
      is531Target: true,
    }));
  const freeLogs = (data.workoutLogs ?? []).filter((log) => log.mode === 'free');

  return {
    ...data,
    schemaVersion: SCHEMA_VERSION,
    exercises: [...exercises, ...missing],
    workoutLogs: [...data.logs.map((log) => toWorkoutLog(log, data.settings)), ...freeLogs],
  };
}

/**
 * 5/3/1の統一ログの元になった logs の記録を返す。
 * migrateData は logs を先頭に同じ順で並べるため、位置で対応づける（IDは重複し得る）。
 *
 * @param {object} data migrateData を通過したアプリデータ
 * @param {object} workoutLog data.workoutLogs に含まれる記録
 * @returns {object | undefined} フリー記録や含まれない記録の場合は undefined
 */
export function findSourceLog(data, workoutLog) {
  return data.logs[data.workoutLogs.indexOf(workoutLog)];
}

/**
 * ユーザー種目を追加した新しいデータを返す。
 *
 * @param {object} data schemaVersion 2 のアプリデータ
 * @param {{name: string, bodyPart: string}} input 種目名（前後の空白は除く）と部位
 * @returns {object} 更新後のデータ。追加した種目は exercises の末尾
 */
export function addExercise(data, { name, bodyPart }) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed === '') {
    throw new RangeError('種目名を入力してください');
  }
  if (!BODY_PARTS.includes(bodyPart)) {
    throw new RangeError(`部位が不正です: ${bodyPart}`);
  }
  // 選択欄で見分けられなくなるのを防ぐ
  if (data.exercises.some((item) => item.name === trimmed && !item.archived)) {
    throw new RangeError(`同じ名前の種目があります: ${trimmed}`);
  }

  // 種目は論理削除で残るため、最大の連番の次にすれば過去のIDと重ならない
  const numbers = data.exercises
    .map(({ id }) => Number(/^custom-(\d+)$/.exec(id)?.[1] ?? 0));
  const id = `custom-${String(Math.max(0, ...numbers) + 1).padStart(3, '0')}`;
  const exercise = { id, name: trimmed, bodyPart, is531Target: false };
  return { ...data, exercises: [...data.exercises, exercise] };
}

/**
 * ユーザー種目を論理削除した新しいデータを返す。過去の記録は残る。
 *
 * @param {object} data schemaVersion 2 のアプリデータ
 * @param {string} exerciseId 種目ID
 * @returns {object} 更新後のデータ
 */
export function archiveExercise(data, exerciseId) {
  const target = data.exercises.find((exercise) => exercise.id === exerciseId);
  if (!target) {
    throw new RangeError(`種目がありません: ${exerciseId}`);
  }
  if (target.is531Target) {
    throw new RangeError(`5/3/1の種目は削除できません: ${target.name}`);
  }
  return {
    ...data,
    exercises: data.exercises.map((exercise) =>
      (exercise === target ? { ...exercise, archived: true } : exercise)),
  };
}

/**
 * エクスポート用のJSON文字列を生成する。
 * 保存に失敗した状態でも退避できるよう、保存領域ではなく引数のデータを出力する。
 *
 * @param {object} data アプリデータ
 * @returns {{ok: boolean, errors: string[], text: string | null}} 不正な場合 text は null
 */
export function exportData(data) {
  // インポートできないバックアップが作られるのを防ぐ
  const { valid, errors } = validateData(data);
  // logs だけを更新したデータが渡されても、出力の workoutLogs とずれないようにする
  return { ok: valid, errors, text: valid ? JSON.stringify(migrateData(data), null, 2) : null };
}

// ブラウザの設定によっては、localStorageを参照するだけで例外になる
function getBrowserStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

/**
 * アプリデータの読み書きを行うオブジェクトを生成する。どの操作も例外を投げない。
 *
 * @param {Pick<Storage, 'getItem' | 'setItem'> | null} [storage] 保存先
 * @returns {{load: Function, save: Function, importData: Function,
 *   loadTimer: Function, saveTimer: Function}} 操作一式
 */
export function createStorage(storage = getBrowserStorage()) {
  const fallback = (status, errors = []) => ({ data: createInitialData(), status, errors });

  function backupCorrupted(raw) {
    try {
      storage.setItem(CORRUPTED_BACKUP_KEY, raw);
    } catch {
      // 退避できなくても、初期データで起動することを優先する
    }
  }

  /**
   * 保存データを読み込む。旧形式は変換して返し、読み込めない場合は初期データを返す。
   * どちらの場合も保存はしない。
   *
   * @returns {{data: object, status: 'ok' | 'empty' | 'corrupted' | 'unavailable',
   *   errors: string[]}} 読み込み結果
   */
  function load() {
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch {
      return fallback('unavailable', ['保存領域を読み込めません']);
    }
    if (raw === null) {
      return fallback('empty');
    }

    const { valid, errors, data } = parseImportData(raw);
    if (!valid) {
      backupCorrupted(raw);
      return fallback('corrupted', errors);
    }
    return { data: migrateData(data), status: 'ok', errors };
  }

  /**
   * 検証に通ったデータだけを、workoutLogs を logs にそろえて保存する。
   *
   * @param {object} data アプリデータ
   * @returns {{ok: boolean, errors: string[]}} 保存結果
   */
  function save(data) {
    const { valid, errors } = validateData(data);
    if (!valid) {
      return { ok: false, errors };
    }
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(migrateData(data)));
    } catch {
      return { ok: false, errors: ['保存に失敗しました（容量不足またはブラウザの制限）'] };
    }
    return { ok: true, errors: [] };
  }

  /**
   * JSON文字列を検証して保存する。失敗した場合、既存データは変更しない。
   *
   * @param {string} text JSON文字列
   * @returns {{ok: boolean, errors: string[], data: object | null}} 失敗時 data は null
   */
  function importData(text) {
    const { valid, errors, data } = parseImportData(text);
    if (!valid) {
      return { ok: false, errors, data: null };
    }
    const migrated = migrateData(data);
    const result = save(migrated);
    return { ...result, data: result.ok ? migrated : null };
  }

  /**
   * 実行中のタイマーを読み込む。
   *
   * @param {number} [now] 現在時刻（ミリ秒）
   * @returns {{endAt: number, duration: number} | null} 未保存・不正な場合は null
   */
  function loadTimer(now = Date.now()) {
    try {
      const timer = JSON.parse(storage.getItem(TIMER_KEY));
      return isValidTimer(timer, now) ? timer : null;
    } catch {
      return null;
    }
  }

  /**
   * 実行中のタイマーを保存する。
   *
   * @param {{endAt: number, duration: number} | null} timer 停止・終了時は null
   */
  function saveTimer(timer) {
    try {
      storage.setItem(TIMER_KEY, JSON.stringify(timer));
    } catch {
      // 保存できなくてもタイマーは動く。再読み込み後に復元できないだけ
    }
  }

  return { load, save, importData, loadTimer, saveTimer };
}

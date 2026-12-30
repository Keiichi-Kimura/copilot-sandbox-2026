// 5/3/1法の計算ロジック。テスト可能にするため、DOMやlocalStorageには依存させない。

import { DEFAULT_REST_SECONDS, isValidRestSeconds } from './timer.js';

export const DATA_VERSION = 2;

export const DEFAULT_SETTINGS = Object.freeze({
  barWeight: 20,
  roundingUnit: 2.5,
  availablePlates: Object.freeze([20, 15, 10, 5, 2.5, 1.25]),
  restSeconds: DEFAULT_REST_SECONDS,
  backgroundAlarm: true,
  useSystemTimer: false,
});

const toSet = ([percent, reps, isAmrap = false]) => ({ percent, reps, isAmrap });

const WARMUP_SCHEME = [[40, 5], [50, 5], [60, 3]].map(toSet);

const MAIN_SCHEMES = {
  1: [[65, 5], [75, 5], [85, 5, true]].map(toSet),
  2: [[70, 3], [80, 3], [90, 3, true]].map(toSet),
  3: [[75, 5], [85, 3], [95, 1, true]].map(toSet),
  4: [[40, 5], [50, 5], [60, 5]].map(toSet),
};

const DELOAD_WEEK = 4;

const isNonNegative = (value) => Number.isFinite(value) && value >= 0;
const isPositive = (value) => Number.isFinite(value) && value > 0;
const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;
const isNonNegativeInteger = (value) => Number.isInteger(value) && value >= 0;
const isNonEmptyString = (value) => typeof value === 'string' && value !== '';
const isPlainObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// 浮動小数点の誤差（例: 0.1 + 0.2）を表示や保存に持ち込まないための補正
const trimFloat = (value) => Number(value.toFixed(3));

function assertValid(condition, message) {
  if (!condition) {
    throw new RangeError(message);
  }
}

/**
 * 重量を丸め単位の最も近い倍数にする（中間値は切り上げ）。
 *
 * @param {number} weight 丸める前の重量(kg)
 * @param {number} [roundingUnit] 丸め単位(kg)
 * @param {number} [minWeight] 下限(kg)
 * @returns {number} 丸めた重量(kg)
 */
export function roundWeight(weight, roundingUnit = DEFAULT_SETTINGS.roundingUnit, minWeight = 0) {
  assertValid(isNonNegative(weight), `重量が不正です: ${weight}`);
  assertValid(isPositive(roundingUnit), `丸め単位が不正です: ${roundingUnit}`);
  // 本来は中間値なのに 2.4999999 となって切り捨てられるのを防ぐ
  const steps = Math.round(weight / roundingUnit + 1e-9);
  return Math.max(trimFloat(steps * roundingUnit), minWeight);
}

/**
 * 指定した週のウォームアップとメインセットを算出する。重量の下限はバー重量。
 *
 * @param {number} tm Training Max(kg)
 * @param {number} week 週(1〜4)
 * @param {{barWeight: number, roundingUnit: number}} [settings] 設定
 * @returns {{warmup: object[], main: object[]}} 各セットの percent, reps, isAmrap, weight
 */
export function calculateWorkoutSets(tm, week, settings = DEFAULT_SETTINGS) {
  assertValid(isNonNegative(tm), `TMが不正です: ${tm}`);
  assertValid(Object.hasOwn(MAIN_SCHEMES, week), `週は1〜4で指定してください: ${week}`);

  const withWeight = (set) => ({
    ...set,
    weight: roundWeight((tm * set.percent) / 100, settings.roundingUnit, settings.barWeight),
  });
  return {
    warmup: WARMUP_SCHEME.map(withWeight),
    main: MAIN_SCHEMES[week].map(withWeight),
  };
}

/**
 * 片側につけるプレート構成を大きい順の貪欲法で算出する。
 * プレートで表現しきれない端数は切り捨てる。
 *
 * @param {number} totalWeight バーを含む総重量(kg)
 * @param {number} [barWeight] バー重量(kg)
 * @param {readonly number[]} [availablePlates] 使用可能なプレート(kg)
 * @returns {{weight: number, count: number}[]} 片側の構成。バー重量以下なら空配列
 */
export function calculatePlates(
  totalWeight,
  barWeight = DEFAULT_SETTINGS.barWeight,
  availablePlates = DEFAULT_SETTINGS.availablePlates,
) {
  assertValid(isNonNegative(totalWeight), `重量が不正です: ${totalWeight}`);
  assertValid(isNonNegative(barWeight), `バー重量が不正です: ${barWeight}`);
  assertValid(availablePlates.every(isPositive), 'プレート重量が不正です');

  // 浮動小数点誤差を避けるためグラム単位の整数で計算する
  let remaining = Math.max(Math.round(((totalWeight - barWeight) / 2) * 1000), 0);
  const result = [];
  for (const weight of [...availablePlates].sort((a, b) => b - a)) {
    const grams = Math.round(weight * 1000);
    const count = Math.floor(remaining / grams);
    if (count > 0) {
      result.push({ weight, count });
      remaining -= count * grams;
    }
  }
  return result;
}

/**
 * Epley式で推定1RMを算出する（小数第1位まで）。
 *
 * @param {number} weight 挙上重量(kg)
 * @param {number} reps 実績レップ数
 * @returns {number} 推定1RM(kg)。0回と1回は挙上重量
 */
export function estimate1RM(weight, reps) {
  assertValid(isNonNegative(weight), `重量が不正です: ${weight}`);
  assertValid(isNonNegativeInteger(reps), `レップ数が不正です: ${reps}`);
  const estimated = reps === 1 ? weight : weight * (1 + reps / 30);
  return Math.round(estimated * 10 + 1e-9) / 10;
}

/**
 * 1種目のTMを個別に更新した新しいデータを返す。
 *
 * @param {object} data アプリデータ
 * @param {string} liftKey 種目キー
 * @param {number} tm 新しいTM(kg)
 * @returns {object} 更新後のデータ
 */
export function updateTrainingMax(data, liftKey, tm) {
  assertValid(Object.hasOwn(data.lifts, liftKey), `種目がありません: ${liftKey}`);
  assertValid(isNonNegative(tm), `TMが不正です: ${tm}`);
  return {
    ...data,
    lifts: { ...data.lifts, [liftKey]: { ...data.lifts[liftKey], tm } },
  };
}

/**
 * 全種目のTMに増分を加算し、サイクル番号を進めた新しいデータを返す。
 *
 * @param {object} data アプリデータ
 * @returns {object} 更新後のデータ
 */
export function advanceCycle(data) {
  const lifts = Object.fromEntries(
    Object.entries(data.lifts).map(([key, lift]) => [
      key,
      { ...lift, tm: trimFloat(lift.tm + lift.increment) },
    ]),
  );
  return { ...data, cycle: data.cycle + 1, lifts };
}

/**
 * 入力欄の文字列を0以上の数値にする。
 *
 * @param {string} text 入力値
 * @returns {number | null} 数値。空欄や不正な値は null
 */
export function parseNonNegativeNumber(text) {
  // Number('') は 0 になるため、空欄を先に除く
  if (typeof text !== 'string' || text.trim() === '') {
    return null;
  }
  const value = Number(text);
  return isNonNegative(value) ? value : null;
}

/**
 * 端末のタイムゾーンで日付を YYYY-MM-DD にする（toISOStringはUTCになり日付がずれる）。
 *
 * @param {Date} [date] 対象日時
 * @returns {string} 日付文字列
 */
export function formatLocalDate(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * 日付ごとの連番を持つ記録IDを生成する。
 *
 * @param {{id: string}[]} logs 既存の記録
 * @param {string} date YYYY-MM-DD
 * @returns {string} 例: log-20261229-001
 */
export function createLogId(logs, date) {
  const prefix = `log-${date.replaceAll('-', '')}-`;
  const numbers = logs
    .filter((log) => log.id.startsWith(prefix))
    .map((log) => Number(log.id.slice(prefix.length)))
    .filter(Number.isInteger);
  return `${prefix}${String(Math.max(0, ...numbers) + 1).padStart(3, '0')}`;
}

/**
 * 現在のTMとサイクルからワークアウト記録を組み立てる。
 *
 * @param {object} data アプリデータ
 * @param {{id: string, date: string, liftKey: string, week: number,
 *   amrapReps?: number | null, memo?: string}} input 入力内容
 * @returns {object} 記録。AMRAPがない週や未入力の場合、推定1RMは null
 */
export function createWorkoutLog(data, input) {
  const { id, date, liftKey, week, amrapReps = null, memo = '' } = input;
  assertValid(Object.hasOwn(data.lifts, liftKey), `種目がありません: ${liftKey}`);

  const { tm } = data.lifts[liftKey];
  const amrapSet = calculateWorkoutSets(tm, week, data.settings).main.find((set) => set.isAmrap);
  const reps = amrapSet ? amrapReps : null;
  return {
    id,
    date,
    cycle: data.cycle,
    week,
    liftKey,
    tmAtTime: tm,
    amrapWeight: amrapSet?.weight ?? null,
    amrapReps: reps,
    estimated1RM: reps === null ? null : estimate1RM(amrapSet.weight, reps),
    memo,
  };
}

/**
 * 同じIDの記録は置き換え、なければ末尾に追加した新しいデータを返す。
 *
 * @param {object} data アプリデータ
 * @param {object} log ワークアウト記録
 * @returns {object} 更新後のデータ
 */
export function upsertLog(data, log) {
  const exists = data.logs.some((item) => item.id === log.id);
  const logs = exists
    ? data.logs.map((item) => (item.id === log.id ? log : item))
    : [...data.logs, log];
  return { ...data, logs };
}

/**
 * 指定した記録を除いた新しいデータを返す。
 * インポートしたデータはIDが重複し得るため、IDではなく記録そのもので特定する。
 *
 * @param {object} data アプリデータ
 * @param {object} log data.logs に含まれる記録
 * @returns {object} 更新後のデータ
 */
export function removeLog(data, log) {
  return { ...data, logs: data.logs.filter((item) => item !== log) };
}

/**
 * SNS投稿用のサマリーテキストを生成する。
 *
 * @param {object} log ワークアウト記録
 * @param {string} liftName 種目名
 * @param {{barWeight: number, roundingUnit: number}} [settings] 設定
 * @returns {string} 改行区切りのテキスト
 */
export function generateSummary(log, liftName, settings = DEFAULT_SETTINGS) {
  const { main } = calculateWorkoutSets(log.tmAtTime, log.week, settings);
  const setLines = main.map((set) => {
    // AMRAPは当日の実績を載せる。未入力なら予定値を示す
    if (set.isAmrap && log.amrapReps != null) {
      return `・${log.amrapWeight ?? set.weight}kg × ${log.amrapReps} (AMRAP)`;
    }
    return `・${set.weight}kg × ${set.reps}${set.isAmrap ? '+' : ''}`;
  });

  const deloadLabel = log.week === DELOAD_WEEK ? ' (Deload)' : '';
  const lines = [
    `📅 ${log.date}`,
    `サイクル${log.cycle} / Week ${log.week}${deloadLabel}`,
    liftName,
    ...setLines,
  ];
  if (log.estimated1RM != null) {
    lines.push(`推定1RM: ${log.estimated1RM.toFixed(1)}kg`);
  }
  return lines.join('\n');
}

function isDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  // 2026-02-30 のような実在しない日付は、変換すると別の日付になる
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

const SETTINGS_RULES = {
  barWeight: isPositive,
  roundingUnit: isPositive,
  availablePlates: (value) => Array.isArray(value) && value.every(isPositive),
  // タイマー追加前のデータやバックアップには項目がないため、省略を認める
  restSeconds: (value) => value === undefined || isValidRestSeconds(value),
  backgroundAlarm: (value) => value === undefined || typeof value === 'boolean',
  useSystemTimer: (value) => value === undefined || typeof value === 'boolean',
};

const LIFT_RULES = {
  name: isNonEmptyString,
  tm: isNonNegative,
  increment: isNonNegative,
};

const LOG_RULES = {
  id: isNonEmptyString,
  date: isDateString,
  cycle: isPositiveInteger,
  // hasOwnは文字列に変換できないオブジェクトで例外になるため、先に型を確認する
  week: (value) => Number.isInteger(value) && Object.hasOwn(MAIN_SCHEMES, value),
  liftKey: isNonEmptyString,
  tmAtTime: isNonNegative,
  amrapWeight: isNonNegative,
  amrapReps: isNonNegativeInteger,
  estimated1RM: isNonNegative,
  memo: (value) => typeof value === 'string',
};

// DeloadにはAMRAPがないため、記録なし(null)を認める
const DELOAD_NULLABLE_KEYS = new Set(['amrapWeight', 'amrapReps', 'estimated1RM']);

function checkFields(target, rules, path, errors, isNullable = () => false) {
  if (!isPlainObject(target)) {
    errors.push(`${path} がオブジェクトではありません`);
    return;
  }
  for (const [key, isValid] of Object.entries(rules)) {
    const value = target[key];
    if (value === null && isNullable(key)) {
      continue;
    }
    if (!isValid(value)) {
      errors.push(`${path}.${key} が不正です`);
    }
  }
}

/**
 * アプリデータがスキーマに沿っているか検証する。
 *
 * @param {unknown} data 検証対象
 * @returns {{valid: boolean, errors: string[]}} 検証結果
 */
export function validateData(data) {
  if (!isPlainObject(data)) {
    return { valid: false, errors: ['データがオブジェクトではありません'] };
  }

  const errors = [];
  if (data.version !== DATA_VERSION) {
    errors.push(`version は ${DATA_VERSION} である必要があります`);
  }
  if (!isPositiveInteger(data.cycle)) {
    errors.push('cycle が不正です');
  }
  checkFields(data.settings, SETTINGS_RULES, 'settings', errors);

  const hasLifts = isPlainObject(data.lifts) && Object.keys(data.lifts).length > 0;
  if (hasLifts) {
    for (const [key, lift] of Object.entries(data.lifts)) {
      checkFields(lift, LIFT_RULES, `lifts.${key}`, errors);
    }
  } else {
    errors.push('lifts が不正です');
  }

  if (Array.isArray(data.logs)) {
    data.logs.forEach((log, index) => {
      const path = `logs[${index}]`;
      checkFields(log, LOG_RULES, path, errors,
        (key) => log.week === DELOAD_WEEK && DELOAD_NULLABLE_KEYS.has(key));
      if (hasLifts && isNonEmptyString(log?.liftKey) && !Object.hasOwn(data.lifts, log.liftKey)) {
        errors.push(`${path}.liftKey に対応する種目がありません`);
      }
    });
  } else {
    errors.push('logs が配列ではありません');
  }

  return { valid: errors.length === 0, errors };
}

/**
 * インポートするJSON文字列を解析して検証する。例外は投げない。
 *
 * @param {string} text JSON文字列
 * @returns {{valid: boolean, errors: string[], data: object | null}} 不正な場合 data は null
 */
export function parseImportData(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { valid: false, errors: ['JSONの形式が不正です'], data: null };
  }
  const { valid, errors } = validateData(data);
  return { valid, errors, data: valid ? data : null };
}

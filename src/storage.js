// データの保存・読込・入出力。テストでモックを差し込めるよう、Storageは引数で受け取る。

import { DATA_VERSION, DEFAULT_SETTINGS, parseImportData, validateData } from './logic.js';

export const STORAGE_KEY = 'w531_tracker_data_v2';
// 破損したデータは次の保存で上書きされるため、復旧できるように退避する
export const CORRUPTED_BACKUP_KEY = `${STORAGE_KEY}_corrupted`;

const INITIAL_LIFTS = {
  bench: { name: 'ベンチプレス', tm: 81.5, increment: 2.5 },
  squat: { name: 'スクワット', tm: 91, increment: 5 },
  deadlift: { name: 'デッドリフト', tm: 121.5, increment: 5 },
  ohp: { name: 'ショルダープレス', tm: 50, increment: 2.5 },
  incline: { name: 'インクラインベンチプレス', tm: 65, increment: 2.5 },
};

/**
 * 初回起動時のアプリデータを生成する。
 *
 * @returns {object} 呼び出しごとに独立した初期データ
 */
export function createInitialData() {
  return {
    version: DATA_VERSION,
    settings: {
      ...DEFAULT_SETTINGS,
      availablePlates: [...DEFAULT_SETTINGS.availablePlates],
    },
    cycle: 1,
    lifts: structuredClone(INITIAL_LIFTS),
    logs: [],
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
  return { ok: valid, errors, text: valid ? JSON.stringify(data, null, 2) : null };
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
 * @returns {{load: Function, save: Function, importData: Function}} 操作一式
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
   * 保存データを読み込む。読み込めない場合は初期データを返す（保存はしない）。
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
    return { data, status: 'ok', errors };
  }

  /**
   * 検証に通ったデータだけを保存する。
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
      storage.setItem(STORAGE_KEY, JSON.stringify(data));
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
    const result = save(data);
    return { ...result, data: result.ok ? data : null };
  }

  return { load, save, importData };
}

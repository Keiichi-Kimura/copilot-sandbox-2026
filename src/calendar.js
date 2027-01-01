// カレンダーの日付計算と記録の集計。DOMには依存させない。
// new Date("YYYY-MM-DD") はUTCと解釈され日付がずれ得るため、年・月・日の整数で扱う。

/**
 * 年・月・日を YYYY-MM-DD にする。
 *
 * @param {number} year 年
 * @param {number} month 月(1〜12)
 * @param {number} day 日
 * @returns {string} 日付文字列
 */
export function formatDateKey(year, month, day) {
  const pad = (value, length) => String(value).padStart(length, '0');
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/**
 * YYYY-MM-DD を年・月・日の整数にする。
 *
 * @param {string} dateKey 実在する日付の文字列
 * @returns {{year: number, month: number, day: number}} 月は1〜12
 */
export function parseDateKey(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return { year, month, day };
}

// 作るのも読むのもUTCにそろえ、端末のタイムゾーンの影響を受けないようにする。
// 範囲外の日や月は前後の月・年に繰り上がる
function toUtcDate(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day));
}

function fromUtcDate(date) {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/**
 * 曜日を返す。
 *
 * @param {number} year 年
 * @param {number} month 月(1〜12)
 * @param {number} day 日
 * @returns {number} 0(日)〜6(土)
 */
export function getWeekday(year, month, day) {
  return toUtcDate(year, month, day).getUTCDay();
}

/**
 * 指定した月数だけ前後の年月を返す。
 *
 * @param {number} year 年
 * @param {number} month 月(1〜12)
 * @param {number} delta 加える月数（負は過去）
 * @returns {{year: number, month: number}} 移動後の年月
 */
export function shiftMonth(year, month, delta) {
  const shifted = fromUtcDate(toUtcDate(year, month + delta, 1));
  return { year: shifted.year, month: shifted.month };
}

/**
 * 日曜始まりの月間カレンダーを生成する。月の前後は隣の月の日付で埋める。
 *
 * @param {number} year 年
 * @param {number} month 月(1〜12)
 * @returns {{date: string, day: number, inMonth: boolean}[][]} 週ごとの7日分（4〜6週）
 * @throws {RangeError} 月が1〜12でない場合
 */
export function createMonthGrid(year, month) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`年月が不正です: ${year}-${month}`);
  }
  const leading = getWeekday(year, month, 1);
  // 翌月の0日は当月の末日になる
  const daysInMonth = toUtcDate(year, month + 1, 0).getUTCDate();

  return Array.from({ length: Math.ceil((leading + daysInMonth) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const cell = fromUtcDate(toUtcDate(year, month, week * 7 + weekday - leading + 1));
      return {
        date: formatDateKey(cell.year, cell.month, cell.day),
        day: cell.day,
        inMonth: cell.month === month,
      };
    }));
}

/**
 * 記録を日付ごとに集計する。
 *
 * @param {{date: string, mode: '531' | 'free'}[]} workoutLogs 統一ログ
 * @returns {Map<string, {count: number, has531: boolean, hasFree: boolean}>}
 *   記録がある日付だけを含む
 */
export function summarizeLogsByDate(workoutLogs) {
  const days = new Map();
  for (const { date, mode } of workoutLogs) {
    const day = days.get(date) ?? { count: 0, has531: false, hasFree: false };
    day.count += 1;
    day.has531 ||= mode === '531';
    day.hasFree ||= mode === 'free';
    days.set(date, day);
  }
  return days;
}

/**
 * 指定日の記録を抽出する。
 *
 * @param {{date: string}[]} workoutLogs 統一ログ
 * @param {string} date YYYY-MM-DD
 * @returns {object[]} 元の並び順の記録
 */
export function getLogsByDate(workoutLogs, date) {
  return workoutLogs.filter((log) => log.date === date);
}

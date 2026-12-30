// インターバルタイマーの純粋ロジック。テスト可能にするため、DOMやブラウザAPIには依存させない。

export const DEFAULT_REST_SECONDS = 120;
export const MIN_REST_SECONDS = 10;
export const MAX_REST_SECONDS = 600;
// 利用者がiPhoneの「ショートカット」アプリに作る名前と一致させる
export const SHORTCUT_NAME = 'インターバルタイマー';

const SAMPLE_RATE = 8000;
const WAV_HEADER_BYTES = 44;
// 8bit PCMは符号なしのため、無音は中央値になる
const SILENCE = 128;
const BEEP_HZ = 880;
const BEEP_AMPLITUDE = 110;
const BEEP_COUNT = 3;
const BEEP_SECONDS = 0.3;
const BEEP_INTERVAL_SECONDS = 0.5;

/**
 * @param {unknown} value 秒数
 * @returns {boolean} タイマーに設定できる秒数の場合 true
 */
export function isValidRestSeconds(value) {
  return Number.isInteger(value) && value >= MIN_REST_SECONDS && value <= MAX_REST_SECONDS;
}

/**
 * @param {string} text 入力文字列
 * @returns {number | null} 秒数。空欄や範囲外の場合は null
 */
export function parseRestSeconds(text) {
  const seconds = /^\d+$/.test(text.trim()) ? Number(text) : null;
  return isValidRestSeconds(seconds) ? seconds : null;
}

/**
 * 残り秒数を終了予定時刻から求める。バックグラウンドで更新が止まってもずれない。
 *
 * @param {number} endAt 終了予定時刻（ミリ秒）
 * @param {number} now 現在時刻（ミリ秒）
 * @returns {number} 切り上げた残り秒数。終了後は0
 */
export function getRemainingSeconds(endAt, now) {
  return Math.max(0, Math.ceil((endAt - now) / 1000));
}

/**
 * @param {number} seconds 0以上の整数秒
 * @returns {string} `m:ss` 形式
 */
export function formatDuration(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * 保存されていた実行中タイマーを復元してよいか判定する。
 *
 * @param {unknown} timer 保存されていた値
 * @param {number} now 現在時刻（ミリ秒）
 * @returns {boolean} 復元できる場合 true
 */
export function isValidTimer(timer, now) {
  return isValidRestSeconds(timer?.duration)
    && Number.isFinite(timer.endAt)
    // 端末の時計が戻された場合に、設定より長く待たせない
    && timer.endAt <= now + timer.duration * 1000;
}

/**
 * iPhoneの標準タイマーを開始するショートカットの呼び出し先を生成する。
 *
 * @param {number} seconds ショートカットへ渡す秒数
 * @returns {string} ショートカットAppのURL
 */
export function createShortcutUrl(seconds) {
  // URLSearchParamsは空白を + にするため、encodeURIComponent を使う
  return `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}&input=text&text=${seconds}`;
}

/**
 * 指定秒数の無音の後にビープ音が鳴るWAVを生成する。
 * バックグラウンドではJavaScriptが止まるため、終了音は開始時に音声として予約する。
 *
 * @param {number} delaySeconds ビープ音までの秒数
 * @returns {Uint8Array} 8kHz・8bit・モノラルのWAVデータ
 */
export function createAlarmWav(delaySeconds) {
  const delaySamples = Math.round(delaySeconds * SAMPLE_RATE);
  const beepSamples = Math.round(BEEP_SECONDS * SAMPLE_RATE);
  const intervalSamples = Math.round(BEEP_INTERVAL_SECONDS * SAMPLE_RATE);
  const dataLength = delaySamples + BEEP_COUNT * intervalSamples;

  const bytes = new Uint8Array(WAV_HEADER_BYTES + dataLength).fill(SILENCE);
  const view = new DataView(bytes.buffer);
  const writeText = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };

  writeText(0, 'RIFF');
  view.setUint32(4, WAV_HEADER_BYTES - 8 + dataLength, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true); // fmtチャンクのサイズ
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // モノラル
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE, true); // 1秒あたりのバイト数
  view.setUint16(32, 1, true); // 1サンプルのバイト数
  view.setUint16(34, 8, true); // ビット深度
  writeText(36, 'data');
  view.setUint32(40, dataLength, true);

  for (let beep = 0; beep < BEEP_COUNT; beep += 1) {
    const start = WAV_HEADER_BYTES + delaySamples + beep * intervalSamples;
    for (let i = 0; i < beepSamples; i += 1) {
      const wave = Math.sin((2 * Math.PI * BEEP_HZ * i) / SAMPLE_RATE);
      bytes[start + i] = SILENCE + Math.round(BEEP_AMPLITUDE * wave);
    }
  }
  return bytes;
}

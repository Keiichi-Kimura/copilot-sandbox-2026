// インターバルタイマーの画面操作と、通知・音声・Wake Lockなどのブラウザ機能。計算は timer.js に任せる。

import { DEFAULT_SETTINGS } from './logic.js';
import {
  MAX_REST_SECONDS,
  MIN_REST_SECONDS,
  createAlarmWav,
  createShortcutUrl,
  formatDuration,
  getRemainingSeconds,
  parseRestSeconds,
} from './timer.js';

const TICK_MS = 250;
// これ以上遅れて終了を処理した場合は、画面を離れていたとみなす
const LATE_SECONDS = 2;

const $ = (id) => document.getElementById(id);

// navigator.standalone はiOSにだけ存在する
const isIos = () => 'standalone' in navigator;

// iOSは通知の許可を得られても new Notification() が使えないため、許可を求めない
const canNotify = () => 'Notification' in globalThis && !isIos();

function setAudioSessionType(type) {
  if (navigator.audioSession) navigator.audioSession.type = type;
}

function openShortcut(seconds) {
  const link = document.createElement('a');
  link.href = createShortcutUrl(seconds);
  link.click();
}

/**
 * インターバルタイマーの画面を初期化する。保存された実行中タイマーがあれば再開する。
 *
 * @param {object} options 依存する処理
 * @param {{loadTimer: Function, saveTimer: Function}} options.store タイマーの保存先
 * @param {() => object} options.getSettings 現在の設定を返す
 * @param {(patch: object) => void} options.saveSettings 設定の変更を保存する
 * @param {(message: string, isError?: boolean) => void} options.showToast 通知の表示
 * @returns {{renderSettings: () => void}} 設定が変わったときの再描画
 */
export function initRestTimer({ store, getSettings, saveSettings, showToast }) {
  let timer = store.loadTimer();
  let alarm = null;
  let wakeLock = null;
  let tickId;
  let finishId;

  const restSeconds = () => getSettings().restSeconds ?? DEFAULT_SETTINGS.restSeconds;
  const backgroundAlarm = () => getSettings().backgroundAlarm ?? DEFAULT_SETTINGS.backgroundAlarm;
  // インポートで設定が入っても、ショートカットのない環境では使わない
  const usesSystemTimer = () =>
    isIos() && (getSettings().useSystemTimer ?? DEFAULT_SETTINGS.useSystemTimer);

  function render() {
    const isRunning = timer !== null;
    const seconds = isRunning ? getRemainingSeconds(timer.endAt, Date.now()) : restSeconds();
    $('timer-remaining').textContent = formatDuration(seconds);
    $('timer-toggle').textContent = isRunning ? '停止' : '開始';
    $('timer-seconds').disabled = isRunning;
    $('timer-method').disabled = isRunning;
    $('timer-alarm').disabled = isRunning;
  }

  function renderSettings() {
    const isSystem = usesSystemTimer();
    $('timer-seconds').value = restSeconds();
    $('timer-method-field').hidden = !isIos();
    $('timer-method').value = isSystem ? 'system' : 'app';
    $('timer-alarm-option').hidden = isSystem;
    $('timer-shortcut-help').hidden = !isSystem;
    $('timer-alarm').checked = backgroundAlarm();
    render();
  }

  function stopAlarm() {
    if (!alarm) return;
    alarm.pause();
    URL.revokeObjectURL(alarm.src);
    alarm = null;
    setAudioSessionType('auto');
  }

  // ユーザー操作の中で呼ぶ必要がある（自動再生の制限）
  function reserveAlarm(seconds) {
    stopAlarm();
    // ambient は他アプリの音楽と共存できる代わりに、ロック中は鳴らない
    setAudioSessionType(backgroundAlarm() ? 'playback' : 'ambient');
    const wav = new Blob([createAlarmWav(seconds)], { type: 'audio/wav' });
    const audio = new Audio(URL.createObjectURL(wav));
    alarm = audio;
    audio.addEventListener('ended', stopAlarm);
    audio.play().catch(() => {
      // 再生前に停止した場合の失敗は、利用者に知らせない
      if (alarm === audio) showToast('終了音を予約できませんでした', true);
    });
  }

  // 着信などで音声が中断すると鳴る時刻がずれるため、再生位置を合わせ直す
  function syncAlarm() {
    if (!alarm) return;
    const position = timer.duration - (timer.endAt - Date.now()) / 1000;
    if (!alarm.paused && Math.abs(alarm.currentTime - position) < 1) return;
    alarm.currentTime = Math.max(0, position);
    alarm.play().catch(() => {});
  }

  async function acquireWakeLock() {
    if (!navigator.wakeLock || wakeLock) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      // 取得を待つ間に停止した場合などは、すぐに手放す
      if (!timer || wakeLock) {
        await sentinel.release();
        return;
      }
      wakeLock = sentinel;
      sentinel.addEventListener('release', () => {
        if (wakeLock === sentinel) wakeLock = null;
      });
    } catch {
      // 省電力モードなどで取得できなくても、タイマーは動く
    }
  }

  function clearRun() {
    clearInterval(tickId);
    clearTimeout(finishId);
    timer = null;
    store.saveTimer(null);
    wakeLock?.release().catch(() => {});
    wakeLock = null;
    render();
  }

  function notify() {
    if (!canNotify() || Notification.permission !== 'granted') return;
    if (!document.hidden && document.hasFocus()) return;
    try {
      new Notification('インターバル終了', { body: '次のセットを始めましょう', tag: 'rest-timer' });
    } catch {
      // Androidなど、コンストラクタを使えない環境ではポップアップと音だけにする
    }
  }

  function finish() {
    if (!timer) return;
    const lateSeconds = Math.floor((Date.now() - timer.endAt) / 1000);
    clearRun();
    // 中断していた音声が後から鳴らないようにする
    if (lateSeconds >= LATE_SECONDS) stopAlarm();
    notify();
    $('timer-dialog-message').textContent = lateSeconds >= LATE_SECONDS
      ? `終了から${formatDuration(lateSeconds)}経過しています。`
      : '次のセットを始めましょう。';
    if (!$('timer-dialog').open) $('timer-dialog').showModal();
  }

  function run() {
    tickId = setInterval(render, TICK_MS);
    // 隠れたタブでは繰り返しのタイマーが最大1分間隔に間引かれるため、終了は単発で予約する
    finishId = setTimeout(finish, timer.endAt - Date.now());
    acquireWakeLock();
    render();
  }

  // 不正な入力は元の値に戻して null を返す
  function applySeconds() {
    const seconds = parseRestSeconds($('timer-seconds').value);
    if (seconds === null) {
      $('timer-seconds').value = restSeconds();
      showToast(`秒数は${MIN_REST_SECONDS}〜${MAX_REST_SECONDS}の整数で入力してください`, true);
    } else if (seconds !== restSeconds()) {
      saveSettings({ restSeconds: seconds });
    }
    render();
    return seconds;
  }

  function start() {
    // iOSはボタンを押しても入力欄の change が起きない場合があるため、ここでも反映する
    const seconds = applySeconds();
    if (seconds === null) return;
    timer = { endAt: Date.now() + seconds * 1000, duration: seconds };
    const isSystem = usesSystemTimer();
    // 標準タイマーでは、他アプリの音楽を止めないように音を予約しない
    if (isSystem) stopAlarm();
    else reserveAlarm(seconds);
    if (canNotify() && Notification.permission === 'default') {
      Notification.requestPermission();
    }
    store.saveTimer(timer);
    run();
    // アプリが切り替わるため、状態を保存した後に呼ぶ
    if (isSystem) openShortcut(seconds);
  }

  $('timer-toggle').addEventListener('click', () => {
    if (timer) {
      stopAlarm();
      clearRun();
      if (usesSystemTimer()) showToast('iPhoneのタイマーは時計アプリで停止してください');
    } else {
      start();
    }
  });
  $('timer-seconds').addEventListener('change', applySeconds);
  $('timer-method').addEventListener('change', (event) => {
    saveSettings({ useSystemTimer: event.target.value === 'system' });
    renderSettings();
  });
  $('timer-alarm').addEventListener('change', (event) => {
    saveSettings({ backgroundAlarm: event.target.checked });
  });
  $('timer-dialog').addEventListener('close', stopAlarm);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !timer) return;
    if (getRemainingSeconds(timer.endAt, Date.now()) === 0) {
      finish();
      return;
    }
    syncAlarm();
    // Wake Lockは画面が隠れると自動で解除される
    acquireWakeLock();
  });

  renderSettings();
  if (timer) run();

  return { renderSettings };
}

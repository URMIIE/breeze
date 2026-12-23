// 자리 안 적음: emit, dispatchEvent, play(겹침을 알아채려고 거는 감시라 실리태번 동작을 바꾸지 않음)
// 자리 안 적음: fetch(여러 확장이 늘 감싸는 공용 길이라 겹쳐도 같은 일이 아님. 이 기능이 맡는 것은 주소 몇 개)
import { gate } from '../translator/gates.js';
import { fromStack, fromStarter, isThirdParty, extensionName as manifestName } from '../lib/who.js';
import { wrapMethod } from '../lib/wrap.js';
import { esc, urlPath } from '../lib/util.js';
// 답 · 번역이 끝나면 소리로 알리기.
// 답 생성이 끝났을 때, 그리고 ‘답 말고도 알릴 때’에 등록해 둔 다른 확장의 끝남 이벤트(번역 완료 등)가 왔을 때 짧은 소리를 낸다.
// 이벤트마다 알아볼 이름을 붙여 체크칸으로 켜고 끈다(옵션 signals = [{ name, event, on }]).
// 기본 소리는 브라우저가 직접 만드는 음이라 따로 받을 파일이 없고, 내 소리 파일을 고르면 그 파일을 쓴다(user/files 에 저장).
// 오류 알림음: 답 요청이 실패하거나(429 · 500 같은 오류 응답, 연결 끊김) 빨간 오류 알림이 뜨면 따로 고른 소리(기본은 낮게 두 번).
// 실리태번 메시지 소리는 오류엔 안 울려서 그게 켜져 있어도 울림. 요청 실패와 그 오류 알림이 같이 와도 한 번만(잠깐 사이 겹친 소리는 건너뜀).
// 왜 울렸는지 · 안 울렸는지는 콘솔 디버그에 ‘[Breeze] 완료 소리: …’로 남긴다.
import { saveUserFile, removeUserFile, pickFiles, extOf } from '../lib/files.js';
import { OWN_FOLDER, deepStack } from '../lib/core_caller.js';
import { TONES, isPhone, playFile, playNotes } from './done_sound/synth.js';
import { tonePicker } from './done_sound/tone-picker.js';
import { scanSignals as scanExtensionSignals, isDoneName } from './done_sound/signal-scan.js';

// 이 확장의 폴더 이름(설치한 주소에 따라 달라짐)
const OWN = OWN_FOLDER || 'breeze';
let lastOtherStack = '', lastOther = null;
// live = 기능이 켜져 있는지. 끌 때 되돌리지 못하는 것(우리 뒤에 다른 코드가 또 감싼 요청 함수, 이미 기다리던 일)이 꺼진 뒤에 소리를 내지 않게 본다
let live = false;
let api = null, listeners = [], docListeners = [], lastOtherPlay = 0, playHook = null, ours = false, ctxAudio = null, unwatchSignals = null, redrawSeen = null;
const seen = new Map();   // 이벤트 이름 → { count, from }

// 소리 값: 기본 소리 이름(TONES) 또는 'file:주소'(내 소리). 알림마다 고른 소리는 toneFor[알림 키], 없으면 기본 소리(o.tone)
// 예전 형식(‘내 소리 파일’ 하나 = tone 'file' + url)은 내 소리 목록으로 한 번 옮김
// 지울 때: 옛 형식(tone 'file' + url, 아래 signals() 의 extraEvents)을 가진 설정이 더는 없다고 볼 만큼 버전이 지난 뒤, 두 옮기기를 같이 지움
function mySounds() {
    const o = api.options();
    o.sounds ??= [];
    if (o.tone === 'file') { if (o.url?.trim() && !o.sounds.some(x => x.url === o.url)) o.sounds.push({ name: o.url.split('/').pop(), url: o.url }); o.tone = o.url?.trim() ? `file:${o.url}` : 'chime'; delete o.url; }
    return o.sounds;
}
const toneOf = (key) => (key && api.options().toneFor?.[key]) || (key === 'error' ? 'low2' : api.options().tone);
// 실제 크기 = 전체 크기(volume) × 그 알림의 크기(volumeFor[알림 키], 0~1, 없으면 1)
const unit = (v, base) => { const n = Number(v ?? base); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : base; };
const volumeOf = (key) => unit(api.options().volume, 0.5) * unit(key ? api.options().volumeFor?.[key] : 1, 1);
function beep(tone, key = '') {
    const o = api.options();
    mySounds();
    tone ??= o.tone;
    const volume = volumeOf(key);
    ours = true;
    try {
        const file = String(tone || '').startsWith('file:') ? tone.slice(5) : '';
        // 누른 순간(▶ · 고르기)이면 멈춘 오디오 컨텍스트를 새로 열 수 있음
        const gesture = !!navigator.userActivation?.isActive;
        // 아이폰 기본 모드: 오디오 컨텍스트가 멈춰 있을 때(다른 탭에 있었거나 노래에 밀림) 누르지 않은 채 깨우면, 사파리가 그 깨우기를 미뤄 뒀다가
        // 다음에 화면을 누르는 순간 실행해서 그때 듣던 노래가 끊겼음 → 이럴 땐 이번 알림음은 건너뜀
        if (quietIOS() && !gesture && ctxAudio?.state !== 'running') { log('아이폰: 소리 길이 멈춰 있어 이번 알림음은 건너뜀'); return; }
        const ctx = liveCtx(gesture);
        if (file.trim()) { playFile(ctx, file.trim(), volume, playSilently); return; }
        if (ctx.state !== 'running') { ctx.resume?.().then(() => playNotes(ctx, tone, o, volume)).catch(() => { /* 브라우저가 소리를 아직 막음: 이번 소리는 건너뜀 */ }); return; }
        playNotes(ctx, tone, o, volume);
    } finally { ours = false; }
}

// 같은 일을 두 이벤트가 알릴 때(답이 그려짐 + 다른 확장의 ‘답 붙음’) 한 번만
const COOLDOWN = 1500;
const SOUND_CORE = { saw: "실리태번 설정의 '메시지 소리'가 켜져 있어요.", who: { kind: 'core' }, back: '실리태번 설정에서 \'메시지 소리\'를 끄면 breeze 알림음이 울려요.' };
let lastBeep = 0;
// 다른 쪽이 낸 소리가 알림음인지: 답이 끝날 때 같은 소리 파일이 두 번 이어 나야 알림음으로 봄.
// 음성 읽기는 답마다 소리가 다르고, 되풀이하는 소리와 긴 소리는 배경음악임. 전에는 아무 소리나 한 번 나면 그 답의 알림음을 건너뛰었음(2026-12-17)
const ALERT_MAX = 10;   // 초(안 잰 값)
let heard = '', alertSrc = '';
function otherAlert(at) {
    const a = lastOtherPlay >= at - 300 ? lastOther : null, src = a ? a.currentSrc || a.src || '' : '';
    if (!src || a.loop || a.duration > ALERT_MAX) { heard = ''; return false; }
    if (src !== alertSrc && src === heard) alertSrc = src;
    heard = src;
    return src === alertSrc;
}
// every = 방금 울렸어도 건너뛰지 않음(요청마다 따로 끝나는 일)
function notify(why = '', key = 'main', every = false) {
    if (!live) return;
    if (api.ctx().powerUserSettings?.play_message_sound) { api.rest('same', SOUND_CORE); return; }   // 실리태번이 직접 냄
    // 아이폰에서 노래와 섞어 울릴 땐 다른 탭에선 소리를 못 내서 이 칸은 안 씀(켜 두면 아예 안 울림)
    if (api.options().onlyHidden && !quietIOS() && document.visibilityState === 'visible' && document.hasFocus()) return;
    const at = Date.now();
    if (!every && at - lastBeep < COOLDOWN) { log(`${why}: 방금 울려서 건너뜀`); return; }
    lastBeep = at;
    log(why);
    // 다른 확장이 같은 순간에 소리를 내는지 잠깐 보고
    setTimeout(() => {
        if (!otherAlert(at)) { api.rest(null); beep(toneOf(key), key); return; }
        api.rest('same', { saw: '답이 끝날 때 알림 소리가 이미 나고 있어요.', who: fromStack(lastOtherStack), back: '{who}의 알림 소리를 끄면 다음 답부터 breeze 알림음이 울려요.' });
    }, 250);
}
const log = (why) => { if (why) console.debug(`[Breeze] 완료 소리: ${why}`); };
function notifyError(why) {
    if (!live || !api || regenStopping || (api.options().otherOff || []).includes('error')) return;
    if (api.options().onlyHidden && !quietIOS() && document.visibilityState === 'visible' && document.hasFocus()) return;
    const at = Date.now();
    if (at - lastError < 4000) return;   // 요청 실패 · 그 오류 알림 · 다시 시도가 잇따라 와도 한 번
    lastError = at; lastBeep = at;
    log(`오류: ${why}`);
    beep(toneOf('error'), 'error');
}
let lastError = 0, toastWatch = null;
// 빨간 오류 알림이 뜨는지: 알림 상자(#toast-container, 알림이 하나도 없으면 사라졌다가 다음 알림 때 다시 생김)에 붙는 것만 봄.
// 상자는 첫 알림을 품은 채로 생겨서, 상자를 잡은 뒤부터만 보면 그 첫 알림을 놓침 → 새로 생긴 상자는 이미 든 오류 알림도 한 번 봄
const toastError = (n) => { if (n.nodeType === 1 && n.classList.contains('toast-error')) notifyError(`오류 알림: ${(n.querySelector('.toast-title')?.textContent || n.textContent || '').trim().slice(0, 40)}`); };
function watchErrorToasts() {
    const inner = new MutationObserver((ms) => { for (const m of ms) m.addedNodes.forEach(toastError); });
    let box = null;
    // created = 지켜보는 동안 새로 생긴 상자(기능을 켜는 순간 이미 떠 있던 알림은 지난 일이라 안 봄)
    const hook = (created) => {
        const b = document.getElementById('toast-container');
        if (!b || b === box) return;
        box = b; inner.disconnect(); inner.observe(b, { childList: true });
        if (created) [...b.children].forEach(toastError);
    };
    const outer = new MutationObserver(() => hook(true));
    outer.observe(document.body, { childList: true });
    hook(false);
    toastWatch = () => { inner.disconnect(); outer.disconnect(); };
}

// 휴대폰은 화면을 끄거나 다른 앱을 보면 페이지 소리를 멈춰서, 답이 끝나도 알림이 안 남.
// 생성하는 동안 소리 없는 아주 짧은 음을 되풀이해 틀어 오디오 컨텍스트를 깨워 두고, 끝나면 멈춘다(옵션 keepAlive, 휴대폰에서만).
const SILENT = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQQAAAAAAA==';
let keepAudio = null, unlocked = false;
// 아이폰: 무음 '파일'을 틀면 페이지가 음악 트는 쪽으로 바뀌어 듣던 노래가 멈춤(대신 무음 모드에서도 울림).
//   기본은 무음 파일 없이 알림음 오디오 컨텍스트(Web Audio, 다른 소리와 섞임 · 무음 모드면 안 남)만 연다. 사파리는 손을 뗄 때(touchend · click) 연 것만 인정함.
//   무음 파일로 페이지를 붙잡으면 노래가 멈춰서, 아이폰에선 다른 탭 · 화면 꺼짐 관련 칸을 아예 두지 않음(탭을 보고 있을 때만 울림)
const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
const quietIOS = () => isIOS();
const keepOn = () => api?.options().keepAlive !== false && isPhone() && !quietIOS();
function keepAudioEl() {
    if (!keepAudio) { keepAudio = new Audio(SILENT); keepAudio.loop = true; keepAudio.setAttribute('playsinline', ''); }
    return keepAudio;
}
function playSilently(a) { ours = true; try { return a.play(); } finally { ours = false; } }
// 아이폰(아이폰의 모든 브라우저가 같은 엔진)은 손을 뗀 순간(touchend · click) 오디오 컨텍스트에서 실제로 무언가를 한 번 틀어야 오디오 컨텍스트를 열어 줌 → 열릴 때까지 아주 짧은 빈 소리를 틂.
// 열린 뒤 멈춘 오디오 컨텍스트를 새로 만들어 다시 열면 듣던 노래가 누를 때마다 끊겨서(그 페이지가 이미 음악 트는 쪽으로 바뀌어 있으면) 새로 만들지 않음
const newCtx = () => new (window.AudioContext || window.webkitAudioContext)();
let opened = false;
function liveCtx(gesture) {
    ctxAudio ??= newCtx();
    if (ctxAudio.state === 'running') { opened = true; return ctxAudio; }
    if (gesture && isIOS() && !opened) {
        const src = ctxAudio.createBufferSource();
        src.buffer = ctxAudio.createBuffer(1, 1, 22050);
        src.connect(ctxAudio.destination);
        src.start(0);
        ctxAudio.resume?.().then(() => { if (ctxAudio.state === 'running') opened = true; }).catch(() => { /* 아직 못 엶: 다음 누름에 다시 */ });
    } else ctxAudio.resume?.().catch(() => { /* 아직 못 엶: 다음 누름에 다시 */ });
    return ctxAudio;
}
function unlock(e) {
    if (isIOS()) {
        // 사파리는 손을 뗄 때 연 것만 인정함. 한 번 열린 뒤엔 누를 때 아무것도 안 함: 노래에 밀려 멈춘 오디오 컨텍스트를 누를 때마다 깨우면 그때마다 노래가 끊겼음
        if (e && !['touchend', 'click', 'keydown'].includes(e.type)) return;
        if (!opened) try { liveCtx(true); } catch { /* 소리 장치 없음 */ }
    }
    if (unlocked || !keepOn()) return;
    unlocked = true;
    try { liveCtx(false); } catch { /* 소리 장치 없음 */ }
    const a = keepAudioEl();
    playSilently(a)?.then(() => { if (!busy()) a.pause(); }).catch(() => { unlocked = false; });
}
function keepAlive(on) {
    if (!keepOn()) return;
    const a = keepAudioEl();
    if (on) { try { a.currentTime = 0; } catch { /* 준비 전 */ } playSilently(a)?.catch(() => { /* 브라우저가 소리를 막음 */ }); } else a.pause();
}
let busy = () => false;

// 문단 재생성(paragraph_regen.js)의 시작과 끝. 요청을 다른 확장(태번 헬퍼)이 보내 위 감시로는 그 확장의 AI 요청으로만 보이고,
// 받은 문단의 번역은 '번역 끝' 이벤트를 내지 않아서, 재생성 쪽이 번역까지 끝난 뒤 직접 알려 주는 것을 듣는다
const REGEN = 'etk-para-regen', REGEN_KEY = 'para_regen';
let regens = 0;   // 진행 중인 재생성 수
let regenStopping = false;   // 사용자가 재생성을 멈추는 중: 끊긴 요청을 다른 확장이 빨간 알림으로 띄워도 오류가 아님
function onRegen(e) {
    const state = e.detail?.state;
    if (state === 'start') { regens++; keepAlive(true); return; }
    if (state === 'stopping') { regenStopping = true; return; }
    regenStopping = false;
    regens = Math.max(0, regens - 1);
    if (state === 'error') notifyError('문단 재생성 실패');
    if (state === 'done' && !(api.options().otherOff || []).includes(REGEN_KEY)) notify('문단 재생성 끝', REGEN_KEY);
    if (!busy()) keepAlive(false);
}

// 예전 형식(쉼표로 적은 이벤트 이름)을 이름 붙은 목록으로 한 번 옮김
function signals() {
    const o = api.options();
    if (!Array.isArray(o.signals)) {
        o.signals = String(o.extraEvents || '').split(/[\s,]+/).filter(Boolean).map(event => ({ name: event, event, on: true }));
        delete o.extraEvents;
    }
    return o.signals;
}

// 다른 확장의 끝남 이벤트: 실리태번 이벤트 이름이거나 화면(document) 이벤트 이름. 둘 다에 걸어 둠
// 이미 끝난 일을 채팅에 들여오는 이벤트는 소리 안 냄: 예: 홈에 있을 때 끝난 백그라운드 답장은 끝날 때 그 확장이 직접 알리고,
// 채팅에 들어가면 답을 넣으며 ‘답장 도착’ 이벤트가 한 번 더 와서 소리가 두 번 났음. 이벤트에 메시지 번호가 있으면 그 답이 끝난 시각
// (gen_finished)을 보고, 지금 채팅을 열기 전에 끝난 답이면 넘김. 시간으로 어림하지 않으므로 다른 이벤트 · 확장이 없을 때는 그대로.
let chatOpenedAt = 0, appReadyAt = 0, openedChat = null;
/** 채팅이 바뀌었는데 열림 이벤트(CHAT_CHANGED)가 아직 안 왔으면 지금을 연 때로 친다(백그라운드 답 채우기가 열림 이벤트보다 먼저 올 때가 있음) */
function noteOpen() {
    const id = api.ctx().getCurrentChatId?.() ?? null;
    if (id === openedChat) return;
    openedChat = id;
    chatOpenedAt = Date.now();
}
function finishedBeforeOpen(detail) {
    const d = detail?.detail ?? detail;
    const i = Number(d?.index);
    if (!Number.isInteger(i) || i < 0) return false;
    const msg = api.ctx().chat?.[i];
    const done = Date.parse(msg?.gen_finished ?? msg?.swipe_info?.[d?.swipe ?? msg?.swipe_id]?.gen_finished ?? '');
    return Number.isFinite(done) && done < chatOpenedAt;
}
// 이벤트에 ‘저장해 둔 결과를 가져옴’ 표시(cached)가 있으면 새로 끝난 일이 아니라 소리 안 냄: 번역기가 IndexedDB 에 있던 번역을 가져올 때도 같은 ‘번역 완료’ 이벤트를 냈음
// 이벤트에 붙은 표시로 ‘새로 끝난 일’만 고름: 확장마다 따로 알지 않고 표시의 형식만 봄:
//   저장해 둔 결과를 가져옴(cached) · 멈춤(stopped) · 실패(outcome error · aborted) · 여럿을 한꺼번에 하는 일의 한 조각(batch) → 넘김
//   진행 이벤트(running · done · total) → 다 끝났을 때(running 아님 · done ≥ total) 한 번만: 중간에 멈춘 것은 넘김
function isFreshDone(detail) {
    const d = detail?.detail ?? detail;
    if (!d || typeof d !== 'object') return true;
    if (d.cached === true || d.stopped === true || d.batch === true) return false;
    if (['error', 'aborted'].includes(d.outcome)) return false;
    if (typeof d.running === 'boolean') return !d.running && Number(d.total) > 0 && Number(d.done) >= Number(d.total);
    return true;
}
// 한 메시지의 일을 이벤트 두 개로 알리는 확장이 있음(끝남 → 저장한 뒤 한 번 더). 뒤 이벤트엔 ‘저장해 둔 결과’ · ‘여럿 중 한 조각’ 표시가 없어서,
// 앞 이벤트에서 넘긴 일(가져온 번역 · 전체 번역의 한 메시지)도 뒤 이벤트로 울렸고, 저장이 1.5초를 넘기면 같은 일에 두 번 울렸음 → 낸 쪽과 메시지 번호가 같으면 한 일로 묶음.
// 묶는 기준은 시간이 아니라 이벤트 이름: 그 일을 먼저 알린 이벤트와 이름이 다르면 같은 일의 뒤 이벤트라 넘기고(짝이 끝났으니 적어 둔 것도 지움),
// 이름이 같으면 그 메시지에 새로 한 일이다(가져온 번역 · 멈춘 번역 뒤에 다시 번역하면 울려야 함). 넘긴 앞 이벤트도 '먼저 알린 이벤트'로는 적어 둠: 그 뒤 이벤트가 울리지 않게
const firstSignal = new Map();   // '낸 쪽#메시지 번호' → 그 일을 먼저 알린 이벤트 이름
const jobKey = (detail) => { const d = detail?.detail ?? detail; const i = Number(d?.messageId ?? d?.index); return Number.isInteger(i) ? i : null; };
function isSecondSignal(first, key, name) {
    const before = first.get(key);
    if (before !== undefined && before !== name) { first.delete(key); return true; }
    first.set(key, name);
    return false;
}
function onSignal(name, who, detail, toneKey = null) {
    if (!live) return;
    const id = jobKey(detail);
    if (id !== null && isSecondSignal(firstSignal, `${who}#${id}`, name)) return;
    if (isFreshDone(detail) && !finishedBeforeOpen(detail)) notify('다른 확장의 끝남 신호', toneKey);
}

// 생성 요청이 실제로 끝났는지: 실리태번이 보낸 생성 요청(주소에 generate)이 몇 개 걸려 있고 마지막 것이 어떻게 끝났는지만 적어 둠.
// 다른 확장이 생성을 뒤로 넘겨 ‘생성 끝’ 이벤트가 먼저 와도(입력창만 먼저 풀어 줌), 실리태번의 요청은 진짜 답이 올 때까지 걸려 있다.
const GEN = /^\/api\/.*generate/;
let genBusy = () => false;
// 확장이 보낸 AI 요청: 답이 다 오면(이어 받는 답은 끝까지) 요청 하나가 끝날 때마다 울림. 같은 확장이 여러 개를 동시에 보냈으면 걸린 요청이 0이 되는 마지막 것에서 한 번.
// (끝난 뒤 한동안 다음 요청이 없기를 기다렸다 울리면, 요청을 하나씩 차례로 보내는 확장은 맨 끝에만 울렸음)
// 목록엔 요청을 한 번이라도 보낸 확장만(aiSeen) 오르고, 체크해 둔 확장(aiOn)만 울림: 번역처럼 따로 끝 이벤트를 내는 확장과 겹치지 않게 기본은 꺼 둠
const extPending = new Map();   // 확장 폴더 → 진행 중 요청 수(보낼 때 세고, 끝 · 실패 · 끊김에 내림)
const extRequestStarted = (folder) => extPending.set(folder, (extPending.get(folder) || 0) + 1);
// how: 'done'(답이 다 옴) · 'error'(200 으로 온 답의 내용이 오류) · 'cut'(실패 응답 · 연결 끊김 · 멈춤 · 답을 읽다 끊김)
function extRequestEnded(folder, how) {
    const n = Math.max(0, (extPending.get(folder) || 1) - 1);
    extPending.set(folder, n);
    if (!live || !api) return;
    if (how === 'error') { notifyError(`${folder} AI 요청의 답이 오류`); return; }
    if (how !== 'done' || n > 0 || !(api.options().aiOn || []).includes(folder)) return;
    // 차례로 보낸 요청은 1.5초 안에 잇따라 끝나기도 해서, 이 길은 '방금 울렸으면 건너뜀'을 타지 않음
    notify(`${folder} AI 요청 끝`, `${folder}#ai`, true);
}
function noteAiSender(folder) {
    const o = api.options();
    o.aiSeen ??= [];
    if (!o.aiSeen.includes(folder)) { o.aiSeen.push(folder); api.save(); redrawSeen?.(); }
}
// 답 내용이 오류인지: 서버가 오류를 200 응답의 JSON({ error: … })으로 돌려주기도 함. 이어 받는 답(JSON 이 아님)은 해당 없음
function bodySaysError(res, data) {
    if (!/json/i.test(res.headers.get('content-type') || '')) return false;
    try { return !!JSON.parse(new TextDecoder().decode(data))?.error; } catch { return false; }
}
// 답을 끝까지 읽은 뒤에 끝난 것으로 봄. 읽다가 끊기면(멈춤 · 중간 끊김) 끝난 게 아님
function extResponseArrived(folder, res) {
    if (live && api) noteAiSender(folder);
    res.arrayBuffer().then(data => extRequestEnded(folder, bodySaysError(res, data) ? 'error' : 'done'), () => extRequestEnded(folder, 'cut'));
}
// 요청을 보낸 확장 찾기(스택에서).
//  · 기록은 기본 10줄에서 잘림: 요청 함수(fetch)를 감싸 둔 확장이 몇 개 끼고 실리태번의 연결 프로필 요청 함수를 거치면, 정작 보낸 확장은 10줄 밖이라
//    안 보였다 → 체크해 둔 확장은 안 울리고, 대신 감싸 둔 확장이 '보낸 확장'으로 잘못 적혔다. 이때만 기록 길이를 늘려 읽음.
//  · 요청 함수를 감싸 둔 확장은 보낸 쪽이 아님: 실리태번이 스스로 보내는 생성 요청에도 늘 끼어 있는 확장을 그런 확장으로 기억해 두고 뺌
//    (실리태번 코드보다 요청 쪽에 가까이 있는 확장 줄 = 감싼 확장).
const fetchWrappers = new Set();
function requesterOf(coreBusy) {
    const keep = Error.stackTraceLimit;
    let lines = [];
    try { Error.stackTraceLimit = 80; lines = (new Error().stack || '').split('\n').slice(1); } finally { Error.stackTraceLimit = keep; }
    const frames = lines.map(l => { const m = l.match(/\/third-party\/([^/]+)\//); return m ? decodeURIComponent(m[1]) : (/\/(scripts\/|script\.js|lib\.js)/.test(l) ? ':core' : ''); });
    const firstCore = frames.indexOf(':core');
    const inner = (firstCore < 0 ? [] : frames.slice(0, firstCore)).filter(f => f && f !== ':core' && f !== OWN);          // 실리태번 코드보다 요청 쪽에 가까운 확장들
    const outer = (firstCore < 0 ? frames : frames.slice(firstCore)).filter(f => f && f !== ':core' && f !== OWN);        // 실리태번 코드를 부른 쪽 확장들
    // 실리태번을 거친 요청(생성 중이거나, 부른 확장이 따로 있음): 요청 쪽에 가까이 낀 확장은 감싼 확장
    if (firstCore >= 0 && (coreBusy || outer.length)) for (const f of inner) fetchWrappers.add(f);
    if (coreBusy) return '';
    if (outer.length) return outer[outer.length - 1];                                    // 맨 바깥 = 보낸 확장
    return [...inner].reverse().find(f => !fetchWrappers.has(f)) || '';                   // 실리태번을 안 거치고 직접 보낸 확장(감싼 확장은 뺌)
}
let pendingGen = 0, lastGen = '', fetchHook = null;
function wrapFetch() {
    if (fetchHook?.active()) return;
    const hook = wrapMethod(window, 'fetch', (origFetch) => async function (input) {
        // 기능을 끈 뒤에도 불릴 수 있음(우리 뒤에 다른 코드가 또 감싸서 되돌리지 못한 때) → 그냥 지나가게만
        if (!hook.active() || !live) return origFetch.apply(this, arguments);
        const url = typeof input === 'string' ? input : input?.url || '';
        if (!url.includes('generate') || !GEN.test(urlPath(url))) return origFetch.apply(this, arguments);   // 주소를 떼어 보기 전에 글자로 먼저 거름
        // 확장이 직접 보낸 AI 요청(실리태번 생성 중이 아닐 때, 부른 코드가 그 확장 파일): 요청이 끝나면 그 확장 줄로 알림
        const ext = requesterOf(genBusy());
        pendingGen++;
        if (ext) extRequestStarted(ext);
        try {
            const res = await origFetch.apply(this, arguments);
            lastGen = res.ok ? 'done' : 'error';
            if (!res.ok) notifyError(`요청 실패 ${res.status}`);
            if (ext && res.ok) extResponseArrived(ext, res.clone()); else if (ext) extRequestEnded(ext, 'cut');
            return res;
        } catch (e) {
            // 실리태번은 멈출 때 abort('Clicked stop button')처럼 글자만 붙여 끊어서 AbortError 가 아닌 글자가 온다: 요청의 멈춤 이벤트로도 본다
            const signal = arguments[1]?.signal ?? input?.signal;
            lastGen = e?.name === 'AbortError' || signal?.aborted ? 'aborted' : 'error';
            if (lastGen === 'error') notifyError('요청 연결 끊김');
            if (ext) extRequestEnded(ext, 'cut');
            throw e;
        } finally { pendingGen--; }
    });
    fetchHook = hook;
}
// 그 뒤에 다른 확장이 또 감쌌으면 그냥 둠(false)
function unwrapFetch() {
    const restored = fetchHook ? fetchHook.unwrap() : true;
    fetchHook = null;
    return restored;
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// 이벤트 이름으로 하는 일을 알 수 있는 것만(번역 · 요약 · 답장 · 음성 · 그림): 이런 ‘일 끝남’ 이벤트는 확장을 하나하나 고르지 않아도 저절로 들음
// 확장마다 하나씩 체크하지 않아도 되게. 줄마다 끌 수 있음
const jobOf = (n) => { const s = String(n).toLowerCase(); return /translat/.test(s) ? '번역' : /summar/.test(s) ? '요약' : /reply|respon/.test(s) ? '답장' : /tts|voice|speech/.test(s) ? '음성' : /image|img|picture|diffusion|comfy|(^|[^a-z])sd[_:-]/.test(s) ? '그림' : ''; };
let autoSignals = new Map();   // 이벤트 이름 → 확장 폴더('a|b')
// breeze 안에 든 번역 기능이 낸 이벤트: 폴더가 breeze 라 '낸 확장 없음'으로 잡혀, 목록에서 끌 수 없는 채 늘 울렸음 → 따로 표시(확장 폴더 이름이 될 수 없는 글자로)
const OWN_PART = ':translator';
const OWN_SIGNALS = ['EXTENSION_LLM_TRANSLATE_DONE'];   // 그 번역 기능의 '번역 끝' 이벤트(다른 확장이 같은 이름을 안 써도 듣게)
const OWN_PART_DIRS = ['translator'];   // 그 번역 기능의 파일이 든 폴더들
const fromOwnPart = (stack) => [OWN, encodeURIComponent(OWN)].some(own => OWN_PART_DIRS.some(dir => stack.includes(`/${own}/${dir}/`)));
const featureOn = (id) => { try { return !!globalThis[Symbol.for('breeze.api')]?.isOn?.(id); } catch { return false; } };
const ownPartOn = () => featureOn('translator');
const partName = async (folder) => (folder === OWN_PART ? 'breeze 번역' : extensionName(folder));
// 이벤트를 낸 확장 폴더(스택에서 breeze · 이벤트 보내기를 감싼 칸은 건너뜀)
const emitterOf = () => { const stack = new Error().stack || ''; return stack.split('\n').filter(l => !/at (?:\S+\.)?(?:emit|dispatchEvent) \(/.test(l)).map(l => l.match(/\/third-party\/([^/]+)\//)?.[1]).filter(Boolean).map(decodeURIComponent).find(f => f !== OWN) || (fromOwnPart(stack) ? OWN_PART : ''); };
// 이벤트를 낸 확장은 내는 순간에 적어 둔다. 듣는 쪽에서 스택으로 찾으면, 이벤트 통로가 앞선 듣는 쪽을 기다린(await) 뒤에 우리를 부를 때
// 기록이 끊겨 낸 확장을 못 찾았고, 그래서 꺼 둔 '확장#하는 일' 줄을 가리지 못해 울렸음.
// 이벤트에 실린 객체(화면 이벤트는 그 이벤트 객체)를 키로 적고, 객체가 안 실린 이벤트는 이벤트 이름마다 낸 차례대로 줄을 세워 듣는 쪽이 앞에서부터 꺼냄(시간으로 어림하지 않음)
const emitterByObject = new WeakMap();   // 이벤트에 실린 객체 → 낸 확장
const emitterInOrder = new Map();        // 이벤트 이름 → 낸 확장들(낸 차례)
const heardNames = new Set();            // 지금 듣고 있는 이벤트 이름(이것만 적음)
const isObject = (v) => (typeof v === 'object' && v !== null) || typeof v === 'function';
function markEmitter(name, carried) {
    if (!heardNames.has(name)) return;
    const who = emitterOf();
    if (isObject(carried)) { emitterByObject.set(carried, who); return; }
    const line = emitterInOrder.get(name) || [];
    line.push(who);
    emitterInOrder.set(name, line.slice(-50));   // 듣는 쪽이 불리지 않은 채 쌓이기만 하는 일이 없게
}
// 적어 둔 낸 확장('' = 내는 순간에도 못 가림). 적힌 게 없으면(우리를 거치지 않고 나온 이벤트) undefined
function markedEmitter(name, got) {
    if (!isObject(got)) return emitterInOrder.get(name)?.shift();
    return emitterByObject.get(got) ?? (isObject(got.detail) ? emitterByObject.get(got.detail) : undefined);
}
// 기본은 다 켜 두고, 설정에서 뺀 ‘확장 · 하는 일’(otherOff)만 무시: 같은 번역 이벤트를 두 확장이 내도 실제로 낸 쪽으로 가름
function onNamedSignal(name, detail) {
    const off = api.options().otherOff || [];
    // 낸 쪽: 내는 순간 적어 둔 것 → 없으면 지금 스택 → 그래도 없으면 이벤트에 적힌 표시로 breeze 안 번역 기능을 알아봄
    const d0 = detail?.detail ?? detail;
    const j = jobOf(name), who = markedEmitter(name, detail) || emitterOf() || (d0?.by === 'llmt' ? OWN_PART : '');
    if (j && who && off.includes(`${who}#${j}`)) return;
    const tone = j && who ? `${who}#${j}` : null;
    // breeze 안 번역 기능의 '번역 끝'은 본문 번역이 끝난 때다. 그 뒤 상태창 · 카드 글자 번역이 이어지면 그것까지 끝난 뒤에 알린다(3분 넘으면 그냥 알림)
    const wait = who === OWN_PART && j === '번역' ? globalThis[gate('screen-work')]?.wait : null;
    if (typeof wait === 'function') { Promise.race([wait(d0?.messageId), new Promise(r => setTimeout(r, 180000))]).catch(() => { /* 기다림이 실패해도 알림은 냄 */ }).then(() => onSignal(name, who, detail, tone)); return; }
    onSignal(name, who, detail, tone);
}
function listenSignals() {
    const { eventSource } = api.ctx();
    for (const [name, fn] of docListeners) { eventSource.removeListener?.(name, fn); document.removeEventListener(name, fn); }
    docListeners = [];
    const names = new Set([...autoSignals.keys()].filter(jobOf));
    for (const sig of signals()) if (sig.on && sig.event?.trim()) names.add(sig.event.trim());   // 예전에 골라 둔 이벤트도 그대로
    if (ownPartOn()) for (const n of OWN_SIGNALS) names.add(n);
    heardNames.clear(); emitterInOrder.clear();
    for (const name of names) {
        heardNames.add(name);
        const fn = (d) => onNamedSignal(name, d);
        eventSource.on(name, fn);
        document.addEventListener(name, fn);
        docListeners.push([name, fn]);
    }
}

function watchSignals() {
    if (unwatchSignals) return;
    const { eventSource, eventTypes } = api.ctx();
    const core = new Set(Object.values(eventTypes || {}));
    const note = (name, detail) => {
        if (typeof name !== 'string' || !name || core.has(name)) return;
        // 켜지는 동안 나오는 이벤트(확장이 ‘준비됨’을 알리는 :ready 등)는 일이 끝난 게 아니라서 안 적음: 목록에 ‘음성이 끝날 때’처럼 잘못 떴음
        if (!appReadyAt || Date.now() - appReadyAt < 5000) return;
        // 이벤트를 낸 확장: 스택에서 breeze 와, 이벤트 보내기(emit · dispatchEvent)를 감싸 둔 다른 확장의 칸은 건너뜀:
        // 감싼 확장이 맨 위에 잡혀 모든 이벤트가 그 확장 것으로 보였음
        const from = emitterOf();
        const hit = seen.get(name) || { count: 0, from };
        hit.count++; hit.last = Date.now(); if (!hit.from) hit.from = from;
        seen.set(name, hit);
        // 실제로 이 이벤트를 낸 확장을 기억(같은 이벤트 이름을 여러 확장이 코드에 갖고 있을 때 목록에 누구를 보일지).
        // 목록에 줄로 오를 수 있는 끝 이벤트만 적음: 확장이 내는 이벤트를 다 적으면 설정이 끝없이 커짐
        if (from && api && jobOf(name) && isDoneName(name)) { const o = api.options(), k = `${from}#${name}`; o.confirmed ??= []; if (!o.confirmed.includes(k)) { o.confirmed.push(k); api.save(); } }
        // 진행 이벤트(running · done · total 을 싣고 일 내내 나오는 이벤트, 여러 메시지를 한꺼번에 하는 일)는 이름에 ‘끝’이 없어 미리 못 찾음:
        // 처음 나올 때 알아보고 듣기 시작해, 그 일이 다 끝날 때 울림
        const d = detail?.detail ?? detail;
        if (d && typeof d === 'object' && typeof d.running === 'boolean' && 'total' in d && jobOf(name) && from && !autoSignals.has(name)) { autoSignals.set(name, from); if (api) listenSignals(); }
        redrawSeen?.();
    };
    // 이 둘은 이벤트를 낸 코드와 같은 스택 안에서 돈다: 낸 확장을 여기서 적어 둠(markEmitter)
    const emitHook = wrapMethod(eventSource, 'emit', (emit) => function (name) { if (emitHook.active()) { markEmitter(name, arguments[1]); note(name, arguments[1]); } return emit.apply(this, arguments); });
    const dispatchHook = wrapMethod(document, 'dispatchEvent', (dispatch) => function (ev) { if (dispatchHook.active() && ev instanceof Event) { markEmitter(ev.type, ev); if (ev instanceof CustomEvent) note(ev.type, ev.detail); } return dispatch.apply(this, arguments); });
    // 우리 뒤에 다른 확장이 또 감쌌으면 그쪽 것을 지우지 않게, 우리 것일 때만 되돌리고 아니면 그냥 지나가게만(false)
    unwatchSignals = () => { const a = emitHook.unwrap(), b = dispatchHook.unwrap(); unwatchSignals = null; return a && b; };
}

const scanSignals = () => scanExtensionSignals(() => api.ctx(), OWN);

// 확장 표시 이름(manifest)은 lib/who.js 가 기억해 둔 것을 같이 씀. 폴더가 없으면 빈 이름
const extensionName = (folder) => (folder ? manifestName(folder) : Promise.resolve(''));

export function start(a) {
    api = a;
    live = true;
    if (api.ctx().powerUserSettings?.play_message_sound) api.rest('same', SOUND_CORE);
    watchSignals();
    scanSignalsWhenIdle();
    wrapFetch();
    watchErrorToasts();
    watchGeneration(a.ctx());
    listenForUnlock();
    document.addEventListener(REGEN, onRegen);
    listenSignals();
    watchOtherPlays();
}

// 깔린 확장의 ‘일 끝남’ 이벤트를 한가할 때 찾아 저절로 들음(찾은 결과는 확장 버전이 같으면 기억해 둔 것을 씀)
function scanSignalsWhenIdle() {
    (window.requestIdleCallback || setTimeout)(() => scanSignals().then(m => { autoSignals = m; if (api) listenSignals(); }));
}

// 생성 이벤트를 듣고 답이 끝날 때 울림(아래 설명), 생성하는 동안 휴대폰 오디오 컨텍스트를 깨워 둠
function watchGeneration(c) {
    const { eventSource, eventTypes: ev } = c;
    // 답이 실제로 끝났을 때만 울림. ‘생성 끝’(GENERATION_ENDED) 이벤트는 실리태번이 멈춤 버튼을 숨길 때 나와서 믿지 않는다:
    //   · 본문 도중 다른 생성이 버튼을 먼저 숨기면 진짜 끝엔 안 나옴
    //   · 다른 확장이 생성을 뒤로 넘기며 입력창을 풀어 주면 답이 오기 전에 나옴(보내자마자 울렸음)
    // 본문(보내기 · 스와이프 · 다시 생성 · 이어 쓰기)은 답이 다 그려졌다는 이벤트로, 대신 쓰기는 채팅에 그리지 않으니 끝 이벤트로,
    // 조용한 생성(/gen 등)은 끝 이벤트 뒤 걸려 있는 생성 요청이 다 끝나고 이어지는 생성이 없을 때 울린다(요청이 실패 · 취소면 안 울림).
    // 멈춤 이벤트 중 번호가 붙은 것은 스크립트 확장이 자기 생성을 멈춘 것이라 지금 답과 상관없다.
    const MAIN = new Set(['normal', 'swipe', 'regenerate', 'continue', 'impersonate']);
    const RENDER = new Set(['normal', 'swipe', 'regenerate', 'continue']);
    const main = { active: false, type: '', stopped: false, run: 0 };   // run = 몇 번째 본문 생성인지
    // byOther: 따로 깐 확장이 사용자 터치 없이 뒤에서 시작한 조용한 생성(그 확장 안의 일이라 끝 소리를 안 냄). 빠른 답장 · 슬래시 명령 · 사용자가 누른 것은 그대로 울림
    const quiet = { active: false, stopped: false, waiting: false, token: 0, byOther: null };
    const resetMain = () => { main.active = false; main.type = ''; main.stopped = false; };
    busy = () => main.active || quiet.active || quiet.waiting || regens > 0;
    genBusy = () => main.active || quiet.active;
    const settle = () => { if (!busy()) keepAlive(false); };
    const on = (name, fn) => { if (name) { eventSource.on(name, fn); listeners.push([name, fn]); } };
    openedChat = c.getCurrentChatId?.() ?? null;
    if (document.getElementById('preloader')) on(ev.APP_READY, () => { appReadyAt = Date.now(); }); else appReadyAt = Date.now();
    on(ev.GENERATION_STARTED, (t, _o, dryRun) => {
        if (dryRun) return;
        const type = String(t || 'normal');
        if (MAIN.has(type)) { main.run++; main.active = true; main.type = type; main.stopped = false; }
        else {
            quiet.token++; quiet.active = true; quiet.stopped = false;
            const touched = navigator.userActivation?.isActive === true;   // 방금 사용자가 누르거나 친 것(브라우저가 몇 초 동안 켜 둠)
            quiet.byOther = touched ? null : fromStarter(deepStack()).then(w => (isThirdParty(w) ? w : null)).catch(() => null);
        }
        keepAlive(true);
    });
    on(ev.GENERATION_STOPPED, (id) => {
        if (id !== undefined && id !== null) return;
        if (main.active) main.stopped = true;
        if (quiet.active) quiet.stopped = true;
        log('멈춤: 이번 생성은 안 울림');
        settle();
    });
    on(ev.CHARACTER_MESSAGE_RENDERED, (_id, type) => {
        if (!RENDER.has(String(type))) return;
        const stopped = main.active && main.stopped;
        resetMain();
        // 채팅을 열기 전에 이미 끝난 답을 채팅에 들여올 때(백그라운드 답장을 보러 들어감)는 끝날 때 그 확장이 알렸으므로 다시 안 울림
        noteOpen();
        if (!stopped && finishedBeforeOpen({ index: Number(_id) })) { log('열기 전에 끝난 답이라 안 울림'); settle(); return; }
        // 채팅을 옮겨 뒤에서 마저 받은 답이 나중에 붙을 때도 이 이벤트가 와서 울림
        if (stopped) log('멈춘 메시지라 안 울림'); else notify(`메시지 다 그림(${type})`);
        settle();
    });
    // 기다리는 일은 따로 돌린다: 이벤트를 낸 쪽이 처리기를 기다리면(await emit) 그동안 같이 멈추므로
    on(ev.GENERATION_ENDED, () => {
        if (main.active) {
            if (main.type === 'impersonate') { const stopped = main.stopped; resetMain(); if (!stopped) notify('대신 쓰기 끝'); settle(); return; }
            // 오류로 답이 안 그려지면 그리기 이벤트가 끝내 안 오니, 요청이 다 끝났는데도 그대로면 기다림을 접음(깨워 두던 소리도 멈춤)
            // 그사이 새로 시작한 생성의 상태는 지우지 않게, 종류가 아니라 몇 번째 생성인지로 가림
            const run = main.run;
            setTimeout(() => { if (main.active && main.run === run && pendingGen === 0) { resetMain(); settle(); } }, 5000);
            return;
        }
        if (!quiet.active) return;
        quiet.active = false;
        // 앞선 조용한 생성의 기다림은 이 생성이 시작될 때 접혔음(아래 '이어서 다른 생성') → 이 생성이 멈춰 끝나면 기다리는 일이 없음
        if (quiet.stopped) { quiet.waiting = false; settle(); return; }
        const token = quiet.token;
        quiet.waiting = true;
        void (async () => {
            const end = Date.now() + 30 * 60 * 1000;
            while (pendingGen > 0 && quiet.token === token && Date.now() < end) await sleep(500);
            await sleep(1200);   // 스크립트가 바로 다음 생성을 이어 하는지
            if (quiet.token !== token) return log('이어서 다른 생성: 기다림 넘김');
            quiet.waiting = false;
            const other = await quiet.byOther;
            if (quiet.token !== token) return log('이어서 다른 생성: 기다림 넘김');
            if (other) log(`${other.name || '다른 확장'}이 뒤에서 한 생성: 안 울림`);
            else if (['error', 'aborted'].includes(lastGen)) log(`조용한 생성 요청 ${lastGen}: 안 울림`);
            else notify('조용한 생성 끝');
            settle();
        })();
    });
    // 같은 채팅을 방금(5초 안) 답 채우기 때 연 것으로 쳤으면 그 시각 그대로, 아니면 전처럼 지금
    on(ev.CHAT_CHANGED, () => { resetMain(); const before = openedChat, at = chatOpenedAt; noteOpen(); if (openedChat !== before || Date.now() - at > 5000) chatOpenedAt = Date.now(); firstSignal.clear(); settle(); });
}

// 휴대폰 브라우저는 화면을 한 번 눌러야 소리를 틀 수 있어 첫 터치마다 오디오 컨텍스트를 엶(unlock)
function listenForUnlock() {
    for (const t of ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown']) document.addEventListener(t, unlock, { capture: true, passive: true });
}

// 다른 코드가 소리를 틀면 그 시각을 적어 둠(끝난 직후 다른 쪽이 이미 울렸으면 쉬려고)
function watchOtherPlays() {
    if (!playHook?.active()) {
        const hook = wrapMethod(HTMLMediaElement.prototype, 'play', (origPlay) => function () {
            if (hook.active() && !ours && this.tagName === 'AUDIO') { lastOtherPlay = Date.now(); lastOther = this; lastOtherStack = new Error().stack || ''; }
            return origPlay.apply(this, arguments);
        });
        playHook = hook;
    }
}

// 감싼 것(fetch · 소리 재생 · 이벤트 보내기) 중 하나라도 우리 뒤에 다른 쪽이 또 감싸 못 되돌렸으면 false(새로고침해야 완전히 꺼짐)
export function stop() {
    live = false;
    const signalsBack = unwatchSignals ? unwatchSignals() : true;
    const { eventSource } = api.ctx();
    for (const [n, fn] of listeners) eventSource.removeListener?.(n, fn);
    for (const [n, fn] of docListeners) { eventSource.removeListener?.(n, fn); document.removeEventListener(n, fn); }
    listeners = []; docListeners = [];
    // 우리 뒤에 다른 확장이 또 감쌌으면 그쪽 것을 지우지 않게 그대로 둠(시각만 적는 감싸개라 남아도 하는 일 없음)
    const playBack = playHook ? playHook.unwrap() : true;
    playHook = null;
    for (const t of ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown']) document.removeEventListener(t, unlock, { capture: true });
    document.removeEventListener(REGEN, onRegen); regens = 0; regenStopping = false;
    keepAudio?.pause(); busy = () => false;
    const fetchBack = unwrapFetch();
    toastWatch?.(); toastWatch = null;
    return signalsBack && playBack && fetchBack;
}

// ── 세부 설정 화면 ──
// 알림마다 한 줄. 줄을 누르면 그 자리에서 그 알림의 알림음 고르기와 크기가 펼쳐진다.
// 다른 확장의 줄은 켜 둔 것만 보이고 나머지는 '확장 더 보기'에 접힌다. 파일 올리기와 지우기는 맨 아래 '내 알림음 관리'에.
// 고를 수 있는 소리: 기본 소리 뒤에 내 알림음 파일(알림마다 같은 목록)
const allSounds = () => [...Object.entries(TONES).map(([value, v]) => ({ value, name: v.name })), ...mySounds().map(x => ({ value: `file:${x.url}`, name: x.name }))];
const percentOf = (v, base) => Math.round(unit(v, base) * 100);
const CHEVRON = '<span class="etk-snd-more"><i class="fa-solid fa-chevron-down"></i></span>';   // 펼치면 CSS 가 돌림
const tickHtml = (on, label, tag = 'label') => `<${tag} class="etk-snd-tick"><input type="checkbox"${on ? ' checked' : ''} aria-label="${esc(label)}"><span class="etk-snd-mark" aria-hidden="true"></span></${tag}>`;
const rangeHtml = (percent, label) => `<input type="range" class="etk-snd-range" min="0" max="100" step="5" value="${percent}" style="--p:${percent}%" aria-label="${esc(label)}"><span class="etk-snd-num">${percent}</span>`;
const noteEl = (text) => Object.assign(document.createElement('small'), { className: 'etk-snd-note', textContent: text });
const AI_NOTE = "'AI 요청이 끝날 때'는 그 확장이 보낸 요청이 끝날 때마다 울려요.";

// 크기 줄: 끌면 채워진 길이와 옆 숫자를 같이 바꾸고 값(0~1)을 넘김. 놓으면(onRelease) 그 크기로 한 번 들려줌
function wireRange(input, onValue, onRelease) {
    input.addEventListener('input', () => {
        const percent = Number(input.value);
        input.style.setProperty('--p', `${percent}%`);
        input.nextElementSibling.textContent = percent;
        onValue(percent / 100);
    });
    input.addEventListener('change', onRelease);
}
// 줄 · 버튼을 누르거나 키(Enter · 빈칸)로 누름. 줄 안의 체크는 따로 눌림
function pressable(el, fn) {
    el.addEventListener('click', (e) => { if (!e.target.closest('.etk-snd-tick')) fn(); });
    el.addEventListener('keydown', (e) => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fn(); } });
}
// 펼치는 줄의 머리(체크 없는 줄): 이름과 펼침 화살표
function headRow(label, cls = '') {
    const row = document.createElement('div');
    row.className = `etk-snd-row ${cls}`.trim();
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.innerHTML = `<div class="etk-snd-tx"><b>${esc(label)}</b></div>${CHEVRON}<span class="etk-snd-gap"></span>`;
    return row;
}
// 펼치는 칸 한 덩어리: 머리 줄 + 안쪽. 안쪽 내용은 펼칠 때 만들고(fill) 다 접힌 뒤 지운다.
// 높이와 흐림은 CSS 가 부드럽게 바꾸므로 여기선 표시(etk-snd-opened)만 붙였다 뗀다
function foldItem(head, open, fill) {
    const item = document.createElement('div'), body = document.createElement('div'), inner = document.createElement('div');
    item.className = 'etk-snd-item'; body.className = 'etk-snd-body'; inner.className = 'etk-snd-inner';
    body.append(inner); item.append(head, body);
    let clear = 0;
    const set = (on, smooth = true) => {
        clearTimeout(clear);
        head.setAttribute('aria-expanded', String(on));
        if (!on) { item.classList.remove('etk-snd-opened'); clear = setTimeout(() => inner.replaceChildren(), 240); return; }
        if (!inner.firstChild) fill(inner);
        if (smooth) void body.offsetHeight;   // 접힌 모습을 한 번 그린 뒤 펼쳐야 부드럽게 열림
        item.classList.add('etk-snd-opened');
    };
    set(open, false);
    return { item, set };
}

// 알림 줄이 켜져 있는지: 다른 확장의 끝 이벤트 · 오류는 꺼 둔 것만 적고(otherOff), 확장의 AI 요청은 켜 둔 것만 적음(aiOn)
const aiFolder = (key) => key.slice(0, -3);
function isRowOn(o, row) {
    if (row.kind === 'fixed') return true;
    return row.kind === 'ai' ? (o.aiOn || []).includes(aiFolder(row.key)) : !(o.otherOff || []).includes(row.key);
}
function setRowOn(o, row, on) {
    if (row.kind === 'ai') { const rest = (o.aiOn || []).filter(k => k !== aiFolder(row.key)); o.aiOn = on ? [...rest, aiFolder(row.key)] : rest; return; }
    const rest = (o.otherOff || []).filter(k => k !== row.key);
    o.otherOff = on ? rest : [...rest, row.key];
    listenSignals();
}


// 펼친 알림 줄의 안쪽: 알림음 고르기와 그 알림의 크기
function rowDetail(view, row, inner) {
    const { o, a } = view, list = allSounds();
    inner.innerHTML = `<div class="etk-snd-reelhd"><span>알림음</span><span class="etk-snd-cnt"></span></div><div class="etk-snd-fld"><span class="etk-snd-lb">크기</span>${rangeHtml(percentOf(o.volumeFor?.[row.key], 1), '이 알림의 크기')}</div>`;
    const count = inner.querySelector('.etk-snd-cnt');
    const start = Math.max(0, list.findIndex(x => x.value === toneOf(row.key)));   // 지운 소리를 가리키면 첫 소리
    const pick = (sound) => { o.toneFor[row.key] = sound.value; a.save(); beep(sound.value, row.key); };
    inner.firstElementChild.after(tonePicker(list, start, pick, (i) => { count.textContent = `${i + 1}/${list.length}`; }));
    wireRange(inner.querySelector('.etk-snd-range'), (v) => { (o.volumeFor ??= {})[row.key] = v; a.save(); }, () => beep(toneOf(row.key), row.key));
}
// 알림 한 줄: 이름(+ 흐린 작은 글), 펼침 화살표, 체크. row = { key, name, job, kind: 'fixed' | 'signal' | 'ai' }
function alertRow(view, row) {
    const { o, a } = view, on = isRowOn(o, row);
    const head = document.createElement('div');
    head.className = `etk-snd-row${on ? '' : ' etk-snd-off'}`;
    head.tabIndex = 0;
    head.setAttribute('role', 'button');
    const tick = row.kind === 'fixed' ? '<span class="etk-snd-gap"></span>' : tickHtml(on, [row.name, row.job].filter(Boolean).join(' '));
    head.innerHTML = `<div class="etk-snd-tx"><b>${esc(row.name)}</b>${row.job ? `<span class="etk-snd-job">${esc(row.job)}</span>` : ''}</div>${CHEVRON}${tick}`;
    const fold = foldItem(head, view.open.has(row.key), (inner) => rowDetail(view, row, inner));
    pressable(head, () => {
        const open = !view.open.has(row.key);
        if (open) view.open.add(row.key); else view.open.delete(row.key);
        fold.set(open);
    });
    head.querySelector('input')?.addEventListener('change', (e) => { setRowOn(o, row, e.target.checked); a.save(); head.classList.toggle('etk-snd-off', !e.target.checked); view.showCount(); });
    return fold.item;
}
function drawMain(view) {
    const rows = [{ key: 'main', name: '메시지 생성이 끝날 때', kind: 'fixed' }];
    if (featureOn('paragraph_regen')) rows.push({ key: REGEN_KEY, name: '문단 재생성이 끝날 때', kind: 'signal' });
    rows.push({ key: 'error', name: '오류가 날 때', kind: 'signal' });
    view.part('main').replaceChildren(...rows.map(row => alertRow(view, row)));
}

// 다른 확장의 줄: 끝 이벤트를 내는 확장(확장 + 하는 일)과, AI 요청을 직접 보내는 확장
async function extRows(o) {
    const pairs = new Map();   // '확장#하는 일' → 같은 줄은 한 번
    // 같은 이벤트 이름이 여러 확장 코드에 있으면(한 확장이 다른 확장의 기능을 통째로 담은 경우: 그 기능을 꺼 둬도 코드는 있음),
    // 실제로 그 이벤트를 낸 적이 있는 확장만 보임. 한 확장에만 있는 이벤트는 그대로
    for (const [n, folders] of autoSignals) {
        const j = jobOf(n); if (!j) continue;
        const list = folders.split('|');
        for (const folder of list) if (list.length < 2 || (o.confirmed || []).includes(`${folder}#${n}`)) pairs.set(`${folder}#${j}`, [folder, j]);
    }
    for (const [n, info] of seen) { const j = jobOf(n); if (j && info.from && isDoneName(n)) pairs.set(`${info.from}#${j}`, [info.from, j]); }
    if (ownPartOn()) pairs.set(`${OWN_PART}#번역`, [OWN_PART, '번역']);
    const signalRows = await Promise.all([...pairs].map(async ([key, [folder, j]]) => ({ key, name: await partName(folder), job: `${j}이 끝날 때`, kind: 'signal' })));
    // 자기 끝 이벤트를 내는 확장은 그 이벤트 줄이 같은 일(번역 요청 끝 = 번역 끝)을 알려서 'AI 요청' 줄은 뺌. 이미 켜 둔 줄은 끌 수 있게 남김
    const hasOwn = new Set([...pairs.values()].map(([folder]) => folder));
    // 요청을 본 적 있는 확장 + 코드에 AI 요청을 부르는 곳이 있는 확장(아직 한 번도 안 보냈어도 미리 보임)
    const aiCan = [...new Set([...(o.aiSeen || []), ...String(autoSignals.get('::ai') || '').split('|').filter(Boolean)])];
    const aiRows = await Promise.all(aiCan.filter(folder => !hasOwn.has(folder) || (o.aiOn || []).includes(folder)).map(async folder => ({ key: `${folder}#ai`, name: await extensionName(folder), job: 'AI 요청이 끝날 때', kind: 'ai' })));
    const byName = (x, y) => x.name.localeCompare(y.name);
    return [...signalRows.sort(byName), ...aiRows.sort(byName)];
}
// 켜 둔 줄만 밖에 보이고 나머지는 '확장 더 보기'에 접힘. 밖에 보일 줄은 그 줄을 처음 그릴 때 정함:
// 체크를 바꿀 때마다 줄이 자리를 옮기면 방금 누른 줄이 눈앞에서 사라짐
async function drawExt(view, force = false) {
    const host = view.part('ext');
    if (!host?.isConnected) { redrawSeen = null; return; }
    const rows = await extRows(view.o);
    if (!host.isConnected) return;
    // 줄이 그대로면 다시 그리지 않음: 다른 확장이 이벤트를 낼 때마다 다시 그리면 펼쳐서 고르던 알림음 줄이 닫힘
    const sig = `${view.scanning}\n${rows.map(r => r.key).join('\n')}`;
    if (!force && sig === view.extSig) return;
    view.extSig = sig; view.ext = rows;
    for (const r of rows) if (!view.met.has(r.key)) { view.met.add(r.key); if (isRowOn(view.o, r)) view.front.add(r.key); }
    const rest = rows.filter(r => !view.front.has(r.key));
    const front = rows.filter(r => view.front.has(r.key));
    const parts = front.map(r => alertRow(view, r));
    // AI 요청 줄의 설명은 그 줄이 보이는 곳에: 밖에 나온 줄에 있으면 그 묶음 아래, 접힌 줄에만 있으면 펼친 안쪽
    const noteOutside = front.some(r => r.kind === 'ai');
    if (noteOutside) parts.push(noteEl(AI_NOTE));
    if (rest.length) parts.push(moreItem(view, rest, !noteOutside));
    if (!rows.length && view.scanning) parts.push(noteEl('설치된 확장을 살펴보는 중이에요'));
    host.replaceChildren(...parts);
    view.part('ext-head').hidden = !rows.length && !view.scanning;
    view.showCount();
}
// '확장 더 보기': 접혀 있던 줄들이 그 자리에서 펼쳐짐. 안의 줄을 펼치면 그 줄이 바탕을 가지므로 이 칸은 바탕 없이 줄만 늘어놓음
function moreItem(view, rest, withAiNote) {
    const label = () => (view.more ? '접기' : `확장 더 보기 (${rest.length}개)`);
    const head = headRow(label(), 'etk-snd-fold');
    const fold = foldItem(head, view.more, (inner) => {
        inner.append(...rest.map(r => alertRow(view, r)));
        if (withAiNote && rest.some(r => r.kind === 'ai')) inner.append(noteEl(AI_NOTE));
    });
    fold.item.classList.add('etk-snd-plain');
    pressable(head, () => { view.more = !view.more; head.querySelector('b').textContent = label(); fold.set(view.more); });
    return fold.item;
}

// 그 밖에: 체크 줄 둘(이름 아래 작은 글로 설명)과 내 알림음 관리
function optRow(view, k, name, desc, after) {
    const { o, a } = view, row = document.createElement('label');
    row.className = 'etk-snd-row';
    row.innerHTML = `<div class="etk-snd-tx"><b>${name}</b><small>${desc}</small></div>${tickHtml(k === 'keepAlive' ? o.keepAlive !== false : !!o[k], name, 'span')}`;
    row.querySelector('input').addEventListener('change', (e) => { o[k] = e.target.checked; a.save(); after?.(); });
    return row;
}
function drawEtc(view) {
    const parts = [];
    // 아이폰은 탭을 보고 있을 때만 울릴 수 있어 이 두 줄을 두지 않음
    if (!isIOS()) {
        parts.push(optRow(view, 'onlyHidden', '실리태번을 보고 있지 않을 때만 울리기', '다른 탭이나 다른 앱을 볼 때만 울려요'));
        // 휴대폰에서만 하는 일이라(keepOn) 컴퓨터에서는 줄을 두지 않음
        if (isPhone()) parts.push(optRow(view, 'keepAlive', '휴대폰 화면을 꺼도 알림 받기', '답을 받는 동안 브라우저가 멈추지 않게 해요', () => { if (!view.o.keepAlive) keepAudio?.pause(); }));
    }
    const head = headRow('내 알림음 관리');
    const fold = foldItem(head, view.manage, (inner) => manageBox(view, inner));
    pressable(head, () => { view.manage = !view.manage; fold.set(view.manage); });
    parts.push(fold.item);
    view.part('etc').replaceChildren(...parts);
}
// 내 알림음 관리: 올린 파일마다 한 줄(듣기 · 지우기)과 올리기 버튼. 하나도 없으면 없다는 한 줄
function manageBox(view, inner) {
    const files = mySounds();
    inner.append(...(files.length ? files.map(x => fileRow(view, x)) : [noteEl('올린 알림음이 없어요')]));
    const add = document.createElement('div');
    add.className = 'etk-snd-btn';
    add.tabIndex = 0;
    add.setAttribute('role', 'button');
    add.innerHTML = '<i class="fa-solid fa-plus"></i>알림음 파일 올리기';
    pressable(add, () => uploadSounds(view));
    inner.append(add);
}
function fileRow(view, x) {
    const row = document.createElement('div');
    row.className = 'etk-snd-file';
    const icon = (name, label) => `<div class="etk-snd-ic" role="button" tabindex="0" aria-label="${label}"><i class="fa-solid fa-${name}"></i></div>`;
    row.innerHTML = `<span>${esc(x.name)}</span>${icon('play', '듣기')}${icon('trash-can', '지우기')}`;
    const [play, del] = row.querySelectorAll('.etk-snd-ic');
    pressable(play, () => beep(`file:${x.url}`));
    pressable(del, () => removeSound(view, x));
    return row;
}
function removeSound(view, x) {
    const { o, a } = view, value = `file:${x.url}`;
    // 주소로 가려 지움: 설정을 다른 기기 것과 합칠 때 목록이 새 사본으로 바뀌어, 줄이 쥐고 있던 항목과 같은 것인지로는 못 찾을 수 있음
    o.sounds = mySounds().filter(y => y.url !== x.url);
    // 이 소리를 쓰던 알림은 첫 소리로
    for (const k of Object.keys(o.toneFor)) if (o.toneFor[k] === value) delete o.toneFor[k];
    if (o.tone === value) o.tone = 'chime';
    a.save();
    // 서버는 user/files 밖은 지우지 않으므로 그 안의 파일만(옛 형식으로 옮겨 온 다른 주소는 목록에서만 뺌)
    const stored = x.url.match(/^\/user\/files\/(.+)$/)?.[1];
    if (stored) removeUserFile(stored);
    view.redraw();
}
// 여러 파일을 한 번에 고를 수 있음. 3MB 넘는 파일은 빼고 알림
async function uploadSounds(view) {
    const files = await pickFiles('audio/*');
    if (!files.length) return;
    const big = files.filter(x => x.size > 3 * 1024 * 1024);
    if (big.length) toastr.warning(`3MB가 넘어서 뺐어요: ${big.map(x => x.name).join(', ')}`);
    let last = null;
    for (const [n, file] of files.filter(x => !big.includes(x)).entries()) {
        try {
            // 올릴 때마다 새 이름(같은 이름에 덮으면 먼저 올린 알림음이 사라짐). 목록엔 원래 파일 이름
            const url = await saveUserFile(`breeze-sound-${Date.now().toString(36)}${n}.${extOf(file)}`, file);
            mySounds().push({ name: file.name, url });
            last = url;
        } catch (err) { toastr.error(`${file.name}: ${String(err.message || err)}`); }
    }
    view.a.save();
    view.redraw();
    if (last) beep(`file:${last}`);
}

export function options(box, a) {
    api ??= a;
    const o = a.options();
    o.tone ??= 'chime';
    mySounds();
    o.toneFor ??= {};
    box.innerHTML = `<div class="etk-snd">
        <div class="etk-snd-fld etk-snd-top"><span class="etk-snd-lb">전체 크기</span>${rangeHtml(percentOf(o.volume, 0.5), '전체 크기')}</div>
        <div class="etk-snd-sec"><span>언제 울릴까요</span></div><div data-part="main"></div>
        <div class="etk-snd-sec" data-part="ext-head"><span>다른 확장이 일을 끝낼 때도 알리기</span><em data-part="count"></em></div><div data-part="ext"></div>
        <div class="etk-snd-sec"><span>그 밖에</span></div><div data-part="etc"></div>
    </div>`;
    // 이 화면의 상태: 펼친 알림 줄(open) · 확장 더 보기(more) · 내 알림음 관리(manage) · 밖에 보일 확장 줄(front, 한 번 본 줄은 met)
    const view = { a, o, open: new Set(), more: false, manage: false, scanning: true, front: new Set(), met: new Set(), ext: [], extSig: '', part: (name) => box.querySelector(`[data-part="${name}"]`) };
    view.showCount = () => { const n = view.ext.filter(r => isRowOn(o, r)).length; view.part('count').textContent = n ? `${n}개 켜짐` : ''; };
    view.redraw = () => { drawMain(view); drawEtc(view); drawExt(view, true); };
    wireRange(box.querySelector('.etk-snd-top .etk-snd-range'), (v) => { o.volume = v; a.save(); }, () => beep(toneOf('main'), 'main'));
    drawMain(view); drawEtc(view); drawExt(view);
    redrawSeen = () => drawExt(view);
    scanSignals().then(m => { autoSignals = m; view.scanning = false; listenSignals(); drawExt(view); });
}

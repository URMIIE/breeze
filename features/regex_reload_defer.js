// 정규식 칸에서 켜고 끌 때마다 채팅을 다시 읽지 않고, 정규식 칸이 닫힐 때 한 번만.
// 실리태번 정규식 확장은 정규식을 켜고 끄기 · 지우기 · 순서 바꾸기 · 한꺼번에 켜고 끄기를 할 때마다 지금 채팅을 통째로 다시 읽는다
// (regex/index.js saveRegexScript 의 saveSettings 뒤 reloadCurrentChat 등). 채팅이 길면 누를 때마다 서버에서 다시 받고 전부 다시 그려 멈춘다.
// → 정규식 칸 안에서 누른 일로 생긴 다시 읽기만 미뤄 두었다가, 정규식 칸이 화면에서 사라질 때(칸을 접거나 확장 창을 닫음) 한 번 다시 읽는다.
// AI에게 보내는 글에는 미루는 동안에도 바뀐 정규식이 바로 먹는다(보낼 때마다 그때 켜진 정규식을 읽음). 미뤄지는 것은 이미 그려진 메시지의 모양뿐.
//
// 가르는 법: 다시 읽기는 reloadChatMutex.update 가 그 객체의 callback 을 부르는 형식이라 그 callback 을 감싼다.
// 그 스택에서 확장 파일 줄과 SimpleMutex 줄을 건너뛴 첫 줄이 정규식 확장(regex/index.js)이고,
// 마지막으로 누르거나 친 곳이 정규식 칸 안(또는 거기서 연 창: 지울지 묻는 창 · 정규식 편집 창)이고, 그 칸이 지금 보일 때만 미룬다.
// 그 밖(캐릭터 · 프리셋을 열 때 묻는 '정규식 허용', 알림의 '바로 다시 읽기', 다른 확장 · 명령어)은 실리태번 그대로 바로 다시 읽는다.
import { eventSource, event_types, getCurrentChatId, isChatSaving, is_send_press, reloadChatMutex, reloadCurrentChat, saveChatConditional } from '../../../../../script.js';
import { deepStack, firstCoreFile } from '../lib/core_caller.js';
import { wrapMethod } from '../lib/wrap.js';
import { outerOf, isOther } from '../lib/who.js';
// 자리 안 적음: callback(같은 함수를 감싸도 하는 일은 다를 수 있음. 같은 일은 아래 겹침 감지가 봄)
import { restOnce } from '../lib/rest-once.js';
// 겹침 감지:
//   ① 실리태번이 켜진 뒤 한 번, 우리 위에 다시 읽기 callback 을 또 감싼 쪽이 있으면 그 주인이 후보(lib/who.js outerOf, breeze 의 chat_reload_guard 는 null 이라 빠짐)
//   ② 후보가 있을 때만, 정규식 칸의 켜고 끄기(누르면 실리태번이 늘 다시 읽음) 뒤 1초 안에 우리 callback 이 안 불리면 위쪽이 다시 읽기를 막은 것 → 쉼.
//      불렸으면 겹만 있고 같은 일은 아님. 값이 그대로라 다시 읽지 않는 다른 누름과 가르지 못해서 켜고 끄기 스위치만 봄.
//   우리 아래 겹(우리보다 먼저 감싼 쪽)은 우리 callback 부름을 막을 수 없어 판정에 안 씀

const PANEL = '.regex_settings';
const PANEL_BODY = '.regex_settings .inline-drawer-content';
const REGEX_FILE = '/scripts/extensions/regex/index.js';
const MUTEX_FILE = '/util/SimpleMutex.js';
const IDLE_POLL_MS = 500;   // 답을 받는 중이면 끝날 때까지 이 간격으로 봄

let on = false;
let wrap = null;   // reloadChatMutex.callback 을 감싼 것(lib/wrap.js)
let armed = false;   // 마지막으로 누르거나 친 곳이 정규식 칸(또는 거기서 연 창)인지
let pending = null;   // { id } 미뤄 둔 다시 읽기(몇 번을 미뤄도 하나)
let observer = null, checkFrame = 0;
let flushing = false;
let api = null, rival = null, calledAt = 0, misses = 0;
const resting = restOnce(() => api);
const TOGGLES = '.regex-toggle-on, .regex-toggle-off, .disable_regex';
async function findRival() {
    if (!wrap?.covered()) return;
    const w = await outerOf(wrap, 1000).catch(() => null);
    if (isOther(w)) rival = w;
}
function onToggle(e) {
    if (!rival || resting.on || busy() || !getCurrentChatId() || !e.target?.closest?.(PANEL) || !e.target.closest(TOGGLES)) return;
    const at = Date.now();
    setTimeout(() => {
        if (calledAt >= at) misses = 0;
        if (resting.on || calledAt >= at || !on || busy()) return;   // 답을 받는 중이면 다시 읽기를 기다리게만 하는 확장일 수 있음
        if (++misses < 2) return;   // 한 번 안 온 것은 그때만 늦은 것일 수 있음: 두 번 이어 안 올 때만 쉼
        resting.rest('same', { saw: '정규식을 켜거나 꺼도 채팅을 바로 다시 불러오지 않아요.', who: rival });
    }, 1000);
}

// 미뤄 둔 동안 정규식 창 맨 위에 안내 줄과 바로 반영 버튼: 정규식을 켜고 꺼도 채팅이 그대로라 고장처럼 보였음
const NOTE = 'etk-rrd-note';
function showNote() {
    const body = document.querySelector(PANEL_BODY);
    if (!body || body.querySelector(`:scope > .${NOTE}`)) return;
    const note = document.createElement('div');
    note.className = NOTE;
    note.innerHTML = '<span>채팅에는 정규식 창을 닫을 때 반영돼요</span><div class="menu_button etk-rrd-now" tabindex="0">지금 반영</div>';
    note.querySelector('.etk-rrd-now').addEventListener('click', () => flush());
    body.prepend(note);
}
const hideNote = () => document.querySelector(`${PANEL_BODY} > .${NOTE}`)?.remove();
function setPending(value) {
    pending = value;
    if (value) showNote();
    else hideNote();
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const busy = () => is_send_press || isChatSaving || document.body.dataset.generating === 'true';

function panelOpen() {
    const body = document.querySelector(PANEL_BODY);
    if (!body?.isConnected) return false;
    if (body.closest('.drawer-content.closedDrawer')) return false;   // 확장 창을 닫으면 class 가 먼저 바뀌고 display 는 움직임이 끝난 뒤 바뀜
    return body.getClientRects().length > 0;   // 칸을 접으면 slideToggle 끝에 display none
}

function fromRegexExtension() {
    const stack = deepStack().split('\n').filter(line => !line.includes(MUTEX_FILE)).join('\n');
    return firstCoreFile(stack).endsWith(REGEX_FILE);
}

const INPUT_EVENTS = ['pointerdown', 'click', 'input', 'change', 'keydown'];

// 칸 밖을 누르거나 치면 풀림. 실리태번 창(dialog.popup) 안은 그대로 둠: 칸에서 연 창(지울지 묻기)이면 이어서 칸의 일로 봄.
// 정규식 편집 창(.regex_editor)에서 저장한 것은 고친 결과를 바로 봐야 하므로 미루지 않음
function onInput(e) {
    const target = e.target;
    if (target?.closest?.(PANEL)) armed = true;
    else if (target?.closest?.('.popup')?.querySelector('.regex_editor')) armed = false;
    else if (!target?.closest?.('.popup')) armed = false;
}

function shouldDefer() {
    return on
        && armed
        && !!getCurrentChatId()
        && panelOpen()
        && fromRegexExtension();
}

// 미룬 동안만 정규식 칸에서 문서 맨 위까지의 조상들의 class · style 만 봄(확장 창 닫기 = class, 칸 접기 = style)
function watch() {
    if (observer) return;
    const body = document.querySelector(PANEL_BODY);
    if (!body) return;
    observer = new MutationObserver(scheduleCheck);
    for (let el = body; el && el !== document.documentElement; el = el.parentElement) {
        observer.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
    }
}

function unwatch() {
    observer?.disconnect();
    observer = null;
    cancelAnimationFrame(checkFrame);
    checkFrame = 0;
}

function scheduleCheck() {
    if (checkFrame) return;
    checkFrame = requestAnimationFrame(() => {
        checkFrame = 0;
        if (!panelOpen()) flush();
    });
}

// 답을 받는 중 · 저장 중이면 끝날 때까지 기다린 뒤, 고친 것이 날아가지 않게 먼저 저장하고 다시 읽음
// (실리태번 다시 읽기는 clearChat 에서 기다리던 저장을 취소함: 미룬 사이 메시지를 고쳤으면 그게 빠질 수 있어서)
async function flush() {
    unwatch();
    if (!pending || flushing) return;
    flushing = true;
    try {
        while (busy()) await sleep(IDLE_POLL_MS);
        const p = pending;
        setPending(null);
        if (!p || getCurrentChatId() !== p.id) return;   // 그사이 다른 채팅을 열었으면 그 채팅은 이미 지금 정규식으로 그려짐
        await saveChatConditional();
        await reloadCurrentChat();
    } finally {
        flushing = false;
    }
}

// 다른 채팅을 열거나 채팅이 새로 그려지면(CHAT_CHANGED) 그 그림이 이미 지금 정규식을 따름 → 미룬 것 버림
function onChatChanged() {
    if (!pending) return;
    setPending(null);
    unwatch();
}

// reloadChatMutex.update 가 this.callback 을 부르는 자리. 미룰 때는 원래 함수를 안 부르고 바로 끝냄(update 는 기다릴 것이 없어짐)
// 끄고 다시 켜면 못 뗀 옛 층은 그냥 통과해야 해서, 층마다 자기 것이 켜져 있는지 봄
const deferringReload = (prev, live) => function (...args) {
    if (live()) calledAt = Date.now();
    if (live() && !resting.on && shouldDefer()) {
        setPending({ id: getCurrentChatId() });
        watch();
        return Promise.resolve();
    }
    return prev.apply(this, args);
};

export function start(a) {
    api = a;
    // 실리태번이 다시 읽기 장치를 바꾸면 조용히 안 먹지 않게: 시작 실패로 던져 설정 창 칸에 오류로 보이게 함
    if (typeof reloadChatMutex?.callback !== 'function') throw new Error('실리태번의 채팅 다시 불러오기 장치를 찾지 못했어요');
    on = true;
    const w = wrap = wrapMethod(reloadChatMutex, 'callback', (prev) => deferringReload(prev, () => w.active()));
    for (const type of INPUT_EVENTS) document.addEventListener(type, onInput, true);
    eventSource.on(event_types.CHAT_CHANGED, onChatChanged);
    document.addEventListener('click', onToggle, true);
    eventSource.on(event_types.APP_READY, findRival);
}

// 끄면 미뤄 둔 다시 읽기가 있으면 바로 해서(실리태번이 그때 했을 일) 화면을 지금 정규식에 맞춤
export function stop() {
    on = false;
    for (const type of INPUT_EVENTS) document.removeEventListener(type, onInput, true);
    eventSource.removeListener(event_types.CHAT_CHANGED, onChatChanged);
    eventSource.removeListener(event_types.APP_READY, findRival);
    document.removeEventListener('click', onToggle, true);
    rival = null; resting.reset();
    armed = false;
    const all = wrap?.unwrap() ?? true;   // 우리 뒤에 다른 것이 또 감쌌으면 못 뗌 → 새로고침해야 완전히 빠짐
    wrap = null;
    if (pending) flush();
    else unwatch();
    return all;
}

// 채팅을 열면 읽던 자리로.
// 스크롤해 읽는 동안 화면 맨 위에 걸친 메시지와 그 안에서 얼마나 내려갔는지를 브라우저에만 적어 두고(채팅 파일 · 설정은 안 건드림),
// 그 채팅을 다시 열면 그 자리로 옮긴다. 맨 아래에서 읽던 채팅은 실리태번이 맨 아래로 내린 뒤 늦게 길어지는 만큼만 따라 내린다(reading_resume/bottom.js).
// 실리태번은 긴 채팅을 끝의 몇 개만 그리므로, 읽던 메시지가 그보다 앞이면 거기까지 더 그린 뒤 옮긴다.
// 그림 · 카드가 늦게 그려지며 높이가 바뀌므로 자리가 두 번 연속 그대로일 때까지(최대 2초) 다시 맞추고, 그동안은 채팅을 가려 튀는 모습을 감춘다.
// 다른 확장 · 테마가 같은 일을 하면 쉰다(둘이 스크롤을 번갈아 당기지 않게). 채팅이 바뀐 직후 우리가 손대기 전에 한 번만 본다:
// 그쪽이 ‘읽던 자리로 옮기는 중’ 이벤트(chat-reading-resume)를 냈거나, 채팅을 인라인 opacity 로 가려 두었거나, 이미 맨 아래가 아닌 자리로 옮겨 놨으면 그쪽 것.
// 가리기는 우리 클래스로만: 채팅의 인라인 opacity 를 떠 두었다 되돌리면, 다른 코드가 잠깐 가려 둔 값을 원래 값으로 알고 가린 채로 남는다.
// 테마를 바꿀 때도 읽던 자리를 지킨다: 테마가 바뀌면 메시지 높이가 달라지는데 스크롤 값은 그대로라 다른 곳이 보였음.
// 스크롤을 멈추면(0.3초 뒤 한 번) 화면 맨 위 문단과 그 높이를 기억해 두고(메모리에만), 테마 CSS 가 바뀌면 그 문단을 같은 높이로 돌린다.
// 늦게 커지는 그림 · 상태창은 번역 수정 화면과 같은 방식(lib/keep-place.js)으로 몇 초 더 맞춘다. 스크롤하는 동안에는 재지 않는다
// 자리 안 적음: scrollIntoView(겹침을 알아채려고 거는 감시라 실리태번 동작을 바꾸지 않음)
import { eventGroup } from '../lib/events.js';
import { onThemeCss } from '../lib/theme-css.js';
import { createPlace } from '../lib/keep-place.js';
import { proseIn } from '../lib/prose.js';
import { swapIn } from '../lib/wrap.js';
import { createBottomKeeper } from './reading_resume/bottom.js';
import { showMoreMessages } from '../../../../../script.js';

const STORE = 'breeze.reading-positions';
const MAX_CHATS = 300;
let api = null, chat = null, events = null, entries = {};
let userMoved = false, movedKey = null, generating = false, job = null, saveTimer = 0, otherSignal = 0, resting = false;

function load() { try { entries = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch { entries = {}; } }
function persist() {
    const keys = Object.keys(entries);
    if (keys.length > MAX_CHATS) keys.sort((a, b) => entries[a].at - entries[b].at).slice(0, keys.length - MAX_CHATS).forEach(k => delete entries[k]);
    try { localStorage.setItem(STORE, JSON.stringify(entries)); } catch { /* 저장소가 막힌 브라우저 */ }
}

function chatKey() {
    const c = api.ctx();
    const id = c.getCurrentChatId?.();
    if (!id) return null;
    const owner = c.groupId ? `g:${c.groupId}` : `c:${c.characters?.[c.characterId]?.avatar ?? c.characterId}`;
    return `${owner}|${id}`;
}

// 메시지를 알아보는 표시: 번호만으로는 앞 메시지를 지우면 어긋나므로 보낸 시각까지
const stamp = m => `${m?.send_date ?? ''}|${m?.is_user ? 1 : 0}`;

// 읽던 메시지의 지금 번호 맞추기: 그 번호의 메시지가 그대로면 손대지 않고, 앞쪽 메시지를 지워 번호가 당겨졌으면 보낸 시각이 같은 가장 가까운 메시지의 번호로 고친다.
// 전에는 번호와 보낸 시각이 둘 다 맞아야 해서, 읽던 곳보다 앞의 메시지를 하나만 지워도 자리를 잃고 맨 아래로 갔음. 못 찾으면 그대로 둠(전처럼 맨 아래)
function fixId(entry) {
    const list = api.ctx().chat;
    if (!entry || entry.bottom || !entry.stamp || entry.stamp.startsWith('|') || !list?.length || stamp(list[entry.id]) === entry.stamp) return;
    let best = -1;
    for (let i = 0; i < list.length; i++) if (stamp(list[i]) === entry.stamp && (best < 0 || Math.abs(i - entry.id) < Math.abs(best - entry.id))) best = i;
    if (best >= 0) entry.id = best;
}

function capture() {
    const key = chatKey();
    // 채팅을 바꾸는 사이(옛 채팅이 비워지고 새 채팅이 그려지는 동안)에도 스크롤 이벤트가 나옴: 그때 재면 ‘맨 아래’로 덮어써 읽던 자리를 잃음.
    // 그래서 사람이 스크롤한 그 채팅일 때만, 메시지가 그려져 있을 때만 적음
    if (!key || !chat || key !== movedKey || !chat.querySelector(':scope > .mes')) return;
    const atBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 40;
    if (atBottom) { entries[key] = { bottom: true, at: Date.now() }; return schedulePersist(); }
    const top = chat.getBoundingClientRect().top;
    const first = firstShown(chat.querySelectorAll(':scope > .mes'), top);
    if (!first) return;
    const id = Number(first.getAttribute('mesid'));
    entries[key] = { id, stamp: stamp(api.ctx().chat?.[id]), offset: Math.round(top - first.getBoundingClientRect().top), at: Date.now() };
    schedulePersist();
}
// 화면 맨 위에 걸친 첫 메시지(아래 끝이 채팅 칸 위보다 아래인 첫 메시지). 스크롤할 때마다 맨 앞 메시지부터 재면 긴 채팅 아래쪽에서
// 메시지 수만큼 재야 해서, 지난번 찾은 자리부터 앞뒤로 조금만 잰다. 숨긴 메시지(display: none, 크기 0)는 순서를 따질 수 없어 건너뛰고,
// 시작 자리가 숨긴 메시지면 처음부터 잰다(맨 앞부터 재던 것과 같은 답)
let lastIndex = 0;
const hiddenRect = r => r.width === 0 && r.height === 0;
const below = (r, top) => r.bottom > top + 1;
function firstShown(list, top) {
    const n = list.length;
    if (!n) return null;
    let i = Math.min(lastIndex, n - 1);
    const r = list[i].getBoundingClientRect();
    if (hiddenRect(r)) i = 0;
    else if (below(r, top)) {
        // 앞쪽으로 가며 아직 걸친 메시지가 있으면 그쪽이 더 앞
        for (let j = i - 1; j >= 0; j--) {
            const rj = list[j].getBoundingClientRect();
            if (hiddenRect(rj)) continue;
            if (!below(rj, top)) break;
            i = j;
        }
        lastIndex = i;
        return list[i];
    }
    for (; i < n; i++) {
        if (below(list[i].getBoundingClientRect(), top)) { lastIndex = i; return list[i]; }
    }
    return null;
}
function schedulePersist() { clearTimeout(saveTimer); saveTimer = setTimeout(persist, 300); }

let lastCapture = 0, trailing = 0;
// 스크롤하는 동안 매번 재면 긴 답에서 배치 계산을 계속 시켜 느려지므로 0.25초에 한 번 + 마지막 자리
function onScroll() {
    if (!userMoved || job || generating || resting) return;
    const wait = lastCapture + 250 - Date.now();
    clearTimeout(trailing);
    if (wait > 0) { trailing = setTimeout(onScroll, wait); return; }
    lastCapture = Date.now();
    capture();
}

function onGesture(e) {
    if (e.type === 'keydown' && (!/^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/.test(e.key) || e.target?.closest?.('input, textarea, select, [contenteditable]'))) return;
    if (e.type !== 'keydown' && !e.target?.closest?.('#chat')) return;
    userMoved = true;
    movedKey = chatKey();
    finish();   // 자리 맞추는 중에 사람이 움직이면 그 사람 뜻대로
    bottom?.end();
}

// 옮긴 뒤 실리태번이 맨 아래로 한 번 더 내림(채팅을 열 때 늦게 부르는 맨 아래로 이동): 그대로 두면 맨 아래가 한 번 보였다가 돌아왔음.
// 스크롤 이벤트는 화면을 그리기 직전에 오므로, 그때 바로 제자리로 돌려 그 화면이 안 보이게 함(사람이 움직이면 job 이 끝나 손대지 않음)
function holdPlace() {
    if (!job?.jumped || job.lastTop === null) return;
    const mes = chat.querySelector(`:scope > .mes[mesid="${job.entry.id}"]`);
    if (!mes || Math.abs(chat.scrollTop - job.lastTop) < chat.clientHeight / 2) return;
    // scrollTop 을 안 거치는 길(scrollTo, scrollBy, 안쪽 요소의 scrollIntoView)로 옮긴 것: 막 불린 그 호출의 주인을 봄
    if (lastCall && Date.now() - lastCall.at < CALL_MS) { const st = lastCall.stack; lastCall = null; otherPull(st); }
    chat.scrollTop = Math.max(0, chat.scrollTop + mes.getBoundingClientRect().top - chat.getBoundingClientRect().top + job.entry.offset);
}

// 자리를 잡은 뒤 2초 동안은 채팅을 맨 아래로 내리는 것을 그 자리에서 막음: 실리태번은 채팅을 열고 나서 ‘다음 화면 그리기 직전’에 맨 아래로 내리는데,
// 그건 스크롤 이벤트보다 늦게 돌아서 이벤트를 듣고 되돌리면 맨 아래 화면이 한 장 먼저 나갔음(맨 아래로 갔다가 올라옴).
// 채팅 칸의 scrollTop 에 값을 넣는 길을 잠깐 거쳐 가게 해, 읽던 자리에서 반 화면 넘게 벗어나는 값은 읽던 자리로 바꿈. 사람이 움직이면 바로 풂
const protoTop = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
function targetTop() {
    const mes = job && chat.querySelector(`:scope > .mes[mesid="${job.entry.id}"]`);
    return mes ? Math.max(0, protoTop.get.call(chat) + mes.getBoundingClientRect().top - chat.getBoundingClientRect().top + job.entry.offset) : null;
}
function guardOn() {
    if (Object.prototype.hasOwnProperty.call(chat, 'scrollTop')) return;
    Object.defineProperty(chat, 'scrollTop', {
        configurable: true,
        get() { return protoTop.get.call(this); },
        set(v) {
            const t = job?.jumped ? targetTop() : null;
            const far = t !== null && Math.abs(Number(v) - t) > this.clientHeight / 2;
            // 맨 아래로 당기는 것은 읽던 자리로 옮기는 일이 아님(메시지 아래에 무엇을 끼우고 끼우기 전 자리인 맨 아래로 되돌리는 확장).
            // 막기만 하고 겹침으로 세지 않음: 읽던 자리를 기억하는 쪽이면 맨 아래가 아닌 제 자리로 당김
            if (far && Number(v) < this.scrollHeight - this.clientHeight - 2) otherPull(new Error().stack || '');
            protoTop.set.call(this, far ? t : v);
        },
    });
    // 다른 길로 옮기는 것도 볼 수 있게, 그 스택만 남김(옮기기는 막지 않고 holdPlace 가 되돌림)
    const mark = () => { lastCall = { stack: new Error().stack || '', at: Date.now() }; };
    for (const name of ['scrollTo', 'scroll', 'scrollBy']) {
        const base = chat[name];
        if (typeof base !== 'function') continue;
        const slot = swapIn(chat, name, function (...args) { if (slot.active()) mark(); return base.apply(this, args); });
        pathSlots.push([chat, name, slot]);
    }
    const P = Element.prototype, baseInto = P.scrollIntoView;
    const into = swapIn(P, 'scrollIntoView', function (...args) { if (into.active() && chat?.contains(this)) mark(); return baseInto.apply(this, args); });
    pathSlots.push([P, 'scrollIntoView', into]);
}
const CALL_MS = 1500;   // 부드럽게 옮기기는 스크롤 이벤트가 조금 뒤에 옴
let pathSlots = [], lastCall = null;

// 겹침 보기: 막은 값을 같은 자리에서 거듭 넣는 쪽이 다른 확장이나 테마면 그쪽도 읽던 자리로 옮기는 중(둘이 기억한 자리가 다르면 2초 동안 서로 당김).
// 한두 번 당기고 마는 것은 겹침이 아님(메시지 아래에 무엇을 끼우고 끼우기 전 자리로 한 번 되돌리는 확장을 같은 기능으로 잘못 알렸음).
// 그런 당김은 위에서 막기만 함. 실리태번이 맨 아래로 내리는 것은 실리태번 것이라 누구인지 볼 때 걸러짐.
// 채팅을 열 때마다 다른 스택 몇 개까지만 셈(스택마다 따로 세어, 실리태번이 여러 번 내려도 뒤에 온 다른 쪽을 놓치지 않음)
const PULL_CHECKS = 8, PULL_TIMES = 3;
function otherPull(stack) {
    if (!job) return;
    const seen = job.pullSeen ||= new Map();
    if (!seen.has(stack) && seen.size >= PULL_CHECKS) return;
    const times = (seen.get(stack) || 0) + 1;
    seen.set(stack, times);
    if (times !== PULL_TIMES) return;
    const at = job;
    import('../lib/who.js').then(async (who) => {
        const w = await who.fromStack(stack);
        if (!who.isOther(w) || resting) return;
        resting = true;
        api?.rest?.('same', { saw: '채팅을 열면 스크롤 위치가 이미 바뀌어 있어요.', who: w, back: '{who}을 끄고 새로고침하면 다시 작동해요.' });
        if (job === at) finish();
    }).catch(() => {});
}
function guardOff() {
    if (chat && Object.prototype.hasOwnProperty.call(chat, 'scrollTop')) delete chat.scrollTop;
    for (const [obj, name, slot] of pathSlots) {
        // 요소 자신에 얹은 것은 맨 바깥이면 지워서 원래(프로토타입) 것이 보이게
        if (slot.restore() && obj !== Element.prototype && obj[name] === Element.prototype[name]) delete obj[name];
    }
    pathSlots = [];
    lastCall = null;
}

function finish() {
    guardOff();
    if (!job) return;
    clearTimeout(job.timer);
    job = null;
}

// 읽던 메시지가 채팅에는 있는데 아직 안 그려진 앞쪽 메시지면 거기까지 그림.
// 메시지를 붙이는 일은 부른 그 자리에서 끝나고(뒤에 남는 것은 다 그렸다는 이벤트뿐) 그 뒤 바로 자리를 잴 수 있음
const DRAW_MAX = 300;   // 한꺼번에 더 그릴 메시지 수
const firstDrawn = () => Number(chat.querySelector(':scope > .mes')?.getAttribute('mesid'));
/** 읽던 메시지가 너무 앞에 있나: 거기까지 다 그리면 채팅을 열 때마다 화면이 멈추므로, 돌아갈 자리가 없는 채팅으로 봄 */
const tooFar = (entry) => firstDrawn() - entry.id > DRAW_MAX;
function drawUpTo(entry) {
    const firstId = firstDrawn();
    if (!Number.isInteger(firstId) || entry.id >= firstId) return;
    if (stamp(api.ctx().chat?.[entry.id]) !== entry.stamp) return;
    showMoreMessages(firstId - entry.id).catch(() => {});
}

/** 보이는 곳이 마지막 메시지 둘보다 위인가(메시지가 셋보다 적으면 아님) */
function aboveLastTwo() {
    const list = chat.querySelectorAll(':scope > .mes');
    if (list.length < 3) return false;
    return chat.getBoundingClientRect().bottom < list[list.length - 2].getBoundingClientRect().top;
}

function restore() {
    finish();
    userMoved = false;
    movedKey = null;
    if (generating) return;
    const key = chatKey();
    const entry = key && entries[key];
    fixId(entry);
    resting = false;
    if (!entry || entry.bottom || tooFar(entry)) return;
    const opened = Date.now();
    job = { key, entry, until: opened + 2000, lastTop: null, stable: 0, timer: 0, checked: false, jumped: false };
    const tryOnce = () => {
        if (!job || chatKey() !== job.key) return finish();
        if (!job.checked) {
            job.checked = true;
            // 다른 쪽이 옮겼는지: 맨 아래에서 멀고, 보이는 곳이 마지막 메시지 둘보다 위일 때만.
            // 맨 아래까지 거리만 보면, 연 직후 아래쪽 메시지 안의 글(늦게 그려지는 꾸밈)이 늘어난 것도 옮긴 것으로 읽혀 쉬었음
            const far = chat.scrollTop > 0 && chat.scrollHeight - chat.scrollTop - chat.clientHeight > chat.clientHeight * 1.5;
            const moved = far && aboveLastTwo();
            if (otherSignal >= opened - 500 || chat.style.opacity === '0' || (moved && !job.jumped)) {
                resting = true;
                api?.rest?.('same', { saw: otherSignal >= opened - 500 ? '채팅을 열면 읽던 자리로 이미 이동해 있어요.' : chat.style.opacity === '0' ? '채팅을 열면 채팅이 잠깐 가려져요.' : '채팅을 열면 스크롤 위치가 이미 바뀌어 있어요.', who: { kind: 'unknown' }, back: '비슷한 기능이 있는 확장을 끄거나 테마를 바꾼 뒤 새로고침하면 다시 작동해요.' });
                return finish();
            }
            api?.rest?.(null);
        }
        const mes = chat.querySelector(`:scope > .mes[mesid="${entry.id}"]`);
        const msg = api.ctx().chat?.[entry.id];
        if (!mes || stamp(msg) !== entry.stamp) {
            // 아직 안 불러온 옛 메시지면 잠깐 뒤 다시 보고, 그 사이 메시지가 바뀌었으면 그만
            if (!msg && Date.now() < job.until) { job.timer = setTimeout(tryOnce, 200); return; }
            return finish();
        }
        // 한 번만 옮기고 그 뒤는 브라우저에 맡김: 위쪽 그림 · 카드가 늦게 그려져 높이가 바뀌어도 브라우저가 보던 메시지를 제자리에 붙잡아 둠(스크롤 고정).
        // 자주 다시 재고 옮기면 긴 채팅일수록 재는 데 화면이 멈추고 옮길 때마다 덜컥임
        if (!job.jumped) {
            chat.scrollTop = Math.max(0, chat.scrollTop + mes.getBoundingClientRect().top - chat.getBoundingClientRect().top + entry.offset);
            job.jumped = true;
            job.lastTop = Math.round(chat.scrollTop);
            guardOn();
        }
        // 남은 시간 동안은 실리태번이 맨 아래로 크게 내리는 것만 막고(holdPlace) 끝냄
        job.timer = setTimeout(finish, Math.max(0, job.until - Date.now()));
    };
    // 채팅을 가리지 않고, 채팅이 바뀐 이 순간(메시지는 이미 그려져 있고 화면엔 아직 안 나간 때) 바로 그 자리로 옮김:
    // 채팅을 가린 채 기다리면 열 때마다 바탕(검은 화면)이 잠깐 보임.
    drawUpTo(entry);
    const mes = chat.querySelector(`:scope > .mes[mesid="${entry.id}"]`);
    if (mes && stamp(api.ctx().chat?.[entry.id]) === entry.stamp) {
        chat.scrollTop = Math.max(0, chat.scrollTop + mes.getBoundingClientRect().top - chat.getBoundingClientRect().top + entry.offset);
        job.jumped = true;
        job.lastTop = Math.round(chat.scrollTop);
        guardOn();
    }
    // 다른 쪽의 이벤트는 채팅이 바뀐 그 순간(같은 이벤트의 다른 처리기)에 나오므로 다음 차례에 봄
    job.timer = setTimeout(tryOnce, 0);
}

// 채팅을 그리는 동안(메시지가 붙는 그 순간, 화면에 나가기 전) 읽던 메시지가 붙으면 바로 옮김: 채팅이 다 열렸다는 이벤트까지 기다리면
// 그사이 실리태번이 맨 아래로 내린 화면이 한 번 보였다가 돌아왔음. 채팅이 비워지면(다른 채팅으로 바뀜) 다시 볼 준비
let early = null, earlyKey = null, bottom = null;
function onChatChildren() {
    if (!chat.querySelector(':scope > .mes')) { earlyKey = null; return; }
    const key = chatKey();
    if (!key || key === earlyKey || generating) return;
    const entry = entries[key];
    fixId(entry);
    // 돌아갈 자리가 없는 채팅(처음 열거나, 맨 아래에서 읽었거나, 읽던 메시지가 없어졌거나 너무 앞에 있음)은 맨 아래를 지킴
    if (!entry || entry.bottom || tooFar(entry) || stamp(api.ctx().chat?.[entry.id]) !== entry.stamp) {
        // 실리태번 설정에서 자동 스크롤을 껐거나 비주얼 노벨 모드(마지막 메시지 머리로 감)면 맨 아래로 가지 않음
        const power = api.ctx().powerUserSettings;
        if (power?.auto_scroll_chat_to_bottom && !power.waifuMode) bottom?.start(key);
        return;
    }
    bottom?.end();
    const mes = chat.querySelector(`:scope > .mes[mesid="${entry.id}"]`);
    if (!mes) return;
    earlyKey = key;
    restore();
}

// ── 테마를 바꿀 때 읽던 자리 ──
let view = null, viewTimer = 0, keeper = null, unwatchTheme = null, lastCss = null;
function noteView() {
    if (!chat?.querySelector(':scope > .mes')) { view = null; return; }
    const frame = chat.getBoundingClientRect();
    if (chat.scrollHeight - chat.scrollTop - chat.clientHeight < 40) { view = { bottom: true }; return; }
    const mes = firstShown(chat.querySelectorAll(':scope > .mes'), frame.top);
    if (!mes) { view = null; return; }
    const body = mes.querySelector('.mes_text');
    const para = body && proseIn(body).find(el => el.getClientRects().length && el.getBoundingClientRect().bottom > frame.top + 1);
    const el = para && para.getBoundingClientRect().top < frame.bottom ? para : mes;
    view = { el, top: el.getBoundingClientRect().top - frame.top, mesTop: mes.getBoundingClientRect().top - frame.top };
}
const noteViewSoon = () => { clearTimeout(viewTimer); viewTimer = setTimeout(noteView, 300); };
function onThemeChange(css) {
    const first = lastCss === null;
    lastCss = css;
    if (first || !view || !chat || job || generating) return;
    if (view.bottom) { chat.scrollTop = chat.scrollHeight; return; }
    if (!view.el.isConnected) return;
    keeper ??= createPlace(chat);
    const place = keeper.capture(view.el);
    if (!place) return;
    place.top = view.top; place.mesTop = view.mesTop;   // 바뀌기 전 높이로(capture 는 바뀐 뒤 배치로 잼)
    keeper.restore(place);
}

const GESTURES = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
const onOtherSignal = () => { otherSignal = Date.now(); };
function onLeave() { if (userMoved && !job) capture(), persist(); }
function onVisibility() { if (document.visibilityState === 'hidden') onLeave(); }

export function start(a) {
    api = a;
    chat = document.getElementById('chat');
    if (!chat) return;
    load();
    const ev = events = eventGroup(a.ctx());
    ev.on('CHAT_CHANGED', () => { generating = false; if (!(job && job.key === chatKey() && job.jumped)) restore(); bottom?.opened(); });   // 그리는 중에 이미 옮겼으면 그대로
    bottom = createBottomKeeper(chat);
    early = new MutationObserver(onChatChildren);
    early.observe(chat, { childList: true });
    ev.on('GENERATION_STARTED', (type, _opts, dryRun) => { if (dryRun || type === 'quiet') return; onLeave(); generating = true; finish(); bottom?.end(); userMoved = false; });
    ev.on('GENERATION_ENDED', () => { generating = false; });
    ev.on('GENERATION_STOPPED', () => { generating = false; });
    for (const name of ['MESSAGE_SENT', 'MESSAGE_SWIPED', 'MESSAGE_DELETED']) ev.on(name, () => { finish(); bottom?.end(); userMoved = false; });
    for (const g of GESTURES) document.addEventListener(g, onGesture, { capture: true, passive: true });
    chat.addEventListener('scroll', onScroll, { passive: true });
    chat.addEventListener('scroll', noteViewSoon, { passive: true });
    ev.on('CHAT_CHANGED', () => { view = null; noteViewSoon(); });
    unwatchTheme = onThemeCss(onThemeChange);
    chat.addEventListener('scroll', holdPlace, { passive: true });
    window.addEventListener('pagehide', onLeave);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('chat-reading-resume', onOtherSignal);
}

export function stop() {
    finish();
    clearTimeout(trailing);
    events?.off(); events = null;
    for (const g of GESTURES) document.removeEventListener(g, onGesture, true);
    chat?.removeEventListener('scroll', onScroll);
    chat?.removeEventListener('scroll', noteViewSoon);
    clearTimeout(viewTimer); view = null;
    unwatchTheme?.(); unwatchTheme = null; lastCss = null;
    keeper?.stop(); keeper = null;
    chat?.removeEventListener('scroll', holdPlace);
    early?.disconnect(); early = null;
    bottom?.end(); bottom = null;
    window.removeEventListener('pagehide', onLeave);
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('chat-reading-resume', onOtherSignal);
}

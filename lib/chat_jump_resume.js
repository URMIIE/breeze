// 기능 목록에 줄을 두지 않고 breeze 가 켜질 때 늘 같이 돈다(끄고 켤 일이 없는 고침).
// /chat-jump · '이 메시지 맨 위로' 멈춤 해결: 메시지로 부드럽게 스크롤되다(scrollTo · scrollBy smooth) 중간에 멈추는 문제.
// 까닭: 스크롤되는 동안 위쪽 메시지(상태창 등)를 다시 그리며 높이가 바뀌거나 scrollTop 을 다시 넣으면 브라우저가 부드러운 스크롤을 그 자리에서 끝낸다.
//       멈춘 뒤 다시 스크롤하면 '가다 멈춤 → 다시 스크롤'이 버벅임으로 보였다.
// 하는 일: 채팅 칸의 부드러운 스크롤이 '메시지 맨 위로'일 때만 브라우저 대신 직접 스크롤한다.
//   화면이 그려질 때마다 목적지(그 메시지 맨 위)를 다시 재서 한 걸음씩 옮기므로, 도중에 높이가 바뀌어도 멈추지 않고 바뀐 자리로 간다.
//   사용자가 스크롤하거나 누르면 그만둔다. 메시지 맨 위가 아닌 스크롤 · 바로 뛰는 스크롤은 건드리지 않는다.
// 끄는 일이 없어(index.js 가 start 만 부름) 감싼 것을 되돌리는 stop 은 두지 않는다
let chat = null, orig = null, origBy = null, job = null;
const placed = new Set();   // holdAt 이 이미 데려다 놓은 메시지: 같은 곳으로 가는 뒤늦은 부드러운 스크롤은 하지 않음
const USER = ['wheel', 'touchstart', 'keydown', 'mousedown'];
// 스크롤하는 시간: 짧은 거리는 짧게, 먼 거리도 이 안에서 끝냄(정한 값, 잰 값 아님)
const MIN_MS = 300, MAX_MS = 700, MS_PER_PX = 0.1;
// 도착한 뒤에도 위쪽이 다시 그려져 메시지가 밀리면 따라 붙는 시간(정한 값, 잰 값 아님)
const SETTLE_MS = 1000;
// 스크롤 과정 없이 바로 간 뒤(holdAt)에는 더 오래: 멀리 있어 안 그리던 메시지의 코드 블록이 그제야 켜져 3초쯤 뒤에도 위쪽이 커졌다(잰 값)
const HOLD_MS = 5000;

function endJob() {
    if (!job) return;
    cancelAnimationFrame(job.raf);
    for (const t of USER) job.on.removeEventListener(t, endJob, true);
    job = null;
}
// 그 높이에 맨 위가 놓일 메시지
function messageAt(top) {
    const base = chat.getBoundingClientRect().top - chat.scrollTop;
    for (const m of chat.querySelectorAll(':scope > .mes')) if (Math.abs(m.getBoundingClientRect().top - base - top) <= 2) return m;
    return null;
}
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
/** 그 메시지 맨 위가 채팅 칸 맨 위에 오는 scrollTop(채팅 끝을 넘지 않게) */
function targetTop(el) {
    const want = chat.scrollTop + el.getBoundingClientRect().top - chat.getBoundingClientRect().top;
    return Math.min(Math.max(0, want), chat.scrollHeight - chat.clientHeight);
}
function follow(el) {
    endJob();
    const from = chat.scrollTop, began = performance.now();
    const ms = Math.min(MAX_MS, MIN_MS + Math.abs(targetTop(el) - from) * MS_PER_PX);
    job = { raf: 0, on: chat };
    for (const t of USER) chat.addEventListener(t, endJob, { passive: true, capture: true });
    const frame = (now) => {
        if (!job || !el.isConnected) return endJob();
        const p = Math.min(1, (now - began) / ms), to = targetTop(el);
        // instant: 테마 CSS 가 채팅 칸에 scroll-behavior: smooth 를 걸어도 한 걸음이 따로 스크롤되지 않게
        orig.call(chat, { top: p < 1 ? from + (to - from) * ease(p) : to, behavior: 'instant' });
        if (p < 1 || now - began < ms + SETTLE_MS) job.raf = requestAnimationFrame(frame);
        else endJob();
    };
    job.raf = requestAnimationFrame(frame);
}

/**
 * 그 메시지로 스크롤 과정 없이 바로 가서, 돌려준 함수를 부를 때까지(그 뒤 HOLD_MS 더) 그 자리를 지킨다.
 * 옛 메시지를 불러온 /chat-jump 는 다른 확장들의 뒷정리가 다 끝나야 스크롤을 시작해 몇 초를 기다리게 했다. 사용자가 스크롤하거나 누르면 그만두고 다시 끌고 오지 않는다.
 */
export function holdAt(el) {
    if (!orig) { el.scrollIntoView(); return () => {}; }
    endJob();
    placed.add(el);
    let until = Infinity;
    const put = () => { const to = targetTop(el); if (Math.abs(to - chat.scrollTop) > 1) orig.call(chat, { top: to, behavior: 'instant' }); };
    // 메시지가 놓인 자리(채팅 맨 위에서부터)와 채팅 길이: 이것이 그대로인데 스크롤만 바뀌었으면 누가 스크롤한 것이다
    const place = () => `${Math.round(chat.scrollTop + el.getBoundingClientRect().top - chat.getBoundingClientRect().top)} ${chat.scrollHeight}`;
    let top = 0, was = '';
    const note = () => { put(); top = chat.scrollTop; was = place(); };
    note();
    // 채팅 밖(테마의 재생 버튼, 입력창)을 눌러도 놓는다: 오래 지키는 동안 다른 스크롤을 막지 않게
    const mine = job = { raf: 0, on: document };
    for (const t of USER) document.addEventListener(t, endJob, { passive: true, capture: true });
    const frame = (now) => {
        if (job !== mine) return;
        if (!el.isConnected || now > until) return endJob();
        // 코드 블록(iframe) 위에서 스크롤하면 이벤트가 여기로 안 오고, 낱말 찾기 같은 확장은 이동한 뒤 제 자리로 다시 스크롤한다
        if (Math.abs(chat.scrollTop - top) > 1 && place() === was) return endJob();
        note();
        mine.raf = requestAnimationFrame(frame);
    };
    mine.raf = requestAnimationFrame(frame);
    return () => { placed.delete(el); until = performance.now() + HOLD_MS; };
}

// '메시지 맨 위로 부드럽게' 스크롤하는 부름이면 그 메시지, 아니면 null. from: 거리가 어디서부터인지(scrollTo 는 0, scrollBy 는 지금 자리)
function smoothToMessage(args, from) {
    const o = args[0];
    if (args.length !== 1 || !o || typeof o !== 'object' || o.behavior !== 'smooth' || !Number.isFinite(o.top)) return null;
    return messageAt(from + o.top);
}

/**
 * /chat-jump 는 스크롤 과정 없이 바로 간다. 아직 안 불러온 옛 메시지면 채팅에 들어오는 대로 간다.
 * 원래 명령은 부드럽게 스크롤하는데, 지나가는 메시지가 그려지고 코드 블록이 켜지며 화면 배치를 여러 번 다시 계산해
 * 바로 옆 메시지로 가는 데도 1~2초가 걸렸다(테마의 이전, 다음 버튼도 이 명령을 부른다). 옛 메시지는 불러온 뒤 다른 확장들의 뒷정리가 다 끝나야 스크롤을 시작한다
 */
function jumpAtOnce() {
    const command = SillyTavern.getContext().SlashCommandParser?.commands?.['chat-jump'];
    if (!command) return;
    const original = command.callback;
    command.callback = async (args, index) => {
        const id = Number(index), find = () => (Number.isInteger(id) && id >= 0 ? chat.querySelector(`:scope > .mes[mesid="${id}"]`) : null);
        const here = find();
        let release = here ? holdAt(here) : null;
        const come = new MutationObserver(() => {
            const el = find();
            if (!el) return;
            come.disconnect();
            release = holdAt(el);
        });
        if (!here) come.observe(chat, { childList: true });
        try { return await original(args, index); } finally { come.disconnect(); release?.(); }
    };
}

export function start() {
    chat = document.getElementById('chat');
    if (!chat) return;
    jumpAtOnce();
    orig = chat.scrollTo;
    origBy = chat.scrollBy;
    chat.scrollTo = function (...args) {
        const el = smoothToMessage(args, 0);
        if (!el) return orig.apply(this, args);
        if (!placed.has(el)) follow(el);
    };
    chat.scrollBy = function (...args) {
        const el = smoothToMessage(args, chat.scrollTop);
        if (!el) return origBy.apply(this, args);
        follow(el);
    };
}

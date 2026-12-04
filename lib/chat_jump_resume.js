// 기능 목록에 줄을 두지 않고 breeze 가 켜질 때 늘 같이 돈다(끄고 켤 일이 없는 고침).
// /chat-jump · '이 메시지 맨 위로' 멈춤 해결: 메시지로 부드럽게 굴러가다(scrollTo · scrollBy smooth) 중간에 멈추는 문제.
// 까닭: 굴러가는 동안 위쪽 메시지(상태창 등)를 다시 그리며 높이가 바뀌거나 scrollTop 을 다시 넣으면 브라우저가 부드러운 스크롤을 그 자리에서 끝낸다.
//       멈춘 뒤 다시 굴리면 '가다 멈춤 → 다시 굴림'이 버벅임으로 보였다.
// 하는 일: 채팅 칸의 부드러운 스크롤이 '메시지 맨 위로'일 때만 브라우저 대신 직접 굴린다.
//   화면이 그려질 때마다 목적지(그 메시지 맨 위)를 다시 재서 한 걸음씩 옮기므로, 도중에 높이가 바뀌어도 멈추지 않고 바뀐 자리로 간다.
//   사용자가 굴리거나 누르면 그만둔다. 메시지 맨 위가 아닌 스크롤 · 바로 뛰는 스크롤은 건드리지 않는다.
let chat = null, orig = null, origBy = null, wrapped = null, wrappedBy = null, job = null;
const USER = ['wheel', 'touchstart', 'keydown', 'mousedown'];
// 굴리는 시간: 짧은 거리는 짧게, 먼 거리도 이 안에서 끝냄(정한 값, 잰 값 아님)
const MIN_MS = 300, MAX_MS = 700, MS_PER_PX = 0.1;
// 도착한 뒤에도 위쪽이 다시 그려져 메시지가 밀리면 따라 붙는 시간(정한 값, 잰 값 아님)
const SETTLE_MS = 1000;

function endJob() {
    if (!job) return;
    cancelAnimationFrame(job.raf);
    for (const t of USER) chat.removeEventListener(t, endJob);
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
    job = { raf: 0 };
    for (const t of USER) chat.addEventListener(t, endJob, { passive: true });
    const frame = (now) => {
        if (!job || !el.isConnected) return endJob();
        const p = Math.min(1, (now - began) / ms), to = targetTop(el);
        // instant: 테마 CSS 가 채팅 칸에 scroll-behavior: smooth 를 걸어도 한 걸음이 따로 굴러가지 않게
        orig.call(chat, { top: p < 1 ? from + (to - from) * ease(p) : to, behavior: 'instant' });
        if (p < 1 || now - began < ms + SETTLE_MS) job.raf = requestAnimationFrame(frame);
        else endJob();
    };
    job.raf = requestAnimationFrame(frame);
}

// '메시지 맨 위로 부드럽게' 굴리는 부름이면 그 메시지, 아니면 null. from: 거리가 어디서부터인지(scrollTo 는 0, scrollBy 는 지금 자리)
function smoothToMessage(args, from) {
    const o = args[0];
    if (args.length !== 1 || !o || typeof o !== 'object' || o.behavior !== 'smooth' || !Number.isFinite(o.top)) return null;
    return messageAt(from + o.top);
}

export function start() {
    chat = document.getElementById('chat');
    if (!chat) return;
    orig = chat.scrollTo;
    origBy = chat.scrollBy;
    wrapped = function (...args) {
        const el = smoothToMessage(args, 0);
        if (!el) return orig.apply(this, args);
        follow(el);
    };
    wrappedBy = function (...args) {
        const el = smoothToMessage(args, chat.scrollTop);
        if (!el) return origBy.apply(this, args);
        follow(el);
    };
    chat.scrollTo = wrapped;
    chat.scrollBy = wrappedBy;
}
export function stop() {
    endJob();
    if (!chat) return false;
    let clean = true;
    if (chat.scrollTo === wrapped) { delete chat.scrollTo; wrapped = null; } else clean = false;
    if (chat.scrollBy === wrappedBy) { delete chat.scrollBy; wrappedBy = null; } else clean = false;
    return clean;   // false: 다른 코드가 그 위에 덧씌움 → 새로고침해야 완전히 꺼짐
}

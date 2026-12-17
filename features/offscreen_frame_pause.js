// 겹침: 화면 밖이 되는 순간 바깥에 content-visibility 가 이미 걸린 상태창이면 알림(api.rest 'notice').
// 화면 밖 상태창(메시지 안 iframe)의 움직임 멈추기.
// 정규식이나 스크립트 확장이 그리는 상태창은 같은 출처 iframe 이라, 화면 밖으로 스크롤돼 안 보여도 브라우저가 끝없는 CSS 움직임(입자 · 깜빡임 · 빛줄기)을
// 계속 다시 그렸다. 상태창 몇 개만 있어도 가만히 둔 채팅이 CPU 를 40% 가까이 써서, 무엇을 누르든 그 위에서 돌아 느렸다.
// → iframe 이 화면(위아래 반 화면 여유)에서 벗어나면 그 안 문서의 CSS 움직임을 멈추고, 다시 들어오면 그 자리에서 이어서 움직인다.
//   화면에 보이는 상태창은 그대로라 모양은 같다. 상태창이 다시 읽히면(load) 멈춤 표시가 사라지므로 그때 다시 맞춘다.
//   iframe 이 새로 생기는 건 #chat 에 붙는 요소만 보고 안에 iframe 이 있을 때만 일한다(글이 흘러 들어올 때 문서 전체를 다시 찾지 않게).
import { onChatAdded } from '../lib/chat-added.js';
import { styledBy, isCoreOrBuiltIn } from '../lib/who.js';
import { overlapFor, nested } from '../lib/overlap.js';

const PAUSE_ID = 'etk-frame-pause';
const PAUSE_CSS = '*,*::before,*::after{animation-play-state:paused!important}';
let io = null, unwatch = null, chat = null, api = null, noticed = false;
let ov = null;   // 겹침 판정(lib/overlap.js): 채팅을 열기 전에 CSS 규칙만 보고 미리. 미리 본 것은 쉬는 표시만 하고 멈추지는 않음
let seen = new WeakSet();   // 지켜보는 iframe(끄면 비워서 다시 켤 때 있던 것도 다시 지켜본다)
const off = new WeakSet();   // 지금 화면 밖인 iframe

function docOf(frame) { try { return frame.contentDocument; } catch { return null; } }
function setPaused(frame, paused) {
    const doc = docOf(frame);
    if (!doc?.head && !doc?.documentElement) return;
    const had = doc.getElementById(PAUSE_ID);
    if (paused && !had) {
        const s = doc.createElement('style');
        s.id = PAUSE_ID;
        s.textContent = PAUSE_CSS;
        (doc.head || doc.documentElement).append(s);
    } else if (!paused && had) had.remove();
}
function onLoad(e) { const f = e.currentTarget; if (off.has(f)) lookOther(f); setPaused(f, off.has(f)); }
function watch(frame) {
    if (seen.has(frame)) return;
    seen.add(frame);
    frame.addEventListener('load', onLoad);
    io.observe(frame);
}
// 화면 밖이 된 순간, 바깥에서 content-visibility 를 걸어 두었으면 다른 쪽이 같은 일을 하는 것(breeze 는 쉼). 화면 밖이 될 때마다 계산된 값 하나만 봄.
// 안의 움직임이 이미 멈춰 있는지는 보지 않음: 상태창이 스스로 멈춰 둔 움직임(눌러야 도는 것 등)일 수 있어 잘못 쉬었음(1.9.0, 1.9.1)
function lookOther(frame) {
    if (noticed) return;
    const doc = docOf(frame);
    if (!doc || doc.getElementById(PAUSE_ID)) return;
    if (!/^(hidden|auto)$/.test(getComputedStyle(frame).contentVisibility)) { ov?.dropGuess(); return; }
    noticed = true;
    styledBy(frame, 'content-visibility', v => /^(hidden|auto)$/.test(v)).then(w => {
        // 실리태번 본체나 내장 확장(폴더 없음)은 실리태번 기본 동작이라 알리지 않음
        if (isCoreOrBuiltIn(w)) { noticed = false; ov?.dropGuess(); return; }
        api?.rest('notice', { saw: '화면 밖 상태창은 이미 그리지 않고 있어요.', who: w });
    }).catch(() => { noticed = false; });
}
function onIntersect(entries) {
    for (const e of entries) {
        const f = e.target;
        if (e.isIntersecting) off.delete(f); else { if (!off.has(f)) lookOther(f); off.add(f); }
        setPaused(f, !e.isIntersecting);
    }
}

function onAdded(list) {
    for (const m of list) for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.tagName === 'IFRAME') watch(n);
        else if (n.firstElementChild) n.querySelectorAll('iframe').forEach(watch);
    }
}

export function start(a) {
    api = a; noticed = false;
    chat = document.getElementById('chat');
    if (!chat) return;
    io = new IntersectionObserver(onIntersect, { rootMargin: '50% 0px 50% 0px' });
    chat.querySelectorAll('iframe').forEach(watch);
    unwatch = onChatAdded(onAdded);
    ov = overlapFor(a);
    ov.css({ place: '#chat', make: () => nested(['mes', 'mes_block', 'mes_text'], 'iframe'), prop: 'content-visibility', test: v => /^(hidden|auto)$/.test(v), when: () => !noticed },
        (who) => ({ saw: '화면 밖 상태창은 이미 그리지 않고 있어요.', who }));
}

export function stop() {
    ov?.stop(); ov = null;
    unwatch?.(); unwatch = null;
    io?.disconnect(); io = null;
    chat?.querySelectorAll('iframe').forEach(f => { f.removeEventListener('load', onLoad); setPaused(f, false); });
    chat = null;
    seen = new WeakSet();
}

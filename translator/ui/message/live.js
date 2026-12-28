// 번역을 받는 동안의 미리 보기: 다 받은 문단부터 화면에서 번역으로 바꾸고, 아직 기다리는 문단은 원문을 흐리게 둔다.
// 저장된 글은 건드리지 않고 화면에만 그린다. 알림은 job/closed.js 가 준다(요청을 보냄, 문단 하나를 다 받음, 끝남).
//
// 그리는 것은 문단을 다 받았을 때 그 문단 하나뿐이다(글자 조각이 올 때마다 메시지를 다시 그리면 이미 보인 문단까지 새 요소가 되어
// 글이 계속 움직인다). 받는 중인 문단은 건드리지 않는다.
// 화면 문단은 번역을 시작할 때 원문 문단에 맞춰 두고(paragraphs.js alignTo), 그 뒤로는 원문 문단 번호로 찾는다.
// 도중에 다른 기능이 메시지를 다시 그리면 맞춰 둔 요소가 모두 화면에서 사라진다: 새 요소에 다시 맞추고, 그때까지 받은 문단부터 다시 그린다.
// 이야기 문단이 아닌 곳(코드, 스크립트나 정규식이 따로 그린 칸)은 paragraphs.js 가 문단으로 세지 않으므로 건드리지 않는다.
// 문단의 원래 마디는 들고 있다가, 멈추거나 실패하면 그대로 되돌린다. 번역이 붙어 메시지가 다시 그려지면 표시는 요소와 함께 사라진다.
//
// mount(api) → { handle(event), close() }
//   api.bodyOf(id) → Element | null   그 메시지의 본문 요소. 그리면 안 될 때(화면에 없음, 번역이 이미 보이는 중, 글을 고치는 칸이 열림)는 null
//   api.shown(text, id) → string      화면에 글자로 나오는 글만 남긴 글
//   api.clean?(html) → string         허용한 글자 꾸밈 태그만 남긴 HTML
//   api.keepSource?() → boolean       원문을 먼저 보는 보기인가(그러면 받은 문단도 원문 그대로 두고 흐림만 걷는다)
//   api.attach?(el, text, align?) → Element | null   원문 먼저 보기에서 그 문단 아래에 받은 번역을 붙인다(늘 붙는 방식일 때만 붙고, 아니면 null).
//                                     align 은 미리 읽어 둔 그 문단의 글 정렬(없으면 붙일 때 읽는다)
//   api.alignOf?(el) → string         그 문단의 글 정렬

import { proseIn, ownText, alignTo, lightHtml, richHtml, lettersOf, itemLines } from './paragraphs.js';

const WAIT = 'btr-live-wait', GOT = 'btr-live-got';

/** 화면 문단을 원문 문단에 맞춘다 → 원문 문단 번호 → 그 문단을 그린 요소들 */
function placesIn(body, paragraphs) {
    const els = proseIn(body), places = new Map();
    alignTo(els.map(ownText), paragraphs).forEach((at, i) => {
        if (at >= 0) places.set(at, [...(places.get(at) ?? []), els[i]]);
    });
    return places;
}

/** 번역을 시작할 때. waiting 기다리는 문단 번호, got 다 받은 문단(번호 → 번역), here 는 job/closed.js 의 wait 알림에 있는 것 */
const begin = ({ id, sources, here }) => ({ id, sources, here, body: null, shown: [], places: new Map(), kept: new Map(), boxes: new Set(), waiting: new Set(), got: new Map(), watch: null });

const usable = run => Boolean(run.body?.isConnected);

/** 맞춰 둔 요소가 하나도 화면에 없나(아직 안 맞췄거나, 메시지가 통째로 다시 그려졌다) */
const lost = run => !usable(run) || ![...run.places.values()].some(els => els.some(el => el.isConnected));

/** 지금 화면의 본문에 (다시) 맞추고, 그때까지의 흐림과 받은 문단을 그린다. 그릴 수 없으면 그대로 두고 다음 알림이나 다시 그려질 때 또 본다 */
function fit(api, run) {
    if (run.here && run.here() !== run.id) return;   // 다른 채팅에 가 있으면 같은 번호의 메시지가 이 메시지가 아니다
    const body = api.bodyOf(run.id);
    if (!body) return;
    revert(run);
    run.body = body;
    run.shown = run.sources.map(text => api.shown(text, run.id));
    run.places = placesIn(body, run.shown);
    // 정렬은 붙이기 전에 한꺼번에 읽는다: 하나 붙이고 하나 읽으면 그때마다 화면 전체의 모양을 다시 계산해 몇 초씩 멈췄다
    const aligns = new Map();
    if (api.keepSource?.() && api.alignOf) for (const at of run.got.keys()) for (const el of run.places.get(at) ?? []) aligns.set(el, api.alignOf(el));
    dim(run, run.waiting);
    for (const [at, text] of run.got) swap(api, run, { id: run.id, at, text }, aligns);
    observe(api, run);
}

/** 본문이나 채팅의 메시지들이 다시 그려지는지 지켜본다. 다음 알림이 한참 뒤에 오거나 더 오지 않아도 받은 번역이 바로 돌아오게 */
function observe(api, run) {
    run.watch?.stop();
    const chat = run.body.closest('.mes')?.parentElement;
    if (!chat || !globalThis.MutationObserver) return;
    let frame = 0;
    const observer = new MutationObserver(() => {
        if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (lost(run)) fit(api, run); });
    });
    observer.observe(run.body, { childList: true });
    observer.observe(chat, { childList: true });
    run.watch = { stop() { observer.disconnect(); cancelAnimationFrame(frame); } };
}

function dim(run, ats) {
    if (!usable(run)) return;
    for (const at of ats) if (!run.got.has(at)) for (const el of run.places.get(at) ?? []) el.classList.add(WAIT);
}

/**
 * 문단 하나를 번역으로. 한 문단이 화면에서 여러 요소로 그려졌으면(목록 항목들) 원문 줄과 번역 줄을 같은 차례로 짝지어 항목마다 바꾼다.
 * 줄 수가 다르거나 짝을 못 찾은 항목이 있으면(엉뚱한 항목에 넣지 않게) 원문 그대로 밝히기만 한다. 안에 작은 목록이 든 항목도 그대로 둔다.
 * 원문을 먼저 보는 보기면 글은 바꾸지 않고 밝히기만 한다: 번역으로 바꿨다가 끝날 때 원문으로 되돌리면 문단마다 글과 높이가 두 번 바뀐다.
 * 그 보기에서 번역이 늘 붙는 방식이면 받은 번역을 문단 아래에 바로 붙인다(api.attach)
 */
function swap(api, run, { id, at, text }, aligns) {
    const els = (usable(run) ? run.places.get(at) : null) ?? [];
    const shown = api.shown(text, id);
    const put = (el, html) => {
        if (!run.kept.has(el)) run.kept.set(el, [...el.childNodes]);
        el.innerHTML = api.clean && /<[a-z]/i.test(html) ? api.clean(richHtml(html)) : lightHtml(html);
        el.classList.add(GOT);
    };
    const below = (el, html) => { const box = api.attach?.(el, html, aligns?.get(el)); if (box) run.boxes.add(box); };
    const place = api.keepSource?.() ? below : put;
    if (els.length && els.every(el => el.isConnected) && lettersOf(shown)) {
        if (els.length === 1) place(els[0], shown);
        else {
            const lines = els.map(el => (el.querySelector('ul, ol') ? null : itemLines(shown, run.shown[at] ?? '', ownText(el))));
            if (lines.every(line => line && lettersOf(line))) els.forEach((el, i) => place(el, lines[i]));
        }
    }
    for (const each of els) each.classList.remove(WAIT);
}

/** 끝: 흐림을 걷고, 바꿔 둔 문단을 원래 마디로 되돌리고, 문단 아래에 붙여 둔 번역을 걷는다. 메시지가 이미 다시 그려졌으면(번역이 붙음) 옛 요소는 화면에 없어 할 일이 없다 */
function revert(run) {
    for (const els of run.places.values()) for (const el of els) el.classList.remove(WAIT, GOT);
    for (const [el, nodes] of run.kept) if (el.isConnected) el.replaceChildren(...nodes);
    run.kept.clear();
    // 문단 아래에 붙여 둔 번역: 번역이 붙었으면 이미 제 것으로 바뀌어 화면에 없다. 남아 있으면(멈춤, 실패) 걷는다
    for (const box of run.boxes) box.remove();
    run.boxes.clear();
}

export function mount(api) {
    const runs = new Map();   // 메시지 번호 → 받는 중인 미리 보기
    const end = id => { const run = runs.get(id); runs.delete(id); if (run) { run.watch?.stop(); revert(run); } };
    return {
        handle(event) {
            if (event.type === 'end') { end(event.id); return; }
            if (!runs.has(event.id)) { if (event.type !== 'wait') return; runs.set(event.id, begin(event)); }
            const run = runs.get(event.id), wait = event.type === 'wait';
            if (wait) event.ats.forEach(at => run.waiting.add(at)); else run.got.set(event.at, event.text);
            if (lost(run)) fit(api, run);   // 맞추면서 지금 알림의 것까지 그린다
            else if (wait) dim(run, event.ats); else swap(api, run, event);
        },
        close() { for (const id of [...runs.keys()]) end(id); },
    };
}

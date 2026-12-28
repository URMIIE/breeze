// 보기 방식: 메시지 본문의 문단에 다른 쪽 글(번역이 보이면 원문, 원문이 보이면 번역)을 붙여 그린다.
// 저장된 글은 건드리지 않고 화면에만 그린다. 실리태번을 직접 부르지 않고, 넘겨받은 자료로 그리기만 한다.
//
// mount(host, api) → { paint, flush, refresh, close }
//   host  메시지들이 든 요소(#chat). 누름은 여기 하나에서 듣는다. 자리 지키기도 이 요소의 스크롤로 한다
//   api
//     view()                  { main: 'tr' | 'src', when: 'tap' | 'bubble' | 'every' | 'said', keep?: boolean }
//                             main 평소 보이는 글(번역, 원문), when 다른 쪽 글이 보이는 때
//                             (문단을 누르면 아래에, 누르면 말풍선으로, 문단마다 늘, 대사에만 늘)
//                             keep 문단 열어두기(when 이 tap 일 때만): 눌러서 연 칸을 여러 개 두고, 그 문단을 다시 눌러야 닫는다
//     onEdit(hit)             '이 문단 수정'을 눌렀을 때. 그 문단을 고치는 화면을 연다
//     onRedo?(hit)            '이 문단 재번역'을 눌렀을 때. 주면 문단마다 버튼이 하나 더 뜬다
//                             hit = { body, el, at, pair, source, translation }
//                             body 본문 요소, el 문단 요소, at 번역 문단 번호, pair 원문 문단 번호(없으면 -1), source, translation 그 문단의 글
//     busy?(body)             그리면 안 될 때 true(메시지를 고치는 칸이 열려 있을 때)
//     clean?(html)            허용한 글자 꾸밈 태그만 남긴 HTML 을 돌려준다. 주면 문단을 원문으로 바꿀 때 원문의 글자 꾸밈을 살린다
//     skip?                   이야기 문단으로 보지 않을 곳의 선택자(주지 않으면 paragraphs.js 의 SKIP)
//     render?(body, side)     그 메시지를 원문('src')이나 번역문('tr')으로 그린 몸통(화면 밖). 주면 HTML 칸(문단이 아닌 곳)의 글도 누르면 다른 쪽 글이 뜬다
//   paint(body, data, { still })
//     body  메시지 본문 요소(.mes_text)
//     data  { key, source: string[], translation: string[], map: number[] } 또는 null(번역이 없거나 원문으로 바꿔 보는 중: 붙인 것을 뗀다)
//           key 글이 바뀌었는지 가리는 값(원문과 번역문의 지문), source, translation 화면에 글자로 나오는 글만 남긴 문단들(core/shown.js),
//           map[번역 문단 번호] = 원문 문단 번호(없으면 -1). store/pairs.js 의 match 가 주는 짝이다
//     still 읽는 자리를 따로 지키는 쪽이 있을 때 true(번역을 받는 동안: 둘이 같은 변화를 각자 맞추면 화면이 위아래로 오간다)
//   paintDrawn(body, data) → boolean  원문 먼저 보기에서 원문으로 그려진 본문에 글을 바꾸지 않고 붙인다(못 붙이면 false)
//   flush()    미뤄 둔 그리기를 지금 한다
//   refresh()  보기 방식이 바뀌었을 때: 그려 둔 메시지를 전부 다시 그린다
//   close()    붙인 것을 전부 떼고 듣기를 멈춘다
//
// 다시 붙이는 일은 바뀐 메시지에만, 메시지당 한 번:
//   paint 는 모아 뒀다가 다음 화면 그리기 직전에 한 번에 한다(같은 메시지를 여러 번 불러도 마지막 것 하나).
//   글(key)과 보기 방식이 그대로이고 붙여 둔 칸도 그대로 있으면 아무것도 하지 않는다. 다른 기능이 문단 안에 버튼을 끼워
//   글자 마디만 쪼갠 것을 바뀜으로 보고 다시 붙이면, 칸이 새로 생기고 그쪽이 버튼을 또 끼워 서로 끝없이 다시 그린다.
//   여러 메시지는 떼기 전부 → 읽기 전부 → 붙이기 전부(번갈아 하면 읽을 때마다 화면 전체의 모양을 다시 계산한다).

import { proseIn, proseOf, wrapLoose, alignTo, originalFor, ownText, isDialogue, lightHtml, richHtml, lettersOf, SKIP, OURS } from './paragraphs.js';
import { groupedIn, maybeGroup, endsWithLine, withoutLabel, placeIn, placeOf } from './grouped-lines.js';
import { watchSubtree } from '../dom.js';
import { otherSides, piecesIn, lineAt, frameSides, fromValues } from './blocks.js';
import { sideOf } from '../../screen/sides.js';

const BOX = 'btr-view-box', ACTS = 'btr-view-acts', FIXED = 'btr-view-fixed', BUBBLE = 'btr-view-bubble';
const MARKS = `.${FIXED}, [data-btr-swapped]`;
// 문단이나 칸 안에서도 제 할 일이 있는 것들
const BUSY = 'a, button, input, textarea, select, summary, [role="button"]';
// 스크립트가 누름을 받는 표시가 있는 요소(HTML 칸 안의 탭 · 펼치기)
const CONTROL = '[onclick], [tabindex]:not([tabindex="-1"]), label, audio, video';
// iframe 안에 띄우는 칸의 꼴(우리 CSS 가 닿지 않는다). 옅은 바탕 면으로 가른다
const FRAME_BOX = 'display:block;box-sizing:border-box;margin:4px 0 8px;padding:6px 10px;border-radius:8px;'
    + 'background:color-mix(in srgb,currentColor 8%,transparent);line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;cursor:pointer';
const NO_PAIR = '이 문단의 원문을 찾지 못했어요.';
const EDIT = '<button type="button" class="btr-view-act" data-act="edit"><i class="fa-solid fa-pen-to-square"></i>이 문단 수정</button>';
const REDO = '<button type="button" class="btr-view-act" data-act="redo"><i class="fa-solid fa-rotate"></i>이 문단 재번역</button>';

const marksIn = body => body.querySelectorAll(MARKS).length;

// ── HTML 칸(문단으로 세지 않는 곳)의 글 조각
// 조각마다 원문과 번역: 상태창 번역이 써 넣은 것은 screen/sides.js 에, 번역된 답의 HTML 칸은 여기에(blocks.js 로 맞춘 것).
// 원문 먼저 보기에서는 HTML 칸의 조각도 원문으로 바꿔 두고, 누르면 번역이 뜬다
const pieceSides = new WeakMap();   // 글 조각 → { src, tr }
const looked = new WeakSet();       // 맞춰 본 글 조각(짝이 없는 것도). 메시지가 다시 그려지면 새 조각이라 다시 맞춘다
// 글 조각을 보지 않을 곳: 우리 칸, 코드, 따로 그리는 칸(iframe 은 상태창 번역이 써 넣은 것만 본다)
const PIECE_SKIP = `${OURS}, pre, code, iframe, .TH-render, script, style, template, noscript, textarea`;
const PIECE = 'btr-view-piece';
// 칸을 그 요소 안 끝에 넣는 블록(표 칸, 목록 항목): 밖에 넣으면 표 · 목록 꼴이 깨진다
const INSIDE = new Set(['TD', 'TH', 'LI', 'DD', 'DT', 'CAPTION']);
const pairOf = node => sideOf(node) ?? pieceSides.get(node);
// whole: 한 글자씩 쪼개 꾸민 줄은 원문을 한 조각에 몰아 넣는다. 그 조각의 번역문은 한 글자가 아니라 줄 전체
const otherOf = (node, pair) => (node.nodeValue === pair.src ? pair.whole ?? pair.tr : pair.src);
const squashed = text => text.replace(/\s+/g, ' ').trim();
/** 원문 먼저 보기에서 코드 블록 안의 글(HTML 로 그린 화면)도 원문으로 두기로 골랐나(보기 설정의 html: 'src'). 고르지 않으면 번역으로 둔다 */
export const sourceHtml = view => view?.main === 'src' && view?.html === 'src';
const isFixedWhen = (view, text) => view.when === 'every' || (view.when === 'said' && isDialogue(text));

/** 문단에 늘 붙어 있는 칸. 목록 항목의 칸은 항목 안에, 그 밖에는 문단 바로 아래에 붙는다 */
function fixedOf(el) {
    if (placeOf(el)) return placeOf(el).querySelector(`:scope > .${FIXED}`);
    if (el.tagName === 'LI') return el.querySelector(`:scope > .${FIXED}`);
    return el.nextElementSibling?.classList.contains(FIXED) ? el.nextElementSibling : null;
}

/** 화면 문단 하나의 자리: 번역 문단 번호, 원문 문단 번호, 붙일 원문. 아직 번역되지 않은 문단(원문 그대로)은 붙일 것이 없다 */
function slotFor(data, at, own, el) {
    const pair = at < 0 ? -1 : data.map[at] ?? -1;
    const orig = originalFor(data, at, own, el.tagName === 'LI');
    // 화면 글자만 견주면, 다른 기능이 그 문단의 글을 바꿔 그린 때 번역 안 된 문단도 원문과 다르게 보인다: 짝 자료의 글끼리도 견준다
    const same = orig != null && (lettersOf(orig) === lettersOf(own) || lettersOf(data.source[pair]) === lettersOf(data.translation[at]));
    return { at, pair, own, orig: same ? null : orig, same };
}

// 문단을 원문과 번역 사이로 바꿔 끼울 때 넣고 빼는 마디. 같은 #chat 감시를 쓰는 상태창 번역(screen/start.js)이
// 이 바꿈을 메시지가 다시 그려진 것으로 세지 않게 알려 준다(세면 문단을 누를 때마다 그 메시지의 상태창을 다시 입혔다)
const swapNodes = new WeakSet();
const keepSwapNodes = nodes => { for (const node of nodes) swapNodes.add(node); };
/** 보기 방식이 문단을 바꿔 끼울 때 넣거나 뺀 마디인가 */
export const isSwapNode = node => swapNodes.has(node);

/** 문단 자리의 글을 원문으로 바꾼다. 원래 마디는 그대로 들고 있다가 되돌린다(다른 기능이 단 버튼과 듣기가 남게) */
function swap(v, state, el, orig) {
    // 목록 항목은 늘 붙는 칸이 항목 안에 든다: 앞 보기 방식의 칸까지 들고 있으면 새 칸에 그대로 베껴져 두 겹이 됐다
    state.kept.set(el, [...el.childNodes].filter(node => !node.classList?.contains(BOX)));
    keepSwapNodes(el.childNodes);
    el.innerHTML = v.api.clean && /<[a-z]/i.test(orig) ? v.api.clean(richHtml(orig)) : lightHtml(orig);
    keepSwapNodes(el.childNodes);
    el.dataset.btrSwapped = '';
    v.dirty = true;
}

function unswap(v, state) {
    for (const [el, nodes] of state.kept) {
        keepSwapNodes(el.childNodes);
        el.replaceChildren(...nodes);
        delete el.dataset.btrSwapped;
        v.dirty = true;
    }
    state.kept.clear();
}

/** 바탕과 테두리 색을 요소에 직접 건다: 본문 안 모든 요소의 바탕을 !important 로 지우는 꾸밈이 있어도 남게. 색은 view.css 의 두 변수가 정한다 */
function holdColors(el) {
    el.style.setProperty('background-color', 'var(--btr-box-fill)', 'important');
    el.style.setProperty('border-color', 'var(--btr-box-line)', 'important');
}

/**
 * 다른 쪽 글이 든 칸. kind: 'peek' 눌러서 아래에 뜬 것, 'bubble' 말풍선, 'fixed' 늘 붙어 있는 것.
 * 문단(p)이나 div 가 아닌 요소로 만든다: 메시지 글의 대사 줄을 찾아 꾸미는 기능들이 문단과 div 를 대사 한 줄로 세어,
 * 번역 문단과 그 아래 칸을 이어진 대사로 보고 한 묶음으로 쌌다 풀기를 되풀이한다(화면이 끌려간다).
 * voice-bubble: 대사마다 재생 버튼을 다는 기능은 이 클래스 안을 건너뛴다. 칸 안 대사까지 세면 번역문과 원문의 대사 수가 어긋난다.
 */
function makeBox(v, state, el, slot, kind, sign = '') {
    const box = document.createElement('aside'), swapped = state.kept.get(el);
    box.className = `${BOX} btr-view-${kind}${swapped ? ' btr-view-tr' : ''} voice-bubble`;
    if (swapped) box.append(...swapped.map(node => node.cloneNode(true)));
    else if (slot.orig == null) box.textContent = NO_PAIR;
    else box.innerHTML = lightHtml(slot.line ? withoutLabel(slot.orig) : slot.orig);
    holdColors(box);
    v.made.set(box, { el, slot, state, sign });
    return box;
}

function put(v, el, box, align = getComputedStyle(el).textAlign) {
    if (v.lines.has(el)) { placeIn(el)?.append(box); v.dirty = true; return; }
    if (align && align !== 'start' && align !== 'left') box.style.textAlign = align;
    if (box.classList.contains(BUBBLE) || el.tagName === 'LI') el.append(box); else el.after(box);
    v.dirty = true;
}

/**
 * 받는 동안(원문 먼저 보기, 늘 붙는 방식): 다 받은 문단 아래에 그 번역을 붙여 둔다.
 * 번역이 붙어 paintDrawn 이 제 것을 붙일 때 옛것으로 걷힌다(dropOld). 붙지 못하고 끝나면 live.js 가 걷는다
 * @returns {Element | null} 붙였으면 그 요소
 */
function preview(v, el, text, align) {
    const view = v.api.view();
    if (view.main !== 'src' || !isFixedWhen(view, text) || !el.isConnected || fixedOf(el)) return null;
    const box = document.createElement('aside');
    box.className = `${BOX} ${FIXED} btr-view-tr voice-bubble`;
    box.innerHTML = v.api.clean && /<[a-z]/i.test(text) ? v.api.clean(richHtml(text)) : lightHtml(text);
    holdColors(box);
    keepSwapNodes([box]);
    put(v, el, box, align);
    return box;
}

/** 늘 붙는 칸. 붙어 있던 칸의 내용이 그대로면 떼지 않는다(다른 기능이 칸 안에 단 꾸밈이 남게) */
function fix(v, job, state, el, slot, align) {
    const sign = [state.mode, state.kept.has(el) ? state.key : '', slot.at, slot.pair, slot.orig].join('\u0000');
    const had = fixedOf(el), made = had && v.made.get(had);
    if (made?.sign === sign && job.old.has(had)) {
        job.old.delete(had);
        Object.assign(made, { el, slot, state });
        return;
    }
    put(v, el, makeBox(v, state, el, slot, 'fixed', sign), align);
}

const inOrder = (a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);

/**
 * 화면 문단마다 자리를 찾는다. 원문으로 바꿔 둔 문단은 들고 있는 번역 마디의 글로.
 * 묶인 대사(lines)는 문단들 사이 제 차례에 끼워 같이 찾는다: 똑같은 대사가 두 번 나오면 차례로 가려야 한다
 */
function slotsOf(data, els, texts, lines = []) {
    const all = els.map((el, i) => ({ el, text: texts[i], line: false }));
    if (lines.length) { all.push(...lines.map(each => ({ ...each, line: true }))); all.sort(inOrder); }
    const ats = alignTo(all.map(each => each.text), data.translation), slots = new Map(), taken = new Set();
    all.forEach(({ el, text, line }, i) => {
        const at = ats[i];
        if (!line) { slots.set(el, slotFor(data, at, text, el)); return; }
        if (at < 0 || taken.has(at) || !endsWithLine(data.translation[at], el)) return;
        taken.add(at);
        slots.set(el, { ...slotFor(data, at, text, el), line: true });
    });
    return slots;
}

/** 묶인 대사들. 원문을 먼저 보는 보기에서는 문단의 글을 바꿔 그리는데, 묶음은 바꿔 그릴 수 없어 건드리지 않는다 */
const linesFor = (v, body, view) => (view.main === 'src' ? [] : groupedIn(body, v.skip));

/** 앞서 그 대사의 칸이 들어 있던 자리 → 새로 그려진 대사 칸으로 옮긴다(늘 붙는 칸, 눌러서 뜬 칸, 버튼 줄). 옮긴 칸이 가리키는 대사도 바꾼다 */
function moveBoxes(v, state, from, el, slot) {
    const old = from && placeOf(from);
    if (!old?.firstChild) return;
    const place = placeIn(el);
    if (!place) return;
    place.append(...old.childNodes);
    for (const box of place.querySelectorAll(`.${BOX}`)) Object.assign(v.made.get(box), { el, slot, state });
    const moved = v.opened.get(from);
    if (moved) { v.opened.delete(from); v.opened.set(el, moved); el.dataset.btrView = 'picked'; }
}

/** 묶인 대사마다 자리를 적고 늘 붙는 칸을 넣는다. slots 는 slotsOf 가 준 것, 묶음이 새로 그려졌으면 앞 대사 칸의 것을 옮긴다 */
function dressLines(v, body, state, view) {
    const before = new Map();
    for (const [el, slot] of state.lines) before.set(slot.at, el);
    state.lines = new Map([...state.slots].filter(([, slot]) => slot.line));
    for (const [el, slot] of state.lines) {
        v.lines.add(el);
        const from = before.get(slot.at);
        if (from !== el) moveBoxes(v, state, from, el, slot);
        if (slot.orig != null && !fixedOf(el) && isFixedWhen(view, slot.own)) put(v, el, makeBox(v, state, el, slot, 'fixed'));
    }
}

/** 묶음이 새로 그려진 본문들: 묶인 대사의 칸만 다시 넣는다. shadow root 안만 바꾸므로 본문을 지켜보는 쪽을 다시 부르지 않는다 */
function relight(v, bodies) {
    const view = v.api.view(), mode = `${view.main}/${view.when}`;
    const atBottom = v.host.scrollHeight - v.host.scrollTop - v.host.clientHeight < 5;
    v.dirty = false;
    for (const body of bodies) {
        const state = v.painted.get(body), lines = linesFor(v, body, view);
        if (!state || state.mode !== mode || !lines.length || v.api.busy?.(body)) continue;
        const els = proseIn(body, v.skip);
        state.slots = slotsOf(state.data, els, els.map(el => shownTextOf(state, el)), lines);
        dressLines(v, body, state, view);
    }
    if (v.dirty && atBottom) v.host.scrollTop = v.host.scrollHeight;
}

/** 본문에 새 묶음이 붙은 것만 가려낸다 */
function regrouped(v, records) {
    const bodies = new Set();
    for (const { target, addedNodes } of records) {
        if (![...addedNodes].some(maybeGroup)) continue;
        let body = target;
        while (body && body !== v.host && !v.painted.has(body)) body = body.parentElement;
        if (v.painted.has(body)) bodies.add(body);
    }
    if (bodies.size) relight(v, bodies);
}

function clearLines(v, state) {
    for (const el of state?.lines.keys() ?? []) {
        v.lines.delete(el);
        if (placeOf(el)?.firstChild) { placeOf(el).replaceChildren(); v.dirty = true; }
    }
    state?.lines.clear();
}

/**
 * 원문으로 그려진 본문(번역을 받기 전 그대로인 화면)의 문단마다 자리. 화면 글을 원문 문단에 맞추고, 그 원문 문단과 짝인 번역 문단의 자리로 둔다.
 * 자리의 글(own)은 번역 문단의 글이다: 번역 문단을 원문으로 바꿔 둔 것과 같은 형식이 되어, 누르기 · 칸 · 되돌리기를 그대로 쓴다.
 * 한 원문 문단이 화면 요소 여럿(목록 항목들)으로 그려졌거나 번역 문단 여럿과 짝이면 어느 요소에 어느 번역이 가는지 알 수 없다: null
 */
function sourceSlots(data, els, texts) {
    const pairs = alignTo(texts, data.source), slots = new Map(), seen = new Set();
    for (const [i, el] of els.entries()) {
        const pair = pairs[i];
        const ats = pair < 0 ? [] : data.map.flatMap((src, at) => (src === pair ? [at] : []));
        if (ats.length > 1 || (pair >= 0 && seen.has(pair))) return null;
        seen.add(pair);
        const at = ats[0] ?? -1, own = at < 0 ? texts[i] : data.translation[at];
        const same = at >= 0 && lettersOf(own) === lettersOf(texts[i]);
        slots.set(el, { at, pair, own, orig: at < 0 || same ? null : data.source[pair], same });
    }
    return slots;
}

/** 원문이 그려진 문단에 번역 마디를 들려 둔다: 원문으로 바꿔 둔 문단과 같은 상태(글은 그대로, 되돌리면 번역) */
function keepTranslation(v, state, el, slot) {
    const html = v.api.clean && /<[a-z]/i.test(slot.own) ? v.api.clean(richHtml(slot.own)) : lightHtml(slot.own);
    const holder = document.createElement('div');
    holder.innerHTML = html;
    state.kept.set(el, [...holder.childNodes]);
    keepSwapNodes(holder.childNodes);
    el.dataset.btrSwapped = '';
}

const shownTextOf = (state, el) => (state?.kept.has(el) ? state.kept.get(el).map(node => node.textContent).join('') : ownText(el));

/** 글 조각이 이야기 문단(문단 쪽이 맡는 곳) 안에 있나 */
function inProse(node, body, prose) {
    for (let el = node.parentElement; el && el !== body; el = el.parentElement) if (prose.has(el)) return true;
    return false;
}

const proseSet = state => new Set([...state.slots.keys(), ...state.lines.keys()]);

/** 문단 밖에 글이 있나(HTML 칸). 없으면 맞춰 볼 것이 없다 */
const hasPieces = (body, prose) => piecesIn(body, PIECE_SKIP).some(piece => !inProse(piece.node, body, prose));

/**
 * 본문 HTML 칸의 글 조각마다 원문과 번역을 맞춰 적는다. 화면이 번역문으로 그려져 있으면 원문으로 그린 것과,
 * 원문으로 그려져 있으면(원문 먼저 보기에서 받은 그대로 둔 본문) 번역문으로 그린 것과 맞춘다. 문단 안 조각은 문단 쪽 몫이라 적지 않는다
 */
function alignBody(v, body, state) {
    const drawn = Boolean(state.drawn), prose = proseSet(state);
    for (const { node } of piecesIn(body, PIECE_SKIP)) looked.add(node);
    const other = v.api.render?.(body, drawn ? 'tr' : 'src');
    if (!other) return;
    for (const [node, { text, whole }] of otherSides(body, other, PIECE_SKIP)) {
        if (sideOf(node) || inProse(node, body, prose)) continue;
        pieceSides.set(node, drawn ? { src: node.nodeValue, tr: text } : { tr: node.nodeValue, src: text, whole });
    }
}

/** 원문 먼저 보기: 번역문으로 그려진 HTML 칸의 조각을 원문으로 바꿔 둔다(조각의 부모에 표시를 달아 다시 그려졌는지 알게) */
function swapPieces(v, state, body) {
    for (const { node } of piecesIn(body, PIECE_SKIP)) {
        const pair = pieceSides.get(node);
        if (!pair || node.nodeValue !== pair.tr) continue;
        node.nodeValue = pair.src;
        node.parentElement.dataset.btrSwapped = '';
        state.pieces.push(node);
        v.dirty = true;
    }
}

function unswapPieces(v, state) {
    for (const node of state?.pieces ?? []) {
        const pair = pieceSides.get(node);
        if (pair && node.nodeValue === pair.src) node.nodeValue = pair.tr;
        if (node.parentElement) delete node.parentElement.dataset.btrSwapped;
        v.dirty = true;
    }
    if (state) state.pieces = [];
}

/** 누른 자리의 글 조각. 그 조각의 글자 위를 누른 것만(빈 곳을 누르면 가까운 글로 잡히지 않게) */
function pieceAt(doc, { clientX: x, clientY: y }) {
    const caret = doc.caretRangeFromPoint?.(x, y);
    const node = caret ? caret.startContainer : doc.caretPositionFromPoint?.(x, y)?.offsetNode;
    if (node?.nodeType !== 3 || !node.nodeValue.trim()) return null;
    const range = doc.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) ? node : null;
}

/**
 * 눌러서 무언가를 하는 요소인가: 스크립트가 누름을 받는 칸(탭, 펼치기)은 손가락 모양 커서를 단다.
 * 칸 전체를 덮는 것(stop 넓이의 6할 이상)은 눌러도 되는 바탕으로 본다
 */
function clickable(target, stop) {
    const win = stop.ownerDocument.defaultView, room = stop.getBoundingClientRect(), area = Math.max(1, room.width * room.height);
    const control = target.closest(CONTROL);
    if (control && stop.contains(control)) return true;
    for (let el = target; el && el !== stop; el = el.parentElement) {
        if (win.getComputedStyle(el).cursor !== 'pointer') continue;
        const parent = el.parentElement;
        if (parent && parent !== stop && win.getComputedStyle(parent).cursor === 'pointer') continue;
        const r = el.getBoundingClientRect();
        return r.width * r.height < area * 0.6;
    }
    return false;
}

/** 아직 맞춰 보지 않은 본문 조각이면 그 본문을 맞춘다(메시지가 다시 그려져 조각이 새것이어도) */
function ensurePairs(v, node) {
    if (pairOf(node) || looked.has(node)) return;
    let body = node.parentElement;
    while (body && body !== v.host && !v.painted.has(body)) body = body.parentElement;
    const state = v.painted.get(body);
    if (state && !v.api.busy?.(body)) alignBody(v, body, state);
}

/**
 * 줄 조각들의 다른 쪽 글을 잇는다. 화면에서 떨어져 놓인 조각(옆으로 늘어선 칸, 구분선을 사이에 둔 날짜 줄) 사이에는 빈칸을 넣는다:
 * 그냥 이으면 '2025.04.15◷23:57☾Tuesday'처럼 붙는다. 글자에 붙어 있는 조각(굵게 꾸민 낱말)은 그대로 잇는다
 */
function joinLine(nodes, texts) {
    let out = texts[0] ?? '';
    for (let i = 1; i < nodes.length; i++) {
        const text = texts[i];
        if (!/\s$/.test(out) && !/^\s/.test(text) && apart(nodes[i - 1], nodes[i])) out += ' ';
        out += text;
    }
    return out;
}

/** 두 글 조각이 화면에서 떨어져 있나: 다른 줄이거나, 같은 줄에서 글자 크기의 3할 넘게 떨어짐 */
function apart(a, b) {
    const rectOf = (node, last) => { const range = node.ownerDocument.createRange(); range.selectNodeContents(node); const rects = range.getClientRects(); return rects[last ? rects.length - 1 : 0]; };
    const left = rectOf(a, true), right = rectOf(b, false);
    if (!left || !right) return false;
    const size = parseFloat(a.ownerDocument.defaultView.getComputedStyle(a.parentElement).fontSize) || 16;
    const sameRow = right.top < left.bottom && left.top < right.bottom;
    return !sameRow || right.left - left.right > size * 0.3;
}

function pieceBox(v, doc, at, block, text, showsSource) {
    const kind = doc === document && v.api.view().when === 'bubble' ? 'bubble' : 'peek';
    const box = doc.createElement('aside');
    box.className = `${BOX} btr-view-${kind} ${PIECE}${showsSource ? ' btr-view-tr' : ''} voice-bubble`;
    box.textContent = text;
    // iframe 안에는 우리 CSS 가 없다: 칸 꼴을 요소에 직접 단다
    if (doc === document) holdColors(box); else box.style.cssText = FRAME_BOX;
    followLine(box, doc.defaultView, at, block, kind === 'peek');
    return box;
}

/**
 * 칸 글은 누른 줄의 꼴을 따른다(글자색, 글꼴, 기울임, 굵기, 크기는 조금 작게, 정렬). HTML 칸은 제 바탕색과 글꼴을 칠해 두어
 * 화면 테마의 것으로 그리면 줄과 따로 논다. 줄 아래 칸(peek)은 글 폭만큼만 차지하고 줄과 같은 쪽에 붙는다
 */
function followLine(box, win, at, block, fit) {
    const line = win.getComputedStyle(at), align = win.getComputedStyle(block).textAlign;
    for (const key of ['color', 'fontFamily', 'fontStyle', 'fontWeight']) box.style[key] = line[key];
    // 제목 같은 큰 줄을 눌러도 칸 글은 그 화면 본문 크기를 넘지 않는다
    const base = parseFloat(win.getComputedStyle(at.ownerDocument.body).fontSize) || 16, from = parseFloat(line.fontSize) || base;
    const size = Math.min(from * 0.92, base);
    box.style.fontSize = `${size}px`;
    // 글자 간격은 글 크기에 맞춰 줄인다(큰 제목의 넓은 간격을 작은 글에 그대로 쓰면 글자가 흩어진다), 많아야 0.12em
    const spacing = parseFloat(line.letterSpacing);
    if (spacing > 0) box.style.letterSpacing = `${Math.min(spacing * (size / from), size * 0.12)}px`;
    box.style.textAlign = align;
    if (!fit) return;
    Object.assign(box.style, { boxSizing: 'border-box', width: 'fit-content', maxWidth: '100%' });
    if (/center/.test(align)) Object.assign(box.style, { marginLeft: 'auto', marginRight: 'auto' });
    else if (/right|end/.test(align)) box.style.marginLeft = 'auto';
}

/** 칸 자리: 줄이 블록의 전부면 블록 바로 아래(표 칸, 목록 항목은 그 안 끝), 여러 줄 가운데 하나면 그 줄을 끊는 <br> 다음 */
function placePiece(box, { line, block, alone }) {
    const root = block.tagName === 'BODY' || block.classList.contains('mes_text');
    if (box.classList.contains(BUBBLE) || (alone && INSIDE.has(block.tagName))) { block.append(box); return; }
    if (alone && !root) {
        const row = rowOf(block);
        if (!row) { block.append(box); return; }
        fillRow(box, row.parentElement);
        row.after(box);
        return;
    }
    let child = line.nodes.at(-1);
    while (child.parentNode !== block) child = child.parentNode;
    const next = child.nextSibling;
    (next?.nodeName === 'BR' ? next : child).after(box);
}

/**
 * 칸을 바로 뒤에 놓을 요소. 줄을 바꾸지 않는 가로 flex 안에 끼우면 옆 칸이 찌그러지고 화면 밖으로 넘친다: 그 가로줄 전체의 뒤에 놓는다.
 * 본문까지 온통 그런 줄이면 null
 */
function rowOf(block) {
    let at = block;
    for (let parent = at.parentElement; parent; parent = at.parentElement) {
        const style = parent.ownerDocument.defaultView.getComputedStyle(parent);
        if (!/flex/.test(style.display) || /column/.test(style.flexDirection) || style.flexWrap !== 'nowrap') return at;
        if (parent.tagName === 'BODY' || parent.classList.contains('mes_text')) return null;
        at = parent;
    }
    return null;
}

/** 가로로 늘어놓는 칸(flex, grid) 사이에 넣을 때는 한 줄을 다 차지하게 */
function fillRow(box, parent) {
    const style = parent ? parent.ownerDocument.defaultView.getComputedStyle(parent) : null, display = style?.display ?? '';
    // 세로로 쌓는 flex 에 100% 를 주면 높이 100% 가 되어 칸이 길게 늘어난다: 가로로 늘어놓는 flex 만
    if (/flex/.test(display) && !/column/.test(style.flexDirection)) box.style.setProperty('flex', '0 0 100%');
    if (/grid/.test(display)) box.style.setProperty('grid-column', '1 / -1');
}

/** HTML 칸의 줄을 누름: 그 줄의 다른 쪽 글을 아래에. 짝이 있는 조각이 하나도 없으면 false(아무것도 하지 않는다) */
function tapPiece(v, event, doc = document) {
    const node = pieceAt(doc, event);
    if (!node || node.parentElement.closest(PIECE_SKIP)) return false;
    if (doc === document) ensurePairs(v, node);
    const found = lineAt(node, el => el.matches(OURS));
    if (!found || clickable(event.target, doc === document ? found.block.closest('.mes_text') ?? found.block : doc.body)) return false;
    if (doc !== document) {
        const body = bodyOfFrame(v, doc.defaultView?.frameElement);
        if (body) alignWhenRead(v, doc, body, v.painted.get(body));
    }
    const pairs = found.line.nodes.map(pairOf);
    const paired = pairs.some(Boolean);
    const text = paired
        ? squashed(joinLine(found.line.nodes, found.line.nodes.map((n, i) => (pairs[i] ? otherOf(n, pairs[i]) : n.nodeValue))))
        : fromCode(doc, found.line.nodes);
    if (!text) return false;
    const showsSource = paired ? found.line.nodes.some((n, i) => pairs[i] && n.nodeValue === pairs[i].src) : Boolean(frameValues.get(doc)?.drawn);
    const key = found.line.nodes[0], mine = v.opened.has(key);
    if (keeps(v)) closeOne(v, key);
    else closeOpen(v);
    if (mine) return true;
    const box = pieceBox(v, doc, node.parentElement, found.block, text, showsSource);
    placePiece(box, found);
    v.opened.set(key, box);
    v.made.set(box, { el: key, slot: { at: -1, pair: -1 }, state: null, piece: true });
    if (box.classList.contains(BUBBLE)) clipOutside(found.block, true);
    return true;
}

// ── 답 안의 HTML 문서 칸(코드 칸의 HTML 을 따로 그린 iframe). 번역된 답이면 그 안 글도 번역문이다:
// 원문으로 그린 답의 같은 코드 칸을 문서로 읽어 글 조각을 맞춘다
const FRAME_SKIP = `${OURS}, script, style, template, noscript, textarea`;
// 태번 헬퍼가 iframe 으로 그리는 코드 칸과 같은 조건(JS-Slash-Runner src/util/is_frontend.ts)
const isHtmlDoc = text => ['html>', '<head>', '<body'].some(tag => text.includes(tag));
const frameValues = new WeakMap();   // 맞춰 본 iframe 문서 → { from, values, drawn }(맞출 때의 글, 두 쪽 코드의 값, 원문으로 그려졌나. 맞는 코드 칸이 없으면 from 만)

/** 그린 답의 코드 칸 가운데 HTML 문서인 것들의 글 */
const htmlBlocksIn = root => (root ? [...root.querySelectorAll('pre')].map(pre => pre.textContent || '').filter(isHtmlDoc) : []);
const parseDoc = html => new DOMParser().parseFromString(html, 'text/html').body;

/** 메시지의 HTML 문서 칸들(화면에 그려진 쪽과 다른 쪽). 그린 본문마다 한 번만 그린다 */
function blocksOf(v, body, state) {
    if (!state.blocks) {
        const drawn = Boolean(state.drawn);
        state.blocks = { shown: htmlBlocksIn(v.api.render(body, drawn ? 'src' : 'tr')), other: htmlBlocksIn(v.api.render(body, drawn ? 'tr' : 'src')) };
    }
    return state.blocks;
}

/** 이 iframe 이 그린 것이 어느 코드 칸인가: 그 칸의 글 조각이 문서에 가장 많이 든 것(3할 이상) */
function pickBlock(doc, blocks) {
    const seen = new Set(piecesIn(doc.body, FRAME_SKIP).map(piece => piece.text));
    let best = -1, score = 0.3;
    blocks.forEach((html, k) => {
        const texts = piecesIn(parseDoc(html), FRAME_SKIP).map(piece => piece.text);
        const hit = texts.length ? texts.filter(text => seen.has(text)).length / texts.length : 0;
        if (hit >= score) { best = k; score = hit; }
    });
    return best;
}

/** 그린 뒤에 생겼거나 쪼개져 짝이 없는 줄의 다른 쪽 글: 문서 코드의 값에서 찾는다 */
function fromCode(doc, nodes) {
    const { values } = frameValues.get(doc) ?? {};
    return values ? fromValues(joinLine(nodes, nodes.map(node => node.nodeValue)), values) : null;
}

/** iframe 문서의 글 조각을 맞추고, 원문 먼저 보기에서 코드 블록 안의 글을 원문으로 고른 때는 원문으로 바꿔 둔다 */
function alignFrame(v, doc, body, state) {
    // 본문이 새 글로 바뀌기 전에 iframe 이 먼저 읽혔으면 앞 글로 맞춰져 있다: 글이 바뀌면 다시 맞춘다
    const from = `${state.drawn}|${state.key}`;
    if (frameValues.get(doc)?.from !== from) {
        for (const { node } of piecesIn(doc.body, FRAME_SKIP)) pieceSides.delete(node);
        const { shown, other } = blocksOf(v, body, state);
        const k = shown.length === other.length ? pickBlock(doc, shown) : -1;
        frameValues.set(doc, { from });
        if (k >= 0) {
            const drawn = Boolean(state.drawn);
            const { sides, values } = frameSides(doc.body, shown[k], other[k], FRAME_SKIP);
            frameValues.set(doc, { from, values, drawn });
            for (const [node, { text, whole }] of sides) {
                if (sideOf(node)) continue;
                pieceSides.set(node, drawn ? { src: node.nodeValue, tr: text } : { tr: node.nodeValue, src: text, whole });
            }
        }
    }
    if (sourceHtml(v.api.view()) && !state.drawn) swapPieces(v, state, doc.body);
}

/** 본문 안 iframe 문서에도 누름을 듣는다(상태창 번역이 써 넣은 줄, HTML 문서 칸의 글). 그린 뒤에 생기거나 새 문서를 읽은 iframe 은 frameLoaded 가 맡는다 */
function hookFrames(v, body) {
    for (const doc of v.frameDocs.keys()) if (!doc.defaultView) v.frameDocs.delete(doc);   // 화면에서 빠진 iframe 의 문서
    for (const frame of body.querySelectorAll('iframe')) hookFrame(v, frame, body);
}

/**
 * 채팅 안 iframe 이 문서를 다 읽음. iframe 을 만드는 쪽은 메시지가 화면 가까이 왔을 때에야 만들기도 해서, 본문을 그릴 때 한 번 찾는 것으로는 놓친다.
 * load 는 위로 올라오지 않아 내려가는 차례(capture)에 듣는다.
 */
function frameLoaded(v, event) {
    const frame = event.target;
    if (frame?.tagName !== 'IFRAME') return;
    const body = bodyOfFrame(v, frame);
    if (body) hookFrame(v, frame, body);   // 아직 안 그린 본문은 그릴 때 hookFrames 가 찾는다
}

function hookFrame(v, frame, body) {
    let doc = null;
    try { doc = frame.contentDocument; } catch { return; }   // 다른 출처
    if (!doc?.body) return;
    if (!v.frameDocs.has(doc)) {
        const onClick = event => frameClick(v, event, doc);
        doc.addEventListener('click', onClick);
        v.frameDocs.set(doc, onClick);
    }
    const state = v.painted.get(body);
    // 맞추려면 메시지를 두 번(원문, 번역) 다시 그려야 해서 비싸다: iframe 이 읽힐 때마다 하면 채팅을 열 때 화면이 멈췄다.
    // 지금 원문으로 바꿔 두어야 하는 보기에서만 바로 하고, 나머지는 그 iframe 의 글을 처음 누를 때 한다(tapPiece)
    if (state && !state.drawn && sourceHtml(v.api.view())) alignWhenRead(v, doc, body, state);
}

/** 다 읽지 않은 문서는 글이 일부만 있다: 지금 맞추면 나머지 글의 짝을 놓친다. 다 읽으면 frameLoaded 가 다시 온다 */
function alignWhenRead(v, doc, body, state) {
    if (v.api.render && body.isConnected && doc.readyState === 'complete' && !v.api.busy?.(body)) alignFrame(v, doc, body, state);
}

/** 이 iframe 이 든, 그린 본문(아직 안 그렸으면 null) */
function bodyOfFrame(v, frame) {
    let body = frame?.parentElement;
    while (body && body !== v.host && !v.painted.has(body)) body = body.parentElement;
    return v.painted.has(body) ? body : null;
}

function frameClick(v, event, doc) {
    const target = event.target?.nodeType === 1 ? event.target : null;
    if (!target || event.defaultPrevented || !doc.getSelection()?.isCollapsed) return;
    const box = target.closest(`.${BOX}`);
    if (box && v.made.get(box)?.piece) { closeOne(v, v.made.get(box).el); return; }
    if (target.closest(BUSY)) return;
    tapPiece(v, event, doc);
}

function closeActs(v) {
    if (!v.acts) return;
    v.acts.row.remove();
    delete v.acts.box.dataset.on;
    v.acts = null;
}

/** 말풍선이 떠 있는 동안 메시지와 메시지 안쪽 칸이 밖으로 나간 부분을 자르지 않게 한다(그리기를 건너뛰는 메시지와 overflow 가 숨김인 칸은 자른다). 닫으면 원래대로 */
function clipOutside(el, on) {
    for (const [node, name] of [[el.closest('.mes'), 'content-visibility'], [el.closest('.mes_block'), 'overflow']]) {
        if (on) node?.style.setProperty(name, 'visible', 'important');
        else node?.style.removeProperty(name);
    }
}

/** 눌러서 연 칸 하나를 닫는다. 그 칸에 버튼 줄이 떠 있으면 같이 거둔다 */
function closeOne(v, el) {
    const box = v.opened.get(el);
    if (!box) return;
    if (v.acts?.box === box) closeActs(v);
    if (box.classList.contains(BUBBLE)) clipOutside(el.nodeType === 1 ? el : el.parentElement, false);
    box.remove();
    if (el.dataset) delete el.dataset.btrView;
    v.opened.delete(el);
}

/** 눌러서 연 칸을 다 닫는다 */
function closeOpen(v) {
    closeActs(v);
    for (const el of [...v.opened.keys()]) closeOne(v, el);
}

/** 문단 열어두기: 말풍선 말고 모든 방식에서(말풍선은 글 위에 겹쳐 떠서 하나만 띄운다). 늘 보이는 방식에서도 눌러 연 칸(상태창 줄 등)은 남긴다 */
const keeps = v => { const view = v.api.view(); return view.when !== 'bubble' && Boolean(view.keep); };

/** 화면 맨 위쪽에 보이는 문단. 맨 위 점이 문단 사이나 메시지 머리에 걸리면 조금씩 아래를 더 본다(메시지 칸을 잡으면 그 안에 칸이 붙어도 자리가 안 변해 못 지킨다) */
function topParagraph(host) {
    const frame = host.getBoundingClientRect();
    let first = null;
    for (const down of [8, 28, 56, 96]) {
        const hit = document.elementFromPoint(frame.left + frame.width / 2, frame.top + down);
        if (!hit || !host.contains(hit)) continue;
        first ??= hit;
        const para = hit.closest(`.${BOX}`)?.parentElement ?? hit.closest('p, li, h1, h2, h3, blockquote');
        if (para && host.contains(para) && para !== host) return para;
    }
    return first;
}

/** 읽는 자리 지키기: 바닥을 보고 있었으면 바닥에, 아니면 화면 맨 위에 보이던 문단이 같은 자리에 있게 */
function placeKeeper(host) {
    const atBottom = host.scrollHeight > host.clientHeight && host.scrollHeight - host.scrollTop - host.clientHeight < 2;
    const anchor = topParagraph(host), top = anchor?.getBoundingClientRect().top;
    return () => {
        if (atBottom) { host.scrollTop = host.scrollHeight; return; }
        if (!anchor?.isConnected) return;
        const moved = anchor.getBoundingClientRect().top - top;
        if (Math.abs(moved) > 0.5) host.scrollTop += moved;
    };
}

/** 글과 보기 방식이 그대로이고 붙여 둔 칸도 그대로인가 */
function fresh(v, { body, data }, mode) {
    const state = v.painted.get(body);
    if (!state || !data) return !state && !data;
    return state.key === data.key && state.mode === mode && marksIn(body) === state.marks;
}

/** 떼기: 눌러서 뜬 칸, 원문으로 바꾼 문단. 늘 붙는 칸은 다시 쓸 수 있게 두고 적어만 둔다 */
function strip(v, job) {
    const { body } = job, state = v.painted.get(body);
    for (const el of [...v.opened.keys()]) if (body.contains(el.ownerDocument.defaultView?.frameElement ?? el)) closeOne(v, el);   // iframe 안에 연 칸도
    if (v.acts && body.contains(v.made.get(v.acts.box).el)) closeActs(v);
    if (state) unswap(v, state);
    unswapPieces(v, state);
    clearLines(v, state);
    job.old = new Set(body.querySelectorAll(`.${FIXED}`));
    if (job.data) wrapLoose(body, v.skip);
}

/** 읽기: 문단 요소, 글, 정렬. 정렬은 붙이기 전에 한꺼번에 읽는다(칸을 하나 넣고 읽으면 그때마다 화면 전체의 모양을 다시 계산한다) */
function measure(v, job, view) {
    job.els = proseIn(job.body, v.skip);
    job.texts = job.els.map(ownText);
    job.lines = linesFor(v, job.body, view);
    job.aligns = view.when === 'every' || view.when === 'said' ? job.els.map(el => getComputedStyle(el).textAlign) : [];
}

function dropOld(v, job) {
    for (const box of job.old) { box.remove(); v.dirty = true; }
}

/** 붙이기. job.slots 가 있으면 본문이 원문으로 그려져 있어 글은 바꾸지 않는다(sourceSlots) */
function dress(v, job, view, mode) {
    const { body, data } = job;
    if (!data) { dropOld(v, job); v.painted.delete(body); return; }
    const drawnSource = Boolean(job.slots);
    const state = { key: data.key, mode, data, kept: new Map(), slots: job.slots ?? slotsOf(data, job.els, job.texts, job.lines), lines: new Map(), marks: 0, pieces: [], drawn: drawnSource };
    // 원문 먼저 보기에서 코드 블록 안의 글을 원문으로 고른 때: HTML 칸의 조각도 원문으로(문단을 바꿔 끼우기 전에 맞춘다: 번역문으로 그려진 그대로와 견준다)
    if (sourceHtml(view) && !drawnSource && v.api.render && hasPieces(body, proseSet(state))) {
        alignBody(v, body, state);
        swapPieces(v, state, body);
    }
    job.els.forEach((el, i) => {
        const slot = state.slots.get(el);
        if (slot.orig == null) return;
        if (drawnSource) keepTranslation(v, state, el, slot);
        else if (view.main === 'src') swap(v, state, el, slot.orig);
        if (isFixedWhen(view, slot.own)) fix(v, job, state, el, slot, job.aligns[i]);
    });
    dressLines(v, body, state, view);
    dropOld(v, job);
    state.marks = marksIn(body);
    v.painted.set(body, state);
    hookFrames(v, body);
}

function flush(v) {
    cancelAnimationFrame(v.frame);
    v.frame = 0;
    for (const body of v.painted.keys()) if (!body.isConnected) v.painted.delete(body);
    const view = v.api.view(), mode = `${view.main}/${view.when}`;
    const ready = [...v.waiting.values()].filter(job => job.body.isConnected && !v.api.busy?.(job.body));
    const jobs = ready.filter(job => !fresh(v, job, mode));
    // 글은 그대로인데 그리면 안 되는 동안(수정 창) 새로 생긴 iframe
    for (const job of ready) if (job.data && !jobs.includes(job)) hookFrames(v, job.body);
    v.waiting.clear();
    if (!jobs.length) return;
    const keep = jobs.every(job => job.still) ? null : placeKeeper(v.host);
    v.dirty = false;
    for (const job of jobs) strip(v, job);
    for (const job of jobs) if (job.data) measure(v, job, view);
    for (const job of jobs) dress(v, job, view, mode);
    if (v.dirty) keep?.();
}

/**
 * 원문 먼저 보기에서 번역이 막 붙은 본문: 실리태번이 번역문으로 다시 그리게 하지 않고, 지금 그려진 원문 그대로에 붙인다(글 · 높이가 바뀌지 않는다).
 * 화면 문단이 원문 문단과 하나씩 맞지 않으면 붙이지 않는다(false: 부르는 쪽이 평소처럼 다시 그린다)
 */
/**
 * 문단 밖에 글이 있나: 코드 칸 · 카드(iframe) · 정규식 프레임(custom-)에 든 글은 문단으로 세지 않아 번역을 붙일 자리가 없다.
 * 이런 답을 지금 화면에 붙이기만 하면 그 칸이 원문 그대로 남아, 번역이 끝나도 화면에 번역문이 안 보였다. 그때는 다시 그린다(그 칸이 번역문으로 그려짐)
 */
function hasOtherText(body, els, skip) {
    for (const el of body.querySelectorAll(`${skip}, [class*="custom-"]`)) {
        if (el.closest(`.${BOX}, .${ACTS}`)) continue;
        if (el.matches('iframe')) return true;
        if (!el.textContent.trim() || els.some(p => el.contains(p) || p.contains(el))) continue;
        return true;
    }
    return false;
}

function paintDrawn(v, body, data) {
    const view = v.api.view();
    if (view.main !== 'src' || !data || !body.isConnected || v.api.busy?.(body)) return false;
    wrapLoose(body, v.skip);
    const els = proseIn(body, v.skip), texts = els.map(ownText), slots = sourceSlots(data, els, texts);
    if (!slots || hasOtherText(body, els, v.skip)) return false;
    v.waiting.delete(body);
    const job = { body, data, els, texts, slots, old: new Set(body.querySelectorAll(`.${FIXED}`)) };
    job.aligns = view.when === 'every' || view.when === 'said' ? els.map(el => getComputedStyle(el).textAlign) : [];
    const state = v.painted.get(body);
    if (state) unswap(v, state);
    unswapPieces(v, state);
    clearLines(v, state);
    v.dirty = false;
    const keep = placeKeeper(v.host);
    dress(v, job, view, `${view.main}/${view.when}`);
    if (v.dirty) keep();
    return true;
}

function queue(v, body, data, { still = false } = {}) {
    v.waiting.set(body, { body, data, still });
    v.frame ||= requestAnimationFrame(() => flush(v));
}

/** 누른 곳이 든 묶인 대사 */
function lineOf(v, target) {
    let el = target;
    while (el && el !== v.host && !v.lines.has(el)) el = el.parentElement;
    return v.lines.has(el) ? el : null;
}

/** 누른 곳의 문단. 메시지가 다시 그려져 요소가 새것이면 자리를 다시 찾는다 */
function paragraphAt(v, target) {
    const el = lineOf(v, target) ?? proseOf(target);
    let body = el;
    while (body && body !== v.host && !v.painted.has(body)) body = body.parentElement;
    const state = v.painted.get(body);
    if (!state || v.api.busy?.(body)) return null;
    if (!state.slots.has(el)) {
        const els = proseIn(body, v.skip);
        state.slots = slotsOf(state.data, els, els.map(each => shownTextOf(state, each)), linesFor(v, body, v.api.view()));
    }
    const slot = state.slots.get(el);
    return slot && lettersOf(slot.own) ? { el, state, slot } : null;
}

/** 문단을 누름: 다른 쪽 글을 그 아래에(말풍선 방식이면 말풍선으로). 한 번에 하나(문단 열어두기면 여러 개), 다시 누르면 닫는다 */
function toggle(v, { el, state, slot }) {
    const mine = v.opened.has(el);
    if (keeps(v)) closeOne(v, el);
    else closeOpen(v);
    if (mine || fixedOf(el) || slot.same) return;
    const box = makeBox(v, state, el, slot, v.api.view().when === 'bubble' ? 'bubble' : 'peek');
    put(v, el, box);
    el.dataset.btrView = 'picked';
    v.opened.set(el, box);
    if (box.classList.contains(BUBBLE)) clipOutside(el, true);
}

/**
 * 칸을 누름: 버튼 줄을 그 아래에 띄운다. 문단을 누르는 것만으로는 뜨지 않는다(원문만 보고 싶은 사람에게 버튼이 끼어들지 않게).
 * 이미 떠 있으면 버튼 줄만 거둔다. 칸은 남는다.
 */
function toggleActs(v, box) {
    const { slot } = v.made.get(box);
    if (v.acts?.box === box) { closeActs(v); return; }
    if (slot.at < 0) return;
    closeActs(v);
    if (!keeps(v)) for (const [el, open] of [...v.opened]) if (open !== box) closeOne(v, el);
    const row = document.createElement('aside');
    row.className = ACTS;
    // 재번역 버튼은 서술에도 띄운다: 서술은 재번역 창에서 맨 위부터 찾아 내려가야 했다
    row.innerHTML = EDIT + (v.api.onRedo ? REDO : '');
    row.querySelectorAll('.btr-view-act').forEach(holdColors);
    box.dataset.on = '';
    if (box.classList.contains(BUBBLE)) box.append(row); else box.after(row);
    v.acts = { box, row };
}

function act(v, button) {
    const { el, slot, state } = v.made.get(v.acts.box);
    const tell = button.dataset.act === 'redo' ? v.api.onRedo : v.api.onEdit;
    let body = el;
    while (body && !v.painted.has(body)) body = body.parentElement;
    closeActs(v);
    tell?.({ body, el, at: slot.at, pair: slot.pair, source: slot.orig ?? '', translation: state.data.translation[slot.at] ?? '' });
}

function click(v, event) {
    // 묶인 대사의 칸은 shadow root 안이라 누른 곳이 대사 칸으로 알려진다: 안에서 실제로 누른 요소를 본다
    const outer = event.target instanceof Element ? event.target : null;
    const target = outer && v.lines.has(outer) && placeOf(outer) ? event.composedPath()[0] : outer;
    // 글자를 끌어 고른 뒤의 누름은 고른 글을 쓰는 쪽의 몫이다
    if (!target || event.defaultPrevented || !getSelection()?.isCollapsed) return;
    const button = target.closest(`.${ACTS} button`);
    if (button && v.acts) { act(v, button); return; }
    const box = target.closest(`.${BOX}`);
    // 말풍선에서는 버튼 줄이 칸 안에 든다: 버튼 사이 빈 곳을 누른 것은 칸을 누른 것으로 세지 않는다
    // HTML 칸 줄 아래에 띄운 칸은 누르면 닫힌다(고치기 · 재번역 버튼은 이야기 문단에만)
    if (box && v.made.get(box)?.piece) { closeOne(v, v.made.get(box).el); return; }
    if (box && v.made.has(box)) { if (!target.closest(`${BUSY}, .${ACTS}`)) toggleActs(v, box); return; }
    // 링크와 버튼(다른 확장이 문단에 넣은 것도)은 그쪽의 몫이다: 칸을 열지도 닫지도 않는다
    if (target.closest(BUSY)) return;
    const hit = paragraphAt(v, outer);
    if (hit) toggle(v, hit);
    else if (tapPiece(v, event)) return;
    else if (keeps(v)) closeActs(v);
    else closeOpen(v);
}

function clearAll(v) {
    closeOpen(v);
    for (const [body, state] of v.painted) {
        unswap(v, state);
        unswapPieces(v, state);
        clearLines(v, state);
        body.querySelectorAll(`.${FIXED}`).forEach(box => box.remove());
    }
    v.painted.clear();
}

export function mount(host, api) {
    const v = { host, api, skip: api.skip || SKIP, painted: new Map(), waiting: new Map(), made: new WeakMap(), lines: new WeakSet(), opened: new Map(), acts: null, frame: 0, dirty: false, frameDocs: new Map() };
    const onClick = event => click(v, event), onLoad = event => frameLoaded(v, event);
    host.classList.add('btr-view');
    host.addEventListener('click', onClick);
    host.addEventListener('load', onLoad, true);
    // 같은 #chat 감시를 상태창 번역(screen/start.js)과 같이 쓴다
    const stopGroups = watchSubtree(host, records => regrouped(v, records));
    return {
        paint: (body, data, options) => queue(v, body, data, options),
        paintDrawn: (body, data) => paintDrawn(v, body, data),
        preview: (el, text, align) => preview(v, el, text, align),
        flush: () => flush(v),
        refresh() {
            for (const [body, state] of v.painted) v.waiting.set(body, { body, data: state.data, still: false });
            flush(v);
        },
        close() {
            cancelAnimationFrame(v.frame);
            v.waiting.clear();
            stopGroups();
            clearAll(v);
            for (const [doc, onFrameClick] of v.frameDocs) doc.removeEventListener('click', onFrameClick);
            v.frameDocs.clear();
            host.removeEventListener('click', onClick);
            host.removeEventListener('load', onLoad, true);
            host.classList.remove('btr-view');
        },
    };
}

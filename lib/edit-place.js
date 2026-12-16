// 메시지 고치는 칸(실리태번 #curEditTextarea)을 열고 닫을 때 보던 글이 화면의 같은 높이에 남게 한다.
// '세 번 눌러 수정'과 '수정 칸 아래 버튼' 기능이 같이 쓴다. 둘 중 하나라도 켜져 있으면 돈다(useEditPlace 로 세고, 0 이 되면 감시를 뗀다).
//
// 까닭: 실리태번은 고치는 칸을 열 때 본문을 지우고 원문 글을 칸에 넣은 뒤 칸에 초점을 주고 글쇠 자리를 글 끝에 둔다(public/script.js messageEdit).
//       브라우저는 그 글쇠 자리를 보이게 하려고 채팅을 스크롤해서, 긴 메시지면 보던 곳이 화면 밖으로 밀려난다. 실리태번은 마지막 메시지일 때만 스크롤 위치를 되돌린다.
//       저장 · 취소 때는 칸을 지우고 본문을 다시 그리는데, 칸의 글(원문)과 그려진 글은 줄 수가 달라 보던 곳이 위아래로 움직인다.
// 하는 일:
//   열 때    세 번 누른 자리의 글을 원문에서 찾아 글쇠 자리를 그곳에 두고, 그 줄을 누른 높이에 맞춘다. 못 찾으면 글쇠 자리는 실리태번 그대로 두고 높이만.
//            위쪽 연필로 열면 글쇠 자리는 그대로, 화면 맨 위에 보이던 그 메시지의 글(없으면 메시지 첫머리)을 같은 높이에.
//            잠깐 동안 휴대폰 키보드가 올라와 보이는 높이가 줄면 다시 맞춘다(글쇠 줄이 키보드에 가리면 키보드 바로 위로).
//   고치는 중 사람이 스크롤하거나 누르거나 글을 쓰면 바로 그만둔다(고치는 동안의 스크롤은 건드리지 않음).
//   닫을 때  확인 · 취소를 누른 순간 칸의 화면 맨 위에 보이던 원문 줄을 적어 두고, 다시 그려진 본문에서 그 글을 찾아 같은 높이에 둔다.
//            그 뒤 잠깐(번역이 새로 붙거나 상태창이 늦게 커질 때)은 번역 수정 화면과 같은 방식(lib/keep-place.js)으로 지킨다.

import { createPlace } from './keep-place.js';
import { proseIn } from './prose.js';

const NARROW = '(max-width: 768px)';
// 연 뒤 키보드가 다 올라올 때까지 붙잡아 두는 한도(안 잰 값, '고칠 때 화면 고정'과 같은 값)
const OPEN_HOLD_MS = 1200;
// 닫은 뒤 본문이 다시 그려지기를 기다리는 한도(안 잰 값)
const REDRAW_WAIT_MS = 2000;
const STOP_ON = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'input'];
// 본문에서 글자를 찾지 않는 곳: 코드, 접기 제목, 스크립트로 그린 틀
const NOT_TEXT = 'pre, code, summary, iframe, .TH-render, style, script';
// 원문에서 그려지면 사라지거나 바뀌는 글자(마크다운 · 태그 표시)
const MARKUP = /[*_~`<>[\]#\\|\n]/;
const SAMPLE = 24;

let users = 0, chat = null, place = null;
let pending = null;   // 열기 직전에 적어 둔 자리: { id, kind: 'tap' | 'pencil', y, before, after, ratio, mesTop }
let openRun = null, closeWatch = null;
let tapped = null;   // 세 번 눌러 연 칸에서 맞춘 줄: { ta, offset, chatTop, taTop }(맞춘 뒤의 채팅 · 칸 스크롤 자리)

const narrow = () => window.matchMedia(NARROW).matches;
const breezeApi = () => globalThis[Symbol.for('breeze.api')];

// ───────── 고치는 칸 안의 글 자리 재기 ─────────
// 칸과 같은 글꼴 · 폭으로 보이지 않는 사본을 만들어, 글의 몇째 글자가 칸 안에서 몇 px 아래에 있는지 잰다.
const COPY_STYLES = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'letterSpacing', 'wordSpacing', 'lineHeight', 'textTransform', 'textIndent', 'tabSize', 'wordBreak', 'overflowWrap', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'direction'];

function makeCopy(ta) {
    const style = getComputedStyle(ta);
    const div = document.createElement('div');
    for (const key of COPY_STYLES) div.style[key] = style[key];
    const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    Object.assign(div.style, {
        position: 'absolute', left: '-10000px', top: '0', visibility: 'hidden', border: '0', boxSizing: 'content-box',
        whiteSpace: 'pre-wrap', width: `${ta.clientWidth - padX}px`,
    });
    if (style.overflowWrap === 'normal') div.style.overflowWrap = 'break-word';
    document.body.append(div);
    return div;
}

/** 칸의 글 offset 자리 줄의 윗변이 칸 안쪽 맨 위에서 몇 px 아래인가 */
function lineTopIn(ta, offset) {
    const div = makeCopy(ta), mark = document.createElement('span');
    div.append(ta.value.slice(0, offset));
    mark.textContent = ta.value.slice(offset, offset + 1) || '.';
    div.append(mark);
    const top = mark.offsetTop;
    div.remove();
    return top;
}

/** 칸 안쪽 맨 위에서 y px 아래 줄(또는 그 다음 줄)의 첫 글자 자리. 빈 줄은 건너뛴다 */
function offsetBelow(ta, y) {
    const div = makeCopy(ta);
    div.textContent = ta.value;
    const node = div.firstChild, range = document.createRange(), base = div.getBoundingClientRect().top;
    const topOf = (i) => { range.setStart(node, i); range.setEnd(node, i + 1); const r = range.getClientRects()[0]; return r ? r.top - base : -Infinity; };
    const chars = [];
    for (let i = 0; i < ta.value.length; i++) if (ta.value[i] !== '\n') chars.push(i);
    let lo = 0, hi = chars.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (topOf(chars[mid]) >= y - 1) hi = mid; else lo = mid + 1;
    }
    div.remove();
    return lo < chars.length ? chars[lo] : ta.value.length;
}

/** 칸 안쪽 맨 위의 화면 높이(칸 안에서 스크롤됐으면 그만큼 위) */
function textTop(ta) {
    return ta.getBoundingClientRect().top + parseFloat(getComputedStyle(ta).borderTopWidth) - ta.scrollTop;
}

function lineHeightOf(el) {
    const style = getComputedStyle(el), lh = parseFloat(style.lineHeight);
    return Number.isFinite(lh) ? lh : parseFloat(style.fontSize) * 1.5;
}

/** 채팅 칸 가운데 지금 보이는 위 · 아래 높이(키보드에 가린 아래쪽은 뺌) */
function visibleBand() {
    const r = chat.getBoundingClientRect(), vv = window.visualViewport;
    return {
        top: Math.max(r.top, vv ? vv.offsetTop : 0),
        bottom: Math.min(r.bottom, vv ? vv.offsetTop + vv.height : window.innerHeight),
    };
}

// ───────── 그려진 글과 원문 사이에서 같은 자리 찾기 ─────────
function caretAt(x, y) {
    if (document.caretPositionFromPoint) {
        const p = document.caretPositionFromPoint(x, y);
        return p ? { node: p.offsetNode, offset: p.offset } : null;
    }
    const r = document.caretRangeFromPoint?.(x, y);
    return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

/** 본문의 글자 마디들(코드 · 틀 안은 뺌)과 이어 붙인 글 */
function textNodesOf(body) {
    const nodes = [], starts = [];
    let all = '';
    const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
        acceptNode: n => (n.parentElement?.closest(NOT_TEXT) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        nodes.push(n); starts.push(all.length); all += n.data;
    }
    return { nodes, starts, all };
}

/** 글 안의 key 자리 가운데 ratio(전체 길이에 대한 비율)에 가장 가까운 것. 없으면 -1 */
function nearestHit(text, key, ratio) {
    let best = -1, gap = Infinity;
    for (let at = text.indexOf(key); at >= 0; at = text.indexOf(key, at + 1)) {
        const d = Math.abs(at / Math.max(1, text.length) - ratio);
        if (d < gap) { best = at; gap = d; }
    }
    return best;
}

/** 그려진 글의 누른 자리 앞뒤 글로 원문 속 자리를 찾는다. 앞뒤를 길게 잡아 못 찾으면 줄여 가며 */
function findInSource(source, at) {
    for (const k of [SAMPLE, 16, 10, 6, 3]) {
        const before = at.before.slice(-k), after = at.after.slice(0, k);
        if ((before + after).trim().length < 3) continue;
        const hit = nearestHit(source, before + after, at.ratio);
        if (hit >= 0) return hit + before.length;
    }
    return -1;
}

/** 원문 offset 부터 그려져도 그대로 나오는 글 한 토막(3글자 이상)과 그 시작 자리 */
function plainRunFrom(source, offset) {
    for (let i = offset; i < Math.min(source.length, offset + 400); i++) {
        if (MARKUP.test(source[i])) continue;
        let end = i;
        while (end < source.length && end - i < SAMPLE && !MARKUP.test(source[end])) end++;
        if (source.slice(i, end).trim().length >= 3) return { at: i, text: source.slice(i, end) };
        i = end;
    }
    return null;
}

// ───────── 열 때 ─────────
/** 세 번 누른 자리를 적고 실리태번의 연필을 대신 누른다. 칸이 안 열렸으면(삭제 모드 등) 적은 것을 버린다 */
export function openAt(mes, x, y) {
    const pencil = mes.querySelector('.mes_edit');
    if (!pencil) return;
    noteTap(mes, x, y);
    pencil.click();
    if (!mes.querySelector('#curEditTextarea')) pending = null;
}

/** 누른 자리의 글을 적는다. 고치는 칸이 열리기 전에 부른다(열리면 그려진 글이 없어짐) */
function noteTap(mes, x, y) {
    const body = mes.querySelector('.mes_text');
    const hit = caretAt(x, y);
    pending = { id: Number(mes.getAttribute('mesid')), kind: 'tap', y, mesTop: mes.getBoundingClientRect().top };
    if (!body || !hit || hit.node.nodeType !== Node.TEXT_NODE || !body.contains(hit.node) || hit.node.parentElement.closest(NOT_TEXT)) return;
    const range = document.createRange();
    range.setStart(hit.node, Math.min(hit.offset, hit.node.data.length));
    const rect = range.getClientRects()[0] || hit.node.parentElement.getBoundingClientRect();
    const { nodes, starts, all } = textNodesOf(body);
    const index = nodes.indexOf(hit.node);
    Object.assign(pending, {
        y: rect.top,
        before: hit.node.data.slice(0, hit.offset),
        after: hit.node.data.slice(hit.offset),
        ratio: index >= 0 ? (starts[index] + hit.offset) / Math.max(1, all.length) : 0.5,
    });
}

/** 연필로 열 때: 화면 맨 위에 보이는 그 메시지의 글(메시지 첫머리가 보이면 첫머리)을 적는다 */
function notePencil(mes) {
    const band = visibleBand(), body = mes.querySelector('.mes_text');
    pending = { id: Number(mes.getAttribute('mesid')), kind: 'pencil', mesTop: mes.getBoundingClientRect().top };
    const box = body?.getBoundingClientRect();
    if (!box || box.top >= band.top) return;
    const { nodes, starts, all } = textNodesOf(body);
    // 화면 맨 위 줄에서 글자가 있는 첫 자리(줄 사이 빈 곳이면 조금씩 내려가며)
    for (let y = band.top + 4; y < Math.min(band.bottom, box.bottom); y += 8) {
        const hit = caretAt(box.left + 12, y);
        const index = hit ? nodes.indexOf(hit.node) : -1;
        if (index < 0) continue;
        const range = document.createRange();
        range.setStart(hit.node, 0);
        const rect = range.getClientRects()[0];
        if (!rect) continue;
        // 그 마디의 첫 글자부터 찾는다(줄 가운데보다 마디 첫머리가 원문과 더 잘 맞음)
        Object.assign(pending, { y: rect.top, before: '', after: hit.node.data, ratio: starts[index] / Math.max(1, all.length) });
        return;
    }
}

function stopOpen() {
    if (!openRun) return;
    chat.removeEventListener('scroll', openRun.pin);
    openRun.ta.removeEventListener('scroll', openRun.pin);
    window.visualViewport?.removeEventListener('resize', openRun.resized);
    window.removeEventListener('resize', openRun.resized);
    for (const type of STOP_ON) window.removeEventListener(type, stopOpen, true);
    clearTimeout(openRun.timer);
    openRun = null;
}

/**
 * 칸 안의 rel(px) 줄을 화면 높이 want 에 둔다. 실리태번 고치는 칸은 높이 한도(화면의 75%)가 있어 긴 글은 칸 안에서 스크롤된다:
 * 먼저 채팅을 조금만 스크롤해 칸의 보이는 부분이 그 높이를 덮게 하고, 칸 안을 스크롤해 줄을 맞춘 뒤, 칸 안에서 못 채운 만큼 채팅을 스크롤한다.
 */
function placeLine(ta, rel, want, lh) {
    const border = parseFloat(getComputedStyle(ta).borderTopWidth), inside = ta.clientHeight;
    let box = ta.getBoundingClientRect();
    const boxTop = Math.min(Math.max(box.top, want - border - Math.max(0, inside - lh)), want - border);
    if (Math.abs(box.top - boxTop) > 1) { chat.scrollTop += box.top - boxTop; box = ta.getBoundingClientRect(); }
    const most = Math.max(0, ta.scrollHeight - inside);
    ta.scrollTop = Math.min(most, Math.max(0, rel - (want - box.top - border)));
    const left = box.top + border + rel - ta.scrollTop - want;
    if (Math.abs(left) > 1) chat.scrollTop += left;
}

/** 칸 안의 offset 줄을 화면 높이 y 에 두고 잠깐 지킨다. keepCaret: 글쇠 줄이 키보드에 가리면 키보드 바로 위로 */
function holdOpen(ta, offset, y, keepCaret) {
    stopOpen();
    let rel = lineTopIn(ta, offset);
    const lh = lineHeightOf(ta);
    const pin = () => {
        if (!ta.isConnected) return stopOpen();
        const band = visibleBand();
        let want = y;
        if (keepCaret && want > band.bottom - 2 * lh) want = band.bottom - 2 * lh;
        if (want < band.top) want = band.top;
        if (Math.abs(textTop(ta) + rel - want) > 1) placeLine(ta, rel, want, lh);
        if (tapped?.ta === ta) Object.assign(tapped, { chatTop: chat.scrollTop, taTop: ta.scrollTop });
    };
    // 폭이 바뀌면(휴대폰을 돌림) 줄바꿈이 달라지므로 다시 잰다
    const resized = () => { rel = lineTopIn(ta, offset); pin(); };
    openRun = { ta, pin, resized, timer: setTimeout(stopOpen, OPEN_HOLD_MS) };
    chat.addEventListener('scroll', pin, { passive: true });
    ta.addEventListener('scroll', pin, { passive: true });
    window.visualViewport?.addEventListener('resize', resized);
    window.addEventListener('resize', resized);
    // 칸을 연 손짓은 이미 끝났으므로 그 뒤의 새 손짓만 셈
    for (const type of STOP_ON) window.addEventListener(type, stopOpen, { capture: true, passive: true });
    pin();
}

/** 칸이 열린 직후(실리태번이 글쇠 자리를 글 끝에 둔 뒤) 적어 둔 자리로 */
function placeOpened(ta, was) {
    const source = ta.value;
    const found = was.after === undefined ? -1 : findInSource(source, was);
    if (was.kind === 'tap') {
        if (found >= 0) {
            ta.setSelectionRange(found, found);
            tapped = { ta, offset: found };
            holdOpen(ta, found, was.y, true);
            return;
        }
        // 못 찾으면 글쇠 자리는 실리태번 그대로, 누른 높이에는 비율로 어림한 줄
        if (was.ratio !== undefined) return holdOpen(ta, Math.round(was.ratio * source.length), was.y, false);
    } else if (found >= 0) {
        return holdOpen(ta, found, was.y, false);
    }
    // 메시지 첫머리를 열기 전 높이에
    const mes = ta.closest('.mes');
    if (mes) holdOpen(ta, 0, was.mesTop + textTop(ta) + lineTopIn(ta, 0) - mes.getBoundingClientRect().top, false);
}

function onFocusIn(e) {
    const ta = e.target;
    if (!(ta instanceof HTMLTextAreaElement) || ta.id !== 'curEditTextarea' || !pending) return;
    const was = pending;
    pending = null;
    const mes = ta.closest('.mes');
    if (!mes || Number(mes.getAttribute('mesid')) !== was.id) return;
    // 초점 신호는 실리태번이 글쇠 자리를 글 끝에 두기 전에 온다 → 그 일이 끝난 뒤에
    queueMicrotask(() => { if (ta.isConnected) placeOpened(ta, was); });
}

// ───────── 닫을 때 ─────────
function stopClose() {
    if (!closeWatch) return;
    closeWatch.observer.disconnect();
    clearTimeout(closeWatch.timer);
    closeWatch = null;
}

/** 확인 · 취소를 누른 순간: 칸의 화면 맨 위에 보이는 원문 줄을 적는다 */
function noteClose(ta) {
    const kept = tapped?.ta === ta && Math.abs(chat.scrollTop - tapped.chatTop) <= 1 && Math.abs(ta.scrollTop - tapped.taTop) <= 1 ? tapped : null;
    tapped = null;
    // 세 번 눌러 연 뒤 스크롤하지 않았으면 그때 맞춘 줄(누른 줄)을 지금 높이 그대로: 맨 위 줄로 다시 고르면 그 줄의 칸 속 높이와 그려진 높이가 달라 몇 px 어긋났음
    if (kept) {
        const run = plainRunFrom(ta.value, Math.min(kept.offset, ta.value.length));
        const at = run ? run.at : kept.offset;
        return { run, ratio: at / Math.max(1, ta.value.length), y: textTop(ta) + lineTopIn(ta, at) };
    }
    // 칸 안에서 스크롤됐을 수 있으니 '보이는 맨 위'는 채팅의 보이는 위와 칸의 위 가운데 아래쪽
    const top = textTop(ta), border = parseFloat(getComputedStyle(ta).borderTopWidth);
    const seen = Math.max(visibleBand().top, ta.getBoundingClientRect().top + border) - top;
    const offset = seen <= 1 ? 0 : offsetBelow(ta, seen);
    const run = plainRunFrom(ta.value, offset);
    const at = run ? run.at : offset;
    return { run, ratio: at / Math.max(1, ta.value.length), y: top + lineTopIn(ta, at) };
}

/** 다시 그려진 본문에서 적어 둔 글을 찾아 같은 높이에 두고, 잠깐 지킨다 */
function placeClosed(mes, was) {
    const body = mes.querySelector('.mes_text');
    if (!body) return;
    const { nodes, starts, all } = textNodesOf(body);
    let hit = was.run ? nearestHit(all, was.run.text, was.ratio) : -1;
    if (hit < 0 && all.length) hit = Math.min(all.length - 1, Math.round(was.ratio * all.length));
    if (hit < 0) return;
    let index = starts.findLastIndex(start => start <= hit);
    // 빈 마디 다음이면 글자가 있는 마디로
    while (index < nodes.length - 1 && hit - starts[index] >= nodes[index].data.length) index++;
    const node = nodes[index], range = document.createRange();
    const offset = Math.min(hit - starts[index], Math.max(0, node.data.length - 1));
    range.setStart(node, offset);
    range.setEnd(node, Math.min(node.data.length, offset + 1));
    const rect = range.getClientRects()[0];
    if (!rect) return;
    chat.scrollTop += rect.top - was.y;
    // 그 뒤의 늦은 변화는 번역 수정 화면의 자리 지키기로: 맞춘 문단을 지금 자리로 적고 지킨다
    const el = proseIn(body).find(p => p.contains(node)) || node.parentElement;
    const kept = place.capture(el);
    if (kept) place.restore(kept);
}

function watchRedraw(mes, was) {
    stopClose();
    const check = () => {
        if (!mes.isConnected) return stopClose();
        const body = mes.querySelector('.mes_text');
        if (!body || body.querySelector('#curEditTextarea') || !body.childNodes.length) return;
        stopClose();
        placeClosed(mes, was);
    };
    closeWatch = { observer: new MutationObserver(check), timer: setTimeout(stopClose, REDRAW_WAIT_MS) };
    closeWatch.observer.observe(mes, { childList: true, subtree: true });
}

// ───────── 누름 감시 ─────────
function onClick(e) {
    const target = e.target instanceof Element ? e.target : null;
    if (!target || !chat?.contains(target)) return;
    const closer = target.closest('.mes_edit_done, .mes_edit_cancel');
    if (closer) {
        const mes = closer.closest('.mes'), ta = mes?.querySelector('#curEditTextarea');
        if (!ta) return;
        stopOpen();
        place.stop();
        watchRedraw(mes, noteClose(ta));
        return;
    }
    const pencil = target.closest('.mes_edit');
    if (!pencil || !e.isTrusted) return;   // 세 번 누르기가 대신 누른 것은 openAt 이 이미 적음
    const mes = pencil.closest('.mes');
    if (!mes || chat.querySelector('#curEditTextarea')) return;
    // 휴대폰에서 '고칠 때 화면 고정'이 켜져 있으면 그 기능이 메시지 첫머리를 지킨다(둘이 다른 자리를 잡아 화면이 떨리지 않게)
    if (narrow() && breezeApi()?.isOn?.('edit_scroll_hold')) return;
    notePencil(mes);
}

function onChatChanged() {
    pending = null;
    tapped = null;
    stopOpen();
    stopClose();
    place?.stop();
}

let api = null;
/** 기능 하나가 켜질 때 부른다. 돌려받은 함수를 끌 때 부른다 */
export function useEditPlace(a) {
    users++;
    if (users === 1) {
        api = a;
        chat = document.getElementById('chat');
        place = createPlace(chat);
        // 실리태번의 연필 · 확인 · 취소 처리(문서에 단 jQuery)보다 먼저 자리를 재야 칸이 바뀌기 전 자리가 남음
        document.addEventListener('click', onClick, true);
        document.addEventListener('focusin', onFocusIn, true);
        const { eventSource, eventTypes } = api.ctx();
        eventSource.on(eventTypes.CHAT_CHANGED, onChatChanged);
    }
    let released = false;
    return () => {
        if (released) return;
        released = true;
        users--;
        if (users > 0) return;
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('focusin', onFocusIn, true);
        const { eventSource, eventTypes } = api.ctx();
        eventSource.removeListener?.(eventTypes.CHAT_CHANGED, onChatChanged);
        onChatChanged();
        place = null;
        chat = null;
    };
}

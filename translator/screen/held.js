// 프리셋이나 캐릭터 카드에 든 스크립트가 메시지 원문(mes)에서 읽어 그리는 태그 덩어리(예: <hc>…</hc>)를 번역 보기에서도 그리게 한다.
// 그런 스크립트는 원문에서 덩어리를 찾고, 화면(.mes_text)에서 그 덩어리 글자를 찾아 그 자리에 칸을 넣는다. 번역 보기에선 화면 글자가
// 번역문이라 자리를 못 찾아, 덩어리 글이 '폭소|412|…'처럼 그대로 드러났다.
//   1. 번역 보기에서 화면에 글자 그대로 드러난 덩어리(태그가 없어진 한 줄 덩어리)를 원문 글자로 바꿔 둔다. 스크립트가 자리를 찾아 칸을 그린다
//   2. 잠시 뒤에도 그 원문 글자가 그대로 보이면(그리는 스크립트가 없음) 번역문으로 되돌린다
//   3. 스크립트가 그린 칸과 창(열린 그림자 칸 안까지)의 글 조각 가운데 덩어리 원문의 조각과 똑같은 것을 번역문의 같은 자리 조각으로 바꾼다
// 저장된 글(mes, display_text)은 건드리지 않고 화면만 바꾼다. 원문 보기에선 아무것도 하지 않는다(스크립트가 원문 그대로 그린다).

const BLOCK = /<([a-z][\w-]*)\s*>([^\n<>]+?)<\/\1\s*>/gi;   // 한 줄짜리 태그 덩어리
const CHECK_MS = 3000;   // 바꿔 둔 뒤 스크립트가 그렸는지 보는 때. 본 스크립트는 1.8초 안에 다시 그린다(그 스크립트의 재시도 120~1800ms)
const LETTER = /\p{L}/u;

let context = () => null, viewOf = () => 'none';
const unknown = new Map();   // 태그 이름 → 표준 HTML 태그가 아닌가
const off = new Set();   // 바꿔 봤지만 그리는 스크립트가 없던 덩어리(메시지 번호 + 원문 덩어리)
const tries = new Map();   // 그 덩어리를 다시 해 본 수. 스크립트가 breeze 보다 늦게 켜지거나 프리셋을 바꿔 켜질 수 있어 조금 뒤 다시 해 본다
const RETRY_MS = [8000, 30000];
let queue = () => {};   // 메시지 하나를 다시 보게 맡긴다(watchChat 이 채운다)
const maps = new Map();   // 메시지 번호 → 원문 조각 → 번역문 조각(지금 번역 보기로 바꿔 둔 메시지만)
const watchedRoots = new WeakSet();

function isUnknownTag(tag) {
    const name = tag.toLowerCase();
    if (!unknown.has(name)) unknown.set(name, document.createElement(name) instanceof window.HTMLUnknownElement);
    return unknown.get(name);
}

/** 글 속 한 줄짜리 낯선 태그 덩어리들: { tag, inner, at } */
function blocksOf(text) {
    const out = [];
    for (const m of String(text ?? '').matchAll(BLOCK)) if (isUnknownTag(m[1]) && m[2].trim()) out.push({ tag: m[1].toLowerCase(), inner: m[2], at: m.index });
    return out;
}

/** 덩어리 앞의 마지막 줄(스크립트가 인용으로 보여 주는 글과 같은 셈) */
function lineBefore(text, at, tag) {
    const before = text.slice(0, at).replace(new RegExp(`<${tag}\\s*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'), '').replace(/<[^>]*>/g, '').trim();
    return (before.split(/\n\s*\n|\n/).pop() || '').slice(-180).trim();
}

/** 덩어리 글을 | ： 【】 로 나눈 조각들. 원문과 번역문이 같은 수로 나뉘어야 짝을 짓는다 */
function piecesOf(inner) {
    const out = [];
    out.names = [];   // 닉네임들(프로필 동그라미에 첫 글자를 따로 그리는 스크립트가 있다)
    for (const part of inner.split(/[|｜]/)) {
        const seg = part.trim();
        if (!seg) continue;
        out.push(seg);
        const colon = seg.search(/[:：]/);
        if (colon <= 0) continue;
        const head = seg.slice(0, colon).trim(), body = seg.slice(colon + 1).trim();
        if (body) out.push(body);
        const badge = /^(.*?)[【[](.*?)[】\]]$/.exec(head);
        if (badge) out.push(badge[1].trim(), badge[2].trim()); else out.push(head);
        out.names.push(badge ? badge[1].trim() : head);
    }
    return out;
}

const found = new WeakMap();   // 메시지 → { mes, shown, pairs, map }. 칸이 바뀔 때마다 불려 1~2만 자 글을 거듭 훑지 않게, 글이 그대로면 다시 쓴다

/** 이 메시지의 원문 덩어리와 번역문 덩어리 짝과 조각 짝. 태그 순서와 수가 같을 때만 짝이 있다 */
function pairsOf(message) {
    const shown = message.extra?.display_text ?? '', was = found.get(message);
    if (was && was.mes === message.mes && was.shown === shown) return was;
    const c = context();
    const source = c.substituteParams ? c.substituteParams(message.mes, c.name1, message.name) : message.mes;
    const src = blocksOf(source), tr = blocksOf(shown);
    const pairs = !src.length || src.length !== tr.length || src.some((b, i) => b.tag !== tr[i].tag) ? []
        : src.map((b, i) => ({ src: b, tr: tr[i], srcLine: lineBefore(source, b.at, b.tag), trLine: lineBefore(shown, tr[i].at, b.tag) }));
    const out = { mes: message.mes, shown, pairs, map: null };
    found.set(message, out);
    return out;
}

/** 짝에서 원문 조각 → 번역문 조각 */
function mapOf(pairs) {
    const map = new Map();
    const put = (a, b) => { if (a && b && a !== b && LETTER.test(a) && !map.has(a)) map.set(a, b); };
    for (const p of pairs) {
        const a = piecesOf(p.src.inner), b = piecesOf(p.tr.inner);
        if (a.length === b.length) a.forEach((piece, i) => put(piece, b[i]));
        if (a.names.length === b.names.length) a.names.forEach((name, i) => { if (b.names[i]) (map.names ??= []).push([name, b.names[i]]); });
        put(p.srcLine, p.trLine);
    }
    return map;
}

/** 보이는 글 조각들(그림자 칸을 단 요소의 바깥 글은 화면에 안 나오므로 뺀다) */
function textNodes(root) {
    const out = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: node => {
            for (let el = node.parentElement; el && el !== root; el = el.parentElement) if (el.shadowRoot || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
        },
    });
    while (walker.nextNode()) out.push(walker.currentNode);
    return out;
}

/**
 * 보이는 글에서 from 을 to 로. 덩어리 안의 따옴표 대사는 실리태번이 따로 꾸며(<q>) 글 조각이 여럿으로 나뉘므로,
 * 이어 붙인 글에서 찾아 첫 조각에 to 를 넣고 뒤 조각들에서는 걸친 글만 지운다. 바꿨으면 true
 */
function swapText(root, from, to) {
    const nodes = textNodes(root), starts = [];
    let all = '';
    for (const n of nodes) { starts.push(all.length); all += n.nodeValue; }
    const at = all.indexOf(from);
    if (at < 0) return false;
    const end = at + from.length;
    nodes.forEach((n, i) => {
        const a = starts[i], b = a + n.nodeValue.length;
        if (b <= at || a >= end) return;
        const v = n.nodeValue, head = at > a ? v.slice(0, at - a) : '', tail = end < b ? v.slice(end - a) : '';
        n.nodeValue = head + (a <= at ? to : '') + tail;
    });
    return true;
}

const shownText = root => textNodes(root).map(n => n.nodeValue).join('');

/** 메시지 하나: 번역 보기면 드러난 덩어리를 원문으로 바꾸고, 잠시 뒤 그려졌는지 본다 */
function fixMessage(mes) {
    const id = Number(mes.getAttribute('mesid')), message = context()?.chat?.[id], body = mes.querySelector('.mes_text');
    if (!message || message.is_user || !body || mes.querySelector('.edit_textarea') || viewOf(message) !== 'shown') { maps.delete(id); return; }
    const hit = pairsOf(message), pairs = hit.pairs;
    if (!pairs.length) { maps.delete(id); return; }
    let swapped = false;
    for (const p of pairs) {
        const key = `${id}\u0000${p.src.inner}`;
        if (off.has(key) || p.src.inner === p.tr.inner) continue;
        if (swapText(body, p.tr.inner, p.src.inner)) {
            swapped = true;
            setTimeout(() => {   // 그리는 스크립트가 없으면 원문 글자가 그대로 남는다: 번역문으로 되돌리고 다시 바꾸지 않는다
                if (!body.isConnected || !shownText(body).includes(p.src.inner)) return;
                off.add(key);
                swapText(body, p.src.inner, p.tr.inner);
                const n = tries.get(key) ?? 0;
                if (n < RETRY_MS.length) { tries.set(key, n + 1); setTimeout(() => { off.delete(key); if (mes.isConnected) queue(mes); }, RETRY_MS[n]); }
            }, CHECK_MS);
        }
    }
    const live = pairs.filter(p => !off.has(`${id}\u0000${p.src.inner}`));
    if (!hit.map || hit.map.count !== live.length) { hit.map = mapOf(live); hit.map.count = live.length; }   // 되돌린 덩어리가 생길 때만 다시 짓는다
    maps.set(id, hit.map);
    if (swapped || maps.get(id).size) dress(mes);
}

// 보기 방식이 일부러 원문을 보여 주는 곳(원문으로 바꿔 둔 문단, 문단 아래에 붙인 글). 덩어리 앞 줄이 이런 문단이면 원문 자리에 번역이 들어갔다
const SOURCE_SIDE = '[data-btr-swapped], .btr-view-box';

/** 원문 조각과 똑같은 글 조각을 번역문 조각으로(앞에 붙은 # @ 는 둔다). 열린 그림자 칸 안까지 보고, 그 칸의 바뀜도 지켜본다 */
function dress(root) {
    if (!maps.size) return;
    const look = node => {
        const raw = node.nodeValue, text = raw.trim();
        if (Array.from(text).length === 1) { initial(node, text); return; }
        const lead = /^[#＃@]/.test(text) ? text[0] : '', key = text.slice(lead.length);
        for (const map of maps.values()) {
            const to = map.get(key);
            if (to) { node.nodeValue = raw.replace(text, lead + to); return; }
        }
    };
    const walk = el => {
        const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
            node => (node.nodeType === Node.ELEMENT_NODE && node.matches(SOURCE_SIDE) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
        for (let node = tw.currentNode; node; node = tw.nextNode()) {
            if (node.nodeType === Node.TEXT_NODE) { if (node.nodeValue.trim()) look(node); continue; }
            if (node.shadowRoot) { watchRoot(node.shadowRoot); walk(node.shadowRoot); }
        }
    };
    walk(root);
}

/** 닉네임 첫 글자 하나만 그린 글 조각(프로필 동그라미): 가까운 윗 칸에 번역된 그 닉네임이 있으면 그 첫 글자로 */
function initial(node, char) {
    for (const map of maps.values()) for (const [a, b] of map.names ?? []) {
        if (a[0] !== char) continue;
        // 이름이 동그라미보다 뒤에 있어 아직 안 바뀌었을 수도 있다: 번역된 이름이나 원문 이름이 있으면
        for (let el = node.parentElement, up = 0; el && up < 4; el = el.parentElement, up++) {
            if (el.textContent.includes(b) || el.textContent.slice(1).includes(a)) { node.nodeValue = node.nodeValue.replace(char, Array.from(b)[0]); return; }
        }
    }
}

/** 그림자 칸 안은 바깥 감시에 안 잡힌다: 칸마다 따로 지켜본다(창을 다시 그리거나 정렬을 바꿀 때) */
function watchRoot(root) {
    if (watchedRoots.has(root)) return;
    watchedRoots.add(root);
    new MutationObserver(() => dress(root)).observe(root, { childList: true, subtree: true });
}

/** 채팅의 메시지를 지켜본다. 스크립트가 칸을 그리거나 실리태번이 다시 그릴 때마다 바뀐 메시지만 다시 본다 */
function watchChat() {
    let pending = new Set(), all = false, timer = 0;
    const run = () => {
        timer = 0;
        const list = all ? document.querySelectorAll('#chat .mes[mesid]') : [...pending].filter(m => m.isConnected);
        pending = new Set(); all = false;
        for (const mes of list) { try { fixMessage(mes); } catch (error) { console.warn('[번역] 스크립트 덩이를 그리지 못했어요', error); } }
        // 스크립트가 처음부터 body 에 두고 안만 다시 그리는 창(댓글 창 등): 그 그림자 칸을 지켜보게 한 번 훑는다
        if (maps.size) for (const el of document.body.children) if (el.shadowRoot) dress(el);
    };
    const soon = () => { if (!timer) timer = setTimeout(run, 150); };
    queue = mes => { pending.add(mes); soon(); };
    const chat = document.getElementById('chat');
    if (!chat) return;
    new MutationObserver(records => {
        for (const r of records) {
            const mes = (r.target.nodeType === 1 ? r.target : r.target.parentElement)?.closest?.('.mes[mesid]');
            if (mes) pending.add(mes); else all = true;
        }
        soon();
    }).observe(chat, { childList: true, subtree: true, characterData: true });
    // 스크립트가 body 에 띄우는 창(댓글 창 등)
    new MutationObserver(records => {
        if (!maps.size) return;
        for (const r of records) for (const node of r.addedNodes) if (node.nodeType === 1) dress(node);
    }).observe(document.body, { childList: true });
    all = true;
    soon();
}

/** @param {{ context: () => object, viewOf: (message: object) => string }} p */
export function startHeld(p) {
    context = p.context;
    viewOf = p.viewOf;
    watchChat();
    const c = context(), types = c?.eventTypes;
    if (types?.CHAT_CHANGED) c.eventSource.on(types.CHAT_CHANGED, () => { maps.clear(); off.clear(); tries.clear(); });
    // 프리셋을 바꾸면 그 프리셋의 스크립트가 켜진다: 그리는 스크립트가 없던 덩어리도 다시 해 본다
    if (types?.OAI_PRESET_CHANGED_AFTER) c.eventSource.on(types.OAI_PRESET_CHANGED_AFTER, () => { off.clear(); tries.clear(); setTimeout(() => document.querySelectorAll('#chat .mes[mesid]').forEach(mes => queue(mes)), 1500); });
}


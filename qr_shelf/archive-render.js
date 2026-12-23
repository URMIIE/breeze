// QR 기록 창이 답을 그리는 데 쓰는 것: 답 나누기, 화면 정규식, 번역 짝, 프런트엔드 보기
import { holdOf, match as matchPairs, mark } from '../translator/api.js';
import { SAVED_STAMP_EVENT, STAMP_ON_CLASS } from '../lib/preset-stamp-core.js';
import { esc } from '../lib/util.js';
import { ctx, LOG } from './state.js';
import { dropSwipe } from './messages.js';

// ---------- QR 기록 창 ----------
function htmlToText(html) {
    try {
        const div = document.createElement('div');
        div.innerHTML = String(html ?? '');
        div.querySelectorAll('script,style').forEach(n => n.remove());
        div.querySelectorAll('br').forEach(n => n.replaceWith('\n'));
        return (div.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
    } catch { return String(html ?? '').replace(/<[^>]+>/g, ''); }
}
function downloadText(filename, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = filename;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/** Where in the chat an entry was made: index of the story message right above it (-1 = before #0). */
function makePlacer(chat) {
    const c = ctx();
    let times = null;
    const timeOf = d => { try { const v = c.timestampToMoment(d)?.valueOf?.(); return Number.isFinite(v) ? v : NaN; } catch { return NaN; } };
    return (en) => {
        const a = en.anchor;
        if (a) {
            if (a.date && chat[a.at]?.send_date === a.date) return a.at;
            if (a.date) {
                let best = -1;
                chat.forEach((m, i) => { if (m?.send_date === a.date && (best < 0 || Math.abs(i - a.at) < Math.abs(best - a.at))) best = i; });
                if (best >= 0) return best;
            }
            if (!a.date && a.at >= 0) return Math.min(a.at, chat.length - 1);
        }
        // older entries carry no anchor: place them by time
        times ??= chat.map(m => timeOf(m?.send_date));
        let t = timeOf(en.msgs?.[0]?.send_date);
        if (!Number.isFinite(t)) t = en.ts;
        let at = -1;
        for (let i = 0; i < times.length; i++) if (Number.isFinite(times[i]) && times[i] <= t) at = i;
        return at;
    };
}
/** Every variant of every message in an entry, with its translation. */
// 아래 export 다섯은 patches/tests/qr-shelf-swipe.test.mjs 가 씀(코드에서 안 쓰여도 빼지 않음)
export function entryPages(en) {
    const pages = [];
    for (const m of en.msgs ?? []) {
        if (m.is_user) continue;
        const sw = Array.isArray(m.swipes) && m.swipes.length ? m.swipes : [m.mes ?? ''];
        const cur = Math.min(Math.max(m.swipe_id ?? 0, 0), sw.length - 1);
        sw.forEach((t, k) => {
            const text = k === cur ? (m.mes ?? t) : t;
            if (!String(text ?? '').trim()) return;
            // 원문 보기 중에 치운 답은 번역이 original_translation_backup 에 있고 display_text 는 원문
            const tr = x => x?.original_translation_backup || x?.display_text;
            const trans = (k === cur ? tr(m.extra) : undefined) ?? tr(m.swipe_info?.[k]?.extra) ?? null;
            pages.push({ m, k, text: String(text), trans: trans && String(trans).trim() ? String(trans) : null, date: m.swipe_info?.[k]?.send_date ?? m.send_date });
        });
    }
    return pages;
}
/** 답 이름을 누르면 프리셋 스탬프에 그 스와이프를 보여 달라고 알림(스탬프를 껐으면 채팅 이름 누르기처럼 아무 일 없음) */
/** 답 이름: 프리셋 스탬프가 꺼져 있으면 눌러도 아무 일이 없으므로 보통 글자로 그림 */
const answerNameHtml = pg => {
    const name = esc(pg?.m?.name ?? '');
    if (!document.body.classList.contains(STAMP_ON_CLASS)) return `<div class="qln-mes-name">${name}</div>`;
    return `<div class="qln-mes-name" data-act="stamp" title="눌러서 이 답을 만든 모델과 프리셋 보기">${name}</div>`;
};
const askStamp = pg => { if (pg?.m) document.dispatchEvent(new CustomEvent(SAVED_STAMP_EVENT, { detail: { message: pg.m, swipe: pg.k } })); };
/** QR 의 /input 에 넣은 말 칸(물은 말 + 넣은 말). 없으면 빈 글 */
const inputsBlockHtml = inputs => (inputs?.length
    ? `<div class="qln-inputs"><small>넣은 말</small>${inputs.map(x => `<div class="qln-input">${x.q ? `<span class="qln-input-q">${esc(x.q)}</span>` : ''}<span class="qln-input-v">${esc(x.v)}</span></div>`).join('')}</div>`
    : '');
/** 답 하나(채팅에 남은 답 · 기록 안 답)의 넣은 말: 보이는 스와이프는 메시지 extra, 넘겨 둔 스와이프는 그 스와이프의 extra 에 적힘
 *  (run.js absorbAsSwipe). 기록 항목에 통째로 적힌 넣은 말(en.inputs)은 치울 때 메시지 extra 에 있던 것만이라 스와이프로 받은 답은 비어 있었다 */
export const pageInputs = pg => {
    const m = pg?.m;
    if (!m) return null;
    const own = m.swipe_info?.[pg.k]?.extra?.qrShelf?.inputs;
    return pg.k === (m.swipe_id ?? 0) ? (m.extra?.qrShelf?.inputs ?? own) : own;
};
/** Takes one answer (a message, or one swipe of it) out of a record entry. */
export function dropPage(en, pg) {
    const m = pg.m;
    const sw = Array.isArray(m.swipes) && m.swipes.length > 1 ? m.swipes : null;
    if (!sw) { en.msgs.splice(en.msgs.indexOf(m), 1); return; }
    const info = dropSwipe(m, pg.k);
    if (info?.extra) m.extra = structuredClone(info.extra);
}
function shortDate(d, ts) {
    const c = ctx();
    try {
        const mo = d ? c.timestampToMoment(d) : null;
        if (mo?.isValid?.()) return mo.format('M/D HH:mm');
    } catch { /* fall through */ }
    const x = new Date(ts || Date.now());
    return `${x.getMonth() + 1}/${x.getDate()} ${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
}
const LINE_MODE_KEY = 'qrShelfPlus.lineMode';
function lineMode() { try { return localStorage.getItem(LINE_MODE_KEY) || 'trans'; } catch { return 'trans'; } }
function setLineMode(v) { try { localStorage.setItem(LINE_MODE_KEY, v); } catch { /* ignore */ } }

/**
 * Splits a message into paragraphs (lines), keeping multi-line HTML blocks and code fences whole,
 * so a translation and its original can be shown paragraph by paragraph.
 */
const HTML_BLOCK_RE = /<(div|details|table|section)\b/i;
/**
 * A message drawn as one HTML card (tweets, chat screens) can't be split into paragraphs.
 * When the translation and the original have the same text pieces, put each original piece
 * right under its translated piece, inside the card.
 */
function pairInline(target, origHtml) {
    const texts = root => {
        const out = [];
        // 상태창 코드 덩어리의 글은 짝짓지 않는다: 짝 글을 끼우면 iframe 에 넣을 문서가 깨진다
        const take = n => n.nodeValue.trim() && !n.parentElement?.closest('style,script') && !frontPre(n.parentElement);
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => take(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
        while (w.nextNode()) out.push(w.currentNode);
        return out;
    };
    const src = document.createElement('div');
    src.innerHTML = origHtml;
    const a = texts(target), b = texts(src);
    // 글 조각 수가 다르면(번역이 조각을 합치거나 나눔, 번역 안 한 조각이 빠짐) 차례로 끼우면 어긋난다: 하나도 안 붙이고 0
    if (!a.length || a.length !== b.length) return 0;
    let put = 0;
    a.forEach((n, i) => {
        const o = b[i].nodeValue.trim();
        if (!o || o === n.nodeValue.trim() || !/\p{L}/u.test(o)) return;
        const tip = document.createElement('span');
        tip.className = 'qln-io';
        tip.textContent = o;
        n.parentNode.insertBefore(tip, n.nextSibling);
        put++;
    });
    return put;
}
function splitParagraphs(text) {
    const out = [];
    let buf = [], depth = 0, fence = false;
    for (const line of String(text ?? '').split('\n')) {
        if (/^\s*```/.test(line)) fence = !fence;
        const open = (line.match(/<(div|details|table|ul|ol|pre|section|blockquote|style)\b/gi) || []).length;
        const close = (line.match(/<\/(div|details|table|ul|ol|pre|section|blockquote|style)>/gi) || []).length;
        depth = Math.max(0, depth + open - close);
        buf.push(line);
        if (!fence && depth === 0) {
            const chunk = buf.join('\n');
            if (chunk.trim()) out.push(chunk);
            buf = [];
        }
    }
    if (buf.join('').trim()) out.push(buf.join('\n'));
    return out;
}
/**
 * Regexes that blank out part of an AI message on screen (reasoning removers etc.). The side-by-side
 * view splits text into paragraphs before formatting, so a block such regexes hide would show up
 * piece by piece: take those parts out of both texts first.
 */
let hiddenRes = null;
let regexKit = null;   // { all: 허용된 정규식 전부, compile }. 상태창 정규식을 글마다 고를 때 씀
const shownOnScreen = sc => sc && !sc.disabled && !sc.promptOnly && Array.isArray(sc.placement) && sc.placement.includes(2)
    && typeof sc.findRegex === 'string' && sc.findRegex.trim();
export async function loadHiddenRes() {
    if (hiddenRes) return hiddenRes;
    try {
        const [eng, utils] = await Promise.all([import('/scripts/extensions/regex/engine.js'), import('/scripts/utils.js')]);
        const all = eng.getRegexScripts({ allowedOnly: true }) ?? [];
        const compile = list => list.map(sc => { try { return utils.regexFromString(sc.findRegex); } catch { return null; } }).filter(Boolean);
        hiddenRes = compile(all.filter(sc => shownOnScreen(sc) && !String(sc.replaceString ?? '').trim()));
        regexKit = { all, compile, run: eng.runRegexScript };
    } catch { hiddenRes = []; regexKit = null; }
    return hiddenRes;
}
function forgetHiddenRes() { hiddenRes = null; }
// 추론 글(<think> · <thinking> 덩어리, 대소문자 가리지 않음)은 채팅에서 답 본문으로 보이지 않는다
const THINKING_RE = /<(think|thinking)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
export function withoutHidden(text) {
    // 화면용 숨김 정규식을 먼저: 추론 글 안에 백틱으로 감싼 닫는 태그(`</Think>`)가 있으면 THINKING_RE 는 거기서 끊겨
    // 뒷부분을 남기고 여는 태그까지 지워, 그 뒤에 돌던 숨김 정규식(채팅 화면이 쓰는 것)이 덩어리를 못 찾았다
    let t = String(text ?? '');
    for (const re of hiddenNow()) t = t.replace(re, '');
    t = t.replace(THINKING_RE, '');
    // HTML comments (<!--draft … -->, <!--audit …) are invisible in the chat, but splitting into paragraphs breaks them apart and shows them as text
    t = t.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
    return t.replace(/^\s+/, '').replace(/\n{3,}/g, '\n\n');
}

// ── 기록의 답을 그때 형식으로 그리기 ──
// 기록 창은 채팅 밖에서 그려서, 채팅 화면이 그 답에 쓰는 정규식(만든 프리셋 · 그때 켜짐 · 그린 꾸밈, 메시지별 정규식 유지가 고름)을 몰랐다.
// → 그 답 객체로 목록을 받아(messageForList) 그 목록으로 그린다(drawWith). 보관함 답은 처음 그릴 때(또는 치울 때) 실제로 글을 바꾼
// 정규식을 복사해 채팅 정보의 정규식 보관 표(REGEX_VAULT)에 내용 지문으로 한 번만 두고, 답에는 그 지문 차례(m.qrShelfRegex[스와이프])만 적는다.
// 그 뒤로는 보관한 것으로 그려서, 정규식을 나중에 지우거나 고쳐도 그때 형식 그대로다
const REGEX_VAULT = 'qrShelfRegexVault';
const lookKeep = () => globalThis[Symbol.for('preset-regex-keep')];
let pageList = null;            // 지금 그리는 답의 화면 정규식 목록(null 이면 지금 목록)
const hiddenCache = new WeakMap();
function hiddenNow() {
    if (!pageList || !regexKit) return hiddenRes ?? [];
    let hit = hiddenCache.get(pageList);
    if (!hit) hiddenCache.set(pageList, hit = regexKit.compile(pageList.filter(sc => shownOnScreen(sc) && !String(sc.replaceString ?? '').trim())));
    return hit;
}
// 같은 정규식인가: 내용으로 본다(메시지별 정규식 유지가 만든 덩어리 정규식은 id 가 다 같아 id 로는 못 가림)
const sameScript = (a, b) => a.findRegex === b.findRegex && a.replaceString === b.replaceString;
/** 채팅 화면이 이 답에 쓰는 목록(원문 · 번역문 각각에 걸리는 다른 프리셋 덩어리까지). 메시지별 정규식 유지가 없으면 null */
function liveListOf(pg) {
    const keep = lookKeep();
    if (!keep?.messageForList) return null;
    try {
        const a = keep.messageForList(pg.m, pg.text);
        const b = pg.trans ? keep.messageForList(pg.m, pg.trans) : [];
        return [...b.filter(x => !a.some(y => sameScript(x, y))), ...a];
    } catch (e) { console.warn(LOG, '이 답의 정규식 목록을 못 받아 지금 목록으로 그림', e); return null; }
}
/** list 가운데 원문 · 번역문을 실제로 바꾸는 것(앞 정규식이 바꾼 글에 이어서 실행) */
function appliedOf(list, texts) {
    const used = new Set();
    for (const text of texts) {
        let t = String(text ?? '');
        for (const sc of list) {
            if (!shownOnScreen(sc)) continue;
            let out;
            try { out = regexKit.run(sc, t); } catch { continue; }
            if (out !== t) { used.add(sc); t = out; }
        }
    }
    return list.filter(sc => used.has(sc));
}
/** 보관함 답(pg)의 정규식을 보관 표에 적는다(이미 적혔으면 그대로). @returns 적었으면 true */
function keepPageRegex(meta, pg) {
    if (!regexKit || Array.isArray(pg.m.qrShelfRegex?.[pg.k])) return false;
    const list = liveListOf(pg);
    if (!list) return false;
    const vault = (meta[REGEX_VAULT] ??= {});
    const keys = appliedOf(list, [pg.text, pg.trans].filter(Boolean)).map(sc => {
        const copy = { ...sc, disabled: false, minDepth: null, maxDepth: null };
        const key = mark(JSON.stringify(copy));
        vault[key] ??= copy;
        return key;
    });
    (pg.m.qrShelfRegex ??= {})[pg.k] = keys;
    return true;
}
/** 치우는 항목의 답마다 정규식을 적는다(답이 채팅에 있을 때의 판단으로) */
export async function keepEntryRegex(meta, entry) {
    await loadHiddenRes();
    for (const pg of entryPages(entry)) keepPageRegex(meta, pg);
}
/** 이 답을 그릴 목록: 보관함 답은 보관한 것, 채팅의 답은 채팅 화면과 같은 목록 */
function pageListOf(pg, meta, archived) {
    const keys = archived ? pg.m.qrShelfRegex?.[pg.k] : null;
    const vault = meta?.[REGEX_VAULT];
    if (Array.isArray(keys) && vault) return keys.map(k => vault[k]).filter(Boolean);
    return liveListOf(pg);
}
/** 보관 표에 정규식이 적힌 답인가(적혔으면 목록을 다시 정하지 않고 보관한 것으로 그림) */
const vaultKeysOf = pg => (Array.isArray(pg?.m?.qrShelfRegex?.[pg.k]) ? pg.m.qrShelfRegex[pg.k] : null);
// 카드 미리 보기 글: 답마다 기억해 두고 같은 글 · 같은 보관 정규식이면 다시 그리지 않는다.
// 기록 창을 열거나 탭을 바꿀 때마다 카드 수만큼 messageFormatting 을 돌려 항목이 많으면 몇 초씩 멈췄다.
// 보관한 정규식은 내용 지문이 키라(바뀌면 키가 바뀜) 키 차례 · 답 글이 같으면 결과도 같다
const previewMemo = new WeakMap();   // 답 객체 → Map(키 → { raw, value })
/** 이 답의 목록으로 fn 을 돌린다(나누기 · 미리 보기 판정 · messageFormatting 이 다 그 목록을 씀) */
function withPage(list, fn) {
    const before = pageList;
    pageList = list;
    try { return lookKeep()?.drawWith && list ? lookKeep().drawWith(list, fn) : fn(); } finally { pageList = before; }
}
/** 채팅 화면의 대사 형식(이름 · 프사)을 그리는 확장이 있으면 기록 창 글에도(그 확장은 #chat 만 지켜봄) */
const drawSpeakers = box => { try { globalThis[Symbol.for('name2avatar.render')]?.(box); } catch (e) { console.warn(LOG, '대사 꼴을 못 그림', e); } };

const sameText = (a, b) => String(a).replace(/\s+/g, ' ').trim() === String(b).replace(/\s+/g, ' ').trim();

const globalRe = re => new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
/**
 * 문단(줄)으로 나눠 그리면 안 걸리는 덩어리인가: HTML 문서를 내놓는 것, 여러 줄을 잡는 것, 한 줄을 통째로 잡는 것.
 * 메시지별 정규식 유지는 메시지 글 전체를 보고 그릴 덩어리를 정해서, 한 줄짜리 머리 덩어리도 줄만 따로 주면 안 그렸다
 */
function isBlockMatch(text, at, m, doc) {
    if (doc || m.includes('\n')) return true;
    const end = at + m.length;
    return (at === 0 || text[at - 1] === '\n') && (end === text.length || text[end] === '\n');
}
/** 화면 정규식이 통째로 잡는 덩어리의 자리들. rules: 메시지 글 전체로 받은 화면 정규식 목록 */
function blockSpans(text, rules = frontendResFor(text)) {
    const t = String(text ?? ''), spans = [];
    for (const { re, doc } of rules) {
        for (const m of t.matchAll(globalRe(re))) {
            if (m[0] && isBlockMatch(t, m.index, m[0], doc)) spans.push([m.index, m.index + m[0].length]);
        }
    }
    return spans;
}
/** 빈 줄로 문단을 나누되, 화면 정규식이 통째로 잡는 덩어리는 한 문단으로 둔다 */
function splitKeepingBlocks(text, rules) {
    const t = String(text ?? ''), spans = blockSpans(t, rules).sort((a, b) => a[0] - b[0]);
    const out = [];
    let at = 0;
    for (const [from, to] of spans) {
        if (from < at) continue;
        out.push(...splitParagraphs(t.slice(at, from)), t.slice(from, to));
        at = to;
    }
    out.push(...splitParagraphs(t.slice(at)));
    return out.filter(x => x.trim());
}
/** 글을 상태창 덩어리를 떼어 둔 문단들로 그린다(상태창은 iframe 형식으로). tail: 답에서 이 글 뒤에 이어지는 글(holdFrontends) */
function drawChunks(text, fmt, rules, tail) {
    const held = [];
    return splitParagraphs(holdFrontends(text, held, rules, tail))
        .map(x => { const k = heldIndex(x); return k == null ? fmt(x) : heldHtml(held[k], fmt); })
        .join('');
}
/** 보관해 둔 답 한 장의 번역기 짝 기록(번역할 때 메시지에 적어 둔 것). 지금 펼친 답은 extra, 다른 스와이프는 swipe_info */
/**
 * 번역기가 짝 기록을 적을 때 떼어 둔 글(보호 블록)의 규칙. 같은 규칙으로 나눠야 기록의 문단과 맞는다(규칙 없이 나누면 상태창 칸 등이 문단으로 섞여 짝을 못 찾음).
 * 펼친 스와이프가 아닌 답은 그 답의 글로 규칙을 받는다
 */
function holdRulesOf(pg) {
    const message = pg.text === pg.m.mes ? pg.m : { ...pg.m, mes: pg.text };
    try { return holdOf(message); } catch (e) { console.warn(LOG, '번역기의 보호 규칙을 못 받아 규칙 없이 짝을 찾음', e); return []; }
}
function pairsRecordOf(pg) {
    const m = pg.m, cur = Math.min(Math.max(m.swipe_id ?? 0, 0), (m.swipes?.length || 1) - 1);
    return (pg.k === cur ? m.extra?.llmt_pairs : undefined) ?? m.swipe_info?.[pg.k]?.extra?.llmt_pairs ?? null;
}
const hasLetters = t => /[\p{L}\p{N}]/u.test(String(t ?? ''));
/**
 * 짝 없이 남은 원문 문단들을 그 자리의 짝 없는 번역 문단에 준다(여럿이면 마지막 것에).
 * 화면에 안 보이는 문단(주석)에는 주지 않는다: 주면 보이는 문단의 원문이 떨어져 나간다.
 * 말풍선 정규식이 번역문의 메시지 줄들만 한 덩어리로 묶으면 짝을 못 찾는데, 그 줄들의 원문이 다음 제목의 원문 칸에 전부 붙어 나왔다
 */
function giveLeftovers(found) {
    const map = [...found.map];
    let before = -1, stray = -1;
    for (let p = 0; p <= map.length; p++) {
        const s = p < map.length ? map[p] : found.source.length;
        if (s < 0) { if (hasLetters(withoutHidden(found.translation[p].body))) stray = p; continue; }
        if (stray >= 0 && s - before > 1) map[stray] = s - 1;
        before = Math.max(before, s);
        stray = -1;
    }
    return { ...found, map, given: new Set(map.flatMap((s, p) => (s !== found.map[p] ? [p] : []))) };
}
/**
 * '같이' 보기의 짝. 번역은 문단을 합치거나 나누기도 해서 차례 번호로 짝지으면 어긋난다.
 * 1) 번역기가 적어 둔 짝 기록이 이 원문 · 번역문과 맞으면 그 짝(짝 없는 원문 문단은 다음 짝의 원문 쪽에 붙임)
 * 2) 기록이 없거나 안 맞으면(다른 번역 확장 · 손 번역) 빈 줄로 나눈 문단 수가 같을 때만 차례대로
 * 3) 수가 다르면 번역 전체 다음에 원문 전체(어긋난 짝을 보이지 않으려고)
 * @returns {{ kind: 'record'|'order'|'blocks', pairs: [string, string, string?][], miss: number }} pairs: [번역, 원문, 번역 쪽이 화면 정규식 덩어리면 그 뒤에 이어지는 글], miss: 짝 없이 홀로 보인 문단 수
 */
function pairWay(pg, c) {
    const source = c.substituteParams ? c.substituteParams(pg.text, c.name1, pg.m.name) : pg.text;
    // 화면 정규식은 메시지 글 전체로 받아 둔다(문단만 주면 메시지별 정규식 유지가 그 덩어리를 안 그림)
    // 한쪽 보기와 같은 글(안 보이는 덩어리를 뺀 글)로 받아야 같은 덩어리가 걸린다(앞에 추론 글이 있으면 다르게 정해졌다)
    const rules = { t: frontendResFor(withoutHidden(pg.trans)), o: frontendResFor(withoutHidden(pg.text)) };
    const found = matchPairs(pairsRecordOf(pg), source, pg.trans, holdRulesOf(pg));
    // 남은 원문은 덩어리를 합친 뒤에 나눠 준다: 먼저 주면 한 덩어리로 합쳐질 원문의 앞 토막이 엉뚱한 문단에 갔다
    if (found) return { ...pairsFromRecord(giveLeftovers(joinBlocks(found, pg.trans, source, rules))), rules, raw: giveLeftovers(found) };
    const trans = withoutHidden(pg.trans), orig = withoutHidden(pg.text);
    const a = splitKeepingBlocks(trans, rules.t), b = splitKeepingBlocks(orig, rules.o);
    if (a.length === b.length) {
        const tails = new Map(blockSpans(trans, rules.t).map(([from, to]) => [trans.slice(from, to), trans.slice(to)]));
        return { kind: 'order', pairs: a.map((t, i) => [t, b[i], tails.get(t)]), miss: 0, rules };
    }
    return { kind: 'blocks', pairs: [[trans, ''], ['', orig]], miss: 0, rules };
}
/**
 * 짝 기록의 문단 가운데 화면 정규식이 통째로 잡는 덩어리에 걸친 것들을 한 문단으로 합친다(번역 · 원문 각각).
 * 번역 문단 여럿이 원문 한 문단으로 모이면 map 도 따라 합침
 */
/** 채팅에서 안 보이는 덩어리(추론 글 · 숨기는 정규식 대상)의 자리: 여러 문단에 걸치면 문단마다 빼서는 못 지운다 */
function hiddenSpans(text) {
    const t = String(text ?? ''), spans = [];
    for (const re of [THINKING_RE, ...hiddenNow()]) {
        for (const m of t.matchAll(globalRe(re))) if (m[0]) spans.push([m.index, m.index + m[0].length]);
    }
    return spans;
}
function joinBlocks(found, translation, source, rules) {
    const merge = (parts, text, list) => {
        const hidden = hiddenSpans(text);
        // 안 보이는 덩어리 안에 적힌 여는 표시가 본문과 한 덩어리로 묶이지 않게, 같은 길이의 빈칸으로 가리고 찾음
        const shown = hidden.reduce((t, [a, b]) => t.slice(0, a) + ' '.repeat(b - a) + t.slice(b), text);
        const spans = blockSpans(shown, list), out = [], from = [];
        // 안 보이는 덩어리 안의 문단은 글을 비워 둠(짝 자리는 그대로)
        parts = parts.map(part => (hidden.some(([a, b]) => part.start >= a && part.end <= b) ? { ...part, body: '' } : part));
        parts.forEach((part, i) => {
            const span = spans.find(([a, b]) => part.start < b && part.end > a);
            const last = out[out.length - 1];
            if (span && last && last.span === span) { last.end = Math.max(last.end, part.end); last.body = text.slice(last.start, last.end); from.push(out.length - 1); return; }
            if (!span) { out.push({ ...part }); from.push(out.length - 1); return; }
            out.push({ start: Math.min(part.start, span[0]), end: Math.max(part.end, span[1]), span });
            out[out.length - 1].body = text.slice(out[out.length - 1].start, out[out.length - 1].end);
            from.push(out.length - 1);
        });
        return { parts: out, from };
    };
    const t = merge(found.translation, translation, rules.t), o = merge(found.source, source, rules.o);
    const map = t.parts.map(() => -1);
    // 합친 덩어리는 거기 든 문단들의 원문을 끝까지 받는다: 첫 문단 것만 받으면 나머지 원문이 다음 문단의 원문 칸에 붙어 나왔다
    found.map.forEach((s, p) => { if (s >= 0) map[t.from[p]] = Math.max(map[t.from[p]], o.from[s]); });
    for (const part of t.parts) if (part.span) part.tail = translation.slice(part.end);
    return { translation: t.parts, source: o.parts, map };
}
/**
 * 화면 정규식 하나가 본문을 통째로 감싸면(여는 표시부터 닫는 표시까지 한 덩어리) 그 덩어리는 문단으로 못 나눠 그려서 원문 칸이 하나도 안 붙었다.
 * → 통째로 그린 번역 안에서 짝 기록의 번역 문단과 글자가 같은 문단을 찾아 그 아래에 원문 칸을 끼운다.
 * 글자(문자 · 숫자)만 견준다: 꾸밈 기호 · 띄어쓰기 · 태그가 달라도 같은 문단.
 */
function tuckOriginals(detail, way, fmt) {
    const letters = t => String(t ?? '').replace(/<[^>]*>/g, '').normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '');
    const big = [...detail.querySelectorAll('.qln-pair')].filter(pair => !pair.querySelector(':scope > .qln-pair-o') && pair.querySelectorAll(':scope > .mes_text p').length > 3);
    if (!big.length) return 0;
    const found = way.raw, used = new Set();
    let next = 0, put = 0;
    for (const pair of big) {
        const els = [...pair.querySelectorAll(':scope > .mes_text p, :scope > .mes_text li, :scope > .mes_text blockquote')].filter(x => !x.querySelector('p, li')).map(x => ({ x, key: letters(x.textContent) })).filter(e => e.key);
        found.translation.forEach((part, p) => {
            const s = found.map[p];
            if (s < next) return;
            const key = letters(withoutHidden(part.body));
            if (key.length < 2) return;
            const hit = els.find(e => !used.has(e.x) && (e.key === key || (key.length > 24 && (e.key.includes(key) || key.includes(e.key)) && Math.min(e.key.length, key.length) / Math.max(e.key.length, key.length) > 0.6)));
            if (!hit) { if (found.given?.has(p)) next = s + 1; return; }   // 말풍선으로 그려진 덩어리: 그 원문이 다음 문단에 붙지 않게 넘긴다
            const o = Array.from({ length: s - next + 1 }, (_, k) => withoutHidden(found.source[next + k].body)).filter(x => x.trim()).join('\n\n');
            next = s + 1;
            used.add(hit.x);
            if (!o.trim() || sameText(o, part.body)) return;
            const box = document.createElement('div');
            box.className = 'mes_text qln-pair-o qln-pair-in';
            box.innerHTML = drawChunks(o, fmt, way.rules.o);
            hit.x.after(box);
            put++;
        });
    }
    return put;
}
function pairsFromRecord(found) {
    const pairs = [];
    let next = 0, miss = 0;
    const src = i => withoutHidden(found.source[i].body);
    found.translation.forEach((part, p) => {
        const t = withoutHidden(part.body);
        const s = found.map[p];
        if (s < next) {   // 짝 없는 번역 문단, 또는 앞 문단과 같은 원문(나눠 번역한 문단): 번역만
            if (s < 0) miss++;
            if (t.trim()) pairs.push([t, '', part.tail]);
            return;
        }
        const o = Array.from({ length: s - next + 1 }, (_, k) => src(next + k)).filter(x => x.trim()).join('\n\n');
        miss += s - next;
        next = s + 1;
        if (t.trim() || o.trim()) pairs.push([t, o, part.tail]);
    });
    const rest = Array.from({ length: found.source.length - next }, (_, k) => src(next + k)).filter(x => x.trim());
    miss += rest.length;
    if (rest.length) pairs.push(['', rest.join('\n\n')]);
    return { kind: 'record', pairs, miss };
}

/**
 * 상태창: 화면용 정규식이 답에 HTML 문서 통째를 코드 덩어리로 그려 넣으면, 채팅에서는 상태창을 그리는 확장이 `#chat > .mes` 안의 그 `<pre>` 만
 * iframe 으로 바꿔 그린다. 기록 창은 #chat 밖이라 코드 글자로 남았다
 * → 그 확장이 iframe 에 넣는 문서를 같은 파일로 지어 여기서도 iframe 으로 그린다.
 * iframe 안에서 쓰는 전역(TavernHelper · SillyTavern 등)도 채팅과 같은 predefine.js 가 부모 창에서 가져온다.
 */
const FRONT_DIR = '/scripts/extensions/third-party/JS-Slash-Runner/src/iframe/';
// 채팅에서 상태창으로 그리는 글인지: 그 확장과 같은 판정
const isFrontendText = s => ['html>', '<head>', '<body'].some(tag => String(s).includes(tag));
// 채팅에서 그 확장이 그리지 않는 때(확장이 꺼짐 · 렌더러 끔)엔 여기서도 코드 덩어리 그대로
const frontendOn = () => !!globalThis.TavernHelper && ctx().extensionSettings?.tavern_helper?.render?.enabled !== false;
let frontShell = null;
let frontSeq = 0;
function loadFrontShell() {
    frontShell ??= (async () => {
        const get = async f => {
            const r = await fetch(FRONT_DIR + f);
            if (!r.ok) throw new Error(`${f} ${r.status}`);
            return r.text();
        };
        const files = ['third_party_message.html', 'predefine.js', 'adjust_viewport.js', 'adjust_iframe_height.js'];
        const [thirdParty, ...scripts] = await Promise.all(files.map(get));
        const [predefine, viewport, height] = scripts.map(js => URL.createObjectURL(new Blob([js], { type: 'application/javascript' })));
        const personas = await import('/scripts/personas.js');
        return { thirdParty, predefine, viewport, height, personas };
    })().catch(e => { frontShell = null; throw e; });
    return frontShell;
}
function charAvatarPath() {
    const c = ctx();
    const ch = c.characters?.[c.characterId];
    const url = c.getThumbnailUrl('avatar', ch?.avatar || ch?.name || '');
    return '/characters/' + url.substring(url.lastIndexOf('=') + 1);
}
function frontendDoc(shell, content) {
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
*,*::before,*::after{box-sizing:border-box;}
html,body{margin:0!important;padding:0;overflow:hidden!important;max-width:100%!important;}
.user_avatar,.user-avatar{background-image:url('./User Avatars/${shell.personas.user_avatar}')}
.char_avatar,.char-avatar{background-image:url('${charAvatarPath()}')}
</style>
${shell.thirdParty}
<script src="${shell.predefine}"></script>
<script src="https://testingcf.jsdelivr.net/gh/N0VI028/JS-Slash-Runner/src/iframe/node_modules/log.js"></script>
<script src="${shell.viewport}"></script>
<script src="${shell.height}"></script>
</head>
<body>
${content}
</body>
</html>
`;
}
const frontPre = node => {
    const pre = node?.closest?.('pre');
    return pre && isFrontendText(pre.textContent) ? pre : null;
};
/**
 * 본문의 상태창 코드 덩어리를 iframe 으로 바꾼다. 높이는 iframe 안의 adjust_iframe_height.js 가 내용에 맞춘다(채팅과 같음).
 * 앞 답 · 닫은 창의 iframe 은 본문을 새로 그리거나 창을 지울 때 DOM 에서 빠지며 같이 끝난다(그 안의 pagehide 가 그 확장 이벤트를 푼다).
 * dropOrig: '같이' 보기에서 번역 쪽에 상태창이 있으면 원문 쪽 것은 뺀다(두 번 안 나오게).
 */
async function showFrontends(box, { dropOrig = false } = {}) {
    if (!box || !frontendOn()) return;
    let pres = [...box.querySelectorAll('pre')].filter(pre => isFrontendText(pre.textContent));
    if (!pres.length) return;
    const inOrig = pre => !!pre.closest('.qln-pair-o');
    if (dropOrig && pres.some(pre => !inOrig(pre))) {
        pres.filter(inOrig).forEach(pre => pre.remove());
        pres = pres.filter(pre => !inOrig(pre));
    }
    // 처음 한 번 파일을 읽는 동안 코드 글자가 비치지 않게
    pres.forEach(pre => { pre.style.display = 'none'; });
    let shell;
    try { shell = await loadFrontShell(); }
    catch (e) {
        console.warn('[Breeze] QR 책장: 상태창 문서 파일을 못 읽어 코드 덩이로 둠', e);
        pres.forEach(pre => { pre.style.display = ''; });
        return;
    }
    for (const pre of pres) {
        if (!pre.isConnected) continue;   // 읽는 사이 다른 답으로 넘어감
        const frame = document.createElement('iframe');
        frame.id = frame.name = `qsp-record--${++frontSeq}`;
        frame.className = 'qln-front';
        frame.loading = 'lazy';
        frame.setAttribute('frameborder', '0');
        frame.srcdoc = frontendDoc(shell, (pre.querySelector('code') ?? pre).textContent);
        pre.replaceWith(frame);
    }
}
/**
 * '같이' 보기는 줄 단위로 나눠 그리는데, 상태창을 그리는 화면용 정규식은 여러 줄을 한꺼번에 잡는다:
 * 나누면 그 정규식이 안 걸려 줄들이 글자로 나왔다 → 나누기 전에 그 정규식이 잡는 글을 자리표 한 줄로 바꿔 두고, 그릴 때 잡은 글 통째로 그린다.
 * 번역과 원문의 자리표는 같은 글이라 같은 문단 한 번만 규칙(sameText)으로 원문 쪽이 빠진다.
 */
const FRONT_MARK = '⁠QSPFRONT';
/**
 * 이 글을 그릴 때 실제로 쓰이는 상태창 정규식. 화면 정규식 목록은 메시지별 정규식 유지 기능이 글마다 바꿔 끼울 수 있다
 * (예전 프리셋으로 만든 답의 상태창은 지금 프리셋에 없는 정규식으로 그린다): 정규식 엔진이 그 목록을 받는 것과 같은 길로 받는다.
 */
function frontendResFor(text) {
    if (!regexKit) return [];
    let list = pageList ?? regexKit.all;
    const keep = globalThis[Symbol.for('preset-regex-keep')];
    if (!pageList) try { list = keep?.provider?.(list, text, 2, { isMarkdown: true }) ?? list; } catch { /* 지금 목록 그대로 */ }
    return list.filter(sc => shownOnScreen(sc) && String(sc.replaceString ?? '').trim())
        .map(sc => ({ sc, re: regexKit.compile([sc])[0], doc: isFrontendText(sc.replaceString ?? '') })).filter(x => x.re);
}
// 본문을 감싸는 덩어리(글 대부분)는 미리 보기에서 빼면 본문이 사라지므로 남긴다
const BODY_SHARE = 0.4;
const BOX_TAG = /<(div|table|section|details|style|header|article)\b/i;
/**
 * 미리 보는 글에서 화면 정규식이 꾸밈 화면으로 바꾸는 덩어리(상태창 · 머리 덩어리 등: 여러 줄을 잡거나 HTML 문서를 내놓는 것)를 뺀다.
 * 이름 목록이 아니라 그 글에 실제로 쓰이는 화면 정규식이 잡는 자리로 가린다
 */
function withoutBlocks(text) {
    let t = String(text ?? '');
    const total = t.length || 1;
    for (const { sc, re, doc } of frontendResFor(t)) {
        // 한 줄을 통째로 잡는 덩어리는 꾸밈 화면(덩어리 태그)을 그리는 것만: 대사 줄을 색칠만 하는 정규식까지 빼면 본문이 빠진다
        const boxy = doc || BOX_TAG.test(sc.replaceString ?? '');
        const src = t;
        t = src.replace(globalRe(re), (...a) => {
            const m = a[0], named = typeof a[a.length - 1] === 'object' && a[a.length - 1] !== null;
            const at = a[a.length - (named ? 3 : 2)];
            const block = doc || m.includes('\n') || (boxy && isBlockMatch(src, at, m, false));
            return block && m.length < total * BODY_SHARE ? ' ' : m;
        });
    }
    return t;
}
/**
 * 잡은 덩어리는 그 자리에서 그 정규식으로 바꿔 둔다: 덩어리만 따로 다시 그리면, 글 대부분을 차지하는 덩어리는 본문으로 보고
 * 그리지 않는 정규식(메시지별 정규식 유지의 다른 프리셋 블록)이 있어 코드로 안 바뀌었다.
 * tail: 답에서 이 글 뒤에 이어지는 글. 답 끝의 표시까지 보고 걸리는 정규식(휴대폰 메시지 말풍선)은 덩어리만 주면 안 걸려 글자로 나왔다
 * → 뒤에 이어 붙여 찾고, 그린 뒤 뗀다.
 */
const TAIL_CUT = '\n\u2060QSPTAIL\n';
function holdFrontends(text, held, rules, tail = '') {
    const rest = tail ? TAIL_CUT + tail : '', own = t => (rest ? t.slice(0, t.length - rest.length) : t);
    const draw = (sc, m) => {
        const [out, cut] = rest ? regexKit.run(sc, m + rest).split(TAIL_CUT) : [];
        return cut === undefined ? regexKit.run(sc, m) : out;
    };
    let t = String(text ?? '') + rest;
    // HTML 문서를 내놓는 정규식, 그리고 줄로 나누면 안 걸리는 덩어리(isBlockMatch)는 미리 그 자리에서 바꿔 둠
    for (const { sc, re, doc } of rules ?? frontendResFor(t)) {
        const src = t;
        t = src.replace(globalRe(re), (...a) => {
            const m = a[0], named = typeof a[a.length - 1] === 'object' && a[a.length - 1] !== null;
            const at = a[a.length - (named ? 3 : 2)];
            if (at + m.length > own(src).length || !isBlockMatch(src, at, m, doc)) return m;
            held.push(draw(sc, m));
            return `\n\n${FRONT_MARK}${held.length - 1}\n\n`;
        });
    }
    return own(t);
}
function heldIndex(chunk) {
    const k = String(chunk).trim().match(new RegExp(`^${FRONT_MARK}(\\d+)$`))?.[1];
    return k == null ? null : Number(k);
}
/** 바꿔 둔 덩어리를 그린다: 코드 울타리 안의 문서는 채팅에서처럼 코드 덩어리로(그다음 showFrontends 가 iframe 으로), 아니면 보통처럼 */
function heldHtml(out, fmt) {
    const fence = String(out ?? '').match(/```[^\n]*\n([\s\S]*?)\n?```/);
    return fence ? `<pre><code>${esc(fence[1])}</code></pre>` : fmt(out);
}

export {
    htmlToText, downloadText, makePlacer, answerNameHtml, askStamp, inputsBlockHtml, shortDate, lineMode,
    setLineMode, HTML_BLOCK_RE, pairInline, forgetHiddenRes, keepPageRegex, pageListOf, vaultKeysOf, previewMemo,
    withPage, drawSpeakers, sameText, drawChunks, pairsRecordOf, pairWay, tuckOriginals, showFrontends,
    withoutBlocks,
};

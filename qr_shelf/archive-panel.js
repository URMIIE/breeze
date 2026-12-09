// QR 기록 창: 이 채팅의 QR 기록과 채팅에 남긴 QR 답을 넘겨 보고 고치고 내보냄(정규식 · 번역 · 프런트엔드 보기 포함)
import { match as matchPairs, mark } from '../translator/store/pairs.js';
import { holdOf, dressFonts } from '../translator/api.js';
import { drawTranslation } from '../translator/ui/message/underscore.js';
import { SAVED_STAMP_EVENT, STAMP_ON_CLASS } from '../lib/preset-stamp-core.js';
import { esc } from '../lib/util.js';
import { ctx, LOG, el, displayText, S } from './state.js';
import { mesElement, restoreEntry, dropSwipe } from './messages.js';
import { textHas, panelHeight, PHONE, dragToClose, edgeHeight } from './drawer.js';
import { taggedChatItems, copyText, exportItemsText } from './transfer.js';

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
// 아래 export 다섯은 patches/tests/qr-shelf-swipe.test.mjs 가 씀(2026-12-09 안 쓰는 줄 알고 뺐다가 시험이 깨져 되돌림)
export function entryPages(en) {
    const pages = [];
    for (const m of en.msgs ?? []) {
        if (m.is_user) continue;
        const sw = Array.isArray(m.swipes) && m.swipes.length ? m.swipes : [m.mes ?? ''];
        const cur = Math.min(Math.max(m.swipe_id ?? 0, 0), sw.length - 1);
        sw.forEach((t, k) => {
            const text = k === cur ? (m.mes ?? t) : t;
            if (!String(text ?? '').trim()) return;
            // 원문 보기 중에 치운 답은 번역이 original_translation_backup 에 있고 display_text 는 원문 (2026-11-05)
            const tr = x => x?.original_translation_backup || x?.display_text;
            const trans = (k === cur ? tr(m.extra) : undefined) ?? tr(m.swipe_info?.[k]?.extra) ?? null;
            pages.push({ m, k, text: String(text), trans: trans && String(trans).trim() ? String(trans) : null, date: m.swipe_info?.[k]?.send_date ?? m.send_date });
        });
    }
    return pages;
}
/** 답 이름을 누르면 프리셋 스탬프에 그 판을 보여 달라고 알림(스탬프를 껐으면 채팅 이름 누르기처럼 아무 일 없음) */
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
        // 상태창 코드 덩이의 글은 짝짓지 않는다: 짝 글을 끼우면 iframe 에 넣을 문서가 깨진다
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
let regexKit = null;   // { all: 허용된 정규식 전부, compile } — 상태창 정규식을 글마다 고를 때 씀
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
// 생각 글(<think> · <thinking> 덩이, 대소문자 가리지 않음)은 채팅에서 답 본문으로 보이지 않는다
const THINKING_RE = /<(think|thinking)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
export function withoutHidden(text) {
    // 화면용 숨김 정규식을 먼저: 생각 글 안에 백틱으로 감싼 닫는 태그(`</Think>`)가 있으면 THINKING_RE 는 거기서 끊겨
    // 뒷부분을 남기고 여는 태그까지 지워, 그 뒤에 돌던 숨김 정규식(채팅 화면이 쓰는 것)이 덩이를 못 찾았다
    let t = String(text ?? '');
    for (const re of hiddenNow()) t = t.replace(re, '');
    t = t.replace(THINKING_RE, '');
    // HTML comments (<!--draft … -->, <!--audit …) are invisible in the chat, but splitting into paragraphs breaks them apart and shows them as text
    t = t.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
    return t.replace(/^\s+/, '').replace(/\n{3,}/g, '\n\n');
}

// ── 기록의 답을 그때 꼴로 그리기 ──
// 기록 창은 채팅 밖에서 그려서, 채팅 화면이 그 답에 쓰는 정규식(만든 프리셋 · 그때 켜짐 · 그린 꾸밈, 메시지별 정규식 유지가 고름)을 몰랐다.
// → 그 답 객체로 목록을 받아(messageForList) 그 목록으로 그린다(drawWith). 보관함 답은 처음 그릴 때(또는 치울 때) 실제로 글을 바꾼
// 정규식을 복사해 채팅 정보의 정규식 보관 표(REGEX_VAULT)에 내용 지문으로 한 번만 두고, 답에는 그 지문 차례(m.qrShelfRegex[스와이프])만 적는다.
// 그 뒤로는 보관한 것으로 그려서, 정규식을 나중에 지우거나 고쳐도 그때 꼴 그대로다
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
// 같은 정규식인가: 내용으로 본다(메시지별 정규식 유지가 만든 덩이 정규식은 id 가 다 같아 id 로는 못 가림)
const sameScript = (a, b) => a.findRegex === b.findRegex && a.replaceString === b.replaceString;
/** 채팅 화면이 이 답에 쓰는 목록(원문 · 번역문 각각에 걸리는 다른 프리셋 덩이까지). 메시지별 정규식 유지가 없으면 null */
function liveListOf(pg) {
    const keep = lookKeep();
    if (!keep?.messageForList) return null;
    try {
        const a = keep.messageForList(pg.m, pg.text);
        const b = pg.trans ? keep.messageForList(pg.m, pg.trans) : [];
        return [...b.filter(x => !a.some(y => sameScript(x, y))), ...a];
    } catch (e) { console.warn(LOG, '이 답의 정규식 목록을 못 받아 지금 목록으로 그림', e); return null; }
}
/** list 가운데 원문 · 번역문을 실제로 바꾸는 것(앞 정규식이 바꾼 글에 이어서 돌림) */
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
// 보관한 정규식은 내용 지문이 열쇠라(바뀌면 열쇠가 바뀜) 열쇠 차례 · 답 글이 같으면 결과도 같다
const previewMemo = new WeakMap();   // 답 객체 → Map(열쇠 → { raw, value })
/** 이 답의 목록으로 fn 을 돌린다(나누기 · 미리 보기 판정 · messageFormatting 이 다 그 목록을 씀) */
function withPage(list, fn) {
    const before = pageList;
    pageList = list;
    try { return lookKeep()?.drawWith && list ? lookKeep().drawWith(list, fn) : fn(); } finally { pageList = before; }
}
/** 채팅 화면의 대사 꼴(이름 · 프사)을 그리는 확장이 있으면 기록 창 글에도(그 확장은 #chat 만 지켜봄) */
const drawSpeakers = box => { try { globalThis[Symbol.for('name2avatar.render')]?.(box); } catch (e) { console.warn(LOG, '대사 꼴을 못 그림', e); } };

const sameText = (a, b) => String(a).replace(/\s+/g, ' ').trim() === String(b).replace(/\s+/g, ' ').trim();

const globalRe = re => new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
/**
 * 문단(줄)으로 나눠 그리면 안 걸리는 덩이인가: HTML 문서를 내놓는 것, 여러 줄을 잡는 것, 한 줄을 통째로 잡는 것.
 * 메시지별 정규식 유지는 메시지 글 전체를 보고 그릴 덩이를 정해서, 한 줄짜리 머리 덩이도 줄만 따로 주면 안 그렸다
 */
function isBlockMatch(text, at, m, doc) {
    if (doc || m.includes('\n')) return true;
    const end = at + m.length;
    return (at === 0 || text[at - 1] === '\n') && (end === text.length || text[end] === '\n');
}
/** 화면 정규식이 통째로 잡는 덩이의 자리들. rules: 메시지 글 전체로 받은 화면 정규식 목록 */
function blockSpans(text, rules = frontendResFor(text)) {
    const t = String(text ?? ''), spans = [];
    for (const { re, doc } of rules) {
        for (const m of t.matchAll(globalRe(re))) {
            if (m[0] && isBlockMatch(t, m.index, m[0], doc)) spans.push([m.index, m.index + m[0].length]);
        }
    }
    return spans;
}
/** 빈 줄로 문단을 나누되, 화면 정규식이 통째로 잡는 덩이는 한 문단으로 둔다 */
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
/** 글을 상태창 덩이를 떼어 둔 문단들로 그린다(상태창은 iframe 꼴로) */
function drawChunks(text, fmt, rules) {
    const held = [];
    return splitParagraphs(holdFrontends(text, held, rules))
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
/**
 * '같이' 보기의 짝. 번역은 문단을 합치거나 나누기도 해서 차례 번호로 짝지으면 어긋난다.
 * 1) 번역기가 적어 둔 짝 기록이 이 원문 · 번역문과 맞으면 그 짝(짝 없는 원문 문단은 다음 짝의 원문 쪽에 붙임)
 * 2) 기록이 없거나 안 맞으면(다른 번역 확장 · 손 번역) 빈 줄로 나눈 문단 수가 같을 때만 차례대로
 * 3) 수가 다르면 번역 전체 다음에 원문 전체(어긋난 짝을 보이지 않으려고)
 * @returns {{ kind: 'record'|'order'|'blocks', pairs: [string, string][], miss: number }} miss: 짝 없이 홀로 보인 문단 수
 */
function pairWay(pg, c) {
    const source = c.substituteParams ? c.substituteParams(pg.text, c.name1, pg.m.name) : pg.text;
    // 화면 정규식은 메시지 글 전체로 받아 둔다(문단만 주면 메시지별 정규식 유지가 그 덩이를 안 그림)
    // 한쪽 보기와 같은 글(안 보이는 덩이를 뺀 글)로 받아야 같은 덩이가 걸린다(앞에 생각 글이 있으면 다르게 정해졌다)
    const rules = { t: frontendResFor(withoutHidden(pg.trans)), o: frontendResFor(withoutHidden(pg.text)) };
    const found = matchPairs(pairsRecordOf(pg), source, pg.trans, holdRulesOf(pg));
    if (found) return { ...pairsFromRecord(joinBlocks(found, pg.trans, source, rules)), rules, raw: found };
    const trans = withoutHidden(pg.trans), orig = withoutHidden(pg.text);
    const a = splitKeepingBlocks(trans, rules.t), b = splitKeepingBlocks(orig, rules.o);
    if (a.length === b.length) return { kind: 'order', pairs: a.map((t, i) => [t, b[i]]), miss: 0, rules };
    return { kind: 'blocks', pairs: [[trans, ''], ['', orig]], miss: 0, rules };
}
/**
 * 짝 기록의 문단 가운데 화면 정규식이 통째로 잡는 덩이에 걸친 것들을 한 문단으로 합친다(번역 · 원문 각각).
 * 번역 문단 여럿이 원문 한 문단으로 모이면 map 도 따라 합침
 */
/** 채팅에서 안 보이는 덩이(생각 글 · 숨기는 정규식 대상)의 자리: 여러 문단에 걸치면 문단마다 빼서는 못 지운다 */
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
        // 안 보이는 덩이 안에 적힌 여는 표시가 본문과 한 덩이로 묶이지 않게, 같은 길이의 빈칸으로 가리고 찾음
        const shown = hidden.reduce((t, [a, b]) => t.slice(0, a) + ' '.repeat(b - a) + t.slice(b), text);
        const spans = blockSpans(shown, list), out = [], from = [];
        // 안 보이는 덩이 안의 문단은 글을 비워 둠(짝 자리는 그대로)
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
    found.map.forEach((s, p) => { if (s >= 0 && map[t.from[p]] < 0) map[t.from[p]] = o.from[s]; });
    return { translation: t.parts, source: o.parts, map };
}
/**
 * 화면 정규식 하나가 본문을 통째로 감싸면(여는 표시부터 닫는 표시까지 한 덩이) 그 덩이는 문단으로 못 나눠 그려서 원문 칸이 하나도 안 붙었다.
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
            if (!hit) return;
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
            if (t.trim()) pairs.push([t, '']);
            return;
        }
        const o = Array.from({ length: s - next + 1 }, (_, k) => src(next + k)).filter(x => x.trim()).join('\n\n');
        miss += s - next;
        next = s + 1;
        if (t.trim() || o.trim()) pairs.push([t, o]);
    });
    const rest = Array.from({ length: found.source.length - next }, (_, k) => src(next + k)).filter(x => x.trim());
    miss += rest.length;
    if (rest.length) pairs.push(['', rest.join('\n\n')]);
    return { kind: 'record', pairs, miss };
}

/**
 * 상태창: 화면용 정규식이 답에 HTML 문서 통째를 코드 덩이로 그려 넣으면, 채팅에서는 상태창을 그리는 확장이 `#chat > .mes` 안의 그 `<pre>` 만
 * iframe 으로 바꿔 그린다. 기록 창은 #chat 밖이라 코드 글자로 남았다
 * → 그 확장이 iframe 에 넣는 문서를 같은 파일로 지어 여기서도 iframe 으로 그린다.
 * iframe 안에서 쓰는 전역(TavernHelper · SillyTavern 등)도 채팅과 같은 predefine.js 가 부모 창에서 가져온다.
 */
const FRONT_DIR = '/scripts/extensions/third-party/JS-Slash-Runner/src/iframe/';
// 채팅에서 상태창으로 그리는 글인지: 그 확장과 같은 판정
const isFrontendText = s => ['html>', '<head>', '<body'].some(tag => String(s).includes(tag));
// 채팅에서 그 확장이 그리지 않는 때(확장이 꺼짐 · 렌더러 끔)엔 여기서도 코드 덩이 그대로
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
 * 본문의 상태창 코드 덩이를 iframe 으로 바꾼다. 높이는 iframe 안의 adjust_iframe_height.js 가 내용에 맞춘다(채팅과 같음).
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
// 본문을 감싸는 덩이(글 대부분)는 미리 보기에서 빼면 본문이 사라지므로 남긴다
const BODY_SHARE = 0.4;
const BOX_TAG = /<(div|table|section|details|style|header|article)\b/i;
/**
 * 미리 보는 글에서 화면 정규식이 꾸밈 화면으로 바꾸는 덩이(상태창 · 머리 덩이 등: 여러 줄을 잡거나 HTML 문서를 내놓는 것)를 뺀다.
 * 이름 목록이 아니라 그 글에 실제로 쓰이는 화면 정규식이 잡는 자리로 가린다
 */
function withoutBlocks(text) {
    let t = String(text ?? '');
    const total = t.length || 1;
    for (const { sc, re, doc } of frontendResFor(t)) {
        // 한 줄을 통째로 잡는 덩이는 꾸밈 화면(덩이 태그)을 그리는 것만: 대사 줄을 색칠만 하는 정규식까지 빼면 본문이 빠진다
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
 * 잡은 덩이는 그 자리에서 그 정규식으로 바꿔 둔다: 덩이만 따로 다시 그리면, 글 대부분을 차지하는 덩이는 본문으로 보고
 * 그리지 않는 정규식(메시지별 정규식 유지의 다른 프리셋 블록)이 있어 코드로 안 바뀌었다.
 */
function holdFrontends(text, held, rules) {
    let t = String(text ?? '');
    // HTML 문서를 내놓는 정규식, 그리고 줄로 나누면 안 걸리는 덩이(isBlockMatch)는 미리 그 자리에서 바꿔 둠
    for (const { sc, re, doc } of rules ?? frontendResFor(t)) {
        const src = t;
        t = src.replace(globalRe(re), (...a) => {
            const m = a[0], named = typeof a[a.length - 1] === 'object' && a[a.length - 1] !== null;
            const at = a[a.length - (named ? 3 : 2)];
            if (!isBlockMatch(src, at, m, doc)) return m;
            held.push(regexKit.run(sc, m));
            return `\n\n${FRONT_MARK}${held.length - 1}\n\n`;
        });
    }
    return t;
}
function heldIndex(chunk) {
    const k = String(chunk).trim().match(new RegExp(`^${FRONT_MARK}(\\d+)$`))?.[1];
    return k == null ? null : Number(k);
}
/** 바꿔 둔 덩이를 그린다: 코드 울타리 안의 문서는 채팅에서처럼 코드 덩이로(그다음 showFrontends 가 iframe 으로), 아니면 보통처럼 */
function heldHtml(out, fmt) {
    const fence = String(out ?? '').match(/```[^\n]*\n([\s\S]*?)\n?```/);
    return fence ? `<pre><code>${esc(fence[1])}</code></pre>` : fmt(out);
}

/** QR 기록 창의 뼈대: 위 줄(탭, 찾기, 여러 개 지우기, 닫기), 거르개, 목록과 자세히, 내보내기 줄, 고르기 줄 */
function archivePanelHtml(items, c, closeBtn) {
    return `<div id="qsp_line" data-bl-native-ext-colors>
        <div class="qln-backdrop"></div>
        <div class="qln-pop" role="dialog" aria-label="QR 기록">
          <div class="qln-top">
            <div class="qln-logo"><span class="ttl">QR 기록</span></div>
            <div class="qln-tabs">
              <button data-view="line" data-label="보관함">보관함</button>
              ${items.length ? `<button data-view="chat" data-label="채팅에 남긴 QR">채팅에 남긴 QR</button>` : ''}
            </div>
            <span class="qln-cur"><span class="qln-cur-name">${esc(c.getCurrentChatId() ? c.name2 || '' : '')}</span><small></small></span>
            <input class="qln-search" type="search" placeholder="QR 이름이나 답 내용으로 찾기">
            <button class="qln-b qln-expbtn" data-act="export" title="보이는 답들을 복사하거나 txt로 저장" aria-label="내보내기" aria-pressed="false"><i class="fa-solid fa-file-export"></i></button>
            <button class="qln-b qln-pickbtn" data-act="pick" title="여러 개를 골라서 한꺼번에 지우기" aria-label="여러 개 지우기"><i class="fa-solid fa-list-check"></i> <span>여러 개 지우기</span></button>
            ${closeBtn}
          </div>
          <div class="qln-filters"></div>
          <div class="qln-main">
            <div class="qln-list"></div>
            <div class="qln-detail"></div>
          </div>
          <div class="qln-selbar qrs-hidden">
            <span class="qln-selcount">0개 골랐어요</span>
            <button class="qln-b" data-act="sel-all">보이는 것 전체 선택</button>
            <button class="qln-b" data-act="sel-cancel">취소</button>
            <button class="qln-b d" data-act="sel-del"><i class="fa-solid fa-trash-can"></i> 지우기</button>
          </div>
          <div class="qln-exp qrs-hidden" role="dialog" aria-label="내보내기"></div>
        </div></div>`;
}

/** 보관함 목록: 찾기 · 세트 거르개로 기록을 고르고, 이야기 차례대로 시간 줄에 카드로 그림 */
function panelLineView(P) {
    const { c, store, root, list, search, sub, picked } = P;
    // ---- line ----
    const buildStops = () => {
        const place = makePlacer(c.chat);
        const q = search.value.trim().toLowerCase();
        const hit = en => !q || [en.label, en.name, displayText(en.name), en.set, ...(en.msgs ?? []).flatMap(m => [m.mes, m.extra?.display_text])]
            .some(v => textHas(String(v ?? '').toLowerCase(), q));
        // in the order the QRs were used (oldest first)
        const usedAt = en => { const p = entryPages(en)[0]; const m = momentOf(p?.date ?? en.msgs?.[0]?.send_date, en.ts); return m.valueOf(); };
        P.stops = store.filter(en => hit(en) && (!P.setFilter || (en.set || '') === P.setFilter))
            .map(en => ({ en, pos: place(en), t: usedAt(en) }))
            .sort((a, b) => a.t - b.t || a.pos - b.pos);
    };
    // 미리 보는 글에는 읽는 글만: 화면용 정규식이 답 앞에 그려 넣는 코드 덩이(HTML 문서 통째)가 먼저 오면 태그 글자가 미리 보기에 그대로 나왔다
    const noCode = html => String(html).replace(/<pre\b[\s\S]*?<\/pre>/gi, ' ').replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, ' ');
    const noMarkup = text => String(text).replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/<!DOCTYPE[\s\S]*?(?:<\/html>|$)/gi, ' ');
    const plain = (t, n = 140) => htmlToText(noCode(c.messageFormatting(noMarkup(withoutBlocks(withoutHidden(t))), '', false, false, -1))).replace(/\s+/g, ' ').trim().slice(0, n);
    /** 보관함 답의 미리 보기 글(raw 는 그 답의 번역문이나 원문). 보관 표에 아직 안 적힌 답은 null(쉬는 틈에 채움) */
    const previewOf = (pg, raw, n = 140) => {
        const keys = vaultKeysOf(pg);
        if (!keys) return null;
        let box = previewMemo.get(pg.m);
        if (!box) previewMemo.set(pg.m, box = new Map());
        const id = `${pg.k}|${n}|${raw === pg.trans ? 't' : 'o'}|${keys.join(',')}`;
        const hit = box.get(id);
        if (hit && hit.raw === raw) return hit.value;
        const value = withPage(pageListOf(pg, c.chatMetadata, true), () => plain(raw, n));
        box.set(id, { raw, value });
        return value;
    };
    const momentOf = (d, ts) => { try { const m = d ? c.timestampToMoment(d) : null; if (m?.isValid?.()) return m; } catch { /* below */ } return c.timestampToMoment(ts || Date.now()); };
    const renderFilters = () => {
        const counts = new Map();
        for (const en of store) counts.set(en.set || '', (counts.get(en.set || '') ?? 0) + 1);
        const box = root.querySelector('.qln-filters');
        if (counts.size < 2) { box.innerHTML = ''; return; }
        box.innerHTML = `<button data-set="" class="${P.setFilter === '' ? 'on' : ''}">전체 <b>${store.length}</b></button>`
            + [...counts].sort((x, y) => y[1] - x[1]).map(([k, n]) => `<button data-set="${esc(k)}" class="${P.setFilter === k ? 'on' : ''}">${esc(k || '세트 모름')} <b>${n}</b></button>`).join('');
    };
    // when a search matched inside the answer (not the name), show the text around the match instead of the opening lines
    const searchSnip = (en, pages) => {
        const q = search.value.trim().toLowerCase();
        if (!q || [en.label, en.name, displayText(en.name), en.set].some(v => String(v ?? '').toLowerCase().includes(q))) return '';
        for (const p of pages) for (const raw of [p.trans, p.text]) {
            if (raw == null) continue;
            const t = previewOf(p, raw, Infinity) ?? withPage(pageListOf(p, c.chatMetadata, true), () => plain(raw, Infinity));
            const i = t.toLowerCase().indexOf(q);
            if (i < 0) continue;
            const a = Math.max(0, i - 30), b = Math.min(t.length, i + q.length + 50);
            return `${a > 0 ? '…' : ''}${esc(t.slice(a, i))}<mark>${esc(t.slice(i, i + q.length))}</mark>${esc(t.slice(i + q.length, b))}${b < t.length ? '…' : ''}`;
        }
        return '';
    };
    const renderList = () => {
        const chat = c.chat;
        // 채팅을 안 연 홈 화면에서는 이름 · 개수 대신 안내(홈 화면의 안내 글이 메시지로 세어졌음)
        sub.textContent = c.getCurrentChatId() ? ` 메시지 ${chat.length}개, QR ${store.length}개` : '채팅을 열면 QR 기록이 보여요';
        renderFilters();
        if (!P.stops.length) {
            list.innerHTML = `<div class="qln-empty">${store.length ? '찾는 QR이 없어요.' : '이 채팅에선 아직 치운 QR 답이 없어요.<br><small>책장에서 QR을 돌리면 다음 메시지를 보낼 때 여기로 와요.</small>'}</div>`;
            return;
        }
        const rows = ['<div class="qln-tl">', '<div class="qln-ev cap"><div class="qln-when"></div><div class="qln-pin"></div><div class="qln-cap">채팅 시작</div></div>'];
        // QRs used at the same point of the story (same message, or one or two messages apart) share one spot;
        // the further the story moved on before the next QR, the more room on the line
        const NEAR = 2;
        const groups = [];
        P.stops.forEach((s, i) => {
            const pages = entryPages(s.en);
            const mo = momentOf(pages[0]?.date ?? s.en.msgs?.[0]?.send_date, s.en.ts);
            const it = { s, i, pages, mo };
            const g = groups[groups.length - 1];
            if (g && Math.abs(s.pos - g.lastPos) <= NEAR) { g.items.push(it); g.lastPos = s.pos; g.firstPos = Math.min(g.firstPos, s.pos); g.maxPos = Math.max(g.maxPos, s.pos); }
            else groups.push({ items: [it], firstPos: s.pos, lastPos: s.pos, maxPos: s.pos });
        });
        let prevPos = -1;
        for (const g of groups) {
            const skipped = Math.max(0, g.firstPos - prevPos - 1);
            // log scale: 1 message ≈ 8px, 10 ≈ 30px, 100 ≈ 54px, capped at 72px
            const room = skipped <= 0 || prevPos < 0 ? 6 : Math.round(Math.min(40, 8 + Math.log2(skipped + 1) * 4));
            rows.push(`<div class="qln-ev skip" style="--room:${room}px"><div class="qln-when"></div><div class="qln-pin"></div><div class="qln-cap">${skipped > 0 ? `메시지 ${skipped}개` : ''}</div></div>`);
            const many = g.items.length > 1;
            const anchor = chat[g.firstPos];
            const cards = g.items.map(({ s, i, pages, mo }) => {
                const en = s.en;
                const first = pages[0];
                const preview = first ? previewOf(first, first.trans ?? first.text) : '';
                const snip = searchSnip(en, pages);
                return `<div class="qln-card2 ${!P.picking && P.sel === en ? 'sel' : ''} ${P.picking && picked.has(en) ? 'picked' : ''}" data-i="${i}">
                    <div class="qln-card2-top">${P.picking ? `<i class="qln-pick fa-${picked.has(en) ? 'solid fa-square-check' : 'regular fa-square'}"></i>` : ''}<span class="t">${esc(displayText(en.name) || en.label || 'QR')}</span><span class="tm">${esc(mo.format('HH:mm'))}</span></div>
                    <div class="qln-card2-set">${esc([en.set, pages.length > 1 ? `답 ${pages.length}개` : '', many && s.pos !== g.firstPos ? `#${s.pos} 뒤` : ''].filter(Boolean).join(' · '))}</div>
                    ${snip ? `<div class="qln-card2-pv">${snip}</div>` : preview ? `<div class="qln-card2-pv">${esc(preview)}</div>` : preview === null ? '<div class="qln-card2-pv" data-wait>&nbsp;</div>' : ''}
                </div>`;
            }).join('');
            const sel_ = g.items.some(x => x.s.en === P.sel);
            rows.push(`<div class="qln-ev qr ${sel_ ? 'sel' : ''} ${many ? 'many' : ''}">
                <div class="qln-when"><b>#${Math.max(0, g.firstPos)}</b><small>${esc(shortDate(anchor?.send_date, g.items[0].s.en.ts))}</small></div>
                <div class="qln-pin"><i></i>${many ? `<em>${g.items.length}</em>` : ''}</div>
                <div class="qln-group">${cards}</div></div>`);
            prevPos = Math.max(prevPos, g.maxPos);
        }
        const rest = chat.length - 1 - prevPos;
        if (rest > 0) rows.push(`<div class="qln-ev skip" style="--room:6px"><div class="qln-when"></div><div class="qln-pin"></div><div class="qln-cap">메시지 ${rest}개</div></div>`);
        rows.push(`<div class="qln-ev cap now"><div class="qln-when"></div><div class="qln-pin"></div><div class="qln-cap">지금: #${chat.length - 1}</div></div>`, '</div>');
        list.innerHTML = rows.join('');
    };
    Object.assign(P, { buildStops, plain, previewOf, renderList });
}

/** 답 본문(번역 · 원문 · 같이)을 그리고 그린 뒤 상태창 · 글꼴 · 원문 끼우기를 마무리 */
function panelAnswerBody(P) {
    const { c, detail } = P;
    // 답 본문: 번역 · 원문 · 같이(보관함 상세와 채팅에 남긴 QR 상세가 같이 씀)
    const answerBody = (pg, mode, fmt, bothPairs) => (!pg ? '<div class="qln-muted">내용이 없어요.</div>'
        // 카드 안 끼워 넣기는 짝 기록이 없을 때만(있으면 기록으로 문단 짝을 그림)
        : mode === 'both' && HTML_BLOCK_RE.test(pg.text) && !pairsRecordOf(pg) ? `<div class="mes_text qln-inline-pair">${drawTranslation(() => fmt(withoutHidden(pg.trans)))}</div>`
        : mode === 'both' ? bothPairs()
        : `<div class="mes_text">${mode === 'trans' ? drawTranslation(() => fmt(withoutHidden(pg.trans))) : fmt(withoutHidden(pg.text))}</div>`);
    let lastWay = null;   // 방금 그린 '같이' 의 짝(큰 덩이 안에 원문을 끼울 때 씀)
    const pairsHtml = (pg, fmt) => {
        const way = lastWay = pairWay(pg, c);
        detail.dataset.pairWay = way.kind;
        detail.dataset.pairs = String(way.pairs.length);
        detail.dataset.pairMiss = String(way.miss);
        return way.pairs.map(([t, o]) => {
            // a paragraph left untranslated would show twice: once is enough
            if (t && o && sameText(t, o)) o = '';
            return `<div class="qln-pair">${t ? `<div class="mes_text">${drawTranslation(() => drawChunks(t, fmt, way.rules.t))}</div>` : ''}${o ? `<div class="mes_text qln-pair-o">${drawChunks(o, fmt, way.rules.o)}</div>` : ''}</div>`;
        }).join('');
    };
    const finishBody = (pg, mode, fmt) => {
        const inline = detail.querySelector('.qln-inline-pair');
        if (inline && pg) {
            detail.dataset.pairWay = 'inline';
            // 원문을 하나도 못 끼웠으면 문단 짝(차례 짝 또는 두 덩이)으로 다시 그림
            if (!pairInline(inline, fmt(pg.text))) inline.outerHTML = pairsHtml(pg, fmt);
        }
        if (mode === 'both' && lastWay?.raw) tuckOriginals(detail, lastWay, fmt);
        drawSpeakers(detail.querySelector('.qln-mes'));
        const answer = detail.querySelector('.qln-mes');
        dressFonts(answer);
        showFrontends(answer, { dropOrig: mode === 'both' }).then(() => dressFonts(answer));   // 상태창 iframe 은 나중에 생긴다
        // 원문 쪽이 그려 보니 빈 칸(생각 글 · 숨기는 정규식만 든 조각, 번역 쪽과 같아 뺀 상태창)이면 왼쪽 선만 덩그러니 보였다 → 그 칸은 뺀다
        for (const box of detail.querySelectorAll('.qln-pair-o')) if (!box.textContent.trim() && !box.querySelector('img,iframe,pre,svg,video,canvas,table,hr')) box.remove();
    };
    const segHtml = (pg, mode) => (pg?.trans ? `<div class="qln-seg">
                        <button data-mode="trans" class="${mode === 'trans' ? 'on' : ''}">번역</button>
                        <button data-mode="orig" class="${mode === 'orig' ? 'on' : ''}">원문</button>
                        <button data-mode="both" class="${mode === 'both' ? 'on' : ''}">같이</button></div>` : '<span class="qln-muted small">번역 없음</span>');
    Object.assign(P, { answerBody, finishBody, pairsHtml, segHtml });
}

/** 보관함 상세: 고른 기록의 답을 그리고, 보관 표에 안 적힌 옛 답을 쉬는 틈에 적음 */
function panelLineDetail(P) {
    const { c, store, root, closeBtn, main, list, detail } = P;
    // 휴대폰은 답을 여는 동안 머리 줄이 숨어 목록이 길어지고, 길어진 만큼 목록 끝자리가 당겨진다 → 닫을 때 보던 자리로
    let listTop = 0;
    const showDetail = () => {
        listTop = list.scrollTop;
        main.classList.add('show-detail');
    };
    const hideDetail = () => {
        if (!main.classList.contains('show-detail')) return;
        main.classList.remove('show-detail');
        if (window.matchMedia('(max-width: 760px)').matches) list.scrollTop = listTop;
    };
    const renderDetail = () => {
        const s = P.stops.find(x => x.en === P.sel);
        const pg0 = s ? entryPages(s.en)[P.page] ?? entryPages(s.en)[0] : null;
        if (pg0 && keepPageRegex(c.chatMetadata, pg0)) vaultDirty = true;
        withPage(pg0 ? pageListOf(pg0, c.chatMetadata, true) : null, () => drawDetail(s));
        fillVault();
    };
    // 보관 표에 아직 안 적힌 옛 답은 창을 연 뒤 쉬는 틈에 하나씩 적고(답마다 정규식 목록을 정하느라 수십 ms), 카드 미리 보기를 채운다.
    // 다 적은 뒤에만 한 번 저장한다: 적을 때마다 저장하면 채팅 파일 통째를 쓰느라(큰 채팅은 1초 넘게) 멈췄다
    let vaultDirty = false, filling = false;
    const meta = c.chatMetadata;
    const idle = fn => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 500 }) : setTimeout(() => fn({ timeRemaining: () => 8 }), 30));
    const fillCard = en => {
        const i = P.stops.findIndex(x => x.en === en);
        const slot = i < 0 ? null : list.querySelector(`.qln-card2[data-i="${i}"] .qln-card2-pv[data-wait]`);
        if (!slot) return;
        const first = entryPages(en)[0];
        const text = first ? P.previewOf(first, first.trans ?? first.text) : '';
        if (text) { slot.textContent = text; slot.removeAttribute('data-wait'); } else slot.remove();
    };
    const fillVault = () => {
        if (filling) return;
        const todo = store.filter(en => entryPages(en).some(pg => !vaultKeysOf(pg)));
        if (!todo.length) { if (vaultDirty) { vaultDirty = false; c.saveMetadataDebounced(); } return; }
        filling = true;
        // 맨 아래(최근)가 먼저 보이므로 뒤에서부터
        const step = deadline => {
            if (ctx().chatMetadata !== meta) { filling = false; return; }   // 다른 채팅으로 옮김: 그 채팅 정보에 적지 않음
            do {
                const en = todo.pop();
                if (!en) break;
                for (const pg of entryPages(en)) if (keepPageRegex(meta, pg)) vaultDirty = true;
                if (root.isConnected) fillCard(en);
            } while (todo.length && deadline.timeRemaining() > 10);
            if (todo.length) { idle(step); return; }
            filling = false;
            if (vaultDirty) { vaultDirty = false; c.saveMetadataDebounced(); }
        };
        idle(step);
    };
    const drawDetail = (s) => {
        if (!s) { detail.innerHTML = '<div class="qln-empty">왼쪽 목록에서 QR을 골라 주세요.</div>'; return; }
        const en = s.en;
        const pages = entryPages(en);
        if (P.page >= pages.length) P.page = 0;
        const pg = pages[P.page];
        let mode = lineMode();
        if (!pg?.trans) mode = 'orig';
        const fmt = t => c.messageFormatting(t ?? '', pg.m.name, false, false, -1);
        const bothPairs = () => P.pairsHtml(pg, fmt);
        const anchor = c.chat[s.pos];
        const meta = en.key ? S().meta?.[en.key] : null;
        const body = P.answerBody(pg, mode, fmt, bothPairs);
        // 자리 · 세트 · 답 수는 제목 아래 한 줄(옛 꼴)에만, 작은 칸에는 그 줄에 없는 쓴 때 · 원래 버튼만(같은 말이 두 번 나오지 않게)
        const headSub = [`${en.set || '세트 모름'} · #${Math.max(0, s.pos)}${anchor?.name ? ` ${anchor.name}` : ''} 메시지 뒤`, pages.length > 1 ? `답 ${pages.length}개` : ''].filter(Boolean).join(' · ');
        const chips = [shortDate(pg?.date, en.ts), en.label && displayText(en.name) && en.label !== en.name ? `원래 버튼 ${en.label}` : ''].filter(Boolean);
        detail.innerHTML = `<div class="qln-detail-inner">
            <div class="qln-head">
                <div class="qln-head-row">
                    <button class="qln-back" data-act="back" title="목록으로"><i class="fa-solid fa-arrow-left"></i></button>
                    <h2 class="qln-title" data-act="rename" title="눌러서 이름 바꾸기">${esc(displayText(en.name) || en.label || 'QR')} <i class="fa-solid fa-pen qln-title-pen"></i></h2>
                    <div class="qln-head-acts">
                        <button class="qln-b qln-wide" data-act="restore" title="${S().restoreAtUse ? '이 QR을 쓴 자리(바로 위 메시지 뒤)에' : '채팅 맨 끝에'} 보이는 메시지로 넣어요"><i class="fa-solid fa-arrow-up-from-bracket"></i> 채팅에 넣기</button>
                        <button class="qln-b d qln-wide" data-act="del"><i class="fa-solid fa-trash-can"></i> 지우기</button>
                        <details class="qln-more"><summary class="qln-b" title="더 보기"><i class="fa-solid fa-ellipsis"></i></summary>
                            <div class="qln-more-menu">
                                <button class="qln-b qln-narrow" data-act="restore"><i class="fa-solid fa-arrow-up-from-bracket"></i> 채팅에 넣기</button>
                                <button class="qln-b" data-act="jump"><i class="fa-solid fa-location-crosshairs"></i> 그 시점으로 가기</button>
                                <button class="qln-b" data-act="export1"><i class="fa-solid fa-copy"></i> 복사 및 내보내기</button>
                                <button class="qln-b d qln-narrow" data-act="del"><i class="fa-solid fa-trash-can"></i> 지우기</button>
                            </div></details>
                        ${closeBtn}
                    </div>
                </div>
                <div class="qln-head-sub">${esc(headSub)}</div>
                ${meta?.desc ? `<div class="qln-desc">${esc(displayText(meta.desc))}</div>` : ''}
                <div class="qln-chips">${chips.map(x => `<span class="qln-tag">${esc(x)}</span>`).join('')}</div>
                ${inputsBlockHtml(pageInputs(pg) ?? en.inputs)}
            </div>
            <div class="qln-body">
                <div class="qln-bar">
                    ${P.segHtml(pg, mode)}
                    ${pages.length > 1 ? `<div class="qln-nav"><button data-nav="-1" title="이전 답"><i class="fa-solid fa-chevron-left"></i></button><span>${P.page + 1} / ${pages.length}</span><button data-nav="1" title="다음 답"><i class="fa-solid fa-chevron-right"></i></button><button data-act="delone" class="qln-delone" title="이 답만 지우기"><i class="fa-solid fa-trash-can"></i></button></div>` : ''}
                    <button class="qln-jump" data-act="mesbottom" title="답 맨 아래로"><i class="fa-solid fa-arrow-down"></i></button>
                </div>
                <div class="qln-mes">
                    ${answerNameHtml(pg)}
                    ${body}
                    <div class="qln-mes-foot"><button class="qln-jump" data-act="mestop" title="답 맨 위로"><i class="fa-solid fa-arrow-up"></i></button></div>
                </div>
                ${anchor ? `<details class="qln-ctx"><summary><small>바로 앞 이야기: #${s.pos} ${esc(anchor.name ?? '')}</small></summary><div>${esc(P.plain(anchor.extra?.display_text ?? anchor.mes, 160))}</div></details>` : ''}
            </div></div>`;
        P.finishBody(pg, mode, fmt);
    };
    Object.assign(P, { hideDetail, renderDetail, showDetail });
}

/** 채팅에 남긴 QR: 목록 줄과 상세, 상세 안 버튼 처리 */
function panelChatView(P) {
    const { c, items, closeBtn, list, detail, search, sub } = P;
    // 채팅에 남긴 QR 상세: 보관함 상세와 같은 꼴(번역 · 원문 · 같이, 답 본문). 답은 채팅의 그 메시지 그대로라 고치기 · 지우기는 없음
    const chatPages = it => entryPages({ msgs: [c.chat[it.id]].filter(Boolean) });
    const renderChatDetail = () => {
        const it = items.find(x => x.id === P.chatSel);
        const pg0 = it && c.chat[it.id] ? chatPages(it)[P.chatPage] ?? chatPages(it)[0] : null;
        withPage(pg0 ? pageListOf(pg0) : null, drawChatDetail);
    };
    const drawChatDetail = () => {
        const it = items.find(x => x.id === P.chatSel);
        if (!it || !c.chat[it.id]) { detail.innerHTML = '<div class="qln-empty">왼쪽 목록에서 QR을 골라 주세요.</div>'; return; }
        const pages = chatPages(it);
        if (P.chatPage >= pages.length) P.chatPage = 0;
        const pg = pages[P.chatPage];
        let mode = lineMode();
        if (!pg?.trans) mode = 'orig';
        const fmt = t => c.messageFormatting(t ?? '', pg.m.name, false, false, -1);
        const src = it.sources[pg?.k ?? it.current];
        const meta = src?.key ? S().meta?.[src.key] : null;
        const headSub = [`${src?.set || '세트 모름'} · #${it.id}${pg?.m?.name ? ` ${pg.m.name}` : ''} 메시지`, pages.length > 1 ? `답 ${pages.length}개` : ''].filter(Boolean).join(' · ');
        const chips = [shortDate(pg?.date, 0)].filter(Boolean);
        detail.innerHTML = `<div class="qln-detail-inner">
            <div class="qln-head">
                <div class="qln-head-row">
                    <button class="qln-back" data-act="back" title="목록으로"><i class="fa-solid fa-arrow-left"></i></button>
                    <h2 class="qln-title">${esc(src?.label || it.name || 'QR')}</h2>
                    <div class="qln-head-acts">
                        <details class="qln-more"><summary class="qln-b" title="더 보기"><i class="fa-solid fa-ellipsis"></i></summary>
                            <div class="qln-more-menu">
                                <button class="qln-b" data-act="jump"><i class="fa-solid fa-location-crosshairs"></i> 그 메시지로 가기</button>
                                <button class="qln-b" data-act="export1"><i class="fa-solid fa-copy"></i> 복사 및 내보내기</button>
                            </div></details>
                        ${closeBtn}
                    </div>
                </div>
                <div class="qln-head-sub">${esc(headSub)}</div>
                ${meta?.desc ? `<div class="qln-desc">${esc(displayText(meta.desc))}</div>` : ''}
                <div class="qln-chips">${chips.map(x => `<span class="qln-tag">${esc(x)}</span>`).join('')}</div>
                ${inputsBlockHtml(pageInputs(pg))}
            </div>
            <div class="qln-body">
                <div class="qln-bar">
                    ${P.segHtml(pg, mode)}
                    ${pages.length > 1 ? `<div class="qln-nav"><button data-nav="-1" title="이전 답"><i class="fa-solid fa-chevron-left"></i></button><span>${P.chatPage + 1} / ${pages.length}</span><button data-nav="1" title="다음 답"><i class="fa-solid fa-chevron-right"></i></button></div>` : ''}
                    <button class="qln-jump" data-act="mesbottom" title="답 맨 아래로"><i class="fa-solid fa-arrow-down"></i></button>
                </div>
                <div class="qln-mes">
                    ${answerNameHtml(pg)}
                    ${P.answerBody(pg, mode, fmt, () => P.pairsHtml(pg, fmt))}
                    <div class="qln-mes-foot"><button class="qln-jump" data-act="mestop" title="답 맨 위로"><i class="fa-solid fa-arrow-up"></i></button></div>
                </div>
            </div></div>`;
        P.finishBody(pg, mode, fmt);
    };
    const chatDetailClick = async (e) => {
        const it = items.find(x => x.id === P.chatSel);
        const nav = e.target.closest('[data-nav]')?.dataset.nav;
        if (nav && it) {
            const pages = chatPages(it), n = pages.length;
            P.chatPage = (P.chatPage + Number(nav) + n) % n;
            // 창에서 넘겨 본 답을 이 항목의 '펼친 답'으로: 내보내기 '보이는 답들만' · 목록 카드 이름 · 미리 보기가 이 답을 따른다
            it.viewIdx = pages[P.chatPage]?.k ?? it.viewIdx;
            const row = list.querySelector(`.qln-crow[data-id="${it.id}"]`);
            if (row) { const fresh = rowFor(it); row.replaceWith(fresh); P.markSel(fresh); }
            renderChatDetail();
            return;
        }
        const md = e.target.closest('[data-mode]')?.dataset.mode;
        if (md) { setLineMode(md); renderChatDetail(); return; }
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'back') { P.hideDetail(); return; }
        if (act === 'mesbottom' || act === 'mestop') { P.jumpInAnswer(act === 'mestop'); return; }
        if (!it) return;
        if (act === 'stamp') { askStamp(chatPages(it)[P.chatPage]); return; }
        if (act === 'jump') await P.jumpTo(it.id);
        if (act === 'export1') {
            const k = chatPages(it)[P.chatPage]?.k ?? it.current;
            P.openExport(e.target.closest('.qln-more'), () => [{ ...it, current: k }], true);
        }
    };
    // ---- QR answers still in the chat: 한 줄 = QR 이름 · #번호 · 답 첫 줄, 누르면 그 메시지로 ----
    const rowFor = (it) => {
        const src = it.sources[it.viewIdx]?.label ?? '';
        // 보관함 카드와 같은 길로(생각 글 · 코드 덩이 · 숨기는 정규식 대상 뺀 뒤 자름), 번역이 있으면 번역 글
        const shownPage = chatPages(it).find(p => p.k === it.viewIdx);
        const preview = withPage(shownPage ? pageListOf(shownPage) : null, () => P.plain(it.translations[it.viewIdx] ?? it.swipes[it.viewIdx] ?? '', 200));
        return el(`<button class="qln-crow ${it.id === P.chatSel ? 'sel' : ''}" data-id="${it.id}"><span class="qln-crow-head"><span class="t">${esc(src || it.name)}</span><small>#${it.id}</small></span><span class="pv">${esc(preview || '(내용 없음)')}</span></button>`);
    };
    const renderChat = () => {
        const q = search.value.trim().toLowerCase();
        sub.textContent = c.getCurrentChatId() ? ` 채팅에 남은 QR 답 ${items.length}개` : '채팅을 열면 QR 기록이 보여요';
        P.shown = items.filter(it => !q || textHas(`${it.name} ${it.sources.filter(Boolean).map(s => `${s.label} ${s.set ?? ''}`).join(' ')} ${it.swipes.join(' ')}`.toLowerCase(), q));
        list.innerHTML = '';
        if (!P.shown.length) { list.innerHTML = '<div class="qln-empty">찾는 답이 없어요.</div>'; return; }
        P.shown.forEach(it => list.append(rowFor(it)));
    };
    Object.assign(P, { chatDetailClick, chatPages, renderChat, renderChatDetail });
}

/** 답 맨 위 · 맨 아래로 가기 */
function panelAnswerJump(P) {
    const { detail } = P;
    /**
     * 답의 맨 위나 맨 아래로: 답이 있는 칸(detail)만 움직인다(scrollIntoView 는 바깥 창까지 밀었다).
     * 화면 가까이 와야 불러와지는 상태창이 가는 동안 커져 목표가 밀리므로, 멈춘 뒤와 그 뒤 잠깐 크기가 바뀔 때 자리를 다시 맞춘다.
     */
    const JUMP_STILL_MS = 150, JUMP_GROW_MS = 1000;
    let endJump = null;
    const jumpInAnswer = toTop => {
        endJump?.();
        const mes = detail.querySelector('.qln-mes');
        if (!mes) return;
        const move = behavior => {
            const box = detail.getBoundingClientRect(), answer = mes.getBoundingClientRect();
            detail.scrollTo({ top: detail.scrollTop + (toTop ? answer.top - box.top : answer.bottom - box.bottom), behavior });
        };
        const stop = new AbortController();
        let timer = 0, grow = null;
        const end = () => { clearTimeout(timer); grow?.disconnect(); stop.abort(); };
        endJump = end;
        const settle = () => {
            if (grow) return;
            grow = new ResizeObserver(() => { if (mes.isConnected) move('auto'); else end(); });
            grow.observe(mes);   // 걸자마자 한 번 불린다: 멈춘 뒤의 자리 맞추기
            timer = setTimeout(end, JUMP_GROW_MS);
        };
        const wait = () => { if (!grow) { clearTimeout(timer); timer = setTimeout(settle, JUMP_STILL_MS); } };
        detail.addEventListener('scroll', wait, { passive: true, signal: stop.signal });
        // 손으로 넘기면 그만둔다. 상태창 위에서 넘기는 손짓은 이 창에 오지 않아 상태창 안에서도 듣는다
        const hands = [detail, ...[...mes.querySelectorAll('.qln-front')].map(frame => frame.contentWindow).filter(Boolean)];
        for (const hand of hands) for (const type of ['wheel', 'touchstart']) hand.addEventListener(type, end, { passive: true, signal: stop.signal });
        move('smooth');
        wait();
    };
    Object.assign(P, { jumpInAnswer });
}

/** 여러 개 지우기에서 끌어서 고르기(마우스 끌기, 손가락 길게 누른 뒤 끌기) */
function bindPanelPickDrag(P) {
    const { list, picked } = P;
    // ── 여러 개 지우기: 끌어서 고르기 ──
    // 사진 앱처럼 지나간 카드를 한꺼번에 고르고, 이미 고른 카드에서 시작하면 한꺼번에 푼다. 처음 카드와 지금 카드 사이만 바뀌고,
    // 되돌아오면 벗어난 카드는 끌기 전 상태로 돌아간다. 마우스는 누른 채 끌면 바로. 손가락은 목록을 위아래로 넘기는 손짓과 겹치지 않게
    // 체크 자리에서 시작하거나, 카드를 길게 누른 뒤 끌 때만(Gmail · 사진 앱과 같은 길). 목록 위 · 아래 끝에 닿으면 저절로 넘어간다.
    const paintPick = (card, on) => {
        card.classList.toggle('picked', on);
        const icon = card.querySelector('.qln-pick');
        if (icon) icon.className = `qln-pick fa-${on ? 'solid fa-square-check' : 'regular fa-square'}`;
    };
    const dragPick = { on: false, swallow: false, start: -1, cur: -1, add: true, before: null, y: 0, raf: 0, timer: 0 };
    const pickCards = () => [...list.querySelectorAll('.qln-card2[data-i]')];
    const cardAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('#qsp_line .qln-card2[data-i]') ?? null;
    const dragTo = card => {
        if (!card) return;
        const cards = pickCards(), at = cards.indexOf(card);
        if (at < 0 || at === dragPick.cur) return;
        dragPick.cur = at;
        const [a, b] = dragPick.start < at ? [dragPick.start, at] : [at, dragPick.start];
        cards.forEach((cd, k) => {
            const en = P.stops[Number(cd.dataset.i)]?.en;
            if (!en) return;
            const on = k >= a && k <= b ? dragPick.add : dragPick.before.has(en);
            if (on) picked.add(en); else picked.delete(en);
            if (cd.classList.contains('picked') !== on) paintPick(cd, on);
        });
        P.updatePick();
    };
    const EDGE = 48;
    const autoScroll = () => {
        dragPick.raf = 0;
        if (!dragPick.on) return;
        const r = list.getBoundingClientRect();
        const speed = dragPick.y < r.top + EDGE ? -Math.ceil((r.top + EDGE - dragPick.y) / 4) : dragPick.y > r.bottom - EDGE ? Math.ceil((dragPick.y - r.bottom + EDGE) / 4) : 0;
        if (!speed) return;
        list.scrollTop += speed;
        dragTo(cardAt(r.left + r.width / 2, Math.min(Math.max(dragPick.y, r.top + 4), r.bottom - 4)));
        dragPick.raf = requestAnimationFrame(autoScroll);
    };
    const dragMove = (x, y) => {
        dragPick.y = y;
        dragTo(cardAt(x, y));
        if (!dragPick.raf) dragPick.raf = requestAnimationFrame(autoScroll);
    };
    const beginDrag = (card, immediate) => {
        const cards = pickCards();
        dragPick.start = cards.indexOf(card);
        if (dragPick.start < 0) return false;
        const en = P.stops[Number(card.dataset.i)]?.en;
        dragPick.add = !picked.has(en);
        dragPick.before = new Set(picked);
        dragPick.cur = -1;
        dragPick.on = true;
        list.classList.add('qln-dragging');
        if (immediate) { dragTo(card); dragPick.swallow = true; }
        return true;
    };
    const endDrag = () => {
        clearTimeout(dragPick.timer);
        if (!dragPick.on) return;
        dragPick.on = false;
        cancelAnimationFrame(dragPick.raf); dragPick.raf = 0;
        list.classList.remove('qln-dragging');
        setTimeout(() => { dragPick.swallow = false; }, 350);   // 손을 뗀 뒤 누름이 안 오는 경우(다른 카드에서 뗌)에도 다음 누름은 살림
    };
    // 마우스: 누른 채 다른 카드로 넘어가면 끌기
    list.addEventListener('pointerdown', e => {
        if (!P.picking || e.pointerType === 'touch' || e.button !== 0) return;
        const card = e.target.closest('.qln-card2[data-i]');
        if (!card) return;
        e.preventDefault();   // 끄는 동안 글자가 골라지지 않게
        let begun = false;
        const move = ev => {
            if (!begun) { const over = cardAt(ev.clientX, ev.clientY); if (!over || over === card) return; begun = beginDrag(card, true); dragPick.swallow = true; }
            if (begun) dragMove(ev.clientX, ev.clientY);
        };
        const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); endDrag(); };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
    });
    // 손가락: 체크 자리에서 시작하면 바로, 그 밖은 길게 누른 뒤(그 전에 움직이면 보통 넘기기)
    // touchmove 는 늘 붙여 둔다(손을 댄 뒤에 붙이면 브라우저가 이미 넘기기로 정해 막을 수 없었음)
    const HOLD_MS = 350, SLOP = 8;
    const touch = { card: null, x: 0, y: 0, armed: false };
    list.addEventListener('touchstart', e => {
        touch.card = null;
        if (!P.picking || e.touches.length !== 1) return;
        const card = e.target.closest('.qln-card2[data-i]');
        if (!card) return;
        const t = e.touches[0];
        Object.assign(touch, { card, x: t.clientX, y: t.clientY, armed: !!e.target.closest('.qln-pick') });
        if (!touch.armed) dragPick.timer = setTimeout(() => { touch.armed = true; beginDrag(card, true); navigator.vibrate?.(10); }, HOLD_MS);
    }, { passive: true });
    list.addEventListener('touchmove', e => {
        if (!touch.card) return;
        const t = e.touches[0];
        if (!touch.armed) { if (Math.hypot(t.clientX - touch.x, t.clientY - touch.y) > SLOP) { clearTimeout(dragPick.timer); touch.card = null; } return; }
        e.preventDefault();   // 고르는 동안은 목록이 손을 따라 넘어가지 않게(끝에 닿으면 저절로 넘김)
        if (!dragPick.on) beginDrag(touch.card, true);
        dragMove(t.clientX, t.clientY);
    }, { passive: false });
    const touchEnd = () => { touch.card = null; endDrag(); };
    list.addEventListener('touchend', touchEnd);
    list.addEventListener('touchcancel', touchEnd);
    list.addEventListener('contextmenu', e => { if (P.picking && e.target.closest('.qln-card2[data-i]')) e.preventDefault(); });   // 길게 누를 때 뜨는 메뉴 막기
    Object.assign(P, { dragPick, paintPick });
}

/** 목록 누르기: 카드를 열거나, 고르는 중이면 체크 */
function bindPanelListClick(P) {
    const { items, list, detail, picked } = P;
    const markSel = row => {
        for (const x of list.querySelectorAll('.qln-card2.sel, .qln-ev.qr.sel, .qln-crow.sel')) x.classList.remove('sel');
        row.classList.add('sel');
        row.closest('.qln-ev.qr')?.classList.add('sel');
    };
    list.addEventListener('click', e => {
        const f = e.target.closest('[data-set]');
        if (f) return;
        const crow = e.target.closest('.qln-crow[data-id]');
        if (crow) {
            P.chatSel = Number(crow.dataset.id);
            P.chatPage = Math.max(0, P.chatPages(items.find(x => x.id === P.chatSel) ?? { id: -1 }).findIndex(p => p.k === (items.find(x => x.id === P.chatSel)?.viewIdx ?? 0)));
            markSel(crow);
            detail.scrollTop = 0;
            P.renderChatDetail();
            P.showDetail();
            return;
        }
        const row = e.target.closest('.qln-card2[data-i]');
        if (!row) return;
        if (P.picking) {
            if (P.dragPick.swallow) { P.dragPick.swallow = false; return; }   // 끌기로 이미 고름: 손을 뗄 때 오는 누름은 버림
            const en = P.stops[Number(row.dataset.i)]?.en;
            if (!en) return;
            if (picked.has(en)) picked.delete(en); else picked.add(en);
            P.paintPick(row, picked.has(en));
            P.updatePick();
            return;
        }
        P.sel = P.stops[Number(row.dataset.i)]?.en ?? null;
        P.page = 0;
        // 고른 표시만 옮긴다: 목록 전체를 다시 그리면 항목이 많을 때 누를 때마다 멈췄다.
        // 맨 위로 되돌리기는 새 글을 넣기 전에(넣은 뒤에 하면 새 글 배치를 그 자리에서 다시 재야 해서 느림)
        markSel(row);
        detail.scrollTop = 0;
        P.renderDetail();
        P.showDetail();
    });
    Object.assign(P, { markSel });
}

/** 보관함 상세 안 버튼(넘기기, 이름 바꾸기, 답 지우기, 채팅에 넣기, 복사, 지우기) */
function bindPanelDetailClick(P) {
    const { c, store, detail } = P;
    detail.addEventListener('click', async e => {
        if (P.view === 'chat') { await P.chatDetailClick(e); return; }
        const s = P.stops.find(x => x.en === P.sel);
        const nav = e.target.closest('[data-nav]')?.dataset.nav;
        if (nav && s) { const n = entryPages(s.en).length; P.page = (P.page + Number(nav) + n) % n; P.renderDetail(); return; }
        const md = e.target.closest('[data-mode]')?.dataset.mode;
        if (md) { setLineMode(md); P.renderDetail(); return; }
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'back') { P.hideDetail(); return; }
        // (2026-11-06) 긴 답: 답 맨 위 · 맨 아래로
        if (act === 'mesbottom' || act === 'mestop') { P.jumpInAnswer(act === 'mestop'); return; }
        if (!s) return;
        if (act === 'stamp') { askStamp(entryPages(s.en)[P.page]); return; }
        if (act === 'rename') {
            const h = detail.querySelector('.qln-title');
            if (!h || h.querySelector('input')) return;
            const old = s.en.name || '';
            h.innerHTML = `<input class="qln-title-in" value="${esc(displayText(old) || s.en.label || '')}">`;
            const inp = h.querySelector('input');
            inp.focus(); inp.select();
            let done = false;
            const finish = async (keep) => {
                if (done) return; done = true;
                const v = inp.value.trim();
                if (keep && v && v !== (displayText(old) || s.en.label)) { s.en.name = v; await c.saveMetadata(); }
                P.renderList(); P.renderDetail();
            };
            inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') { ev.stopPropagation(); finish(false); } });
            inp.addEventListener('blur', () => finish(true));
            return;
        }
        if (act === 'delone') {
            const pages = entryPages(s.en);
            const pg = pages[P.page];
            if (!pg) return;
            const last = pages.length <= 1;
            const ok = await c.Popup.show.confirm(last ? '마지막 답이에요. 이 기록을 통째로 지울까요?' : `이 답(${P.page + 1}/${pages.length})만 지울까요?`, '지운 뒤 알림을 누르면 되돌릴 수 있어요.');
            if (!ok) return;
            const en = s.en;
            const at = store.indexOf(en);
            const before = structuredClone(en.msgs);
            if (last) store.splice(at, 1);
            else dropPage(en, pg);
            await c.saveMetadata();
            if (last) P.sel = null; else P.page = Math.min(P.page, entryPages(en).length - 1);
            P.render();
            toastr.info('답을 지웠어요.<br><b><u>되돌리기</u></b>', 'QR 책장', {
                timeOut: 10000, extendedTimeOut: 5000, escapeHtml: false,
                onclick: async () => {
                    en.msgs = before;
                    if (!store.includes(en)) store.splice(Math.min(at, store.length), 0, en);
                    await c.saveMetadata();
                    if (document.getElementById('qsp_line')) { P.sel = en; P.render(); }
                    toastr.success('되돌렸어요.');
                },
            });
            return;
        }
        if (act === 'jump') await P.jumpTo(s.pos);
        if (act === 'restore') {
            // 스와이프가 여러 개인 답: 보고 있는 답만 넣을지, 통째로(보던 답을 펼친 채로) 넣을지 물음
            const pages = entryPages(s.en);
            const pg = pages[P.page] ?? pages[0];
            const n = Array.isArray(pg?.m?.swipes) ? pg.m.swipes.length : 1;
            let pick = null;
            if (pg && n > 1) {
                const r = await c.Popup.show.confirm('채팅에 넣기', `이 답은 스와이프가 ${n}개예요. 이 답(${pg.k + 1}번째)만 넣을까요, 전부 넣을까요?`, { okButton: '이 답만', cancelButton: '취소', customButtons: ['전부'] });
                if (r === 1) pick = { msg: pg.m, k: pg.k, only: true };
                else if (r === 2) pick = { msg: pg.m, k: pg.k, only: false };
                else return;
            }
            if (!await restoreEntry(s.en, s.pos, pick)) return;
            if (pick?.only) {
                // 넣은 답은 기록에서 빼고, 남은 답이 없으면 항목도 뺌
                dropPage(s.en, pg);
                if (!entryPages(s.en).length) { const i = store.indexOf(s.en); if (i >= 0) store.splice(i, 1); }
                await c.saveMetadata();
                if (store.includes(s.en)) { P.page = Math.min(P.page, entryPages(s.en).length - 1); P.render(); return; }
            }
            P.sel = null; P.render();
        }
        if (act === 'export1') P.openExport(e.target.closest('.qln-more'), () => [archiveExportItem(s, P)].filter(Boolean), true);
        if (act === 'del') {
            const ok = await c.Popup.show.confirm('QR 기록에서 이 답을 지울까요?', '지우면 되돌릴 수 없어요.');
            if (!ok) return;
            store.splice(store.indexOf(s.en), 1);
            await c.saveMetadata();
            P.sel = null; P.render();
        }
    });
}

/** 탭 · 고르기 상태에 맞춰 창 전체를 다시 그림 */
function panelRender(P) {
    const { store, items, root, main, list, detail, selbar, pickBtn } = P;
    const render = () => {
        root.querySelectorAll('.qln-tabs button').forEach(b => b.classList.toggle('on', b.dataset.view === P.view));
        main.classList.toggle('is-chat', P.view === 'chat');
        root.querySelector('.qln-filters').classList.toggle('qrs-hidden', P.view === 'chat');
        P.hideDetail();
        if (P.view === 'chat') P.picking = false;
        P.closeExport();
        pickBtn.classList.toggle('qln-vacant', P.view === 'chat' || P.picking || !store.length);
        selbar.classList.toggle('qrs-hidden', !P.picking);
        main.classList.toggle('is-picking', P.picking);
        // 상세 칸은 숨겨지기만 하니 그 안 상태창 iframe 을 치워 둔다(돌아오면 renderDetail 이 다시 그림)
        if (P.view === 'chat') {
            // 처음엔 맨 아래(최근) 항목을 골라 둠(휴대폰은 목록부터)
            if (P.chatSel == null && !window.matchMedia('(max-width: 760px)').matches) P.chatSel = items[items.length - 1]?.id ?? null;
            detail.innerHTML = '';
            P.renderChat(); P.renderChatDetail();
            if (!chatShown) { chatShown = true; list.scrollTop = list.scrollHeight; }
            return;
        }
        P.buildStops();
        if (!P.sel || !P.stops.some(s => s.en === P.sel)) P.sel = window.matchMedia('(max-width: 760px)').matches ? null : P.stops[P.stops.length - 1]?.en ?? null;
        P.renderList(); P.renderDetail();
        // 위가 이야기 앞쪽: 처음 열면 맨 아래(최근)가 보이게
        if (!listShown) { listShown = true; list.scrollTop = list.scrollHeight; }
        else list.querySelector('.qln-card2.sel')?.scrollIntoView({ block: 'nearest' });
    };
    let listShown = false, chatShown = false;
    Object.assign(P, { render });
}

/** 보관함 기록 하나를 내보내기 글 꼴(taggedChatItems 와 같은 칸)로: 기록 안의 답 하나하나가 변형 하나, 펼친 답은 상세에서 보고 있는 답 */
export function archiveExportItem(s, P) {
    const pages = entryPages(s.en);
    if (!pages.length) return null;
    const shown = s.en === P.sel ? P.page : pages.findIndex(p => p.k === (p.m.swipe_id ?? 0));
    const label = s.en.label ?? null;
    return {
        id: Math.max(0, s.pos),
        name: displayText(s.en.name) || label || 'QR',
        date: pages[0].date ?? '',
        current: Math.min(Math.max(shown, 0), pages.length - 1),
        srcLabel: label,
        sources: pages.map(() => (label ? { label } : null)),
        swipes: pages.map(p => p.text),
        translations: pages.map(p => p.trans),
    };
}

/** 내보내기 칸: 머리 줄 버튼(보이는 답들) · 답 상세 ⋯ 메뉴(그 답 하나) 바로 아래에 펼침 */
function bindExportPanel(P) {
    const { root } = P;
    const expBtn = root.querySelector('.qln-expbtn');
    const pop = root.querySelector('.qln-exp');
    const host = root.querySelector('.qln-pop');
    // 고른 값은 창이 열려 있는 동안 두 자리(목록 전체 · 답 하나)가 같이 씀.
    // 내보낼 목록(list)은 칸을 열 때 한 번 만든다: 칸 밖을 누르면 접히니 열린 동안 목록이 바뀌지 않음
    const exp = { scope: 'current', text: 'orig', anchor: null, list: [], swipes: 0, one: false };
    const seg = (k, v, label) => `<button type="button" data-k="${k}" data-v="${v}" class="${exp[k] === v ? 'on' : ''}" aria-pressed="${exp[k] === v}">${label}</button>`;
    const draw = () => {
        // 답 하나에 스와이프도 하나면 고를 것이 없어 '답' 줄을 뺌
        const scopeRow = exp.one && exp.swipes <= 1 ? ''
            : `<div class="qln-exp-row"><div class="qln-exp-seg">${seg('scope', 'current', exp.one ? '이 답만' : '보이는 답들만')}${seg('scope', 'all', '스와이프 전부')}</div></div>`;
        pop.innerHTML = `${scopeRow}
            <div class="qln-exp-row"><div class="qln-exp-seg">${seg('text', 'orig', '원문')}${seg('text', 'trans', '번역문')}${seg('text', 'both', '둘 다')}</div></div>
            <div class="qln-exp-acts"><button type="button" class="qln-b" data-act="exp-copy"><i class="fa-solid fa-copy"></i> 복사</button><button type="button" class="qln-b" data-act="exp-file"><i class="fa-solid fa-download"></i> txt 저장</button></div>`;
    };
    // 누른 자리 바로 아래, 그 자리의 오른쪽 끝에 맞춤. 좁은 화면에서 왼쪽으로 넘치면 창 안쪽 12px 까지만 밀어 둠
    const place = () => {
        const h = host.getBoundingClientRect(), r = exp.anchor.getBoundingClientRect();
        const most = h.width - pop.offsetWidth - 12;
        pop.style.top = `${Math.round(r.bottom - h.top + 6)}px`;
        pop.style.right = `${Math.round(Math.max(12, Math.min(h.right - r.right, most)))}px`;
    };
    P.closeExport = () => {
        pop.classList.add('qrs-hidden');
        exp.anchor = null;
        expBtn.classList.remove('on');
        expBtn.setAttribute('aria-pressed', 'false');
    };
    /** anchor 아래에 칸을 펼침. getItems 는 내보낼 답 목록을 만드는 함수, one 은 답 하나짜리 */
    P.openExport = (anchor, getItems, one = false) => {
        if (!anchor) return;
        const again = exp.anchor === anchor;
        P.closeExport();
        if (again) return;   // 같은 버튼을 다시 누르면 접기
        if (anchor.tagName === 'DETAILS') anchor.open = false;   // ⋯ 메뉴는 닫고 그 자리에 칸을 폄
        const list = getItems();
        Object.assign(exp, { anchor, list, swipes: list.reduce((n, it) => n + it.swipes.length, 0), one });
        draw();
        pop.classList.remove('qrs-hidden');
        place();
        if (anchor === expBtn) { expBtn.classList.add('on'); expBtn.setAttribute('aria-pressed', 'true'); }
    };
    // 지금 탭에서 보이는 답들(찾기 · 세트 거르개를 거친 목록)
    const listItems = () => (P.view === 'chat'
        ? P.shown.map(it => ({ ...it, current: it.viewIdx ?? it.current }))
        : P.stops.map(s => archiveExportItem(s, P)).filter(Boolean));
    expBtn.addEventListener('click', () => P.openExport(expBtn, listItems));
    // 칸 밖을 누르면 접음(머리 줄 버튼은 그 버튼의 누르기가 접기를 맡음)
    root.addEventListener('pointerdown', e => {
        if (!exp.anchor || pop.contains(e.target)) return;
        if (exp.anchor === expBtn && expBtn.contains(e.target)) return;
        P.closeExport();
    }, true);
    const exportText = () => {
        if (!exp.list.length) { toastr.warning('내보낼 답이 없어요.'); return null; }
        return { text: exportItemsText(exp.list, { scope: exp.scope, text: exp.text, htmlToText }), n: exp.list.length };
    };
    pop.addEventListener('click', async e => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.k) { exp[b.dataset.k] = b.dataset.v; draw(); return; }
        if (b.dataset.act !== 'exp-copy' && b.dataset.act !== 'exp-file') return;
        const out = exportText();
        if (!out) return;
        const what = exp.one ? '이 답을' : `답 ${out.n}개를`;
        if (b.dataset.act === 'exp-copy') {
            if (await copyText(out.text)) toastr.success(`${what} 복사했어요.`); else toastr.error('복사가 막혀 있어요.');
            return;
        }
        const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '_');
        downloadText(`QR답_${stamp}.txt`, out.text);
        toastr.success(`${what} 저장했어요.`);
    });
}

/** 여러 개 지우기 고르기 줄 */
function bindPanelBars(P) {
    const { c, store, selbar, pickBtn, picked } = P;
    const updatePick = () => {
        for (const en of [...picked]) if (!store.includes(en)) picked.delete(en);
        selbar.querySelector('.qln-selcount').textContent = `${picked.size}개 골랐어요`;
        const all = P.stops.length && P.stops.every(s => picked.has(s.en));
        selbar.querySelector('[data-act="sel-all"]').textContent = all ? '전체 선택 풀기' : '보이는 것 전체 선택';
    };
    const setPicking = on => { P.picking = on; picked.clear(); updatePick(); P.render(); };
    pickBtn.addEventListener('click', () => setPicking(true));
    selbar.addEventListener('click', async e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'sel-cancel') setPicking(false);
        if (act === 'sel-all') {
            const all = P.stops.length && P.stops.every(s => picked.has(s.en));
            for (const s of P.stops) { if (all) picked.delete(s.en); else picked.add(s.en); }
            updatePick(); P.renderList();
        }
        if (act === 'sel-del') {
            if (!picked.size) { toastr.info('지울 걸 먼저 골라 주세요.'); return; }
            const gone = store.map((en, at) => ({ en, at })).filter(x => picked.has(x.en));
            const ok = await c.Popup.show.confirm(`QR 기록 ${gone.length}개를 지울까요?`, '지운 뒤 알림을 누르면 되돌릴 수 있어요.');
            if (!ok) return;
            for (const { en } of gone) store.splice(store.indexOf(en), 1);
            await c.saveMetadata();
            if (picked.has(P.sel)) P.sel = null;
            setPicking(false);
            toastr.info(`${gone.length}개를 지웠어요.<br><b><u>되돌리기</u></b>`, 'QR 책장', {
                timeOut: 10000, extendedTimeOut: 5000, escapeHtml: false,
                onclick: async () => {
                    for (const { en, at } of gone) if (!store.includes(en)) store.splice(Math.min(at, store.length), 0, en);
                    await c.saveMetadata();
                    if (document.getElementById('qsp_line')) P.render();
                    toastr.success('되돌렸어요.');
                },
            });
        }
    });
    Object.assign(P, { updatePick });
}

export function openPanel(startView = null) {
    document.getElementById('qsp_line')?.remove();
    const c = ctx();
    const store = (c.chatMetadata.qrShelfArchive ??= []);
    // 채팅에 남긴 QR: 메시지 번호 작은 것(오래된 것)이 위
    const items = taggedChatItems(c.chat).sort((a, b) => a.id - b.id);
    for (const it of items) it.viewIdx = it.current;
    const closeBtn = '<button class="qln-x" title="닫기" aria-label="닫기"><i class="fa-solid fa-xmark"></i></button>';
    const root = el(archivePanelHtml(items, c, closeBtn));
    // the theme's panel tint is see-through; the window takes the same color, solid, so the chat behind doesn't show
    const tint = String(getComputedStyle(document.documentElement).getPropertyValue('--SmartThemeBlurTintColor')).match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
    if (tint && !document.body.classList.contains('salty')) root.style.setProperty('--qln-bg', `rgb(${tint[1]}, ${tint[2]}, ${tint[3]})`);
    document.body.append(root);
    hiddenRes = null;   // regexes may have changed since last time
    const search = root.querySelector('.qln-search');
    // 창 안 화면들이 같이 쓰는 것: 칸과, 화면을 오가며 바뀌는 상태(고른 기록, 넘긴 답 등). 화면마다 나눈 함수가 여기에 처리기를 붙임
    const P = {
        c, store, items, root, closeBtn, search,
        main: root.querySelector('.qln-main'),
        list: root.querySelector('.qln-list'),
        detail: root.querySelector('.qln-detail'),
        sub: root.querySelector('.qln-cur small'),
        selbar: root.querySelector('.qln-selbar'),
        pickBtn: root.querySelector('.qln-pickbtn'),
        view: startView === 'chat' && items.length ? 'chat' : 'line',
        sel: null,
        shown: [],
        page: 0,
        // 여러 개 골라 한꺼번에 지우기: 고르는 동안엔 카드를 누르면 열지 않고 체크만
        picking: false,
        picked: new Set(),
        stops: [],   // [{ en, pos }] in story order
        setFilter: '',
        chatSel: null,
        chatPage: 0,
    };
    loadHiddenRes().then(() => {
        if (!root.isConnected) return;
        if (P.view === 'line') P.renderDetail(); else { P.renderChat(); P.renderChatDetail(); }
    });

    const close = () => { root.remove(); document.removeEventListener('keydown', onKey, true); window.removeEventListener('blur', onFrameFocus); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    P.jumpTo = async (pos) => {
        close();
        try { await c.executeSlashCommandsWithOptions(`/chat-jump ${Math.max(0, pos)}`, { handleParserErrors: true }); }
        catch { mesElement(pos)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    };
    // 그리는 함수만 만들어 붙이는 것(아무것도 그리지 않음)
    panelLineView(P);
    panelAnswerBody(P);
    panelLineDetail(P);
    panelChatView(P);
    panelAnswerJump(P);
    panelRender(P);
    // 처리기를 다는 것: 원래 차례대로(목록 끌기 → 목록 누르기 → 상세 누르기 → 아래 줄)
    bindPanelPickDrag(P);
    bindPanelListClick(P);
    bindPanelDetailClick(P);
    bindExportPanel(P);
    bindPanelBars(P);
    root.querySelectorAll('.qln-tabs button').forEach(b => b.addEventListener('click', () => { P.view = b.dataset.view; P.render(); }));
    root.querySelector('.qln-filters').addEventListener('click', e => {
        const b = e.target.closest('[data-set]');
        if (!b) return;
        P.setFilter = b.dataset.set;
        P.sel = null;
        P.render();
    });
    let t = null;
    search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(P.render, 200); });
    root.addEventListener('click', e => { if (e.target.closest('.qln-x')) close(); });
    // 열린 ⋯ 메뉴(details)는 그 밖을 누르면 닫음: details 는 제 요약 줄을 다시 눌러야만 닫혀 메뉴가 떠 있었다
    const closeMenus = (keep = null) => { for (const d of root.querySelectorAll('details.qln-more[open]')) if (!d.contains(keep)) d.open = false; };
    root.addEventListener('pointerdown', e => closeMenus(e.target), true);
    // 답 본문이 iframe(HTML 카드)이면 그 안 누르기는 이 문서에 오지 않음: 초점이 창 안 iframe 으로 넘어간 것을 보고 메뉴와 내보내기 칸을 닫음
    function onFrameFocus() {
        setTimeout(() => {
            const f = document.activeElement;
            if (f?.tagName !== 'IFRAME' || !root.contains(f)) return;
            closeMenus();
            P.closeExport();
        });
    }
    window.addEventListener('blur', onFrameFocus);
    const pop = root.querySelector('.qln-pop');
    const popSize = panelHeight(pop, 'record', () => Math.round(window.innerHeight - (matchMedia(PHONE).matches ? 0 : 32)));
    dragToClose(pop, '.qln-top', close, { height: popSize });
    edgeHeight(pop, popSize, { centered: true });
    root.querySelector('.qln-backdrop').addEventListener('click', close);
    P.render();
}

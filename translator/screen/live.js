// 상태창 · 카드 글자 번역을 화면에 붙이는 곳(브라우저에서만 돈다). 줄 뽑기 · 맞추기 · 기록은 옆의 순수 파일들이 하고,
// 여기는 화면 찾기 · 번역 요청 · 기록 읽고 쓰기 · 입히는 때만 맡는다. 실리태번에 닿는 것은 전부 넘겨받는다(host).
// 기록은 상태창 번역 목록과 같은 저장(store/status.js)을 그대로 쓰고, 사람 · 이름은 본문 번역과 같은 재료를 같은 식으로 싣는다(job/engine.js partsOf).

import { scan, ask, answer, holes, isLetterRun, keyOf, linePairs } from './lines.js';
import { stringsOf, valuesOf, talkOf, readable } from './strings.js';
import { open } from '../store/status.js';
import { dress } from './dress.js';
import { showSide as flipSides } from './sides.js';
import { drawnBy, leaver } from './kept.js';
import { ask as askModel, TOGETHER_NOTE } from './ask.js';
import * as people from '../core/people.js';
import * as terms from '../core/terms.js';
import { proseIn } from '../ui/message/paragraphs.js';
import { watchIn } from '../ui/dom.js';

const books = new Map();      // 기록 이름 → { name, rec, handle(저장을 여는 손이 준 것), ready(약속) }
const seen = new WeakMap();   // 글 조각 → 우리가 써 넣은 글
const watched = new WeakSet();   // 감시를 붙인 iframe 문서
/**
 * 속성 바뀜이 숨겨 둔 칸을 드러냈나: hidden 이 빠짐, style 의 display 나 visibility 가 바뀜, class 가 바뀐 요소 아래에 글이 있음.
 * 숨긴 칸 안의 글은 입히지 않고 넘기므로(host.skip) 드러날 때 다시 입혀야 한다(휴대폰 화면: 잠금을 풀면 목록이 원문이었다).
 * style 이 계속 바뀌는 화면(시계, 움직임)에서 자꾸 다시 입히지 않게 보이기와 상관없는 바뀜은 넘긴다
 */
function uncovered(record) {
    const el = record.target, name = record.attributeName, was = record.oldValue ?? '';
    if (name === 'hidden') return !el.hasAttribute('hidden');
    if (name === 'style') {
        const part = text => (String(text ?? '').match(/(?:display|visibility)\s*:[^;]*/gi) ?? []).join(';').replace(/\s+/g, '');
        return part(was) !== part(el.getAttribute('style'));
    }
    return was !== (el.getAttribute('class') ?? '') && Boolean(el.textContent?.trim());
}

/** 우리가 번역을 써 넣어 생긴 바뀜인가(그 글 조각의 글이 우리가 써 넣은 글 그대로) */
const ownWrite = record => record.type === 'characterData' && seen.get(record.target) === record.target.nodeValue;

// 열어 본 캐릭터마다 남기지 않고 최근 것만 둔다. 밀려난 캐릭터로 돌아오면 다시 연다: 여는 손(start.js 의 host.open)이
// 캐릭터마다 같은 기록을 돌려주므로(bridge.js shared) 고친 것과 저장을 기다리는 것이 그대로 이어진다
const BOOKS_MAX = 20;
/** 캐릭터의 기록. 처음 한 번 저장을 여는 손(host.open)에서 받는다: 상태창 번역 목록과 같은 기록이다 */
function book(host) {
    const name = host.recordName();
    if (!books.has(name)) {
        const entry = { name, rec: open(null), handle: null, ready: null };
        entry.ready = host.open(name)
            .then(handle => { entry.handle = handle; entry.rec = handle.rec; })
            .catch(error => console.debug('[번역] 상태창 기록을 열지 못했어요', error));   // 빈 기록으로 입힌다(저장은 안 한다)
        books.set(name, entry);
        if (books.size > BOOKS_MAX) books.delete(books.keys().next().value);
    }
    return books.get(name);
}
/** 그 캐릭터의 기록을 곧 저장한다(저장을 여는 손이 모아서 한 번에, 캐릭터마다 따로) */
const saveSoon = entry => entry.handle?.save();
/** 원문이 있던 곳(host.placeOf: 그 캐릭터 기록에서 요청을 보낸 메시지로 찾는다. 모르면 undefined) */
const placeOf = (host, entry, text) => host.placeOf?.(entry.name, text);

/** 이 메시지의 화면들: 본문 칸과 그 안 iframe 의 문서 몸통. 원문으로 볼 정규식이 그린 iframe 은 뺀다 */
function roots(host, id, kept) {
    const text = host.textOf(id);
    if (!text) return [];
    const out = [{ root: text, frame: false }];
    for (const frame of text.querySelectorAll('iframe')) {
        let doc = null;
        try { doc = frame.contentDocument; } catch { /* 다른 출처 */ }
        if (doc?.body && !(kept && isKeptPage(doc, kept))) out.push({ root: doc.body, frame: true, doc, el: frame });
    }
    return out;
}

const pages = new WeakMap();   // iframe 문서 → { templates, body, kept }
/** 이 iframe 을 원문으로 볼 정규식이 그렸는가. 문서 하나에 한 번만 본다(코드를 훑는 데 시간이 든다) */
function isKeptPage(doc, kept) {
    const was = pages.get(doc);
    if (was?.templates === kept.all && was.body === doc.body) return was.kept;
    const code = [...doc.querySelectorAll('style, script:not([src])')].map(el => el.textContent).join('\n');
    const result = kept.templates.includes(drawnBy(code, kept.all));
    if (code && doc.readyState === 'complete') pages.set(doc, { templates: kept.all, body: doc.body, kept: result });
    return result;
}

const parseHtml = html => new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body;

/** 입힐 때 넘길 것: 원문 그대로 둘 줄을 고르는 함수와, 저장에 원문이 빈 줄을 채우는 함수 */
function dressing(host, entry, tpl, kept) {
    if (kept) kept.leave ??= leaver(kept.blocks, parseHtml, host.skip);
    return { skip: host.skip, frames: tpl.frames, seen, leave: kept?.leave, onLine: line => host.fillSource?.(entry.name, line), side: host.side?.() ?? 'tr' };
}

/** 정규식 템플릿들을 읽어 줄 키와 구멍 든 줄을 뽑는다(템플릿 글이 같으면 한 번만 읽는다) */
const frameMemo = new Map();
const FRAME_MEMO_MAX = 200;   // 정규식을 고치는 동안 옛 템플릿 글이 쌓이지 않게: 넘으면 가장 먼저 읽은 것부터 버린다
function readTemplates(templates) {
    const keys = new Set(), frames = [];
    for (const html of templates) {
        if (!frameMemo.has(html)) {
            const doc = new DOMParser().parseFromString(`<body>${html.replace(/```[a-z]*\n?|```/g, '')}</body>`, 'text/html'), own = { keys: [], frames: [] };
            for (const line of scan(doc.body)) { const h = holes(line.text); if (h) own.frames.push(h); else if (line.key) own.keys.push(line.key); }
            frameMemo.set(html, own);
            if (frameMemo.size > FRAME_MEMO_MAX) frameMemo.delete(frameMemo.keys().next().value);
        }
        const own = frameMemo.get(html);
        own.keys.forEach(k => keys.add(k)); frames.push(...own.frames);
    }
    return { keys, frames };
}

/** 기록만 입힌다(요청 없음). 본문 칸에서는 정규식 템플릿에서 나온 줄만 건드린다(본문 문단은 본문 번역의 몫) */
function paint(host, id, entry, tpl, kept, again = false) {
    const missing = [], base = dressing(host, entry, tpl, kept), how = again ? { ...base, again } : base;
    for (const r of roots(host, id, kept)) {
        if (base.side !== 'src') dressCss(stylesIn(r), entry.rec);
        const result = dress(r.root, entry.rec, how);
        for (const line of result.missing) if (r.frame || tpl.keys.has(line.key)) missing.push(line);
        if (r.frame && r.doc && !watched.has(r.doc)) {
            watched.add(r.doc);
            // 눌러야 뜨는 화면 · 스크립트가 나중에 채우는 글: 새로 생기거나 바뀐 곳만 다시 입힌다.
            // 글 조각의 글자가 바뀐 것(characterData)도 본다: 글 조각을 그대로 두고 글자만 고쳐 쓰는 상태창이 있다.
            // 다만 우리가 번역을 써 넣은 것(seen 과 같은 글)뿐이면 넘긴다: 다시 입혀도 바꿀 것이 없다
            let queued = false;
            watchIn(r.el, r.doc.body, records => {
                if (queued || host.busy() || records.every(record => ownWrite(record) || (record.type === 'attributes' && !uncovered(record)))) return;
                queued = true;
                // 속성만 바뀐 것(칸 보이기)은 잇달아 오기 쉽다: 조금 더 묶어 화면 전체를 자주 다시 훑지 않게
                const wait = records.every(record => record.type === 'attributes') ? 150 : 50;
                // 그림 그리기 차례(requestAnimationFrame)에 맡기면 화면 밖이나 뒤에 있는 iframe 에서는 돌지 않는다: 짧은 시계로
                r.doc.defaultView.setTimeout(() => {
                    queued = false;
                    if (!r.doc.body) return;
                    const now = dressing(host, entry, tpl, kept);   // 보기를 바꾼 뒤에 생긴 글도 지금 보기대로
                    if (now.side !== 'src') dressCss(stylesIn(r), entry.rec);
                    dress(r.doc.body, entry.rec, now);
                }, wait);
            }, { characterData: true, shown: true });
        }
    }
    return missing;
}

// CSS 가 그리는 글(content: "状态："). 글자 마디가 아니라 줄 뽑기(scan)가 못 본다:
//   따로 모아 글 조각으로 묻고(gather), 번역이 있으면 <style> 안의 그 글을 바꿔 끼운다(paint).
//   원문으로 되돌릴 때는 메시지를 다시 그리므로 <style> 도 원래대로 돌아온다. 역슬래시가 든 글(아이콘 글꼴 코드)은 건드리지 않는다
const CSS_CONTENT = /(\bcontent\s*:\s*)(["'])((?:(?!\2)[^\\\n])*)\2/g;
const cssDone = new WeakMap();   // <style> → 우리가 써 넣은 글(같으면 다시 보지 않는다)
const stylesIn = r => [...(r.doc ?? r.root).querySelectorAll('style')];
const cssQuote = (text, q) => text.replace(/\\/g, '\\\\').replace(/\s*\n\s*/g, ' ').replace(q === '"' ? /"/g : /'/g, `\\${q}`);

/** <style> 들의 content 글 가운데 번역할 것 */
function cssTexts(styles) {
    const out = new Set();
    for (const style of styles) for (const hit of (style.textContent || '').matchAll(CSS_CONTENT)) if (readable(hit[3])) out.add(hit[3]);
    return [...out];
}

/** <style> 들의 content 글을 기록의 번역으로 바꾼다 */
function dressCss(styles, rec) {
    for (const style of styles) {
        const before = style.textContent || '';
        if (cssDone.get(style) === before) continue;
        const after = before.replace(CSS_CONTENT, (all, head, q, text) => {
            const t = readable(text) ? rec.strings.get(text) : undefined;
            return t ? head + q + cssQuote(t, q) + q : all;
        });
        if (after !== before) style.textContent = after;
        cssDone.set(style, after);
    }
}

/** 화면(iframe 문서) 안에 숨어 있는 글: 숨긴 자료 칸의 값 · 대화와 스크립트의 문자열. 눌러야 뜨는 화면의 글이 여기서 나온다 */
function hiddenTexts(doc) {
    const out = [];
    doc.querySelectorAll('[style*="display"], [hidden], script[type*="json"]').forEach(el => {
        const hidden = el.hasAttribute('hidden') || /display\s*:\s*none/i.test(el.getAttribute('style') || '') || el.tagName === 'SCRIPT';
        if (!hidden) return;
        out.push(...valuesOf(el.textContent));
        if (el.tagName !== 'SCRIPT' && !el.firstElementChild) out.push(...talkOf(el.textContent));
    });
    doc.querySelectorAll('script:not([src])').forEach(script => out.push(...stringsOf(script.textContent || '')));
    return out;
}

/**
 * 물어볼 것을 모은다: 지금 보이는데 번역이 없는 줄 먼저, 그다음 템플릿의 이름표와 숨은 글.
 * 숨은 글에 개수 상한은 없다: 글 하나가 평균 17자쯤이라 944개짜리 카드도 본문 답 반 개 분량이고, 기록이 캐릭터에 남아 한 번만 든다(11-24 잼)
 * @returns {{ lines: { line: object, text: string }[], strings: string[] }}
 */
function gather(host, id, entry, tpl, missing, kept) {
    const asked = new Set(), lines = [], strings = [];
    for (const line of missing) {
        if (isLetterRun(line)) continue;
        const text = ask(line);
        if (asked.has(text)) continue;
        asked.add(text);
        lines.push({ line, text, src: frozen(line) });
    }
    const addString = text => {
        if (asked.has(text) || !entry.rec.wantsString(text)) return;
        asked.add(text);
        strings.push(text);
    };
    for (const frame of tpl.frames) frame.fixed.forEach(addString);
    for (const r of roots(host, id, kept)) {
        cssTexts(stylesIn(r)).forEach(addString);
        if (r.frame) hiddenTexts(r.doc).forEach(addString);
    }
    return { lines, strings };
}

/** 모을 때의 줄 글을 베껴 둔다: 저장에 적는 원문은 이것으로(답을 기다리는 사이 화면 글이 바뀌어도 보낸 글이 원문이 된다) */
const frozen = line => ({ ...line, nodes: Array.from(line.nodes, n => ({ nodeValue: n.nodeValue })) });

const sameText = (a, b) => a.replace(/\s+/g, '') === b.replace(/\s+/g, '');

/** 줄 하나의 답을 기록에 적는다 → 'learned' | 'unchanged'(원문 그대로 옴) | 'rejected'(조각 표시가 안 맞음). 못 쓴 답은 다시 묻지 않게 적어 둔다. from: 원문이 있던 곳 */
function learnLine(rec, { line, text, src = line }, value, from) {
    const unchanged = sameText(value, text), record = unchanged ? null : answer(line, value);
    if (line.piece) {
        if (typeof record === 'string') rec.learnString(line.text, record, from); else rec.gaveUpString(line.text, from);
    } else if (record) rec.learn(src, record, from);
    else rec.gaveUp(src, from);
    return record ? 'learned' : unchanged ? 'unchanged' : 'rejected';
}

/** 글 하나("{0}" 템플릿 포함)의 답을 기록에 적는다. 값 자리가 그대로 돌아와야 쓴다 */
function learnString(rec, text, value, from) {
    const slotsKept = (text.match(/\{\d\}/g) || []).every(slot => value.includes(slot));
    if (value === text || !slotsKept) { rec.gaveUpString(text, from); return value === text ? 'unchanged' : 'rejected'; }
    rec.learnString(text, value, from);
    return 'learned';
}

/** 무엇을 물어 무엇을 받았는지 세는 것([받은 수, 물은 수]). 모델이 조각 표시 · 값 자리를 지켰는지 보려고 */
function tallyOf(lines, strings) {
    const pieced = lines.filter(x => x.line.nodes.length > 1).length, slotted = strings.filter(t => /\{\d\}/.test(t)).length;
    return { lines: [0, lines.length], pieced: [0, pieced], strings: [0, strings.length], slotted: [0, slotted], unchanged: 0 };
}

const NOTHING = Object.freeze({ put: 0, asked: 0, learned: 0 });

/**
 * 메시지가 그려졌을 때 부른다.
 * @param {object} p
 * @param {number} p.id 메시지 번호
 * @param {boolean} p.fresh 방금 번역을 누른 메시지인가(이때만 요청을 보낸다)
 * @param {boolean} p.pressed 번역을 누른 적이 있는 메시지인가(아니면 입히지도 않는다)
 * @param {string[]} p.templates 이 메시지에 걸린 정규식 템플릿(replaceString)
 * @param {{ all: string[], templates: string[], blocks: string[] } | null} [p.kept] 원문으로 볼 정규식: 걸린 템플릿 전부, 그중 고른 템플릿, 고른 것이 낸 블록. 없으면 null
 * @param {object} p.host 실리태번 쪽 도구: textOf(id) · skip(el) · busy() · engine()({ send, sources }) · recordName() · open(name)({ rec, save }) · placeOf(name, text) · fillSource(name, line) · progress(id)
 * @returns {Promise<{ put: number, asked: number, learned: number, tally?: object }>}
 */
export async function rendered({ id, fresh, pressed, templates, kept = null, host }) {
    if (!pressed) return NOTHING;
    const entry = book(host);
    await entry.ready;
    const tpl = readTemplates(templates);
    const missing = paint(host, id, entry, tpl, kept);
    if (!fresh) return NOTHING;

    const { lines, strings } = gather(host, id, entry, tpl, missing, kept);
    const units = [...lines.map(x => x.text), ...strings], engine = host.engine();
    if (!units.length || !engine) return NOTHING;

    // 저장은 이 캐릭터의 기록(entry)에: 답을 기다리는 사이 다른 캐릭터의 채팅으로 옮겨도 기록이 섞이지 않는다
    // 요청이 실패해도 그 전에 받아 적은 줄은 입히고 저장한다
    let tally;
    try { tally = await requestAll({ host, id, entry, tpl, kept, engine, lines, strings, units }); }
    finally { paint(host, id, entry, tpl, kept); saveSoon(entry); }
    return { put: 0, asked: units.length, learned: tally.lines[0] + tally.strings[0], tally };
}

/**
 * 이 메시지 화면에서 지금 보이는데 번역이 없는 줄(요청 없음). 재번역 창이 문단과 같이 보여 주려고 쓴다. 전에 보냈다가 못 받은 줄도 들어간다.
 * @returns {Promise<{ text: string, shown: string }[]>} text 는 묻는 글(조각이 여럿이면 번호표가 든 형식), shown 은 보이는 글
 */
export async function missingLines({ id, templates, kept = null, host }) {
    const entry = book(host);
    await entry.ready;
    const tpl = readTemplates(templates);
    return gather(host, id, entry, tpl, paint(host, id, entry, tpl, kept, true), kept).lines.filter(x => x.line.nodes.some(drawn)).map(x => ({ text: x.text, shown: x.line.text, node: x.line.nodes[0] }));
}

const CLEAR = /^transparent$|^rgba\([^)]*,\s*0\)$/;
const styleOf = el => el.ownerDocument.defaultView?.getComputedStyle(el);

/** 그 글이 지금 눈에 보이나: 접힌 칸 안 · 숨긴 요소 · 투명도 0 · 투명한 글자색(꾸밈용 겹글자)은 안 보이는 것으로 친다 */
export function onScreen(node) {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    if (!el?.isConnected) return false;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    return !CLEAR.test(styleOf(el)?.color ?? '');
}

/**
 * 상태창 글이 그려지는 글인가: 투명한 글자색 · 투명도 0 · visibility 로 숨긴 것만 뺀다(꾸밈용 겹글자).
 * 접어 둔 상태창 안의 글은 넣는다: 펴면 보이는 글이라 접힌 채로 재번역 창을 열어도 고를 수 있어야 한다(접힌 것까지 빼니 상태창 하나가 통째로 빠졌다)
 */
function drawn(node) {
    const el = node?.parentElement;
    if (!el?.isConnected) return false;
    if (CLEAR.test(styleOf(el)?.color ?? '')) return false;
    for (let up = el; up; up = up.parentElement) {
        const style = styleOf(up);
        if (style && (style.visibility === 'hidden' || Number(style.opacity) === 0)) return false;
    }
    return true;
}

/** 그 줄들 가운데 고른 것만 묻는다. pick: 묻는 글(missingLines 의 text)의 집합. 숨은 글과 템플릿의 이름표는 같이 묻지 않는다 */
export async function askPicked({ id, templates, kept = null, host, pick }) {
    const entry = book(host);
    await entry.ready;
    const tpl = readTemplates(templates);
    const lines = gather(host, id, entry, tpl, paint(host, id, entry, tpl, kept, true), kept).lines.filter(x => pick.has(x.text));
    const units = lines.map(x => x.text), engine = host.engine();
    if (!units.length || !engine) return NOTHING;
    let tally;
    try { tally = await requestAll({ host, id, entry, tpl, kept, engine, lines, strings: [], units }); }
    finally { paint(host, id, entry, tpl, kept); saveSoon(entry); }
    return { put: 0, asked: units.length, learned: tally.lines[0], tally };
}

/** 기록을 적은 뒤 다음 그리기 때 한 번 다시 입히는 함수 */
function repainter(host, id, entry, tpl, kept) {
    let queued = false;
    return () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; paint(host, id, entry, tpl, kept); });
    };
}

/**
 * 글 하나의 답을 기록에 적고 곧 다시 입히는 함수(요청을 따로 보낼 때도, 본문 요청에 실어 보낼 때도 같이 쓴다).
 * journal 을 주면 적기 전의 기록을 거기 쌓는다(받는 중에 입힌 답을 되돌릴 수 있게)
 */
function learner({ host, id, entry, tpl, kept, lines, strings, tally, journal = null, fix = keepValue }) {
    const repaintSoon = repainter(host, id, entry, tpl, kept);
    return (i, raw) => {
        const isLine = i < lines.length;
        const value = fix(isLine ? lines[i].text : strings[i - lines.length], raw);
        journal?.push(entry.rec.saved(isLine ? lines[i].line : { piece: true, text: strings[i - lines.length] }));
        const text = isLine ? lines[i].line.text : strings[i - lines.length];
        const result = isLine ? learnLine(entry.rec, lines[i], value, placeOf(host, entry, text)) : learnString(entry.rec, text, value, placeOf(host, entry, text));
        if (result === 'unchanged') tally.unchanged++;
        if (result === 'learned' && isLine) { tally.lines[0]++; if (lines[i].line.nodes.length > 1) tally.pieced[0]++; }
        if (result === 'learned' && !isLine) { tally.strings[0]++; if (/\{\d\}/.test(strings[i - lines.length])) tally.slotted[0]++; }
        repaintSoon();
    };
}

const keepValue = (src, value) => value;

/**
 * 상태창 줄 답의 사람 표기를 맞추는 함수(core/people.js respellStatus: 적어 둔 한글 표기와 다르게 온 이름을 기록에 적기 전에 고친다).
 * 사람은 본문 번역과 같은 재료에서 그 요청의 글로 고른 사람 표(requestAll 과 같은 pick)
 */
function fixerOf(sources, units) {
    const all = sources?.people ?? [];
    if (!all.some(x => x.ko)) return keepValue;
    const cast = people.pick(all, { always: sources.always ?? [], texts: [units.join('\n')] }), dsts = (sources.names ?? []).map(n => n.dst);
    return (src, value) => people.respellStatus(src, value, cast, dsts);
}

/**
 * 본문 번역을 보내기 전에 부른다: 이 메시지의 화면에서 아직 번역이 없는 글을 모아, 본문 요청에 같이 실을 수 있는 형식으로 돌려준다.
 * 모을 것이 없으면 null. 돌려준 것의 sent 가 true 가 되면 같이 보낸 것이다(따로 요청하지 않는다)
 */
export async function collect({ id, templates, kept = null, host }) {
    const entry = book(host);
    await entry.ready;
    const tpl = readTemplates(templates);
    const { lines, strings } = gather(host, id, entry, tpl, paint(host, id, entry, tpl, kept), kept);
    const units = [...lines.map(x => x.text), ...strings];
    if (!units.length) return null;
    const tally = tallyOf(lines, strings);
    // 받는 중에 적은 기록: 번호가 어긋난 답이면 그 답으로 적은 것만 되돌린다(run/translate.js dropRound). 저장은 finish 에서 하므로 그 전에는 파일에 없다
    const journal = [];
    const fix = fixerOf(host.engine?.()?.sources?.(), units);
    return {
        bodies: units.map(unit => unit.replace(/\s*\n\s*/g, ' ')), note: TOGETHER_NOTE, sent: false, tally,
        above: aboveProse(host, id, lines),
        onExtra: learner({ host, id, entry, tpl, kept, lines, strings, tally, journal, fix }),
        onBody: bodyLearner({ host, id, entry, tpl, kept, lines, journal, fix }),
        mark: () => journal.length,
        undo(from = 0) {
            const undone = journal.splice(from);
            for (const was of undone.reverse()) entry.rec.back(was);
            return undone.length;
        },
        finish() { paint(host, id, entry, tpl, kept); saveSoon(entry); },   // 모을 때의 캐릭터 기록에 저장한다
    };
}

/**
 * 모은 줄 가운데 본문 첫 문단보다 위에 그려진 것이 있나(iframe 안 줄은 그 iframe 자리로 본다).
 * 위에 있으면 요청에도 본문 앞에 싣는다: 답은 요청 차례로 오므로, 화면 위쪽 상태창이 본문보다 먼저 번역된다
 */
function aboveProse(host, id, lines) {
    const text = host.textOf(id), first = text ? proseIn(text)[0] : null;
    if (!first) return false;
    return lines.some(({ line }) => {
        const node = line.nodes[0], doc = node?.ownerDocument;
        const at = doc === text.ownerDocument ? node : doc?.defaultView?.frameElement;
        return Boolean(at && !at.contains?.(first) && at.compareDocumentPosition(first) & 4);   // 4: first 가 at 뒤에 있다
    });
}

/**
 * 본문 조각의 번역을 받을 때마다 부르는 함수: 그 조각을 정규식이 화면 프레임(iframe 등)에 옮겨 그린 줄이 모은 줄에 있으면 바로 기록에 적어 입힌다.
 * 그런 줄은 본문 문단이 아니라서 받는 중 미리 보기(ui/message/live.js)가 건드리지 않아, 답이 다 끝나 메시지를 다시 그릴 때까지 원문으로 남았다.
 * 조각 하나짜리 줄만 적는다(여러 조각 줄은 번호표 답이 필요하다). 못 맞춘 줄은 그대로 두면 끝에서 메시지를 다시 그릴 때 바뀐다.
 * 원문 그대로 온 답 · 안 맞는 답은 '못 받은 줄'로 적지 않는다(같이 실어 보낸 상태창 글의 답이 따로 온다)
 */
function bodyLearner({ host, id, entry, tpl, kept, lines, journal, fix = keepValue }) {
    const repaintSoon = repainter(host, id, entry, tpl, kept);
    const byKey = new Map();
    for (const x of lines) if (x.line.nodes.length === 1 && x.line.key && !byKey.has(x.line.key)) byKey.set(x.line.key, x);
    return (src, out) => {
        if (!byKey.size) return;
        let any = false;
        for (const [key, raw] of linePairs(src, out)) {
            const x = byKey.get(key);
            if (!x || keyOf(raw) === key) continue;
            // 본문 조각의 답은 엔진이 사람 표기를 맞추기 전의 글로 온다(run/translate.js accept): 여기서 같이 맞춘다
            const value = fix(x.line.text, raw);
            if (answer(x.line, value) === null) continue;
            journal.push(entry.rec.saved(x.line));
            const from = placeOf(host, entry, x.line.text);
            if (x.line.piece) entry.rec.learnString(x.line.text, value, from); else entry.rec.learn(x.src, value, from);
            any = true;
        }
        if (any) repaintSoon();
    };
}

/** 모은 글을 번역해 달라고 보내고, 글 하나의 답이 닫힐 때마다 적고 입힌다(끊겨도 받은 것은 남는다) */
async function requestAll({ host, id, entry, tpl, kept, engine, lines, strings, units }) {
    // 이름 · 말투 · 용어는 본문 번역과 같은 재료를 같은 식으로(템플릿에 박힌 이름이 본문과 다른 표기로 번역되지 않게: job/engine.js partsOf)
    const sources = engine.sources(), all = sources.people ?? [], joined = units.join('\n');
    const cast = people.pick(all, { always: sources.always ?? [], texts: [joined] });
    const tally = tallyOf(lines, strings);

    const onUnit = learner({ host, id, entry, tpl, kept, lines, strings, tally, fix: fixerOf(sources, units) });

    const end = host.progress(id);
    try {
        await askModel({
            units, send: engine.send, outputTokens: sources.outputTokens, onUnit,
            people: people.block(cast, all), terms: terms.block(terms.pick(sources.names ?? [], joined, { skip: all.flatMap(x => x.names || []) })),
        });
    } finally { end(); }
    return tally;
}

/**
 * 보기를 바꿨을 때: 상태창 번역이 써 넣은 조각마다 원문 먼저 보기면 원문, 아니면 번역을 둔다(메시지를 다시 그리지 않는다).
 * CSS 가 그리는 글(content)은 조각이 아니라 여기서 바꾸지 못한다: 그 메시지가 다시 그려질 때 보기대로 된다
 */
export function showSide(side) {
    flipSides(side, (node, value) => seen.set(node, value));
}

/** 시험 · 고치기 화면용: 지금 캐릭터의 기록 */
export const recordsFor = host => book(host).rec;

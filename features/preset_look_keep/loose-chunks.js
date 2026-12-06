// 메시지별 정규식 유지: 다른 프리셋의 '그리는' 정규식에 맞는 덩어리만 그 정규식으로 미리 그려 끼우기(looseRenders)와 그 바탕(자리 재기 · 미리 거르기).
import { extension_settings } from '../../../../../extensions.js';
import * as engine from '../../../../regex/engine.js';
import { nfc } from '../../lib/util.js';
import { API, AI_OUTPUT, COMMON_TAGS, SOURCE_MARK_RE, GROUP_MARK_RE, manager, presetScripts, marksOf, parseRegex, OUTSIDE } from './common.js';
import { usedFirst } from './guess.js';
import { synthetic, escapeRe } from './foreign-blocks.js';

// 메타 블록(보낼 때 지우는 태그)이 아닌 머리줄 · 상태창도 AI 가 앞 답 형식을 따라 쓰면 섞인다
// (태그 없는 ◆1◆ 꼴 머리줄 · 『…』 줄 등 — 그 프리셋은 화면에서만 그리고 보낼 때 안 지움).
// 답을 그리는 목록(만든 프리셋 · 전역 · 카드)이 건드리지 않은 자리에, 허용된 다른 프리셋의 ‘그리는’ 정규식
// (바꿀 글이 긴 HTML)이 맞으면 그 덩어리만 그 정규식으로 미리 그려 끼운다.
// 낱말 바꾸기 · 지우기 · 따옴표 색칠처럼 바꿀 글이 짧은 정규식, 매크로가 든 정규식, 본문 대부분을 감싸는 덩어리는 안 씀.

const DRAW_MIN = 150;      // ‘그리는’ 정규식으로 볼 바꿀 글 길이
const WHOLE_SHARE = 0.6;   // 덩어리가 답 글의 이만큼 넘으면 본문을 감싼 것으로 보고 안 씀
const CHUNK_MIN = 20;      // 빈칸 빼고 이보다 짧은 덩어리는 안 그림

function depthOk(s, depth) {
    if (typeof depth !== 'number') return true;
    if (s.minDepth !== null && s.minDepth !== undefined && !isNaN(s.minDepth) && s.minDepth >= -1 && depth < s.minDepth) return false;
    if (s.maxDepth !== null && s.maxDepth !== undefined && !isNaN(s.maxDepth) && s.maxDepth >= 0 && depth > s.maxDepth) return false;
    return true;
}

export function shownOn(s, depth) {
    return s && !s.disabled && s.findRegex && (!s.promptOnly || s.markdownOnly) && Array.isArray(s.placement) && s.placement.includes(AI_OUTPUT) && depthOk(s, depth);
}

function compileAll(s) {
    let src = String(s.findRegex);
    if (Number(s.substituteRegex) && /\{\{/.test(src)) {
        const sub = globalThis.SillyTavern?.getContext?.()?.substituteParams;
        if (typeof sub !== 'function') return null;
        src = sub(src);
    }
    let re;
    try { re = engine.RegexProvider?.instance?.get(src) ?? parseRegex(src); } catch { return null; }
    if (!re) return null;
    return new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
}

// 같은 정규식을 같은 글에 다시 돌린 자리는 기억해 쓴다: 기록 창은 열고 탭을 바꾸고 항목을 누를 때마다 같은 답들의 목록을 다시 정해
// 긴 답에 정규식 수십 개를 거듭 돌렸다(한 번 열 때 약 0.8초). 열쇠가 실제로 돌린 식(매크로를 바꾼 뒤) · 글이라, 둘 중 하나가 바뀌면 새로 잰다
// 답을 받는 동안에는 토큰마다 늘어난 답 글 전체가 새 열쇠가 되어 기억에 쌓였다(글 하나에 수천 자, 4000개까지).
// 그래서 개수와 함께 기억이 붙든 글자 수(서로 다른 글만 셈)도 상한을 둔다. 기록 창처럼 같은 답들을 거듭 재는 쓰임은 이 안에 든다
const rangeMemo = new Map();   // 식 → Map(글 → 자리)
let rangeMemoSize = 0;
const RANGE_MEMO_MAX = 4000;
const RANGE_TEXT_MAX = 1_000_000;   // 기억이 붙든 글자 수 상한(약 2MB)
const memoTexts = new Set();
let memoChars = 0;
export function rangesOf(s, text) {
    const re = compileAll(s);
    if (!re) return [];
    const key = `/${re.source}/${re.flags}`;
    let byText = rangeMemo.get(key);
    const hit = byText?.get(text);
    if (hit) return hit;
    const out = [];
    for (const m of text.matchAll(re)) {
        if (m[0]) out.push({ start: m.index, end: m.index + m[0].length });
        if (out.length > 200) break;
    }
    const newText = !memoTexts.has(text);
    if (++rangeMemoSize > RANGE_MEMO_MAX || (newText && memoChars + text.length > RANGE_TEXT_MAX)) {
        rangeMemo.clear(); memoTexts.clear(); rangeMemoSize = 1; memoChars = 0; byText = null;
    }
    if (!memoTexts.has(text)) { memoTexts.add(text); memoChars += text.length; }
    if (!byText) rangeMemo.set(key, byText = new Map());
    byText.set(text, out);
    return out;
}

// 정규식이 맞으려면 글에 꼭 있어야 하는 글자(묶음 밖 · 생략 안 되는 글자 줄 중 가장 긴 것). 없거나 못 찾으면 null(늘 돌림).
// 다른 프리셋 정규식을 메시지마다 다 돌리면 긴 답 하나에 수십 ms 라, 이 글자가 없는 정규식은 건너뛴다.
const anchorMemo = new Map();
function anchorOf(findRegex) {
    const key = String(findRegex);
    if (anchorMemo.has(key)) return anchorMemo.get(key);
    const m = key.trim().match(/^\/([\s\S]+)\/([a-z]*)$/i);
    const src = m ? m[1] : key;
    const fold = /i/.test(m?.[2] ?? '');
    const runs = [];
    let run = '', depth = 0, cls = false, alt = false;
    const cut = () => { if (run.length >= 2) runs.push(run); run = ''; };
    for (let k = 0; k < src.length; k++) {
        const ch = src[k];
        if (cls) { if (ch === '\\') k++; else if (ch === ']') cls = false; continue; }
        if (ch === '\\') {
            const nx = src[++k];
            if (nx !== undefined && /[^\w]/.test(nx) && depth === 0) run += nx; else cut();
            continue;
        }
        if (ch === '[') { cut(); cls = true; continue; }
        if (ch === '(') { cut(); depth++; continue; }
        if (ch === ')') { depth = Math.max(0, depth - 1); cut(); continue; }
        if (ch === '|' && depth === 0) { alt = true; break; }
        if ('?*{'.includes(ch)) { run = run.slice(0, -1); cut(); continue; }
        if ('+.^$}'.includes(ch)) { cut(); continue; }
        if (depth === 0) run += ch; else cut();
    }
    cut();
    const best = alt || !runs.length ? null : runs.sort((a, b) => b.length - a.length)[0];
    const value = best ? (fold ? best.toLowerCase() : best) : null;
    anchorMemo.set(key, { value, fold });
    return anchorMemo.get(key);
}
export function mayMatch(s, text, lower) {
    const { value, fold } = anchorOf(s.findRegex);
    return !value || (fold ? lower() : text).includes(value);
}

export const overlaps = (a, list) => list.some(b => a.start < b.end && a.end > b.start);

// 흔한 꼴(아무 <summary>, HTML 주석, 보통 문단, 표 줄, 목록 줄)에만 걸리는 정규식: 찾는 글에 흔하지 않은 태그나 표시가 하나도 없음
const genericMemo = new Map();
function isGeneric(s) {
    const src = String(s.findRegex);
    let v = genericMemo.get(src);
    if (v === undefined) {
        v = !marksOf(src, SOURCE_MARK_RE).size && ![...src.matchAll(GROUP_MARK_RE)].some(m => m[1].split('|').some(t => !COMMON_TAGS.has(t.toLowerCase())));
        genericMemo.set(src, v);
    }
    return v;
}

export const looseCache = new Map();
/** 다른 프리셋 그리는 정규식 가운데 이 글에 맞을 수 있는 것만 */
function looseCandidates(text, baseList, baseNameValue, depth, pos, used, lower) {
    const allowed = (extension_settings?.preset_allowed_regex?.[API] ?? []).filter(Boolean);
    const baseSrcAll = new Set((baseList ?? []).map(s => String(s?.findRegex ?? '')));
    const seenName0 = new Set([nfc(baseNameValue)]);
    const candidates = [];
    const seen0 = new Set();
    for (const name of allowed) {
        if (seenName0.has(nfc(name))) continue;
        seenName0.add(nfc(name));
        // 이 채팅에서 그 프리셋으로 만든 답이 없으면 안 빌림. 흔한 꼴에만 걸리는 정규식은 그 프리셋으로 만든 첫 답 뒤의 메시지에만
        const from = used.first.get(nfc(name));
        if (from === undefined) continue;
        for (const s of presetScripts(name) ?? []) {
            const src = String(s?.findRegex ?? '');
            if (!shownOn(s, depth) || /\{\{/.test(src) || baseSrcAll.has(src) || seen0.has(src)) continue;
            const rep = String(s.replaceString ?? '');
            if (rep.length < DRAW_MIN || !rep.includes('<')) continue;
            if (!(pos > from) && isGeneric(s)) continue;
            seen0.add(src);
            if (mayMatch(s, text, lower)) candidates.push(s);
        }
    }
    return candidates;
}

/** 기준 목록이 이미 맡은 자리(covered)와 전역 정규식이 통째로 지우는 자리(erased) */
function claimedRanges(text, baseList, taken, lower) {
    // 기준 목록이 아는 자리는 깊이 · 화면/보내기 상관없이 그쪽 몫 — 일부러 최근 몇 개에만 그리는 카드 정규식이
    // 오래된 답에서 쉬는 걸 다른 프리셋이 대신 그리지 않게
    // 전역 정규식은 안 봄: 지금 전역 정규식(줄 앞 공백 빼기처럼 블록 안 몇 글자만 고치는 것까지)이 그 자리를 가져가
    // 예전 답의 프리셋 꾸밈이 빠졌음. 지금 정규식이 그때 그린 모양을 정하면 안 됨
    const globalIds = new Set((extension_settings.regex ?? []).map(s => s?.id).filter(Boolean));
    const covered = [...taken];
    for (const s of baseList ?? []) {
        if (!s || globalIds.has(s.id) || s.disabled || !s.findRegex || !Array.isArray(s.placement) || !s.placement.includes(AI_OUTPUT) || !mayMatch(s, text, lower)) continue;
        covered.push(...rangesOf(s, text));
    }
    // 다만 전역 정규식이 그 자리를 통째로 지우는 것(바꿀 글이 빈 정규식이 블록의 절반 넘게 맞음: 생각 블록 지우기 등)이면 지우려는 뜻이 분명하므로
    // 다른 프리셋 꾸밈을 빌려 오지 않음 — 빌려 온 꾸밈이 먼저 돌아, 지워야 할 생각 블록이 다른 프리셋 모양의 상자로 그려졌음
    const erased = [];
    for (const s of baseList ?? []) {
        if (!s || !globalIds.has(s.id) || s.disabled || s.promptOnly || !s.findRegex || String(s.replaceString ?? '').trim() || !Array.isArray(s.placement) || !s.placement.includes(AI_OUTPUT) || !mayMatch(s, text, lower)) continue;
        erased.push(...rangesOf(s, text));
    }
    return { covered, erased };
}

/** 맡은 자리 · 지우는 자리에 걸리지 않은 덩어리를 그 정규식으로 미리 그려 synthetic 정규식으로. covered 에 그린 자리를 더함 */
function drawChunks(text, candidates, covered, erased) {
    const wiped = (r) => erased.some(e => Math.min(e.end, r.end) - Math.max(e.start, r.start) > (r.end - r.start) / 2);
    const size = text.replace(/\s+/g, '').length;
    const out = [];
    for (const s of candidates) {
        for (const r of rangesOf(s, text)) {
            if (wiped(r)) continue;
            const chunk = text.slice(r.start, r.end);
            const solid = chunk.replace(/\s+/g, '').length;
            // 짧은 조각(끝 태그만 남은 것 등)은 빈 카드가 됨
            if (solid < CHUNK_MIN || solid > size * WHOLE_SHARE || overlaps(r, covered)) continue;
            const html = engine.runRegexScript(s, chunk);
            if (!html || html === chunk) continue;   // 따로 떼면 안 맞는 정규식(앞뒤 글을 보는 것)
            covered.push(r);
            out.push(synthetic(`/${escapeRe(chunk)}/`, html.replace(/\$(?=\d|<)/g, '&#36;'), { markdownOnly: true, source: s }));
        }
    }
    return out;
}

// at: 그리는 메시지 번호(모르거나 채팅 밖 답이면 채팅 끝으로 봄)
export function looseRenders(text, baseList, baseNameValue, depth, taken, at) {
    const pm = manager();
    if (!pm || !text) return [];
    const used = usedFirst();
    const pos = at === null || at === undefined || at === '' || at === OUTSIDE ? Infinity : Number(at);
    const key = `${baseNameValue}\u0000${depth}\u0000${taken.map(t => t.start + '-' + t.end).join(',')}\u0000${used.ver}\u0000${pos}\u0000${text}`;
    if (looseCache.has(key)) return looseCache.get(key);

    let low = null;
    const lower = () => (low ??= text.toLowerCase());
    // 먼저 다른 프리셋 그리는 정규식 중 이 글에 맞을 수 있는 것만 — 하나도 없으면 기준 목록도 안 돌림
    const candidates = looseCandidates(text, baseList, baseNameValue, depth, pos, used, lower);
    if (!candidates.length) { if (looseCache.size > 200) looseCache.clear(); looseCache.set(key, []); return []; }
    const { covered, erased } = claimedRanges(text, baseList, taken, lower);
    const out = drawChunks(text, candidates, covered, erased);
    if (looseCache.size > 200) looseCache.clear();
    looseCache.set(key, out);
    return out;
}

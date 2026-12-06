// 메시지별 정규식 유지: 다른 프리셋의 메타 블록(상태창 · HUD) 찾기와, 화면에선 그 프리셋 모양으로 그리고 보낼 때는 빼는 정규식 만들기.
import { extension_settings } from '../../../../../extensions.js';
import * as engine from '../../../../regex/engine.js';
import { nfc } from '../../lib/util.js';
import { PRESET_REGEX_KEEP } from '../../lib/shared-keys.js';
import { API, AI_OUTPUT, COMMON_TAGS, SOURCE_MARK_RE, GROUP_MARK_RE, manager, currentPreset, presetScripts, parseRegex } from './common.js';

// ‘메타 블록’ = 그 프리셋이 스스로 오래된 답에서 지우는 태그(상태창 · HUD · 트래커). 이야기 본문 태그는 아님.

const SAMPLE = 'zqzq7';
let metaIndex = null; // { key, byPreset: Map<프리셋, Set<태그>> }
export const resetMetaIndex = () => { metaIndex = null; };

function tagMarks(scripts) {
    const out = new Set();
    for (const s of scripts ?? []) {
        if (s?.disabled || !s?.findRegex) continue;
        const src = String(s.findRegex);
        for (const m of src.matchAll(SOURCE_MARK_RE)) if (m[1]) out.add(m[1].toLowerCase());
        for (const m of src.matchAll(GROUP_MARK_RE)) m[1].split('|').forEach(t => out.add(t.toLowerCase()));
    }
    return out;
}

/** 지금 캐릭터 카드 글이 쓰라고 한 태그(카드가 정한 블록은 프리셋 블록이 아님) */
function cardTags() {
    const ctx = globalThis.SillyTavern?.getContext?.();
    const ch = ctx?.characters?.[ctx?.characterId];
    const out = new Set();
    if (!ch) return out;
    const d = ch.data ?? ch;
    const text = [d.description, d.personality, d.scenario, d.first_mes, d.mes_example, d.system_prompt, d.post_history_instructions,
        ...(d.alternate_greetings ?? [])].filter(Boolean).join('\n');
    for (const m of text.matchAll(/<([A-Za-z_][\w-]*)(?=[\s>:/])/g)) out.add(m[1].toLowerCase());
    return out;
}

/** 프리셋이 보낼 때 지우는(내용을 없애는) 태그 — 매크로는 실행하지 않고 직접 맞춰 봄 */
function metaTagsOf(scripts) {
    const prompt = (scripts ?? []).filter(s => s && !s.disabled && s.promptOnly && s.findRegex
        && Array.isArray(s.placement) && s.placement.includes(AI_OUTPUT) && !/\{\{/.test(s.findRegex));
    const out = new Set();
    for (const tag of tagMarks(scripts)) {
        if (COMMON_TAGS.has(tag)) continue;
        const sample = `앞\n<${tag}>\n${SAMPLE}\n</${tag}>\n뒤`;
        for (const s of prompt) {
            let re;
            try { re = parseRegex(s.findRegex); } catch { continue; }
            const after = sample.replace(re, String(s.replaceString ?? '').replace(/\{\{[\s\S]*?\}\}/g, ''));
            if (!after.includes(SAMPLE) && after.includes('앞')) { out.add(tag); break; }
        }
    }
    return out;
}

function buildMetaIndex() {
    const pm = manager();
    if (!pm) return null;
    const allowed = (extension_settings?.preset_allowed_regex?.[API] ?? []).filter(Boolean);
    const key = allowed.join('|') + '#' + Object.keys(pm.getPresetList(API).preset_names ?? {}).length + '#' + currentPreset();
    if (metaIndex?.key === key) return metaIndex;
    const byPreset = new Map();
    const seen = new Set();
    for (const name of allowed) {
        if (seen.has(nfc(name))) continue;
        seen.add(nfc(name));
        const scripts = presetScripts(name);
        if (scripts) byPreset.set(name, { meta: metaTagsOf(scripts), known: tagMarks(scripts) });
    }
    metaIndex = { key, byPreset };
    return metaIndex;
}

/** 글에 든 다른 프리셋 메타 블록: Map<프리셋, 태그[]> — 기준 프리셋 · 전역 · 카드 정규식이 아는 태그는 뺌 */
export function foreignTags(text, baseNameValue) {
    const index = buildMetaIndex();
    const out = new Map();
    if (!index || !text) return out;
    const present = new Set();
    for (const m of String(text).matchAll(/<([A-Za-z_][\w-]*)(?=[\s>:/])/g)) present.add(m[1].toLowerCase());
    if (!present.size) return out;
    const known = new Set([
        ...(index.byPreset.get(baseNameValue)?.known ?? tagMarks(presetScripts(baseNameValue))),
        ...tagMarks(extension_settings.regex),
        ...tagMarks(engine.getScriptsByType(engine.SCRIPT_TYPES.SCOPED, { allowedOnly: true })),
        ...cardTags(),
    ]);
    const claimed = new Set();
    for (const [name, { meta }] of index.byPreset) {
        if (nfc(name) === nfc(baseNameValue)) continue;
        const tags = [...meta].filter(t => present.has(t) && !known.has(t) && !claimed.has(t));
        if (!tags.length) continue;
        tags.forEach(t => claimed.add(t));
        out.set(name, tags);
    }
    return out;
}

// 실리태번 regexFromString 은 /…/ 안을 한 줄로만 읽으므로 줄바꿈도 \n 으로
export const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/[\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16));
export const blockRegex = tags => `/<(${tags.map(escapeRe).join('|')})(?=[\\s>:/])[^>]*>[\\s\\S]*?<\\/\\1\\s*>/gi`;

export function synthetic(findRegex, replaceString, flags) {
    return {
        id: PRESET_REGEX_KEEP, scriptName: '메시지별 정규식 유지: 다른 프리셋 블록', findRegex, replaceString,
        trimStrings: [], placement: [AI_OUTPUT], disabled: false, markdownOnly: false, promptOnly: false,
        runOnEdit: false, substituteRegex: 0, minDepth: null, maxDepth: null, ...flags,
    };
}

export const renderCache = new Map();
/** 다른 프리셋 블록 덩어리(사이가 빈칸뿐인 블록은 한 덩어리)를 그 프리셋 화면 정규식으로 미리 그려 끼우는 정규식들 */
export function foreignRenders(text, baseNameValue, taken = []) {
    const out = [];
    for (const [name, tags] of foreignTags(text, baseNameValue)) {
        const scripts = (presetScripts(name) ?? []).filter(s => s && !s.disabled && (!s.promptOnly || s.markdownOnly)   // 둘 다 켜진 정규식은 화면에도 적용됨
            && Array.isArray(s.placement) && s.placement.includes(AI_OUTPUT));
        const re = parseRegex(blockRegex(tags));
        const chunks = [];
        for (const m of text.matchAll(re)) {
            const last = chunks[chunks.length - 1];
            if (last && !text.slice(last.end, m.index).trim()) last.end = m.index + m[0].length;
            else chunks.push({ start: m.index, end: m.index + m[0].length });
        }
        for (const { start, end } of chunks) {
            taken.push({ start, end });
            const chunk = text.slice(start, end);
            const key = name + '\u0000' + chunk;
            let html = renderCache.get(key);
            if (html === undefined) {
                html = chunk;
                for (const s of scripts) html = engine.runRegexScript(s, html);
                if (renderCache.size > 200) renderCache.clear();
                renderCache.set(key, html);
            }
            // 바꿀 글의 $1 · $<이름> 은 실리태번이 묶음 자리로 읽으므로 $ 를 글자로
            out.push(synthetic(`/${escapeRe(chunk)}/`, html.replace(/\$(?=\d|<)/g, '&#36;'), { markdownOnly: true }));
        }
    }
    return out;
}

/** 보낼 때: 지금 프리셋이 모르는 다른 프리셋 메타 블록을 지우는 정규식 */
export function foreignStripper(text, currentName) {
    const tags = [...foreignTags(text, currentName).values()].flat();
    if (!tags.length) return null;
    return synthetic(blockRegex(tags).replace(/^\/</, '/[ \\t]*<').replace(/\/gi$/, '[ \\t]*\\n?/gi'), '', { promptOnly: true });
}

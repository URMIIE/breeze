// 메시지별 정규식 유지의 공용 바탕: 프리셋 관리자 · 허용 목록 · 프리셋 정규식 읽기 · 메시지 찾기 · 기능 설정.
import { chat, main_api, systemUserName } from '../../../../../../script.js';
import { extension_settings } from '../../../../../extensions.js';
import { getPresetManager } from '../../../../../preset-manager.js';
import * as engine from '../../../../regex/engine.js';
import { presetRegexOf, wouldBlock } from '../../lib/preset-regex.js';
import { nfc } from '../../lib/util.js';

export const API = 'openai';
export const AI_OUTPUT = engine.regex_placement.AI_OUTPUT;

// 흔한 태그는 프리셋을 가리는 표시가 아님
export const COMMON_TAGS = new Set(['div', 'span', 'p', 'br', 'hr', 'details', 'summary', 'font', 'b', 'i', 'u', 's', 'em', 'strong', 'img', 'style', 'script', 'thinking', 'think', 'content', 'a', 'ul', 'ol', 'li', 'q', 'code', 'pre', 'table', 'tr', 'td', 'th', 'small', 'center', 'blockquote', 'html', 'body', 'head', 'button', 'input', 'label', 'section', 'article', 'header', 'footer', 'sup', 'sub', 'svg', 'path', 'g', 'circle', 'rect', 'line', 'text', 'tbody', 'thead', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'iframe', 'canvas', 'video', 'audio', 'source', 'select', 'option', 'textarea', 'form', 'nav', 'main', 'aside', 'mark', 'del', 'ins', 'kbd', 'var', 'wbr', 'meta', 'link', 'title', 'noscript', 'template', 'slot', 'picture', 'figure', 'figcaption', 'dl', 'dt', 'dd', 'abbr', 'cite', 'time', 'data', 'output', 'progress', 'meter', 'strike', 'tt', 'big', 'ruby', 'rt', 'rp']);
// 정규식 글에서: <이름 · <\/이름 · \[대문자_이름   메시지에서: <이름> · </이름> · [대문자_이름]
export const SOURCE_MARK_RE = /<\\?\/?([A-Za-z_][\w-]*|[\u4e00-\u9fff]{1,8})|\\\[([A-Z][A-Z0-9_]{2,})/g;
export const TEXT_MARK_RE = /<\/?([A-Za-z_][\w-]*|[\u4e00-\u9fff]{1,8})(?=[\s>/])|\[([A-Z][A-Z0-9_]{2,})\]/g;
// <(?:a|b|c) · <\/?(a|b) · <\s{0,8}(a|b) 처럼 묶음 안에 든 태그 이름도
export const GROUP_MARK_RE = /<(?:\\?\/\??)?(?:\\s(?:\{[\d,]*\}|[*+?])?)?\((?:\?:)?([A-Za-z_][\w-]*(?:\|[A-Za-z_][\w-]*)+)\)/g;

export function manager() {
    return main_api === API ? getPresetManager(API) : null;
}

export function currentPreset() {
    return manager()?.getSelectedPresetName() ?? null;
}

export function isAllowed(name) {
    const list = extension_settings?.preset_allowed_regex?.[API];
    return Array.isArray(list) && list.some(n => nfc(n) === nfc(name));
}

/** 프리셋 파일(불러온 값)에 든 정규식. 지금 프리셋은 고친 값이 반영된 실제 값. */
// 프리셋 정규식 목록도 한 번에 이어지는 호출 안에서는 이름마다 한 번만(지금 프리셋 이름을 화면에서 찾는 게 느려 메시지마다 하면 채팅 열기가 100ms 넘게 늘었음)
let presetScriptsCache = null;
export function presetScripts(name) {
    if (!presetScriptsCache) { presetScriptsCache = new Map(); setTimeout(() => { presetScriptsCache = null; }, 0); }
    const k = nfc(name || '');
    if (!presetScriptsCache.has(k)) presetScriptsCache.set(k, presetScriptsRaw(name));
    return presetScriptsCache.get(k);
}
function presetScriptsRaw(name) {
    const pm = manager();
    if (!pm || !name) return null;
    if (nfc(name) === nfc(currentPreset())) {
        const live = pm.readPresetExtensionField({ path: 'regex_scripts' });
        return Array.isArray(live) ? live : [];
    }
    // 서버 표가 오기 전에, 읽으면 화면이 멈추는 프리셋은 건너뜀(표가 오면 다시 계산)
    if (wouldBlock(pm, name)) return null;
    return presetRegexOf(pm, name);
}

export function marksOf(text, re) {
    const out = new Set();
    for (const m of String(text ?? '').matchAll(re)) {
        const name = (m[1] ?? m[2] ?? '').toLowerCase();
        if (name && !COMMON_TAGS.has(name)) out.add(name);
    }
    return out;
}

export function parseRegex(src) {
    const m = String(src).trim().match(/^\/([\s\S]+)\/([a-z]*)$/i);
    return new RegExp(m ? m[1] : src, m ? m[2] : '');
}

// 채팅 밖에 있는 답(QR 기록에 치운 답의 복사본)을 번호처럼 쓰는 자리. 이 파일의 판단은 다 번호로 메시지를 찾아서,
// 채팅 밖 답에는 이 번호를 주고 그 동안만 outside 에 그 답을 둔다(messageForList)
export const OUTSIDE = -2;
let outside = null;
export const messageAt = i => (i === OUTSIDE ? outside : chat[i]);
export const noMessage = i => i === null || i === undefined || (i < 0 && i !== OUTSIDE);
/** 채팅 밖 답을 OUTSIDE 번호로 찾게 둔다(다 쓰면 null 로) */
export const setOutside = (m) => { outside = m; };

// 실리태번 알림 글(이름이 시스템)만 정규식 없이 그려진다. 눈을 감아 숨긴 답도 is_system 이 켜지지만 본체는 보통 답처럼 정규식을 걸어 그린다
// (messageFormatting: 이름이 시스템이 아니면 isSystem 을 끔) → 숨긴 답을 빼면 만든 프리셋을 못 찾아 지금 프리셋으로 그려 꾸밈이 태그 글자 그대로 나왔다
export const isSystemNote = m => !!m?.is_system && m.name === systemUserName;

// 기능 설정(start 에서 이어 줌)
let opts = () => ({});
export const featureOptions = () => opts();
export const setFeatureOptions = (fn) => { opts = fn; };

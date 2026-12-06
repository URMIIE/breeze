// 프롬프트 그룹의 바탕: 화면 글(tr), 설정 · 프리셋별 그룹 저장, 실제 프롬프트 순서, 그룹 나무, 그룹 옮겨 오기 · 풀기처럼 여러 파일이 같이 쓰는 것
import { extension_settings } from '../../../../extensions.js';
import { saveSettingsDebounced } from '../../../../../script.js';
import { oai_settings, promptManager } from '../../../../openai.js';
import { escapeHtml } from '../../../../utils.js';
import { getPresetManager } from '../../../../preset-manager.js';
import { LEAD_EMOJI } from './auto-group.js';

// app.js 에만 있는 목록 다시 그리기 · 되돌리기 알림: editor.js 가 app.js 를 거꾸로 import 하지 않게(순환) app.js 가 읽힐 때 넣어 둔다
export const appHooks = { apply: null, offerRestore: null };

const KEY = 'promptFolders';
export const CONTAINER_ID = 'completion_prompt_manager';
export const LIST_ID = 'completion_prompt_manager_list';
export const ROW_SEL = 'li.completion_prompt_manager_prompt[data-pm-identifier]';
// 큰 묶음(최상위 그룹)마다 다른 색, 하위 그룹은 큰 묶음 색을 물려받음 — 서로 잘 구별되는 진한 색
export const COLORS = ['#7b8cde', '#d9788a', '#4fae94', '#d99a55', '#a47fd1', '#4a9fc9', '#b9a23a', '#c46f5e', '#5f9e6e', '#8c93a3'];

export const LOG = '[Breeze] 프롬프트 토글 그룹';

const DEFAULTS = { presets: {}, view: 'grouped', showPos: true, wrapNames: true, syncPreset: true, barPos: 'auto', colorStyle: 'dot', layout: 'real', aiMode: 'chat', aiProfile: '', aiModel: '', aiSource: '', aiSourceModel: '', aiCustomUrl: '', aiNoticeOk: false, promptSet: 'builtin-complete', showTags: false, helpHidden: false };

// ---------------- 화면 글자 (한국어) ----------------
let KO = {};
export async function loadKo() {
    try { KO = await (await fetch(new URL('ko-kr.json', import.meta.url))).json(); } catch { KO = {}; }
}
/** 영어 원문 키 → 한국어 (사전에 없으면 원문) */
// 템플릿 글은 부른 자리마다 같은 배열이라, 값이 다 있을 때의 열쇠를 기억해 둠(토글 · 그룹 머리를 그릴 때마다 수백 번 불림)
const trKeys = new WeakMap();
export function tr(strings, ...values) {
    if (values.every(v => v !== undefined) && trKeys.has(strings)) return (KO[trKeys.get(strings)] ?? trKeys.get(strings)).replace(/\$\{(\d+)\}/g, (m, i) => values[i]);
    const key = strings.reduce((r, s, i) => r + s + (values[i] !== undefined ? `\${${i}}` : ''), '');
    if (Array.isArray(strings) && Object.isFrozen(strings) && values.every(v => v !== undefined)) trKeys.set(strings, key);
    return (KO[key] ?? key).replace(/\$\{(\d+)\}/g, (m, i) => values[i]);
}

export function settings() {
    if (!extension_settings[KEY]) extension_settings[KEY] = {};
    const s = extension_settings[KEY];
    for (const [k, v] of Object.entries(DEFAULTS)) if (s[k] === undefined) s[k] = structuredClone(v);
    return s;
}

export function presetKey() {
    return oai_settings?.preset_settings_openai || 'Default';
}

// ‘그룹을 프리셋 파일에도 저장’이 켜져 있으면 그룹은 프리셋 파일에만 두고 settings.json 에는 쓰지 않음 —
// 같은 그룹을 두 곳에 두면 서로 어긋나는 일이 생기고, settings 를 저장할 때마다(테마 · 토글) 그 사본까지 통째로 보냈음.
// 메모리에선 settings().presets 를 그대로 쓰되, 파일과 같은 항목은 ‘안 보이는 칸’(enumerable: false)으로 둬서 JSON 저장에서 빠지게 함
export function setPersist(k, keep) {
    const s = settings().presets;
    const d = Object.getOwnPropertyDescriptor(s, k);
    if (!d || d.enumerable === keep) return;
    Object.defineProperty(s, k, { value: d.value, writable: true, configurable: true, enumerable: keep });
}
export const presetKeys = () => Object.getOwnPropertyNames(settings().presets);
const withoutFolds = groups => JSON.stringify((groups || []).map(({ collapsed, ...g }) => g));
// 프리셋 이름 → 프리셋(실리태번 목록) — 이름마다 getCompletionPresetByName 을 부르면 그때마다 목록을 다시 훑어서, 프리셋이 많으면 켤 때 수십 ms
export function presetIndex() {
    try {
        const { presets, preset_names } = getPresetManager('openai')?.getPresetList() || {};
        const at = Array.isArray(preset_names) ? preset_names.map((n, i) => [n, i]) : Object.entries(preset_names || {});
        return new Map(at.map(([n, i]) => [n, presets?.[i]]));
    } catch { return new Map(); }
}
export const fileGroups = (name, index = null) => { try { return (index ? index.get(name) : getPresetManager('openai')?.getCompletionPresetByName?.(name))?.extensions?.[KEY]?.groups ?? null; } catch { return null; } };

export function presetData() {
    const s = settings();
    const k = presetKey();
    // 처음 보는 프리셋이거나 그룹이 비어 있으면 프리셋 파일에 든 그룹을 가져옴
    // (비어 있는 항목이 남아 있으면 같은 이름의 새 판 파일에 든 그룹을 못 읽었음)
    if (!s.presets[k]?.groups?.length) {
        const shared = readPresetGroups();
        // 항목을 새 객체로 바꿔 끼우지 않음 — 편집기가 열린 동안 다시 불리면 편집기가 쥔 옛 객체가 설정에서 떨어져 만든 그룹이 저장되지 않았음
        const fresh = !Object.getOwnPropertyDescriptor(s.presets, k);
        (s.presets[k] ||= {}).groups = shared?.length ? structuredClone(shared) : [];
        if (fresh && s.syncPreset) setPersist(k, false);   // 파일에서 읽은 것 — settings 에 다시 쓰지 않음
    }
    applyFolds(k, s.presets[k]);
    return s.presets[k];
}

// 접고 펼친 상태는 브라우저 저장소에 바로 적고 실리태번 설정 저장은 부르지 않음 —
// 설정 파일이 크면 저장 한 번에 화면이 0.1초 넘게 멈춰서 열고 닫을 때마다 ‘뚝’ 끊겼음.
// 메모리의 g.collapsed 도 같이 바꾸므로 다음에 다른 이유로 설정이 저장될 때 함께 들어감.
const FOLD_KEY = 'promptFolders.collapsed.v1';
let foldCache = null;
const foldsApplied = new Set();
function foldStore() {
    if (!foldCache) {
        try { foldCache = JSON.parse(localStorage.getItem(FOLD_KEY) || '{}') || {}; } catch { foldCache = {}; }
    }
    return foldCache;
}
function applyFolds(key, data) {
    if (foldsApplied.has(key)) return;
    foldsApplied.add(key);
    const saved = foldStore()[key];
    if (!saved) return;
    for (const g of data.groups || []) if (g.id in saved) g.collapsed = !!saved[g.id];
}
export function rememberFolds(groups) {
    const st = foldStore();
    const map = (st[presetKey()] ||= {});
    for (const g of groups) map[g.id] = !!g.collapsed;
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(st)); } catch { /* 저장소를 못 쓰면 메모리에만 */ }
}

/** 시작 때 한 번: 그룹이 빈 항목 · (그룹이 프리셋 파일에도 저장될 때) 지운 프리셋의 항목을 설정에서 뺌 */
export function pruneSettings() {
    const s = settings();
    let names = null;
    try { const n = getPresetManager('openai')?.getPresetList()?.preset_names; names = n ? new Set((Array.isArray(n) ? n : Object.keys(n)).map(x => String(x).normalize('NFC'))) : null; } catch { names = null; }
    let removed = 0;
    // 파일과 견주는 건 지금 프리셋만: 전부 견주면 프리셋마다 내용을 읽어야 해서, 프리셋을 쓸 때만 받아 오는 환경에선 켤 때 프리셋 수만큼 요청이 나감.
    // 다른 프리셋의 사본은 그 프리셋을 고를 때(syncToPreset) 파일과 같으면 빠짐
    const here = presetKey();
    for (const [k, v] of Object.entries(s.presets || {})) {
        const empty = !v?.groups?.length;
        const gone = !!names?.size && s.syncPreset && !names.has(k.normalize('NFC'));
        if (empty || gone) { delete s.presets[k]; removed++; continue; }
        // 파일에 같은 그룹이 있으면 settings 사본은 빼고 메모리에만 (접힘 상태는 브라우저 저장소에 따로 있어 견주지 않음)
        if (s.syncPreset && k === here && withoutFolds(fileGroups(k)) === withoutFolds(v.groups)) { setPersist(k, false); removed++; }
    }
    if (removed) saveSettingsDebounced();
}

function readPresetGroups() {
    try {
        const v = getPresetManager('openai')?.readPresetExtensionField({ path: KEY });
        return Array.isArray(v?.groups) ? v.groups : null;
    } catch { return null; }
}

/** 프리셋 파일의 baibaiToolkit 칸에 든 그룹(다른 그룹 도구가 프리셋에 적어 둔 것: 그 도구가 안 깔려 있어도 파일에 남아 있음). 없으면 null */
export function readBoxGroups() {
    try {
        const v = getPresetManager('openai')?.readPresetExtensionField({ path: 'baibaiToolkit' })?.presetPromptGroups;
        if (!Array.isArray(v?.groups) || !v.groups.length) return null;
        const by = new Map([...v.groups].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
            .map(g => [g.id, { id: newId(), name: String(g.name ?? ''), members: [], parent: null, collapsed: g.collapsed !== false }]));
        for (const [pid, x] of Object.entries(v.prompts || {})) by.get(x?.groupId)?.members.push(pid);
        const groups = [...by.values()].filter(g => g.members.length);
        return groups.length ? groups : null;
    } catch { return null; }
}

let syncTimer = null;
/** Mirror this preset's groups into the preset file, so sharing the preset shares its groups */
export function syncToPreset() {
    if (!settings().syncPreset) return;
    const name = presetKey();
    clearTimeout(syncTimer);
    syncTimer = setTimeout(async () => {
        try {
            const groups = settings().presets[name]?.groups;
            if (!groups) return;
            const pm = getPresetManager('openai');
            // 지금 프리셋이면 readPresetExtensionField 는 메모리 쪽(설정)을 읽어서, 파일이 밖에서 바뀌어도 ‘같다’고 넘어갔음 → 파일 쪽 사본과 비교
            const inFile = pm?.getCompletionPresetByName?.(name)?.extensions?.[KEY]?.groups ?? null;
            const inMemory = pm?.readPresetExtensionField({ name, path: KEY })?.groups ?? null;
            if (!(JSON.stringify(inFile) === JSON.stringify(groups) && JSON.stringify(inMemory) === JSON.stringify(groups))) await pm?.writePresetExtensionField({ name, path: KEY, value: { version: 1, groups } });
            // 파일에 들어갔으면 settings 사본은 뺌
            if (withoutFolds(fileGroups(name)) === withoutFolds(groups)) { setPersist(name, false); saveSettingsDebounced(); }
        } catch (err) {
            console.warn(LOG, 'preset sync failed', err);   // 실패하면 settings 에 남겨 둔 그대로
        }
    }, 1500);
}

export function save() {
    setPersist(presetKey(), true);   // 파일에 다 쓸 때까지는 settings 에도 (그 사이 창을 닫아도 안 잃게)
    saveSettingsDebounced();
    syncToPreset();
}

export function newId() {
    return 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export function groupColor(g, i, tree) {
    if (g.color) return g.color;
    // 하위 그룹은 이모지와 상관없이 상위 그룹 색(직접 고른 색만 예외) — 2026-11-04 사용자
    const parent = tree?.parentOf(g);
    if (parent) return groupColor(parent, tree.indexOf(parent), tree);
    const fromEmoji = emojiColor(g.name);
    if (fromEmoji) return fromEmoji;
    if (tree) {
        // 큰 묶음은 이모지 색, 없으면 팔레트 색 — 한 번 정하면 그룹에 적어 둬서(slot) 순서가 바뀌어도 안 밀림
        if (!Number.isInteger(g.slot)) assignSlot(g, tree);
        return COLORS[g.slot % COLORS.length];
    }
    return COLORS[i % COLORS.length];
}
// 이모지 색은 한 번 뽑으면 브라우저에 기억 (다음에 열 때 캔버스로 다시 안 그림)
/** 큰 그룹의 팔레트 자리 정하기: 처음(아무도 자리가 없을 때)은 지금 차례 그대로 → 보이는 색이 안 바뀜, 그 뒤 새 그룹은 가장 덜 쓴 색 */
function assignSlot(g, tree) {
    const tops = tree.tops;
    if (!tops.some(t => Number.isInteger(t.slot))) {
        tops.forEach((t, i) => { t.slot = i % COLORS.length; });
    } else {
        const used = COLORS.map((_, i) => tops.filter(t => t !== g && t.slot === i).length);
        g.slot = used.indexOf(Math.min(...used));
    }
    save();
}

const EMOJI_KEY = 'promptFolders.emojiColors.v1';
const emojiCache = new Map((() => { try { return Object.entries(JSON.parse(localStorage.getItem(EMOJI_KEY) || '{}')); } catch { return []; } })());
let emojiSaveTimer = null;
const saveEmojiCache = () => {
    clearTimeout(emojiSaveTimer);
    emojiSaveTimer = setTimeout(() => { try { localStorage.setItem(EMOJI_KEY, JSON.stringify(Object.fromEntries(emojiCache))); } catch { /* 저장 못 해도 동작엔 지장 없음 */ } }, 1000);
};
/** 이름 맨 앞 이모지를 작은 캔버스에 그려 가장 많은 색을 뽑고, 차분한 톤으로 맞춤 (무채색 이모지는 회색) */
function emojiColor(name) {
    const m = String(name || '').match(LEAD_EMOJI);
    if (!m) return null;
    const emoji = m[1];
    if (emojiCache.has(emoji)) return emojiCache.get(emoji);
    let out = null;
    try {
        const c = document.createElement('canvas');
        c.width = c.height = 32;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.font = '26px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(emoji, 16, 17);
        const px = g.getImageData(0, 0, 32, 32).data;
        // 색상(hue)을 채도로 가중 평균 (원 위의 평균)
        let x = 0, y = 0, w = 0, n = 0;
        for (let k = 0; k < px.length; k += 4) {
            if (px[k + 3] < 140) continue;
            const r = px[k] / 255, gg = px[k + 1] / 255, b = px[k + 2] / 255;
            const max = Math.max(r, gg, b), min = Math.min(r, gg, b), d = max - min;
            n++;
            if (d < 0.12) continue;
            let h = max === r ? ((gg - b) / d) % 6 : max === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
            h = h * Math.PI / 3;
            x += Math.cos(h) * d; y += Math.sin(h) * d; w += d;
        }
        if (n) out = w / n < 0.08 ? '#8c93a3' : hslHex((Math.atan2(y, x) * 180 / Math.PI + 360) % 360, 52, 60);
    } catch { out = null; }
    emojiCache.set(emoji, out);
    saveEmojiCache();
    return out;
}

function hslHex(h, s, l) {
    s /= 100; l /= 100;
    const f = n => {
        const k = (n + h / 30) % 12;
        const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        return Math.round(c * 255).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
}

// ---------------- 렌더링 ----------------

/** 그룹 안으로 옮겨 둔 진짜 줄을 실제 순서대로 목록에 되돌림 — 그룹 칸을 지우면 그 안의 줄도 같이 지워지므로 먼저 */
/** 이 프리셋 · 지금 캐릭터의 실제 프롬프트 순서(prompt_order). 캐릭터가 없으면 빈 목록(실리태번도 그렇게 돌려줌) */
export const currentOrder = () => promptManager?.getPromptOrderForCharacter(promptManager.activeCharacter) || [];
/** 실제 프롬프트 순서를 order 로 바꿔 저장 */
export function writeOrder(order) {
    const pm = promptManager;
    pm.removePromptOrderForCharacter(pm.activeCharacter);
    pm.addPromptOrderForCharacter(pm.activeCharacter, order);
    pm.saveServiceSettings();
}

export const isCustomLayout = () => settings().layout === 'custom';

/** 그룹 관계(상위/하위)를 다루는 도우미 */
// 이름 앞 그림 문자(이모지 · 그림 기호)와 나머지. 그림 문자가 있는 이름 · 없는 이름이 섞이면 글자 시작 자리가 들쭉날쭉해서
//   그림 문자를 고정 폭 칸에 따로 그려 맞춤(저장된 이름은 그대로). 칸에는 원래 띄움까지 넣어 글 전체(textContent)는 이름과 같게
const EMOJI_PART = /\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*/u.source;
// 기호 중에서 글로 읽는 것은 뺌: 자판 · 라틴 기호, ℃ 같은 글자꼴, ≪ ⌜ 같은 괄호꼴, 원문자, 따옴표꼴, 빈 점자, 한자 부수 · 한글 · 가나 원문자, 전각 기호
const TEXT_SYMBOL = /[\u0000-\u00FF\u2100-\u214F\u226A\u226B\u2308-\u230F\u231C-\u231F\u249C-\u24E9\u275B-\u2760\u2800\u2E80-\u33FF\uFF00-\uFFEF\u{1F100}-\u{1F1FF}\p{Emoji_Modifier}]/u.source;
const SYMBOL_PART = `(?!${TEXT_SYMBOL})[\\p{So}\\p{Sm}\\p{Sk}\\u203B][\\uFE0E\\uFE0F]?`;
const HEAD_PART = `(?:${EMOJI_PART}|${SYMBOL_PART})`;
// 하나나 둘까지 칸에 넣음. 셋 넘게 이어지면(줄 긋는 기호 등) 이모지 하나만. 합쳐진 이모지 가운데에서는 끊지 않음
const EMO_HEAD = new RegExp(`^(${HEAD_PART}{1,2}(?!${HEAD_PART})|${EMOJI_PART})(?![\\uFE0E\\uFE0F\\u200D\\p{Emoji_Modifier}])(\\s*)(\\S[\\s\\S]*)$`, 'u');
export function splitName(name) {
    const text = String(name ?? ''), m = text.match(EMO_HEAD);
    return m ? { emo: m[1], sep: m[2], rest: m[3] } : { emo: '', sep: '', rest: text };
}
export const hasEmo = groups => groups.some(g => splitName(g.name).emo);

export function makeTree(groups) {
    const byId = new Map(groups.map(g => [g.id, g]));
    const parentOf = g => {
        const p = g.parent ? byId.get(g.parent) : null;
        return p && p !== g ? p : null;
    };
    const childrenOf = g => groups.filter(x => parentOf(x) === g);
    const isDescendant = (g, maybeAncestor) => {
        for (let p = parentOf(g), n = 0; p && n < 50; p = parentOf(p), n++) if (p === maybeAncestor) return true;
        return false;
    };
    const allItems = (g, seen = new Set()) => {
        if (seen.has(g)) return [];
        seen.add(g);
        return [...g.members, ...childrenOf(g).flatMap(c => allItems(c, seen))];
    };
    const path = g => {
        const out = [g];
        for (let p = parentOf(g), n = 0; p && n < 50; p = parentOf(p), n++) out.unshift(p);
        return out;
    };
    const indexOf = g => groups.indexOf(g);
    const tops = groups.filter(x => !parentOf(x));
    const topIndexOf = g => tops.indexOf(g);
    return { byId, parentOf, childrenOf, isDescendant, allItems, path, indexOf, topIndexOf, tops };
}

// ---------- 그룹 옮기기 (파일 · 다른 프리셋, 프리셋 새 버전으로) ----------
export const nfcName = s => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * 다른 곳의 그룹을 지금 프리셋에 맞춤. 토글은 ① 같은 id ② id 가 없으면 같은 이름(새 버전에서 다시 만든 토글)으로 찾고, 못 찾으면 뺌.
 * 새 버전에만 있는 토글은 실제 순서에서 바로 앞 · 뒤 토글이 같은 그룹이면 그 그룹에 넣음. 택1 · 색 · 접힘 · 그룹 안 그룹은 그대로.
 */
export function remapGroups(groups, srcNames = {}) {
    const pm = promptManager;
    const prompts = pm?.serviceSettings?.prompts || [];
    const known = new Set(prompts.map(p => p.identifier));
    const byName = new Map();
    prompts.forEach(p => { const n = nfcName(p.name); if (n) byName.set(n, byName.has(n) ? null : p.identifier); });   // 같은 이름이 둘이면 이름으로는 안 맞춤
    const stats = { kept: 0, byName: 0, missing: 0, placed: 0 };
    const how = {};   // 토글 id → 'name'(이름으로 맞춤) · 'placed'(새 토글을 옆 그룹에)
    const taken = new Set();
    const out = structuredClone(groups).map(g => {
        const members = [];
        for (const id of g.members || []) {
            let to = known.has(id) ? id : null;
            if (to) stats.kept++;
            else { const hit = byName.get(nfcName(srcNames[id])); if (hit) { to = hit; how[hit] = 'name'; stats.byName++; } else stats.missing++; }
            if (to && !taken.has(to)) { taken.add(to); members.push(to); }
        }
        // 세트도 같은 방식(같은 id → 같은 이름)으로 옮김
        const mapId = id => known.has(id) ? id : byName.get(nfcName(srcNames[id])) || null;
        const sets = Array.isArray(g.sets) ? g.sets.map(s => ({ ...s, ids: (s.ids || []).map(mapId).filter(Boolean) })) : null;
        return { id: g.id || newId(), name: String(g.name ?? ''), members, parent: g.parent || null, collapsed: !!g.collapsed, ...(g.color ? { color: g.color } : {}), ...(Number.isInteger(g.slot) ? { slot: g.slot } : {}), ...(g.exclusive ? { exclusive: true } : {}), ...(sets?.length ? { sets, ...(g.activeSet ? { activeSet: g.activeSet } : {}) } : {}) };
    });
    // 새 토글: 앞 · 뒤가 같은 그룹이면 그 안으로
    const order = currentOrder().map(e => e.identifier).filter(id => known.has(id));
    const groupOf = id => out.find(g => g.members.includes(id));
    order.forEach((id, i) => {
        if (taken.has(id)) return;
        let p = i - 1, n = i + 1;
        while (p >= 0 && !taken.has(order[p])) p--;
        while (n < order.length && !taken.has(order[n])) n++;
        const gp = p >= 0 ? groupOf(order[p]) : null, gn = n < order.length ? groupOf(order[n]) : null;
        if (gp && gp === gn) { gp.members.push(id); taken.add(id); how[id] = 'placed'; stats.placed++; }
    });
    const at = new Map(order.map((id, i) => [id, i]));
    out.forEach(g => g.members.sort((x, y) => (at.get(x) ?? 1e9) - (at.get(y) ?? 1e9)));
    // 토글도 하위 그룹도 없는 그룹은 뺌
    const tree = makeTree(out);
    const kept = out.filter(g => tree.allItems(g).length);
    stats.free = order.filter(id => !taken.has(id)).length;
    return { groups: kept, stats, how };
}

/** 맞춘 결과: 몇 개 그대로 · 이름으로 맞춤 · 없음 · 새 토글 넣음 */
/** 맞춘 결과 한 줄: 그룹에 든 토글 수 · 그룹 밖에 남은 수. 자세한 수(0인 것은 뺌)는 '자세히'로 펼침 */
export function renderRemapStats(box, r) {
    const inGroups = new Set(r.groups.flatMap(g => g.members)).size;
    const lines = [
        [r.stats.kept, tr`Matched as is: ${r.stats.kept}`],
        [r.stats.byName, tr`Matched by name: ${r.stats.byName}`],
        [r.stats.placed, tr`New toggles put in the group next to them: ${r.stats.placed}`],
        [r.stats.missing, tr`Not in this preset: ${r.stats.missing}`],
    ].filter(([n]) => n > 0);
    const open = box.querySelector('.etk-pg-imp-more')?.getAttribute('aria-expanded') === 'true';
    const head = r.stats.free ? tr`${inGroups} toggles went into groups, and ${r.stats.free} stay outside groups.` : tr`${inGroups} toggles went into groups.`;
    box.innerHTML = `<div class="etk-pg-imp-head"><span>${escapeHtml(head)}</span>${lines.length ? `<button type="button" class="etk-pg-tb etk-pg-imp-more" aria-expanded="${open}">${escapeHtml(tr`Details`)}</button>` : ''}</div>
        <ul class="etk-pg-imp-detail"${open ? '' : ' hidden'}>${lines.map(([, t]) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`;
    box.querySelector('.etk-pg-imp-more')?.addEventListener('click', ev => {
        const btn = ev.currentTarget, now = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', String(now));
        box.querySelector('.etk-pg-imp-detail').hidden = !now;
    });
}

// ---------------- 되돌리기 ----------------
/** 되돌리기용 상태: 이 프리셋의 실제 프롬프트 순서 · 켜짐 + 그룹 */
export function takeSnap() {
    const pm = promptManager;
    const order = pm?.activeCharacter ? currentOrder().map(e => ({ ...e })) : null;
    return { key: presetKey(), order, groups: structuredClone(presetData().groups) };
}


/** 그룹 풀기: 안의 그룹은 한 단계 위로, 하위 그룹이면 안의 토글도 위 그룹으로 올라감(예전엔 그룹 밖으로 빠져 위 그룹이 비면 같이 사라졌음) */
export function ungroupFrom(groups, g) {
    const parent = g.parent ? groups.find(x => x.id === g.parent) : null;
    groups.forEach(x => { if (x.parent === g.id) x.parent = g.parent || null; });
    if (parent) for (const id of g.members || []) if (!parent.members.includes(id)) parent.members.push(id);
    return groups.filter(x => x !== g);
}

export function ungroupNote(g, groups) {
    const parent = g.parent ? groups.find(x => x.id === g.parent) : null;
    return parent
        ? tr`The toggles inside move up into "${parent.name || tr`(no name)`}". Groups inside move up one level.`
        : tr`The toggles inside are not deleted and stay where they are. Groups inside move up one level.`;
}

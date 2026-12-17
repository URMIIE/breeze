// AI 로 그룹 짓기 · 그룹 이름 번역: 지시문 묶음, 공급자 · 모델 목록, 요청 보내기, 기계 번역
import { saveSettingsDebounced } from '../../../../../script.js';
import { POPUP_TYPE, callGenericPopup } from '../../../../popup.js';
import { escapeHtml } from '../../../../utils.js';
import { secret_state } from '../../../../secrets.js';
import { settings, newId, tr, LOG } from './core.js';

// AI 로 묶기: 토글 이름 · 내용 앞부분을 지금 연결된 API 로 한 번 보내 그룹 계획을 받음 (번호로 주고받아 이름이 바뀌어도 안전)
// AI 지시문 = 고칠 수 있는 부분(확장 설정에서) + 답 형식(늘 붙임, 지우면 답을 못 읽음)
const AI_GROUP_FORMAT = `Input: one line per toggle — index | name. Only names are given, not the prompt text.
Return ONLY JSON: {"groups":[{"name":"","items":[0,1],"children":[{"name":"","items":[2,3]}]}]}
Never nest deeper than one level of children.`;
export const AI_GROUP_RULES = `You organise the prompt toggles of a SillyTavern preset into folders so a user can find them quickly.
Names may be decorated with symbols; markers like ⤵/⤴, start/end, <tag>/</tag> or blank names often open and close sections.
- Follow the preset's own sections when it has them; otherwise group by purpose (language, POV, style, pacing, NSFW, trackers, reasoning, jailbreak/system, etc.).
- Put "pick one" alternatives together. Keep a section's opening and closing marker in that section's group.
- Prefer neighbouring toggles; each index at most once; toggles that fit nowhere can stay out.
- At most two levels: 4 to 12 top-level groups, and inside a top-level group put children (sub-folders, at least 2 items each) when it holds two or more distinct sets — e.g. a style category with separate "pick one" sets.
- name: short Korean (2–12 characters) starting with one fitting emoji, e.g. "🌐 언어", "🎬 문체".`;
// 두 번째 기본 지시문: 토글을 빠짐없이 넣고 · 소그룹이 있는 그룹엔 토글을 따로 두지 않고 · 택1 묶음을 AI 가 표시("pick")
const AI_GROUP_RULES_COMPLETE = `You organise the prompt toggles of a SillyTavern preset into folders so a user can find them quickly.
Names may be decorated with symbols; markers like ⤵/⤴, start/end, <tag>/</tag> or blank names often open and close sections.
- Follow the preset's own sections when it has them; otherwise group by purpose (language, POV, style, pacing, NSFW, trackers, reasoning, jailbreak/system, etc.).
- Every toggle goes into a group — leave none out, each index exactly once. Prefer neighbouring toggles. Keep a section's opening and closing marker in that section's group.
- At most two levels: 4 to 12 top-level groups. Give a top-level group children (sub-folders, at least 2 items each) when it holds two or more distinct sets.
- A group with children holds no toggles of its own: its "items" stays empty and every one of its toggles goes into one of its children (a leftover toggle joins the closest child or gets its own child).
- Set "pick": true on a group or child whose toggles are alternatives where only one should be on at a time (language, POV, tense, response length, one style out of several, model-specific variants). Leave it out when the toggles are meant to be combined.
- name: short Korean (2–12 characters) starting with one fitting emoji — top-level groups and children alike, e.g. "🌐 언어", "🎬 문체".`;
const TRANS_FORMAT = 'Reply with exactly one line per label in the form "number | translated label" and nothing else.';
export const TRANS_RULES = 'Translate each group label into short, natural Korean, as a Korean user would name a folder of prompt toggles. Keep emoji, symbols and Latin words as they are.';
// 지시문 묶음: settings.promptSets = [{ id, name, group, trans }], settings.promptSet = 고른 묶음 id ('' = 기본)
export function promptSets() {
    const s = settings();
    if (!Array.isArray(s.promptSets)) s.promptSets = [];
    // 예전 버전(지시문 하나만 고치던 것)에서 이어받기
    if (s.aiGroupRules || s.transRules) {
        const id = newId();
        s.promptSets.push({ id, name: tr`My instructions`, group: s.aiGroupRules || AI_GROUP_RULES, trans: s.transRules || TRANS_RULES });
        s.promptSet = id;
        delete s.aiGroupRules; delete s.transRules;
        saveSettingsDebounced();
    }
    return s.promptSets;
}
// 기본으로 들어 있는 지시문 묶음(이름 바꾸기와 지우기는 안 됨, 글은 builtinEdits 로 고침), subEmoji: 소그룹 이름의 앞 이모지를 남김
export const BUILTIN_SETS = [{ id: 'builtin-complete', name: 'All toggles · pick 1', group: AI_GROUP_RULES_COMPLETE, trans: TRANS_RULES, subEmoji: true, builtin: true }];
export const activeSet = () => BUILTIN_SETS.find(x => x.id === settings().promptSet) || promptSets().find(x => x.id === settings().promptSet) || null;
// 기본 지시문과 기본으로 들어 있는 묶음도 고칠 수 있음: 고친 글은 settings.builtinEdits[id('' = 기본)][group|trans] 에 따로 두고, '기본값으로'는 그걸 지움
const builtinEdits = () => { const s = settings(); if (!s.builtinEdits || typeof s.builtinEdits !== 'object') s.builtinEdits = {}; return s.builtinEdits; };
const isFixed = set => !set || !!set.builtin;
/** 묶음이 처음 가진 글('기본값으로' 누르면 돌아갈 글) */
export const baseText = (set, kind) => (set?.builtin ? set[kind] : null) || (kind === 'group' ? AI_GROUP_RULES : TRANS_RULES);
/** 묶음의 지금 글 */
export function setText(set, kind) {
    if (!isFixed(set)) return set[kind] || baseText(null, kind);
    const v = builtinEdits()[set?.id || '']?.[kind];
    return typeof v === 'string' && v.trim() ? v : baseText(set, kind);
}
/** 묶음의 글 고치기(value 가 null 이면 처음 글로), 저장하고 다른 칸에 알림 */
export function saveSetText(set, kind, value) {
    if (!isFixed(set)) set[kind] = value ?? baseText(null, kind);
    else {
        const all = builtinEdits(), id = set?.id || '';
        const mine = { ...(all[id] || {}) };
        if (value == null || value === baseText(set, kind)) delete mine[kind]; else mine[kind] = value;
        if (Object.keys(mine).length) all[id] = mine; else delete all[id];
    }
    saveSettingsDebounced();
    notifyPromptSets();
}
/** 지시문 묶음이 바뀌면 설정 칸과 자동 그룹 창이 서로 다시 그림 */
export const PS_EVENT = 'etk-pg-promptsets';
export const notifyPromptSets = () => document.dispatchEvent(new CustomEvent(PS_EVENT));
const groupPrompt = () => `${setText(activeSet(), 'group').trim() || AI_GROUP_RULES}\n\n${AI_GROUP_FORMAT}`;
const transPrompt = () => `${setText(activeSet(), 'trans').trim() || TRANS_RULES}\n${TRANS_FORMAT}`;

// ‘그룹 없는 토글만’에서 기존 그룹을 같이 보낼 때 덧붙이는 지시
const AI_INTO_PROMPT = `
The preset already has groups. They come after the toggles, one line per group — G<number> | name | a few of its toggles (names only).
- First put a toggle into an existing group when it clearly belongs there: {"into":[{"group":"G3","items":[4,5]}]}.
- Make new groups (the "groups" list) only for toggles that fit no existing group. Don't make a new group that means the same as an existing one.
Return ONLY JSON: {"into":[...],"groups":[...]}`;

/** 실리태번 연결 프로필 목록 (Connection Manager) */
const aiProfiles = () => SillyTavern.getContext().extensionSettings.connectionManager?.profiles || [];
/** 공급자 직접: 번역기와 같은 8개. 키는 실리태번 서버에 저장된 것을 서버가 붙임 */
const PROVIDERS = [
    ['openai', 'OpenAI'], ['custom', 'Custom (OpenAI-compatible)'], ['claude', 'Claude'], ['cohere', 'Cohere'],
    ['makersuite', 'Google AI'], ['vertexai', 'Google Vertex AI'], ['openrouter', 'OpenRouter'], ['deepseek', 'DeepSeek'],
];
const providerName = id => { const p = PROVIDERS.find(x => x[0] === id); return p ? tr([p[1]]) : (document.querySelector(`#chat_completion_source option[value="${id}"]`)?.textContent.trim() || id); };
// 실리태번이 공급자마다 기억하는 모델 (API 설정에서 고른 것)
const MODEL_KEY = { openai: 'openai_model', custom: 'custom_model', claude: 'claude_model', cohere: 'cohere_model', makersuite: 'google_model', vertexai: 'vertexai_model', openrouter: 'openrouter_model', deepseek: 'deepseek_model' };
// 목록을 주지 않는 공급자(Claude · Vertex)와 목록을 못 받았을 때 보여 줄 이름
const KNOWN_MODELS = {
    claude: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-fable-5-1', 'claude-opus-5', 'claude-sonnet-5', 'claude-haiku-4-5'],
    vertexai: ['gemini-3.8-flash', 'gemini-4-argon', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview', 'gemini-2.5-pro', 'gemini-2.5-flash'],
    makersuite: ['gemini-3.8-flash', 'gemini-4-argon', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview', 'gemini-2.5-pro', 'gemini-2.5-flash'],
    openai: ['gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6', 'gpt-5.5', 'gpt-4.1', 'gpt-4o', 'gpt-4o-mini'],
    deepseek: ['deepseek-flash', 'deepseek-v4-pro'],
};
const LISTABLE = new Set(['openai', 'custom', 'cohere', 'makersuite', 'openrouter', 'deepseek']);
const modelCache = new Map();   // 공급자(+주소) → { ids, at }: 이 창에서 한 번 받으면 하루 동안
const fetching = new Set();
const failedAt = new Map();   // 목록을 못 받은 공급자: 10분 동안은 저절로 다시 묻지 않음 (↻ 는 바로)
const cacheKeyOf = source => source === 'custom' ? `custom@${customUrlOf()}` : source;
const customUrlOf = () => String(settings().aiCustomUrl || SillyTavern.getContext().chatCompletionSettings?.custom_url || '').trim();
function loadCache(key) {
    if (modelCache.has(key)) return modelCache.get(key);
    try { const v = JSON.parse(localStorage.getItem(`pf-ai-models:${key}`) || 'null'); if (v?.ids && Date.now() - v.at < 864e5) { modelCache.set(key, v); return v; } } catch { /* 없음 */ }
    return null;
}
// 다른 확장이 받아 둔 모델 목록(이 브라우저 localStorage, { 키: { at, ids } }, 키 = 공급자 · 'custom:<주소>'). 거기서 불러온 목록도 여기 뜨게
const SHARED_MODEL_STORES = ['lt_live_models_v1', 'bl_live_models_v1'];
function sharedModels(source) {
    const key = source === 'custom' ? `custom:${customUrlOf().replace(/\/+$/, '')}` : source;
    let best = null;
    for (const name of SHARED_MODEL_STORES) {
        try {
            const e = JSON.parse(localStorage.getItem(name) || 'null')?.[key];
            const ids = Array.isArray(e?.ids) ? e.ids.filter(x => typeof x === 'string' && x) : [];
            if (ids.length && (!best || (Number(e.at) || 0) > best.at)) best = { ids, at: Number(e.at) || 0 };
        } catch { /* 깨진 값은 건너뜀 */ }
    }
    return best;
}
/** 받아 둔 목록 중 가장 최근 것(이 확장 · 다른 확장). Vertex 는 목록을 주는 곳이 없어 아래 이름표(KNOWN_MODELS)를 씀:
 *  다른 공급자의 목록을 빌려 오면 Vertex 에 없는 모델 · 받아쓰기 같은 채팅용이 아닌 모델이 섞였음 */
function knownList(source) {
    if (!LISTABLE.has(source)) return null;
    const own = loadCache(cacheKeyOf(source)), other = sharedModels(source);
    return [own, other].filter(x => x?.ids?.length).sort((a, b) => (b.at || 0) - (a.at || 0))[0] || null;
}
/** 사용자가 다른 확장의 ‘모델 등록’으로 직접 넣은 모델: 공급자가 목록을 안 주거나 아직 목록에 없는 모델(새 모델 · 미리 보기)이라 받은 목록 앞에 붙임 */
function registeredModels(source) {
    const ext = SillyTavern.getContext().extensionSettings || {};
    const a = ext.model_register?.sources?.[source];
    const b = ext.customModels?.provider?.[source === 'makersuite' ? 'google' : source];
    return [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].map(x => String(x ?? '').trim()).filter(Boolean);
}
/** 실리태번 서버에 그 공급자의 모델 목록을 물음 (/status, 키는 서버가 붙임) */
async function fetchModels(source) {
    const key = cacheKeyOf(source);
    if (!LISTABLE.has(source) || fetching.has(key)) return;
    failedAt.delete(key);
    fetching.add(key); fillAiPickers(document);
    try {
        const c = SillyTavern.getContext(), o = c.chatCompletionSettings || {};
        const body = { chat_completion_source: source };
        if (source === 'custom') Object.assign(body, { custom_url: customUrlOf(), custom_include_headers: o.custom_include_headers });
        if (o.reverse_proxy && source === o.chat_completion_source) Object.assign(body, { reverse_proxy: o.reverse_proxy, proxy_password: o.proxy_password });
        const res = await fetch('/api/backends/chat-completions/status', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify(body) });
        const data = await res.json().catch(() => ({}));
        const rows = Array.isArray(data?.data) ? data.data : Array.isArray(data?.data?.data) ? data.data.data : Array.isArray(data?.models) ? data.models : [];
        const ids = [...new Set(rows.map(m => String(m?.id ?? m?.name ?? '').replace(/^models\//, '')).filter(Boolean))].sort();
        if (ids.length) { const v = { ids, at: Date.now() }; modelCache.set(key, v); try { localStorage.setItem(`pf-ai-models:${key}`, JSON.stringify(v)); } catch { /* 저장 못 해도 됨 */ } }
        else failedAt.set(key, Date.now());
    } catch (err) {
        failedAt.set(key, Date.now());
        console.warn(LOG, 'model list', err);
    } finally { fetching.delete(key); fillAiPickers(document); }
}
/** 고를 수 있는 모델: 받은 목록 → 없으면 알려진 이름 + 실리태번 API 화면 목록. current = API 설정에서 고른 모델 */
function aiModelsOf(source) {
    const o = SillyTavern.getContext().chatCompletionSettings || {};
    const current = String(o[MODEL_KEY[source]] || '').trim();
    const got = knownList(source);
    if (!got && LISTABLE.has(source) && !(Date.now() - (failedAt.get(cacheKeyOf(source)) || 0) < 6e5)) fetchModels(source);
    const sel = document.getElementById(`model_${source === 'makersuite' ? 'google' : source}_select`);
    const page = sel ? [...sel.options].map(x => x.value).filter(v => v && !/^(custom|OR_Website)$/.test(v)) : [];
    const list = [...registeredModels(source), ...(got?.ids?.length ? got.ids : [...(KNOWN_MODELS[source] || []), ...page])];
    return { list: [...new Set(list)], current, loading: fetching.has(cacheKeyOf(source)) };
}

// 연결 프로필로 보내는 AI 요청
async function aiCallProfile(c, s, o, messages, signal) {
    const profile = aiProfiles().find(p => p.id === s.aiProfile);
    if (!profile) throw new Error(tr`Pick a connection profile.`);
    if (!c.ConnectionManagerRequestService) throw new Error(tr`Turn on SillyTavern's Connection Manager extension.`);
    const payload = { custom_prompt_post_processing: 'merge', reasoning_effort: 'low' };
    if (String(s.aiModel || '').trim()) payload.model = String(s.aiModel).trim();
    if (profile.api === 'vertexai') Object.assign(payload, { vertexai_auth_mode: o.vertexai_auth_mode || 'express', ...(o.vertexai_express_project_id ? { vertexai_express_project_id: o.vertexai_express_project_id } : {}) });
    const res = await c.ConnectionManagerRequestService.sendRequest(profile.id, messages, 8192, { stream: false, signal, extractData: true, includePreset: true }, payload);
    return String(res?.content ?? res ?? '');
}
/** AI 요청: 연결 방식: 지금 채팅 연결 / 연결 프로필(+모델) / 공급자 직접(+모델). 그룹 나누기는 깊이 추론할 일이 아니라 추론 수준은 낮게 */
async function aiCall(system, prompt, signal) {
    const c = SillyTavern.getContext(), s = settings();
    const messages = [{ role: 'system', content: system }, { role: 'user', content: prompt }];
    const o = c.chatCompletionSettings || {};
    if (s.aiMode === 'profile') return aiCallProfile(c, s, o, messages, signal);
    let source = o.chat_completion_source, model = c.getChatCompletionModel?.();
    if (s.aiMode === 'provider') {
        source = s.aiSource || source;
        model = String(s.aiSourceModel || '').trim() || aiModelsOf(source).current;
        if (!model) throw new Error(tr`Pick a model.`);
        if (source === 'custom' && !customUrlOf()) throw new Error(tr`Enter the server address.`);
    } else if (c.mainApi !== 'openai' || !source) {
        return String(await c.generateRaw({ systemPrompt: system, prompt, responseLength: 8192 }) || '');
    }
    const body = { chat_completion_source: source, model, messages, stream: false, temperature: 0.3, max_tokens: 8192, reasoning_effort: 'low' };
    if (source === 'vertexai') Object.assign(body, { vertexai_auth_mode: o.vertexai_auth_mode || 'full', vertexai_region: o.vertexai_region || 'us-central1', vertexai_express_project_id: o.vertexai_express_project_id || '' });
    if (source === 'custom') Object.assign(body, { custom_url: s.aiMode === 'provider' ? customUrlOf() : o.custom_url, custom_include_headers: o.custom_include_headers, custom_include_body: o.custom_include_body, custom_exclude_body: o.custom_exclude_body });
    // 프록시는 채팅에 쓰는 공급자와 같을 때만 (다른 공급자에 엉뚱한 프록시가 붙지 않게)
    if (o.reverse_proxy && source === o.chat_completion_source) Object.assign(body, { reverse_proxy: o.reverse_proxy, proxy_password: o.proxy_password });
    const res = await fetch('/api/backends/chat-completions/generate', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify(body), signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(data.error?.message || `${res.status}`);
    return String(data.choices?.[0]?.message?.content ?? (data.candidates?.[0]?.content?.parts || []).filter(x => !x.thought).map(x => x.text || '').join(''));
}

/** 그룹 이름 한국어로: 한자 · 가나가 있고 한글이 없는 이름만 */
export const needsKo = s => /[\u3400-\u9fff\u3040-\u30ff]/.test(s) && !/[\uac00-\ud7a3]/.test(s);
/** 실리태번 서버의 기계 번역기: [id, 이름, 필요한 저장 키(없으면 바로 씀)] */
export const MT_ENGINES = [['google', 'Google'], ['bing', 'Bing'], ['yandex', 'Yandex'], ['deepl', 'DeepL', 'deepl'], ['deeplx', 'DeepLX', 'deeplx_url'], ['lingva', 'Lingva', 'lingva_url'], ['libre', 'LibreTranslate', 'libre_url']];
export const mtReady = () => MT_ENGINES.filter(([, , key]) => { if (!key) return true; const v = secret_state?.[key]; return Array.isArray(v) ? v.length > 0 : !!v; });
export function mtEngine() {
    const id = settings().transEngine;
    return mtReady().some(x => x[0] === id) ? id : 'google';
}
export const mtName = id => MT_ENGINES.find(x => x[0] === id)?.[1] || id;
async function machineKo(text) {
    const engine = mtEngine();
    const body = engine === 'yandex' ? { chunks: [text], lang: 'ko' } : { text, lang: 'ko' };
    const res = await fetch(`/api/translate/${engine}`, { method: 'POST', headers: SillyTavern.getContext().getRequestHeaders(), body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`${res.status}`);
    return (await res.text()).trim();
}
export async function translateNames(names, how) {
    if (how === 'ai') {
        const txt = await aiCall(transPrompt(), names.map((n, i) => `${i + 1} | ${n}`).join('\n'));
        const out = [];
        for (const line of txt.split('\n')) { const m = line.match(/^\s*(\d+)\s*[|｜.:)]\s*(.+)$/); if (m) out[+m[1] - 1] = m[2].trim(); }
        return names.map((n, i) => out[i] || n);
    }
    // 기계 번역: 한 번에 보내고, 줄 수가 안 맞으면 하나씩
    const joined = await machineKo(names.join('\n')).catch(() => '');
    const lines = joined.split('\n').map(s => s.trim());
    if (lines.length === names.length && lines.every(Boolean)) return lines;
    const out = [];
    for (const n of names) out.push(await machineKo(n).catch(() => n) || n);
    return out;
}

/** 지금 고른 연결을 사람이 읽는 글로 */
export function aiTargetLabel() {
    const s = settings(), c = SillyTavern.getContext();
    const srcName = providerName;
    if (s.aiMode === 'profile') {
        const p = aiProfiles().find(x => x.id === s.aiProfile);
        return tr`Connection profile "${p?.name || '?'}"` + (s.aiModel ? ` · ${s.aiModel}` : '');
    }
    if (s.aiMode === 'provider') return `${srcName(s.aiSource)} · ${s.aiSourceModel || aiModelsOf(s.aiSource).current}`;
    const cur = c.chatCompletionSettings?.chat_completion_source;
    return tr`Current chat connection` + (c.mainApi === 'openai' && cur ? ` (${srcName(cur)} · ${c.getChatCompletionModel?.() || ''})` : '');
}

/** 처음 쓸 때 무엇을 어디로 보내는지 알림: ‘다시 묻지 않기’ 전까지 매번 */
export async function confirmAiSend(count, groupCount = 0) {
    if (settings().aiNoticeOk) return true;
    const e = escapeHtml, root = document.createElement('div');
    root.className = 'etk-pg-ai-notice';
    root.innerHTML = `
        <h3>${e(tr`Before grouping with AI`)}</h3>
        <ul>
            <li><b>${e(tr`Sent`)}</b>: ${e(tr`the names of ${count} toggles and their order.`)}${groupCount ? ` ${e(tr`Also the names of your ${groupCount} groups, each with up to 3 of its toggle names, so toggles can go into them.`)}` : ''}</li>
            <li><b>${e(tr`Not sent`)}</b>: ${e(tr`the prompt text inside the toggles, your chat, or anything else.`)}</li>
            <li><b>${e(tr`Sent to`)}</b>: ${e(aiTargetLabel())}. ${e(tr`Nothing goes to the extension author or any other server.`)}</li>
        </ul>
        <label class="checkbox_label"><input type="checkbox" class="etk-pg-ai-notice-ok"><span>${e(tr`Don't ask again`)}</span></label>`;
    const ok = await callGenericPopup(root, POPUP_TYPE.CONFIRM, '', { okButton: tr`Send`, cancelButton: tr`Cancel` });
    if (ok && root.querySelector('.etk-pg-ai-notice-ok').checked) { settings().aiNoticeOk = true; saveSettingsDebounced(); }
    return !!ok;
}

// 연결 고르기 칸 (설정 화면 · 미리보기 창 공용): 방식 알약 3개 + 고른 방식의 칸만
export const aiPickersHtml = () => {
    const e = escapeHtml;
    return `<div class="etk-pg-ai-conn">
        <div class="etk-pg-ai-modes" role="radiogroup" aria-label="${e(tr`Connection for AI grouping`)}">
            <button type="button" role="radio" data-mode="chat">${e(tr`Current chat connection`)}</button>
            <button type="button" role="radio" data-mode="profile">${e(tr`Connection profile`)}</button>
            <button type="button" role="radio" data-mode="provider">${e(tr`Provider`)}</button>
        </div>
        <div class="etk-pg-ai-fields" data-for="chat"><small class="etk-pg-ai-now"></small></div>
        <div class="etk-pg-ai-fields" data-for="profile">
            <label><span>${e(tr`Profile`)}</span><select class="text_pole etk-pg-ai-profile"></select></label>
            <label><span>${e(tr`Model`)}</span><select class="text_pole etk-pg-ai-pick-model" data-key="aiModel"></select><input class="text_pole etk-pg-ai-custom" data-key="aiModel" type="text" placeholder="${e(tr`Model name`)}" hidden></label>
        </div>
        <div class="etk-pg-ai-fields" data-for="provider">
            <label><span>${e(tr`Service`)}</span><select class="text_pole etk-pg-ai-source"></select></label>
            <label class="etk-pg-ai-url-row"><span>${e(tr`Server address`)}</span><input class="text_pole etk-pg-ai-url" type="text" placeholder="https://…/v1"></label>
            <label><span>${e(tr`Model`)} <button type="button" class="etk-pg-ai-reload" title="${e(tr`Reload model list`)}" aria-label="${e(tr`Reload model list`)}"><i class="fa-solid fa-rotate-right"></i></button></span><select class="text_pole etk-pg-ai-pick-model" data-key="aiSourceModel"></select><input class="text_pole etk-pg-ai-custom" data-key="aiSourceModel" type="text" placeholder="${e(tr`Model name`)}" hidden></label>
        </div>
    </div>`;
};
/** 모델 칸: 기본값 · 목록에서 고르기 · ‘직접 입력…’(고르면 입력칸이 나옴) */
const CUSTOM = '__custom__';
function fillModel(host, key, list, defaultLabel, noDefault = false) {
    const e = escapeHtml, value = String(settings()[key] || ''), sel = host.querySelector('.etk-pg-ai-pick-model'), inp = host.querySelector('.etk-pg-ai-custom');
    const custom = !!value && !list.includes(value);
    const typing = custom || sel.dataset.typing === '1';
    sel.innerHTML = `<option value=""${noDefault ? ' disabled' : ''}>${e(defaultLabel)}</option>` + list.map(m => `<option value="${e(m)}">${e(m)}</option>`).join('') + `<option value="${CUSTOM}">${e(tr`Type a model name…`)}</option>`;
    sel.value = typing ? CUSTOM : value;
    inp.hidden = !typing;
    if (document.activeElement !== inp) inp.value = custom ? value : '';
}

function fillAiPickers(root) {
    const s = settings(), c = SillyTavern.getContext(), e = escapeHtml;
    const current = c.chatCompletionSettings?.chat_completion_source;
    const nameOfSource = providerName;
    root.querySelectorAll('.etk-pg-ai-conn').forEach(box => {
        box.querySelectorAll('.etk-pg-ai-modes button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === s.aiMode)));
        box.querySelectorAll('.etk-pg-ai-fields').forEach(f => { f.hidden = f.dataset.for !== s.aiMode; });
        box.querySelector('.etk-pg-ai-now').textContent = c.mainApi === 'openai' && current ? tr`Now: ${nameOfSource(current)} · ${c.getChatCompletionModel?.() || ''}` : tr`Uses the API you chat with now.`;
        const ps = box.querySelector('.etk-pg-ai-profile'), profiles = aiProfiles();
        ps.innerHTML = profiles.length ? profiles.map(p => `<option value="${e(p.id)}">${e(p.name || p.id)}</option>`).join('') : `<option value="">${e(tr`No connection profiles`)}</option>`;
        if (!profiles.some(p => p.id === s.aiProfile)) s.aiProfile = profiles[0]?.id || '';
        ps.value = s.aiProfile;
        const prof = profiles.find(p => p.id === s.aiProfile);
        fillModel(box.querySelector('[data-for="profile"]'), 'aiModel', prof?.api ? aiModelsOf(prof.api).list : [], prof?.model ? tr`Profile model (${prof.model})` : tr`Profile model`);
        const ss = box.querySelector('.etk-pg-ai-source');
        ss.innerHTML = PROVIDERS.map(([id]) => `<option value="${e(id)}">${e(providerName(id))}</option>`).join('');
        if (!PROVIDERS.some(x => x[0] === s.aiSource)) s.aiSource = PROVIDERS.some(x => x[0] === current) ? current : 'openai';
        ss.value = s.aiSource;
        const urlRow = box.querySelector('.etk-pg-ai-url-row'), url = box.querySelector('.etk-pg-ai-url');
        urlRow.hidden = s.aiSource !== 'custom';
        if (document.activeElement !== url) url.value = customUrlOf();
        const models = aiModelsOf(s.aiSource), prov = box.querySelector('[data-for="provider"]');
        const first = models.loading ? tr`Loading the model list…` : models.current ? tr`Selected in API settings (${models.current})` : tr`Pick a model`;
        fillModel(prov, 'aiSourceModel', models.list, first, !models.current);
        prov.querySelector('.etk-pg-ai-reload').hidden = !LISTABLE.has(s.aiSource);
        prov.querySelector('.etk-pg-ai-reload').classList.toggle('etk-pg-spin', models.loading);
    });
}
export function bindAiPickers(root) {
    const set = (k, v) => { settings()[k] = v; saveSettingsDebounced(); fillAiPickers(document); };
    root.querySelectorAll('.etk-pg-ai-conn').forEach(box => {
        box.querySelectorAll('.etk-pg-ai-modes button').forEach(b => b.addEventListener('click', () => set('aiMode', b.dataset.mode)));
        box.querySelector('.etk-pg-ai-profile').addEventListener('change', ev => { settings().aiModel = ''; box.querySelector('[data-for="profile"] .etk-pg-ai-pick-model').dataset.typing = ''; set('aiProfile', ev.target.value); });
        box.querySelectorAll('.etk-pg-ai-pick-model').forEach(sel => sel.addEventListener('change', () => {
            const typing = sel.value === CUSTOM;
            sel.dataset.typing = typing ? '1' : '';
            set(sel.dataset.key, typing ? '' : sel.value);
            if (typing) sel.parentElement.querySelector('.etk-pg-ai-custom').focus();
        }));
        box.querySelectorAll('.etk-pg-ai-custom').forEach(inp => inp.addEventListener('change', () => set(inp.dataset.key, inp.value.trim())));
        box.querySelector('.etk-pg-ai-url').addEventListener('change', ev => set('aiCustomUrl', ev.target.value.trim()));
        box.querySelector('.etk-pg-ai-reload').addEventListener('click', ev => { ev.preventDefault(); const k = cacheKeyOf(settings().aiSource); modelCache.delete(k); try { localStorage.removeItem(`pf-ai-models:${k}`); } catch { /* 없음 */ } fetchModels(settings().aiSource); });
        box.querySelector('.etk-pg-ai-source').addEventListener('change', ev => { settings().aiSourceModel = ''; box.querySelector('[data-for="provider"] .etk-pg-ai-pick-model').dataset.typing = ''; set('aiSource', ev.target.value); });
    });
    fillAiPickers(root);
}

/** 자동 그룹 창 'AI로 다시 묶기' 아래: 지시문 묶음 고르기와 그 자리에서 고치기('AI로 묶기' 지시문만) */
export const promptPickHtml = () => {
    const e = escapeHtml;
    return `<div class="etk-pg-ai-ps">
        <div class="etk-pg-ai-ps-row"><span class="etk-pg-ai-ps-label">${e(tr`Instructions`)}</span><div class="etk-pg-ai-ps-pills" role="radiogroup" aria-label="${e(tr`Instructions`)}"></div>
        <button type="button" class="etk-pg-ai-ps-edit" aria-expanded="false"><i class="fa-solid fa-pen"></i><span>${e(tr`Edit instructions`)}</span></button></div>
        <div class="etk-pg-ai-ps-box" hidden>
            <textarea class="text_pole etk-pg-ai-ps-text" rows="8" spellcheck="false" aria-label="${e(tr`Instructions`)}"></textarea>
            <div class="etk-pg-ai-ps-foot"><small>${e(tr`Saved as you type. The reply format is added automatically.`)}</small><button type="button" class="etk-pg-ai-ps-reset"><i class="fa-solid fa-rotate-left"></i>${e(tr`Reset to default`)}</button></div>
        </div>
    </div>`;
};
export function bindPromptPick(root) {
    const box = root?.querySelector('.etk-pg-ai-ps');
    if (!box) return;
    const e = escapeHtml, pills = box.querySelector('.etk-pg-ai-ps-pills'), ta = box.querySelector('.etk-pg-ai-ps-text');
    const edit = box.querySelector('.etk-pg-ai-ps-edit'), panel = box.querySelector('.etk-pg-ai-ps-box');
    const paint = () => {
        const cur = activeSet(), chip = (id, name, on) => `<button type="button" class="etk-pg-ed-chip" role="radio" data-set="${e(id)}" aria-checked="${on}">${e(name)}</button>`;
        pills.innerHTML = chip('', tr`Default`, !cur) + BUILTIN_SETS.map(x => chip(x.id, tr([x.name]), cur?.id === x.id)).join('') + promptSets().map(x => chip(x.id, x.name || tr`(no name)`, cur?.id === x.id)).join('');
        if (document.activeElement !== ta) ta.value = setText(cur, 'group');
    };
    pills.addEventListener('click', ev => {
        const b = ev.target.closest('button[data-set]');
        if (!b) return;
        settings().promptSet = b.dataset.set;
        saveSettingsDebounced();
        ta.blur();
        notifyPromptSets();
    });
    edit.addEventListener('click', () => { panel.hidden = !panel.hidden; edit.setAttribute('aria-expanded', String(!panel.hidden)); if (!panel.hidden) ta.focus(); });
    ta.addEventListener('input', () => saveSetText(activeSet(), 'group', ta.value));
    box.querySelector('.etk-pg-ai-ps-reset').addEventListener('click', () => { ta.blur(); saveSetText(activeSet(), 'group', null); });
    const onChange = () => { if (!box.isConnected) return void document.removeEventListener(PS_EVENT, onChange); paint(); };
    document.addEventListener(PS_EVENT, onChange);
    paint();
}

/**
 * AI 묶음 계획. existing(기존 그룹)을 주면 그룹마다 이름 · 토글 이름 3개까지를 같이 보내 기존 그룹에 먼저 넣게 함
 * → plan 배열 (기존 그룹에 넣을 것은 plan.into: Map(토글 → 그룹 id))
 */
export async function aiPlan(order, getPrompt, signal, existing = null) {
    const ids = order.map(x => x.identifier).filter(id => getPrompt(id));
    const lines = ids.map((id, i) => {
        // 프롬프트 내용 · 켜짐/꺼짐은 보내지 않음 (제작자 글 보호, 묶는 데 필요 없음): 이름만
        return `${i} | ${String(getPrompt(id).name || '').trim() || '(no name)'}`;
    });
    // 기존 그룹: 토글이 바로 들어 있는 그룹만 (안에 그룹만 있는 큰 그룹은 넣을 곳이 아님)
    const known = (existing || []).filter(g => g.members?.length);
    const groupLines = known.map((g, i) => `G${i} | ${String(g.name || '').trim() || '(no name)'} | ${g.members.slice(0, 3).map(id => String(getPrompt(id)?.name ?? '').trim()).filter(Boolean).join(', ')}`);
    const prompt = known.length ? `${lines.join('\n')}\n\nExisting groups:\n${groupLines.join('\n')}` : lines.join('\n');
    const raw = await aiCall(known.length ? groupPrompt() + AI_INTO_PROMPT : groupPrompt(), prompt, signal);
    let rows, intoRows;
    try { const j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); rows = j.groups; intoRows = j.into; } catch { throw new Error(tr`Couldn't read the AI answer. Try again.`); }
    const used = new Set();
    const take = items => (Array.isArray(items) ? items : []).map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < ids.length && !used.has(i) && used.add(i)).map(i => ids[i]);
    const plan = [];
    for (const g of Array.isArray(rows) ? rows : []) {
        const children = (Array.isArray(g?.children) ? g.children : []).map(k => ({ name: String(k?.name || '').trim().slice(0, 40), members: take(k?.items), ...(k?.pick === true ? { exclusive: true } : {}) })).filter(k => k.members.length >= 2);
        const members = take(g?.items);
        if (members.length + children.reduce((n, k) => n + k.members.length, 0) < 2) continue;
        plan.push({ name: String(g?.name || '').trim().slice(0, 40), members, children, ...(g?.pick === true ? { exclusive: true } : {}) });
    }
    const at = new Map(ids.map((id, i) => [id, i]));
    const first = n => Math.min(...[...n.members, ...n.children.flatMap(k => k.members)].map(id => at.get(id)));
    plan.sort((a, b) => first(a) - first(b));
    // 기존 그룹에 넣기: 새 그룹에 이미 쓴 번호는 빼고 (한 토글은 한 곳만)
    plan.into = new Map();
    for (const r of Array.isArray(intoRows) ? intoRows : []) {
        const g = known[Number(String(r?.group ?? '').replace(/^G/i, ''))];
        if (g) take(r?.items).forEach(id => plan.into.set(id, g.id));
    }
    return plan;
}

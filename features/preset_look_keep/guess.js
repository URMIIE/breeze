// 메시지별 정규식 유지: 기록이 없는 예전 답을 만든 프리셋 짐작(고유 표시 · 다른 확장 기록 · 가까운 답).
import { chat } from '../../../../../../script.js';
import { extension_settings } from '../../../../../extensions.js';
import { nfc } from '../../lib/util.js';
import { API, AI_OUTPUT, SOURCE_MARK_RE, TEXT_MARK_RE, manager, currentPreset, presetScripts, marksOf, OUTSIDE, messageAt, isSystemNote } from './common.js';

let signIndex = null; // { key, marks: Map<표시, 프리셋 이름[]> }
export const resetSignIndex = () => { signIndex = null; };

/** 프리셋마다 그 프리셋 정규식이 찾는 태그 · 표시 이름. 전역 정규식에도 있는 표시는 뺌. */
function buildSignIndex() {
    const pm = manager();
    if (!pm) return null;
    const allowed = (extension_settings?.preset_allowed_regex?.[API] ?? []).filter(Boolean);
    const { preset_names } = pm.getPresetList(API);
    const key = allowed.join('|') + '#' + Object.keys(preset_names ?? {}).length + '#' + currentPreset();
    if (signIndex?.key === key) return signIndex;

    const globalMarks = new Set();
    for (const s of extension_settings.regex ?? []) for (const m of marksOf(s.findRegex, SOURCE_MARK_RE)) globalMarks.add(m);
    const marks = new Map();
    const seen = new Set();
    for (const name of allowed) {
        if (seen.has(nfc(name))) continue;
        seen.add(nfc(name));
        const scripts = presetScripts(name);
        if (!scripts) continue;
        const own = new Set();
        for (const s of scripts) {
            if (s.disabled || !s.findRegex || !Array.isArray(s.placement) || !s.placement.includes(AI_OUTPUT)) continue;
            for (const m of marksOf(s.findRegex, SOURCE_MARK_RE)) if (!globalMarks.has(m)) own.add(m);
        }
        for (const m of own) {
            if (!marks.has(m)) marks.set(m, []);
            marks.get(m).push(name);
        }
    }
    signIndex = { key, marks };
    return signIndex;
}

function samePrefix(names) {
    const plain = names.map(n => nfc(n).replace(/[^\p{L}\p{N}]/gu, ''));
    const head = plain[0].slice(0, 4);
    return head.length >= 4 && plain.every(p => p.startsWith(head));
}

/** 메시지에 든 태그 · 표시를 정규식으로 찾는 프리셋. 드문 표시일수록 점수가 큼.
 *  지금 프리셋이 같은 점수면 지금 프리셋, 다른 계열끼리 같은 점수면 모름(null). */
export function claim(text) {
    const index = buildSignIndex();
    if (!index || !text) return null;
    const score = new Map();
    for (const m of marksOf(text, TEXT_MARK_RE)) {
        const owners = index.marks.get(m);
        if (!owners) continue;
        for (const n of owners) score.set(n, (score.get(n) ?? 0) + 1 / owners.length);
    }
    if (!score.size) return null;
    const best = Math.max(...score.values());
    const winners = [...score].filter(([, v]) => Math.abs(v - best) <= 1e-9).map(([n]) => n);
    const cur = nfc(currentPreset());
    const mine = winners.find(n => nfc(n) === cur);
    if (mine) return mine;
    if (winners.length === 1 || samePrefix(winners)) return winners[winners.length - 1];
    return null;
}

/** 다른 확장이 그 답에 적어 둔 프리셋 이름: 이 기록이 없는 옛 답도 원래 프리셋으로 그리려고.
 *  1) 답마다 extra.preset_stamp.preset 을 적는 형식 (지금 스와이프의 swipe_info 먼저)
 *  2) chat_metadata.presetsBySwipeKey 에 ‘send_date(공백 빼고 소문자)_model_모델(소문자)’ 키로 프리셋 이름(글자) 또는 { genPreset } 을 적는 형식 */
function stampedPreset(m) {
    const info = Array.isArray(m?.swipe_info) ? m.swipe_info[m.swipe_id ?? 0] : null;
    for (const st of [info?.extra?.preset_stamp, m?.extra?.preset_stamp]) if (st && typeof st.preset === 'string' && st.preset) return st.preset;
    const store = SillyTavern.getContext().chatMetadata?.presetsBySwipeKey;
    if (!store || typeof store !== 'object' || !m?.send_date) return null;
    const v = store[`${String(m.send_date).replace(/\s+/g, '').toLowerCase()}_model_${String(m.extra?.model || 'unknown').toLowerCase()}`];
    if (typeof v === 'string' && v) return v;
    return v && typeof v === 'object' && typeof v.genPreset === 'string' && v.genPreset ? v.genPreset : null;
}

let guessCache = new Map(); // index → { sig, value }
export const resetGuesses = () => { guessCache = new Map(); };
export const forgetGuess = (i) => { guessCache.delete(i); };

// 프리셋 기록(breeze 의 regex_preset, 다른 확장의 preset_stamp)이 없는 0번 AI 메시지 = 카드의 첫 인사말 그대로. 어느 프리셋도 그리지 않은 글이라
// 다른 프리셋 꾸밈을 빌려 오지 않음: 허용 목록의 다른 프리셋 요약 정규식이 카드 글의 <summary> 를 잡아 카드 모양이 깨졌음
// 번호는 글자('0')로 올 때가 있고, null 은 Number 로 0 이 되므로 따로 거름
export const bareGreeting = i => i !== null && i !== undefined && i !== '' && Number(i) === 0 && !!chat[0] && !chat[0].is_user && !chat[0].extra?.regex_preset && !stampedPreset(chat[0]);

// 이 채팅에서 프리셋마다 그 프리셋 기록(regex_preset, preset_stamp)이 붙은 첫 AI 답 번호. looseRenders 가 다른 프리셋 정규식을 빌려 올 때
// 이 채팅에서 한 번도 안 쓴 프리셋은 빌리지 않으려고(AI 가 옛 형식을 흉내 낼 일이 없음). 채팅마다 한 번 모으고,
// 채팅이 바뀌거나, 메시지 수가 바뀌거나, 기록이 바뀔 때(답 받음, 스와이프)만 다시 모음
let usedIndex = null;   // { len, ver, first: Map<이름(NFC), 첫 번호> }
let usedVer = 0;
export const resetUsed = () => { usedIndex = null; };
export function usedFirst() {
    if (usedIndex && usedIndex.len === chat.length) return usedIndex;
    const first = new Map();
    for (let j = 0; j < chat.length; j++) {
        const m = chat[j];
        if (!m || m.is_user || isSystemNote(m)) continue;
        const name = m.extra?.regex_preset || stampedPreset(m);
        if (name && !first.has(nfc(name))) first.set(nfc(name), j);
    }
    usedIndex = { len: chat.length, ver: ++usedVer, first };
    return usedIndex;
}

function claimAt(i) {
    const m = messageAt(i);
    if (!m || m.is_user || isSystemNote(m)) return null;
    if (m.extra?.regex_preset) return m.extra.regex_preset;
    const stamped = stampedPreset(m);
    if (stamped) return stamped;
    if (i === OUTSIDE) return claim(m.mes);
    const sig = `${m.swipe_id ?? 0}:${m.mes?.length ?? 0}`;
    const hit = guessCache.get(i);
    if (hit && hit.sig === sig) return hit.value;
    const value = claim(m.mes);
    guessCache.set(i, { sig, value });
    return value;
}

/** 이 메시지를 만든 프리셋: 기록 → 고유 표시. 표시 없는 AI 답은 모름(지금 프리셋 그대로),
 *  기록 없는 내 글은 가까운 AI 답의 프리셋. */
export function originOf(i) {
    const m = messageAt(i);
    if (!m || isSystemNote(m)) return null;
    if (m.extra?.regex_preset) return m.extra.regex_preset;
    if (!m.is_user) return claimAt(i);   // 다른 확장 기록 → 태그 짐작 순서 (claimAt)
    for (let d = 1; d < chat.length; d++) {
        for (const j of [i + d, i - d]) {
            const v = claimAt(j);
            if (v) return v;
        }
    }
    return null;
}

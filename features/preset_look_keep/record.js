// 메시지별 정규식 유지: 새 답에 만든 프리셋 · 그때 켜짐 · 그린 꾸밈을 적기(record)와 프리셋을 쓴 시각 기록.
import { chat } from '../../../../../../script.js';
import { currentPreset } from './common.js';
import { forgetGuess, resetUsed } from './guess.js';
import { scriptsFor, allowedScripts, snapshotNow, ON_KEY } from './scripts.js';
import { LOOKS_KEY, looksOf } from './looks.js';

function recordLooks(id, m) {
    try {
        const list = scriptsFor(id) ?? allowedScripts();   // regex_preset 을 먼저 적으므로 그 프리셋 목록
        const ids = looksOf(String(m.mes ?? ''), list, chat.length - 1 - id);
        if (ids.length) m.extra[LOOKS_KEY] = ids; else delete m.extra[LOOKS_KEY];
        return ids;
    } catch (error) {
        console.warn('[Breeze] 답 꾸밈 기록 실패', error);
        return null;
    }
}

// ── 새 답에 기록 ─────────────────────────────────────────────

// 프리셋을 쓴 시각 기록 — 답이 늦게 붙어도(백그라운드 답장이 다른 채팅에 갔다 오거나 프리셋을 바꾼 뒤 붙임)
// 그 답의 생성 시작 시각(gen_started)에 쓰던 프리셋으로 적음. 이 브라우저에 최근 50개.
const PRESET_TIMELINE = 'ltp-preset-timeline-v1';
function timeline() { try { const v = JSON.parse(localStorage.getItem(PRESET_TIMELINE) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
export function notePreset() {
    const name = currentPreset();
    if (!name) return;
    const list = timeline();
    if (list.at(-1)?.name === name) return;
    list.push({ at: Date.now(), name });
    try { localStorage.setItem(PRESET_TIMELINE, JSON.stringify(list.slice(-50))); } catch { /* 저장 못 함 */ }
}
/** 그 시각에 쓰던 프리셋, 모르면 null */
export function presetAt(when) {
    const t = new Date(when ?? NaN).getTime();
    if (!Number.isFinite(t)) return null;
    const list = timeline();
    let hit = null;
    for (const e of list) if (e.at <= t) hit = e; else break;
    return hit?.name ?? null;
}

export function record(id, type) {
    if (type === 'first_message') return;
    const m = chat[id];
    const started = m?.is_user ? null : (m?.swipe_info?.[m.swipe_id ?? 0]?.gen_started ?? m?.gen_started);
    const name = presetAt(started) ?? currentPreset();
    if (!m || m.is_system || !name) return;
    m.extra ??= {};
    m.extra.regex_preset = name;
    const onSet = snapshotNow();
    m.extra[ON_KEY] = onSet;
    const looks = m.is_user ? null : recordLooks(id, m);
    const swipe = m.swipe_info?.[m.swipe_id ?? 0];
    if (swipe) {
        swipe.extra ??= {};
        swipe.extra.regex_preset = name;
        swipe.extra[ON_KEY] = onSet;
        if (looks?.length) swipe.extra[LOOKS_KEY] = looks; else delete swipe.extra[LOOKS_KEY];
    }
    forgetGuess(id);
    resetUsed();
}

/** 새 스와이프 생성이 시작될 때 그 메시지 기록만 지금 프리셋으로(GENERATION_STARTED 에서 부름) */
export function markSwipeStart(type) {
    if (type !== 'swipe') return;
    const id = chat.length - 1;
    const m = chat[id];
    const name = currentPreset();
    if (!m || m.is_user || m.is_system || !name) return;
    m.extra ??= {};
    m.extra.regex_preset = name;
    delete m.extra[LOOKS_KEY];   // 새 스와이프는 받은 뒤 그 답의 꾸밈으로 다시 적음
    delete m.extra[ON_KEY];
    forgetGuess(id);
    resetUsed();
}

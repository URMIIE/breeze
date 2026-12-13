// 문단 재생성의 글 다루기(화면, 실리태번과 상관없음): 답 글을 고를 줄로 나누고, 받은 새 글을 끼워 다시 잇는다.
// 문단은 번역기와 같은 함수로 나눈다(translator/core/split.js). 보내는 조각(text, cell)만 고를 줄이 되고,
// 태그만 있는 줄, 보호 블록, 빈 줄은 그대로 남는다.

import { split, join, isSent } from '../../translator/core/split.js';

/**
 * @param {string} text 답 글(mes)  @param {RegExp[]} [hold] 보내지 않을 글 규칙(번역기의 것)
 * @returns {{ pieces: object[], rows: { at: number, n: number, src: string }[] }} n 은 1부터, at 은 조각 번호
 */
export function readRows(text, hold = []) {
    const pieces = split(String(text ?? ''), { hold });
    const rows = [];
    pieces.forEach((piece, at) => { if (isSent(piece) && piece.src.trim()) rows.push({ at, n: rows.length + 1, src: piece.src }); });
    return { pieces, rows };
}

// 견줄 때는 글자와 숫자만 본다: 마크다운 표시, 따옴표, 빈칸, 줄바꿈은 화면에 그려지며 달라진다
const lettersOf = s => String(s ?? '').replace(/[^\p{L}\p{N}]/gu, '');
const EDGE = 12;

/**
 * 화면 글(글자만) T 에서 문단 글 want 의 자리 [시작, 끝). 통째로 없으면 앞쪽 12자와 뒤쪽 12자로 찾는다
 * (목록 번호처럼 화면에서 빠지는 글자가 있는 문단. 맨 앞이나 맨 뒤 글자가 빠진 경우를 위해 네 글자 안쪽에서도 한 번 더)
 */
function spanOf(T, want, cursor) {
    const at = T.indexOf(want, cursor);
    if (at >= 0) return [at, at + want.length];
    if (want.length < EDGE * 2 + 8) return null;
    for (const skip of [0, 4]) {
        const head = T.indexOf(want.slice(skip, skip + EDGE), cursor);
        if (head < 0) continue;
        for (const cut of [0, 4]) {
            const tail = T.indexOf(want.slice(want.length - cut - EDGE, want.length - cut), head + EDGE);
            if (tail >= 0 && tail + EDGE - head <= want.length * 1.5 + 20) return [head, tail + EDGE];
        }
    }
    return null;
}

/**
 * 화면에서 고른 글이 걸친 문단 번호. 화면 글에서 문단마다 원문과 번역문의 자리를 앞에서부터 차례로 찾아, 고른 구간과 겹치는 문단을 고른다.
 * 화면에 원문이 보이든 번역문이 보이든 둘 다 보이든 같다. 자리를 못 찾은 문단은 고르지 않는다.
 * @param {string} shown 그 답의 화면 글 전체(textContent)  @param {number} from 고른 글이 시작하는 자리  @param {number} to 끝나는 자리
 * @param {{ n: number, src: string, ko?: string }[]} rows  @returns {number[]} 걸친 줄 번호(문단 순서대로)
 */
export function rowsInPick(shown, from, to, rows) {
    const whole = String(shown ?? '');
    const T = lettersOf(whole);
    const a = lettersOf(whole.slice(0, Math.max(0, from))).length, b = lettersOf(whole.slice(0, Math.max(0, to))).length;
    if (b <= a) return [];
    const hit = new Set();
    for (const key of ['src', 'ko']) {
        let cursor = 0;
        for (const row of rows) {
            const want = lettersOf(String(row[key] ?? '').replace(/<[^>]*>/g, ''));
            const span = want ? spanOf(T, want, cursor) : null;
            if (!span) continue;
            cursor = span[1];
            if (span[0] < b && span[1] > a) hit.add(row.n);
        }
    }
    return rows.filter(row => hit.has(row.n)).map(row => row.n);
}

/** 원래 조각의 앞뒤 빈칸(줄바꿈 포함)을 살려 새 글을 끼운다 */
export function fitted(src, fresh) {
    const lead = src.match(/^\s*/)[0], tail = src.match(/\s*$/)[0];
    return lead + String(fresh).trim() + tail;
}

/**
 * 고른 줄에 받은 새 글을 끼워 다시 잇는다. 받지 못한 줄과 고르지 않은 줄은 원래 글 그대로.
 * @param {object[]} pieces  @param {object[]} rows  @param {Set<number>} picked 고른 줄 번호  @param {Map<number, string>} texts 받은 글(줄 번호 → 글)
 * @returns {{ text: string, count: number }} count = 바꾼 줄 수
 */
export function merged(pieces, rows, picked, texts) {
    const swaps = new Map();
    for (const row of rows) {
        const fresh = picked.has(row.n) ? texts.get(row.n) : undefined;
        if (typeof fresh === 'string' && fresh.trim()) swaps.set(row.at, fitted(row.src, fresh));
    }
    return { text: join(pieces, swaps), count: swaps.size };
}

/** 글자의 절반 넘게가 한글인가(받은 새 문단을 번역할지 정할 때) */
export function mostlyHangul(text) {
    const letters = (text.match(/\p{L}/gu) || []).length, hangul = (text.match(/\p{Script=Hangul}/gu) || []).length;
    return hangul * 2 > letters;
}

/**
 * 새 스와이프의 extra: 원래 답의 것을 물려받되, 답 정보는 이번 요청의 것으로 적고 알 수 없는 것은 뺀다.
 * 프리셋 스탬프(lib/preset-stamp-core.js)는 extra.preset_stamp 를 읽는다. 번역 도장(preset_stamp_translation)은 새 번역에 맞지 않아 뺀다.
 */
export function freshExtra(old, meta) {
    const extra = structuredClone(old || {});
    for (const k of ['token_count', 'time_to_first_token', 'gen_id', 'preset_stamp_translation']) delete extra[k];
    if (meta) {
        if (meta.api) extra.api = meta.api; else delete extra.api;
        if (meta.model) extra.model = meta.model; else delete extra.model;
        extra.preset_stamp = { model: meta.model || '', api: meta.api || '', preset: meta.preset || null, at: Date.now(), via: 'regen' };
        if (meta.profile) extra.preset_stamp.profile = meta.profile;
    } else delete extra.preset_stamp;
    return extra;
}

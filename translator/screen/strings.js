// 화면의 스크립트가 만들어 내는 글: 스크립트 안 문자열에서 번역할 글을 뽑고, 화면의 글 조각에 맞춘다. 스크립트 자체는 바꾸지 않는다.
// 값을 끼워 만드는 글(n + " 位" · `${n} 位`)은 "{0} 位" 같은 템플릿으로 번역해 두고, 화면의 글이 그 템플릿에 맞으면 끼워 맞춘다.

import { squash } from './lines.js';

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const CODE = /[<>{};=\\]|https?:|\|[^|]*\|/;

/**
 * 번역할 만한 글인가.
 * 한자 · 가나가 있으면 번역한다. 그 밖의 글자(영어 등)는 문장 형식일 때만: 낱말이 둘 이상이고, 대문자로 시작하거나 문장부호로 끝난다.
 * 코드 이름(btn_ok · flex-start) · 한 낱말(active) · 꾸밈 값(solid red)은 뺀다.
 */
export function worth(text) {
    const t = squash(text);
    if (!t || CODE.test(t)) return false;
    if (CJK.test(t)) return true;
    const words = t.split(' ');
    if (words.length < 2 || !words.every(w => /^[\p{L}'’.,!?:…-]+$/u.test(w)) || /\p{Script=Hangul}/u.test(t)) return false;
    return /^\p{Lu}/u.test(t) || /[.!?…]$/.test(t);
}

/**
 * 화면에 보이는 글이 번역할 글인가. 이미 화면에 글로 그려진 것이라 코드 모양(; = | { })은 따지지 않는다:
 * 그 규칙은 스크립트 문자열에서 코드 조각을 걸러내는 것이고, 화면의 줄에 쓰면 '时间：10:30 | 地点：…' 같은 줄이 빠진다.
 * 한자 · 가나는 한 글자도 번역한다. 그 밖의 글자(영어 등)는 두 글자 이상이고 한글보다 많을 때(버튼 이름 같은 한 낱말도).
 * 띄어쓰기 없이 기호 · 숫자 · 낙타 표기가 든 것(weekend-plans · btn_ok · userName)은 코드 이름이라 뺀다.
 */
export function readable(text) {
    const t = squash(text);
    if (!t) return false;
    if (CJK.test(t)) return true;
    const letters = t.match(/\p{L}/gu);
    if (!letters) return false;
    const hangul = letters.filter(ch => /\p{Script=Hangul}/u.test(ch)).length, other = letters.length - hangul;
    if (other < 2 || other <= hangul) return false;
    return !(!/\s/.test(t) && /^[\w.\-:/#@%]+$/.test(t) && /[_\-./:#@%\d]|[a-z][A-Z]/.test(t));
}

// 길이 · 구멍 수로는 자르지 않는다. 스크립트 문자열 2만여 개로 잼: 한자가 든 글 중 300자를 넘는 것 0개,
//   80자를 넘는 템플릿 16개 가운데 15개는 코드 모양(< > ; = \\)이라 아래 규칙에 이미 걸린다. 코드인지는 길이가 아니라 모양으로 가린다
const NOT_SHOWN = /(?:console\.\w+|\bError)\([^)]*$/;

/**
 * 스크립트 글에서 번역 단위를 뽑는다.
 * @returns {string[]} 그대로인 글과 "{0} …" 템플릿이 섞여 있다
 */
export function stringsOf(code) {
    const out = new Set();
    const text = String(code ?? '');
    for (const m of text.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*?)\1/g)) {
        const raw = m[2], t = raw.trim();
        if (!t) continue;
        // 콘솔에 찍는 글 · 오류로 던지는 글은 화면에 그려지지 않는다(그 호출의 괄호 안에 있는 문자열)
        //   같은 줄의 바로 앞 300자만 본다: 한 줄로 뭉친 스크립트에서 문자열마다 줄 처음까지 거슬러 가면 한 파일에 265ms 가 걸렸다(11-24 잼, 300자로 끊어도 뽑히는 수는 같았다)
        const before = text.slice(Math.max(0, m.index - 300), m.index);
        if (NOT_SHOWN.test(before.slice(before.lastIndexOf('\n') + 1))) continue;
        if (t.includes('${')) {
            let k = 0;
            const tp = raw.replace(/\$\{[^}]*\}/g, () => `{${k++}}`).trim();
            if (!/[<>;=\\]|https?:/.test(tp) && worth(tp.replace(/\{\d\}/g, 'x'))) out.add(tp);
            continue;
        }
        // 앞이나 뒤가 빈칸인 짧은 조각은 값에 이어 붙이는 글이다(n + " 位")
        const lead = /^\s/.test(raw), trail = /\s$/.test(raw);
        if ((lead || trail) && CJK.test(t) && !CODE.test(t)) { let k = 0; out.add((lead ? `{${k++}} ` : '') + t + (trail ? ` {${k++}}` : '')); }
        for (const piece of (t.includes('<') ? t.split(/<[^>]*>/) : [t])) { const q = squash(piece); if (q && worth(q)) out.add(q); }
    }
    return [...out];
}

/**
 * 숨긴 자료 칸(JSON)의 값 가운데 번역할 글. 화면 스크립트가 이 값을 읽어 나중에 글로 그린다(눌러야 뜨는 화면 등).
 * 자료 자체는 바꾸지 않고, 그려진 뒤의 글 조각에 입히려고 미리 번역해 둔다. JSON 이 아니면 빈 목록.
 */
export function valuesOf(json) {
    const raw = String(json ?? '').trim(), out = new Set();
    if (!/^[\[{]/.test(raw)) return [];
    const walk = v => {
        if (typeof v === 'string') { const t = squash(v); if (t && readable(t)) out.add(t); }
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    try { walk(JSON.parse(raw)); } catch { return []; }
    return [...out];
}

// 이름|내용 한 줄: 칸이 둘뿐이고 이름은 글자로 시작한다(# @ ! 같은 표시로 시작하는 줄과 칸이 여럿인 표 · 상태값은 아니다)
const TALK = /^[\p{L}\p{N}\p{Extended_Pictographic}][^|｜<>{}=;]{0,15}[|｜]([^|｜]+)$/u;
const MARK = /^[[【［][^\]】］]*[\]】］]\s*/;   // 내용 맨 앞의 [图片] 같은 표시. 화면 스크립트가 읽고 글과 따로 그린다

/**
 * 숨긴 자료 칸의 이름|내용 대화에서 번역할 내용. 이름과 맨 앞의 표시는 뺀다: 화면 스크립트가 그것으로 말한 사람과 그릴 모양을 가린다.
 * 자료 칸에는 답 전체가 들어가기도 해서, 줄의 절반 넘게 이 형식이고 같은 이름이 되풀이되고 태그로 시작하는 줄이 없을 때만 대화로 본다.
 * 절반: 실제 답에서 대화 칸은 77%, 답 전체가 든 칸은 47% 이하였다.
 */
export function talkOf(text) {
    const rows = String(text ?? '').split(/\r?\n/).map(row => row.trim()).filter(Boolean);
    const talks = rows.map(row => TALK.exec(row)).filter(Boolean);
    if (talks.length * 2 <= rows.length || rows.some(row => /^<\/?[a-z]/i.test(row))) return [];
    const names = talks.map(m => m[0].split(/[|｜]/)[0].trim());
    if (new Set(names).size === talks.length) return [];
    // 대화 칸에 같이 든 줄도 화면에 글로 그려진다(휴대폰 화면: 시스템 알림, 임시 저장 글, 시간 줄, 닉네임, 대화방 표시가 원문으로 남음).
    //   ! 알림 · ~ 임시 저장 · # 시간 줄은 표시를 뗀 글, @이름|표시 는 이름과 표시. 이름은 그려진 글만 바뀌고 자료의 이름은 그대로라 말한 사람을 가리는 데 지장이 없다
    const extra = [];
    for (const row of rows) {
        const marked = /^[!！~#＃]\s*(\S.*)$/u.exec(row), head = /^[@＠]([^|｜]+)(?:[|｜](.*))?$/u.exec(row);
        if (marked) extra.push(marked[1]);
        else if (head) extra.push(head[1], ...(head[2] ?? '').split(/[|｜]/));
    }
    return [...new Set([...talks.map(m => squash(m[1]).replace(MARK, '')), ...names, ...extra.map(squash)])].filter(t => t && readable(t));
}

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const shapes = new Map();   // 템플릿 → 그 템플릿에 맞는지 보는 식
// 캐릭터를 바꿔 가며 열면 기록마다의 템플릿이 계속 쌓였다: 넘으면 가장 먼저 만든 것부터 버린다(한 캐릭터 기록의 템플릿이 다 들어가게 넉넉히)
const SHAPES_MAX = 2000;
const shapeOf = key => {
    if (!shapes.has(key)) {
        const body = key.split(/(\{\d\})/).map(part => (/^\{\d\}$/.test(part) ? '(.+?)' : escape(part))).join('');
        shapes.set(key, new RegExp(`^${body}$`, 's'));
        if (shapes.size > SHAPES_MAX) shapes.delete(shapes.keys().next().value);
    }
    return shapes.get(key);
};

// 기록 → 그 안의 템플릿 글 목록. 조각마다 기록 전체를 돌지 않으려고 따로 뽑아 둔다.
// 템플릿은 기록에 글이 늘거나 줄 때만 바뀌므로(있는 글의 번역만 바뀌면 템플릿 목록은 그대로) 기록 크기가 다를 때 다시 뽑는다.
const templateLists = new WeakMap();   // 기록 → { size, list: [템플릿 글, 그 템플릿의 가장 긴 고정 글자][] }

function templatesOf(dict) {
    const was = templateLists.get(dict);
    if (was && was.size === dict.size) return was.list;
    const list = [];
    for (const key of dict.keys()) {
        if (!key.includes('{')) continue;
        const fixed = key.split(/\{\d\}/).reduce((a, b) => (b.length > a.length ? b : a), '');
        list.push([key, fixed]);
    }
    templateLists.set(dict, { size: dict.size, list });
    return list;
}

/**
 * 글 조각 하나의 번역. 기록에 그 글이 그대로 있으면 그것, 없으면 "{0}" 템플릿에 맞춰 본다(끼어든 값은 기록에 있으면 번역하고 없으면 그대로).
 * @param {string} text 화면의 글(앞뒤 빈칸 뺀 것)
 * @param {Map<string, string>} dict 글 → 번역 ("{0} 位" → "{0}명" 같은 템플릿 포함)
 * @returns {string | null}
 */
// 값 여럿을 ' · ' 같은 구분자로 이어 만든 줄("2 个对话 · 98 条消息")의 구분자
const SEP = /\s+[·•|｜/]\s+/;

export function fill(text, dict) {
    const t = squash(text);
    if (dict.has(t)) return dict.get(t);
    for (const [key, fixed] of templatesOf(dict)) {
        // 템플릿의 고정 글자는 맞는 글에 그대로 들어 있어야 하니, 없으면 템플릿 식을 돌리지 않는다
        if (fixed && !t.includes(fixed)) continue;
        const value = dict.get(key);
        const m = shapeOf(key).exec(t);
        if (!m) continue;
        // 값 자리가 구분자를 삼켰으면 이 템플릿은 줄 전체가 아니라 끝 조각에만 맞은 것이다('{0} 条消息'이 '2 个对话 · 98'을 값으로 삼켰다, 12-09 사용자 휴대폰 화면)
        if (m.slice(1).some(g => SEP.test(g) && !SEP.test(key))) continue;
        const holes = key.match(/\{\d\}/g), got = {};
        holes.forEach((ph, i) => { const g = m[i + 1].trim(); got[ph] = dict.get(g) ?? g; });
        const out = value.replace(/\{\d\}/g, ph => got[ph] ?? ph);
        if (out !== t) return out;
    }
    // 줄 전체에 맞는 것이 없으면 구분자로 나눠 조각마다 번역한다(구분자는 그대로)
    if (SEP.test(t)) {
        const parts = t.split(new RegExp(`(${SEP.source})`));
        let changed = false;
        const out = parts.map((part, i) => { if (i % 2) return part; const got = fill(part, dict); if (got === null || got === part) return part; changed = true; return got; }).join('');
        if (changed) return out;
    }
    return null;
}

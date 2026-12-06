// 번역문에서 낱말 사이에 낀 밑줄(학습자료_최종_삭제금지)이 기울임 표시로 읽히지 않게 한다.
// 실리태번의 마크다운은 낱말 경계를 영문자와 숫자로만 따져서, 한글이나 한자 옆의 밑줄은 늘 낱말 밖에 있는 것으로 본다.
// 저장된 글은 바꾸지 않는다: 화면용 정규식이 다 돈 뒤 밑줄을 잠깐 다른 글자로 두었다가, 마크다운이 끝나면 밑줄로 되돌린다.
// 역슬래시(\_)를 쓰지 않는 까닭: 실리태번의 밑줄 기울임은 역슬래시가 풀린 뒤에 돌고, HTML 안에서는 역슬래시가 글자로 남는다.

import { viewOf } from '../../store/message.js';

const STAND_IN = '﷐';   // 글에 쓰이지 않기로 정해진 글자
// 건드리지 않는 곳(코드, 스타일, 스크립트, 주석, 태그와 그 속성, 링크 주소) | 빈 줄 | 홀로 있는 밑줄
const PIECES = /```[\s\S]*?```|~~~[\s\S]*?~~~|(`+)(?!`)[\s\S]*?[^`]\1(?!`)|<(style|script|code|pre)\b[\s\S]*?<\/\2\s*>|<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>|\]\([^)\n]*\)|https?:\/\/[^\s<>"')]+|(\n[ \t]*\n)|(?<![_\\])_(?!_)/gi;
const CJK_BEFORE = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]$/u;
const LETTER_AFTER = /^[\p{L}\p{N}]/u;
const ASCII_WORD = /^\w$/;

/** 앞 글자 하나와 뒤 글자 하나(두 단위로 적는 한자도 한 글자로) */
const before = (text, at) => text.slice(Math.max(0, at - 2), at);
const after = (text, at) => text.slice(at + 1, at + 3);

/**
 * 낱말 사이의 밑줄만 임시 글자로 바꾼다. 낱말 앞에서 열린 강조(_정말_이라고)를 닫는 밑줄은 그대로 둔다.
 * @param {string} text  @returns {string}
 */
function guardUnderscores(text) {
    let open = false;   // 낱말 앞의 밑줄이 열어 놓은 강조 안인가
    return text.replace(PIECES, (hit, ticks, tag, blank, at) => {
        if (blank) open = false;
        if (hit !== '_') return hit;
        const closes = !ASCII_WORD.test(text[at + 1] ?? '');
        if (open) {
            if (closes) open = false;
            return hit;
        }
        if (CJK_BEFORE.test(before(text, at)) && LETTER_AFTER.test(after(text, at))) return STAND_IN;
        open = !ASCII_WORD.test(text[at - 1] ?? '') && /\S/.test(text[at + 1] ?? '');
        return hit;
    });
}

const restoreUnderscores = html => html.replaceAll(STAND_IN, '_');

/** 지금 그리는 글이 이 메시지의 번역문인가(원문을 보는 중, 받는 중인 답, 내가 쓴 글은 아니다) */
function isTranslation(text, info, context) {
    if (info.isReasoning) return false;
    const message = context.chat?.[info.messageId];
    if (viewOf(message) !== 'shown' || message.extra.llmt_sent_original) return false;
    const shown = message.extra.display_text;
    // 실리태번은 첫 메시지만 매크로를 풀어서 그린다
    return text === shown || (Number(info.messageId) === 0 && text === context.substituteParams(shown, undefined, message.name));
}

let hooked = false;        // 그리는 길에 이었나
let inChat = null;         // 채팅의 번역문에도 걸 때의 실리태번 getContext(번역기가 돌 때만)
let drawingOther = false;  // 채팅 밖에서 번역문을 그리는 중인가
// 지금 그리는 글의 밑줄을 가리나. 아래 세 고리가 글 하나를 그리는 동안 끊김 없이 차례로 불린다고 가정하고 한 칸으로 넘긴다:
// 실리태번이 글 하나를 그리는 일(messageFormatting)은 동기라 그 사이에 다른 글이 끼지 않는다. 그리는 길이 비동기가 되면 글마다 따로 들고 있어야 한다
let guarding = false;

function hook(formatter) {
    if (hooked || !formatter) return;   // 그리는 길에 끼어들 자리가 없는 옛 실리태번에서는 하지 않는다
    hooked = true;
    const { stage, order } = formatter;
    formatter.addHook((text, info) => {
        guarding = text.includes('_') && (drawingOther || Boolean(inChat && isTranslation(text, info, inChat())));
        return text;
    }, { stage: stage.BEFORE_REGEX, order: order.EARLIEST });
    formatter.addHook(text => (guarding && !text.includes(STAND_IN) ? guardUnderscores(text) : text), { stage: stage.AFTER_REGEX, order: order.LATEST });
    formatter.addHook(html => (guarding ? restoreUnderscores(html) : html), { stage: stage.AFTER_MARKDOWN, order: order.EARLIEST });
}

/**
 * 시작할 때 한 번: 채팅의 번역문을 그리는 길에 잇는다.
 * @param {() => object} getContext 실리태번 getContext
 */
export function install(getContext) {
    inChat = getContext;
    hook(getContext().messageFormatter);
}

/**
 * 채팅 밖에서 번역문을 그릴 때: fn 이 도는 동안 실리태번이 그리는 글을 번역문으로 본다. fn 은 바로 끝나는 일이어야 한다.
 * @template T @param {() => T} fn  @returns {T}
 */
export function drawTranslation(fn) {
    hook(globalThis.SillyTavern?.getContext?.().messageFormatter);
    const before = drawingOther;
    drawingOther = true;
    try { return fn(); } finally { drawingOther = before; }
}

// 생성 요청 하나가 '채팅의 답 하나를 번역하라는 요청'인지 요청 본문의 짜임으로 가린다(features/translator.js 가 다른 번역 확장을 알아챌 때).
//
// 전에는 '최근 답 하나가 본문에 통째로 들어 있고, 번역 낱말이 어디든 있으면' 번역 요청으로 봤다. 그런데 보통 생성 요청도
// 채팅 내역을 실어 보내므로 최근 답이 늘 들어 있고, 프리셋에 '번역투 금지' 같은 글이 흔해 번역 낱말도 흔했다.
// 그래서 다른 확장이 생성만 시켜도(다시 생성 버튼 등) 번역으로 잘못 알렸다.
//
// 짜임으로 가르는 근거: 번역 요청은 번역할 답 하나만 싣고, 그 답 앞뒤의 채팅(다른 답, 내 메시지)은 싣지 않는다.
// 보통 생성 요청은 채팅 내역을 차례대로 실어 그 답 말고도 다른 채팅 메시지가 함께 들어간다.
// 그래서 '번역 낱말이 있고, 채팅 메시지 가운데 본문에 든 것이 답 딱 하나'일 때만 번역 요청으로 본다.
// 짧은 메시지(맞춘 글 20자 미만)는 다른 글 속에 우연히 들어 있을 수 있어 세지 않는다.
// 한계: 채팅이 긴 답 하나와 짧은 메시지뿐이면 보통 생성 요청도 답 하나만 든 것으로 보일 수 있다.

export const TRANSLATE_WORDS = /translat|번역|翻[译訳譯]|übersetz|tradu/i;
// 살펴볼 최근 채팅 메시지 수(내 메시지, 답 모두)
const RECENT = 20;
const MIN_LEN = 20;

/** 태그와 빈칸을 뺀 맞춘 글(본문과 채팅 글을 같은 형식으로 견주려고) */
export const squash = (t) => String(t || '').normalize('NFC').replace(/<[^>]*>/g, '').replace(/\s+/g, '');

/** 요청 본문(JSON 이면 그 안의 글을 모두, 아니면 그대로)을 한 글로 */
export function requestText(body) {
    try {
        const out = [];
        const walk = (v) => { if (typeof v === 'string') out.push(v); else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x); };
        walk(JSON.parse(body));
        return out.join('\n');
    } catch { return String(body ?? ''); }
}

/**
 * 본문이 채팅의 답 하나를 번역하라는 요청이면 그 답 메시지, 아니면 null.
 * chat: 지금 채팅(실리태번 chat 배열)
 */
export function translatedAnswer(body, chat) {
    const raw = requestText(body);
    if (!TRANSLATE_WORDS.test(raw)) return null;
    const all = squash(raw);
    const hits = [];
    let seen = 0;
    for (let i = (chat?.length ?? 0) - 1; i >= 0 && seen < RECENT; i--) {
        const m = chat[i];
        if (!m || m.is_system) continue;
        const t = squash(m.mes);
        if (t.length < MIN_LEN) continue;
        seen++;
        if (all.includes(t)) hits.push(m);
        if (hits.length > 1) return null;   // 채팅이 둘 넘게 실림: 채팅 내역을 보낸 보통 생성
    }
    return hits.length === 1 && !hits[0].is_user ? hits[0] : null;
}

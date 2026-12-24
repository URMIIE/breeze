// 추론도 같이 번역(고급 설정, 기본 꺼짐): 답을 번역하는 요청의 맨 뒤에 그 답의 추론 칸 글(extra.reasoning)을 문단으로 나눠 같이 싣는다. 요청은 늘지 않는다.
// 본문 뒤에 싣는 까닭: 답은 요청 차례로 오므로 본문이 먼저 번역되고, 답이 끊겨도 추론만 원문으로 남는다.
// 받은 번역은 실리태번이 추론 칸에 보여 주는 자리(extra.reasoning_display_text)에 둔다(store/message.js). 원문 추론은 바꾸지 않는다.

import { reasoningHoldRules } from '../rules/hold.js';
import { hasReasoningTranslation } from '../store/message.js';

const NOTE = (from, to) => `Passages ${from} to ${to} are the author's working notes written before the story, not story narration: translate every one plainly as notes, keep their headings and list markers, no braces.`;

/**
 * 이 번역에 같이 실을 추론. 꺼 두었거나, 추론이 없거나, 지금 추론의 번역이 이미 있으면 null.
 * @param {{ settings: object, context: object, extra: object | undefined }} o extra: 번역하는 스와이프의 extra
 * @returns {{ text: string, hold: RegExp[], got: Map<string, string>, note: Function } | null}
 *   got: 받은 문단(원문 → 번역). 글이 오다 멈춰 남은 부분만 다시 보낼 때 받은 추론을 또 보내지 않게 둔다
 */
export function reasoningFor({ settings, context, extra }) {
    const text = extra?.reasoning;
    if (!settings.translateReasoning || typeof text !== 'string' || !text.trim() || hasReasoningTranslation(extra)) return null;
    return { text, hold: reasoningHoldRules(settings, context), got: new Map(), note: NOTE };
}

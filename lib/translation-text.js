// 메시지에 붙은 번역문을 꺼낸다. 어느 번역기가 붙였든 된다(복사 버튼과 채팅 기록 관리의 번역 복사가 쓴다).
//   대부분(실리태번 기본 번역, breeze, 다른 번역 확장)은 화면에 보이는 글 extra.display_text 에 둔다.
//   원문을 보는 중에는 번역기마다 치워 두는 곳이 달라 아래에서 따로 찾는다. 채팅에 남기지 않는 번역기의 것은 찾을 수 없다.
import { translationOf } from '../translator/store/message.js';

/** 번역을 원문 지문마다 따로 적어 두는 번역기(ttk_translation)의 지문 셈. 원문이 바뀌면 지문이 달라져 옛 번역을 집지 않는다 */
function sourceHash(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return `${(h >>> 0).toString(36)}:${text.length}`;
}

// 어떤 번역기가 원문 바꾸기 버튼 자리를 알려고 번역문에 끼워 두는 빈 줄 표시: 복사한 글에는 필요 없다
const MARKS = [
    [/\n*<div class="(?:custom-)?ip-cb (?:custom-)?ip-cb-\d+"><\/div>\n\n/g, '\n'],
    [/\n\n<div class="icb_code_(?:start|end)(?: icb_code_block_\d+)?" data-icb-block="\d+"><\/div>\n\n/g, ''],
];

/** 번역문에서 복사할 글에 필요 없는 표시를 뺀다 */
export const withoutMarks = text => MARKS.reduce((left, [mark, to]) => left.replace(mark, to), text);

/** @returns {string} 번역문. 없으면 '' */
export function translationText(message) {
    const extra = message?.extra;
    if (!extra) return '';
    let text = translationOf(message);
    if (!text && extra.interpres_codeblocks_original) text = extra.interpres_codeblocks_code?.translated;
    if (!text && extra.ttk_translation) text = extra.ttk_translation[sourceHash(String(message.mes ?? ''))];
    return typeof text === 'string' ? withoutMarks(text) : '';
}

// breeze 번역이 돌면 넣어 주는 것: 번역문에 원문으로 남은 코드 블록 자료를 저장된 번역으로 채우는 함수를 준다(translator/screen/start.js)
let openFiller = null;
export const useDrawnText = opener => { openFiller = opener; };

/** 복사할 번역문을 꺼내는 함수. 코드 블록 안의 글까지 번역으로 채운다(기록을 못 읽으면 번역문 그대로) */
export async function textReader() {
    try {
        const fill = await openFiller?.();
        if (fill) return message => fill(translationText(message));
    } catch (error) { console.warn('[Breeze] 코드 블록 번역을 읽지 못해 번역문만 복사해요', error); }
    return translationText;
}

/** 그 메시지의 번역문 복사 버튼을 번역이 있을 때만 보인다(버튼이 없으면 아무 일도 안 한다) */
export function showCopyButton(mes, message) {
    const button = mes.querySelector('.btr-button-copy'), gone = !translationText(message);
    if (button && button.classList.contains('btr-gone') !== gone) button.classList.toggle('btr-gone', gone);
}

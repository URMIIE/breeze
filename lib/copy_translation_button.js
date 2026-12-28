// 메시지 ⋯ 메뉴의 '번역문 복사' 버튼: 번역이 있는 메시지에만 보이고, 누르면 번역문만 복사한다(원문을 보는 중이어도).
// 설정 목록에 없는 기본 동작: breeze 가 켜져 있으면 늘 돈다(index.js 가 start 를 부름).
// 까닭: 번역 기능 안에만 두면, 다른 번역기를 써서 breeze 의 번역이 쉬거나 꺼져 있을 때 버튼이 없었다.
// breeze 번역이 돌면 버튼은 그쪽(translator/ui/message/buttons.js)이 다른 번역 버튼과 함께 붙인다(순서와 숨기기 설정이 그쪽에 있다). 아니면 여기서 붙인다.
// 보이고 감추기와 누르기는 어느 쪽이 붙였든 여기서 한다.
// 때: 번역기는 번역을 붙이거나 뗄 때 메시지 본문을 다시 그린다 → 본문에 요소가 붙은 메시지만 다시 본다(알림을 내지 않는 번역기도 있다).
import { onChatAdded } from './chat-added.js';
import { copyText } from './copy-text.js';
import { translationText, textReader, showCopyButton } from './translation-text.js';
import { onThemeCss } from './theme-css.js';
import { translatorOn } from '../features/translator.js';
import { matchNeighbors, themeDraws } from '../translator/ui/message/look.js';

const KIND = 'mes_copy_translation', LABEL = 'breeze 번역 복사';
let ctx = null;

const messageOf = mes => ctx().chat?.[Number(mes.getAttribute('mesid'))];

function makeButton() {
    const el = document.createElement('div');
    el.className = `mes_button ${KIND} btr-button btr-button-copy fa-solid fa-copy-ko interactable btr-gone`;
    el.classList.toggle('btr-plain', !themeDraws(KIND));
    el.tabIndex = 0;
    el.title = LABEL;
    el.setAttribute('aria-label', LABEL);
    el.setAttribute('role', 'button');
    return el;
}

function refresh(mes) {
    const message = messageOf(mes);
    if (!translatorOn() && !mes.querySelector('.btr-button-copy') && translationText(message)) {
        loadStyle();
        matchNeighbors();
        mes.querySelector('.extraMesButtons')?.prepend(makeButton());
    }
    showCopyButton(mes, message);
}

/** 버튼 모양(테마의 선 그림에 맞추기, 감추기). 번역 기능이 돌면 그쪽이 이미 같은 id 로 넣어 두었다 */
function loadStyle() {
    if (document.getElementById('btr-style')) return;
    document.head.append(Object.assign(document.createElement('link'), { id: 'btr-style', rel: 'stylesheet', href: new URL('../translator/style.css', import.meta.url).href }));
}

function onAdded(records) {
    const found = new Set();
    for (const { target, addedNodes } of records) {
        const mes = target.closest?.('.mes');
        if (mes) found.add(mes);
        else for (const node of addedNodes) if (node.classList?.contains('mes')) found.add(node);
    }
    for (const mes of found) if (mes.isConnected) refresh(mes);
}

async function press(event) {
    const button = event.target.closest?.('.btr-button-copy');
    if (!button || (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    event.stopPropagation();
    const message = messageOf(button.closest('.mes')), text = (await textReader())(message);
    if (!text) toastr.info('복사할 번역이 없어요.');
    else if (await copyText(text)) toastr.success('번역문을 복사했어요.');
    else toastr.error('번역문을 복사하지 못했어요.');
}

/** 테마를 바꾸면 버튼 그림을 새 테마의 옆 버튼에 다시 맞춘다. breeze 번역이 돌면 그쪽이 한다 */
function rematch() {
    if (translatorOn()) return;
    requestAnimationFrame(() => {
        matchNeighbors({ again: true });
        for (const button of document.querySelectorAll('#chat .btr-button-copy')) button.classList.toggle('btr-plain', !themeDraws(KIND));
    });
}

export function start(o) {
    const chat = document.getElementById('chat');
    if (ctx || !chat) return;
    ctx = o.ctx;
    onChatAdded(onAdded);
    chat.addEventListener('click', press);
    chat.addEventListener('keydown', press);
    onThemeCss(rematch);
    for (const mes of chat.querySelectorAll(':scope > .mes')) refresh(mes);
}

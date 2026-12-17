// 테마가 화면에 color-scheme: dark 를 걸면, 표시가 없는 iframe 안 문서와 어긋나서 브라우저가 iframe 바탕을 불투명 흰색으로 칠한다.
// 투명 바탕으로 만든 메시지 속 카드가 흰 상자로 뜨고 옅은 글자가 안 보이므로, iframe 쪽을 안 문서와 같은 normal 로 맞춘다.
// 다른 쪽이 이미 iframe 에 dark 가 아닌 color-scheme 을 걸어 두었으면 쉰다: 우리 규칙을 잠깐 끈 채 iframe 값을 봄.
// 화면이 dark 일 때만 판단할 거리가 있고, 채팅마다 iframe 이 처음 보일 때 한 번만 본다(우리 규칙을 껐다 켜면 화면 전체를 다시 계산하므로)
import { styledBy } from '../lib/who.js';
import { overlapFor, nested } from '../lib/overlap.js';
let style = null, api = null, checkedChat = null, offs = [];
let ov = null;   // 겹침 판정(lib/overlap.js): 채팅을 열기 전에 CSS 규칙만 보고 미리
const darkPage = () => /dark/.test(getComputedStyle(document.documentElement).colorScheme + ' ' + getComputedStyle(document.body).colorScheme);
const SAME = (who) => ({ saw: '메시지 속 상태창 바탕색이 이미 바뀌어 있어요.', who, back: '{who}을 끄고 새로고침하면 다시 작동해요.' });

function check() {
    if (!style || !api) return;
    const chatId = api.ctx().getCurrentChatId?.() || '';
    if (checkedChat === chatId) return;
    const frame = document.querySelector('#chat .mes iframe');
    if (!frame) return;
    checkedChat = chatId;
    ov?.settled();
    if (!darkPage()) { style.disabled = false; api.rest(null); return; }
    style.disabled = true;
    const other = getComputedStyle(frame).colorScheme;
    if (other && !/dark/.test(other)) {
        api.rest('same', SAME(styledBy(frame, 'color-scheme', v => !!v && !/dark/.test(v))));
        return;   // 그쪽 것이 이미 같은 일을 해서 우리 규칙은 꺼 둠
    }
    style.disabled = false;
    api.rest(null);
}

export function start(a) {
    api = a;
    style = document.createElement('style');
    style.id = 'etk-iframe-dark-fix';
    style.textContent = 'html body #chat .mes iframe { color-scheme: normal !important; }';
    document.head.append(style);
    const { eventSource, eventTypes } = api.ctx();
    const later = () => setTimeout(check, 300);
    const onChat = () => { checkedChat = null; later(); };
    eventSource.on(eventTypes.CHAT_CHANGED, onChat);
    eventSource.on(eventTypes.CHARACTER_MESSAGE_RENDERED, later);
    offs = [() => eventSource.removeListener(eventTypes.CHAT_CHANGED, onChat), () => eventSource.removeListener(eventTypes.CHARACTER_MESSAGE_RENDERED, later)];
    later();
    ov = overlapFor(a);
    ov.css({ place: '#chat', make: () => nested(['mes', 'mes_block', 'mes_text'], 'iframe'), prop: 'color-scheme', test: v => !!v && !/dark/.test(v), when: () => darkPage() && !document.querySelector('#chat .mes iframe') }, SAME);
}

export function stop() {
    ov?.stop(); ov = null;
    offs.forEach(f => f()); offs = [];
    style?.remove();
    style = null; checkedChat = null;
}

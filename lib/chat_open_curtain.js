// 채팅 기록 목록에서 채팅을 누르면 뜨는 '채팅 불러오는 중' 가림막을, 메시지가 그려지는 대로 걷는다.
// 까닭: 실리태번(bookmarks.js)은 채팅이 바뀌었다는 알림을 받은 확장들이 할 일을 다 끝내야 가림막을 걷는다.
//       확장이 많으면 메시지는 2초 만에 그려지고도 20초 가까이 가려져 있었다. 최근 채팅이나 캐릭터를 눌러 여는 길에는 이 가림막이 없다.
// 가림막은 실리태번의 손잡이(loader.active)로 걷는다. 나중에 실리태번이 같은 손잡이를 다시 걷어도 아무 일이 없다.
// 설정 목록에 없는 고침: breeze 가 켜져 있으면 늘 돈다(index.js 가 start 를 부름).
import { onChatAdded } from './chat-added.js';

const SLUG = 'chat-load';   // 실리태번이 채팅을 열 때 쓰는 가림막의 이름
let chat = null;

function lift() {
    const active = SillyTavern.getContext().loader?.active?.() ?? [], ours = active.filter(handle => handle.slug === SLUG);
    if (!ours.length) return;
    // 목록 창도 실리태번이 가림막을 걷은 뒤에야 닫는다
    const list = document.getElementById('shadow_select_chat_popup');
    if (list) list.style.display = 'none';
    // 가림막 창은 닫히는 효과가 끝나야 없어지는데, 확장들이 일하는 동안은 그 효과도 몇 초 밀린다. 다른 일의 가림막이 같이 떠 있지 않으면 먼저 안 보이게
    if (!active.some(handle => handle.isBlocking && handle.slug !== SLUG)) document.getElementById('loader')?.closest('dialog')?.style.setProperty('visibility', 'hidden', 'important');
    for (const handle of ours) {
        handle.hide();
        // 실리태번은 확장들이 끝난 뒤(몇 초~20초) 이 손잡이를 다시 걷고 목록 창도 닫는다. 그사이 사용자가 다시 연 목록이면 도로 보이게
        handle.hide = async () => {
            const shown = list?.style.display;
            if (shown && shown !== 'none') setTimeout(() => { list.style.display = shown; }, 0);
        };
    }
}

export function start() {
    chat = document.getElementById('chat');
    // 메시지는 한꺼번에 붙으므로 붙는 순간 바로 걷는다: 다음 화면부터 채팅이 보인다(화면이 그려지기를 기다렸더니 3초가 더 걸렸다)
    onChatAdded(records => {
        if (records.some(r => r.target === chat && [...r.addedNodes].some(el => el.classList?.contains('mes')))) lift();
    });
}

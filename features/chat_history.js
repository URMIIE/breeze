// 채팅 기록 관리: 햄버거 메뉴의 '채팅 기록 관리' 줄을 누르면 지금 채팅의 메시지 목록 창이 뜬다.
// 골라서 숨기기, 보이기, 옮기기, 지우기(지운 직후 되돌리기)와 원하는 자리에 새 메시지 넣기. 화면에 그려지지 않은 앞쪽 메시지도 된다.
// 본체는 ../chat_history/(view 창, edit 자료 고치기).
// 겹침: 같은 일을 하는 다른 확장이 있어도 메뉴 줄과 창 id 가 달라 같이 켜져도 부딪히지 않음
// 옵션: 없음
import { appReady, shareStyle, unshareStyle } from '../lib/util.js';

const LOG = '[Breeze] 채팅 기록 관리';
const MENU_ID = 'etk-chat-history-menu';
const STYLE_ID = 'etk-ch-style';
const STYLE_URL = new URL('../chat_history/style.css', import.meta.url).href;
let view = null, wanted = false, menuTry = 0;

// 햄버거 메뉴(#options)의 '채팅 파일 관리' 묶음 끝, 다음 구분선 바로 앞. 원래 쓰던 스크립트와 같은 자리
function addMenuItem() {
    const box = document.querySelector('#options .options-content');
    if (!box) return false;
    if (document.getElementById(MENU_ID)) return true;
    const item = document.createElement('a');
    item.id = MENU_ID;
    item.className = 'interactable';
    item.tabIndex = 0;
    item.innerHTML = '<i class="fa-lg fa-solid fa-list-check"></i><span>채팅 기록 관리</span>';
    item.addEventListener('click', () => { globalThis.jQuery?.('#options').hide(); view?.open(); });
    let hr = document.getElementById('option_select_chat');
    while (hr && hr.tagName !== 'HR') hr = hr.nextElementSibling;
    if (hr?.parentElement === box) box.insertBefore(item, hr); else box.append(item);
    return true;
}
function tryMenu() { if (wanted && !addMenuItem() && menuTry++ < 40) setTimeout(tryMenu, 500); }

export async function start(api) {
    wanted = true;
    await appReady(api.ctx());
    if (!wanted) return;
    view = await import('../chat_history/view.js');
    if (!wanted) return;
    view.init(api);
    shareStyle(STYLE_ID, STYLE_URL, 'ch');
    menuTry = 0;
    tryMenu();
    console.debug(LOG, '켬');
}

export function stop() {
    wanted = false;
    view?.stop();
    document.getElementById(MENU_ID)?.remove();
    unshareStyle(STYLE_ID, 'ch');
}

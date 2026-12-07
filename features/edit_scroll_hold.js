// 휴대폰에서 고치기(연필)를 누를 때 고치던 메시지가 화면 밖으로 밀려나지 않게.
// 까닭: 실리태번은 고치는 칸을 열면서 칸에 초점을 주고 글 끝에 글쇠 자리를 둔다(messageEdit). 휴대폰 브라우저는 초점 · 글쇠 자리를 보이게 하려고
//       채팅을 굴리고, 곧이어 키보드가 올라와 보이는 높이가 줄면 한 번 더 굴린다. 메시지가 길면 글 끝이 보이도록 메시지 첫머리가 화면 위로 사라진다.
//       실리태번은 마지막 메시지일 때만 굴림 위치를 되돌린다.
// 하는 일: 폭 768 이하에서 연필을 누른 순간 그 메시지 첫머리의 화면 속 높이를 적어 두고, 잠깐 동안 채팅이 굴러가거나 보이는 높이가 바뀌면
//          첫머리를 그 높이로 되돌린다. 키보드가 그 높이를 덮으면 보이는 칸 맨 위에 둔다. 사람이 채팅을 만지면(누르기 · 굴리기) 바로 그만둔다.
// PC(폭 769 이상)는 연필 누름부터 보지 않으므로 실리태번 그대로. 굴림은 scrollTop 에 값을 넣는 것만 쓴다(부드럽게 굴리기는 안 씀).
// 겹침 감지: 붙잡는 동안(이미 지켜보는 HOLD_MS)만 채팅 칸 scrollTop 쓰기를 한 겹 거쳐 누가 썼는지 본다(lib/scroll-rival.js, 100px 안쪽 제자리 맞추기는 뺌).
//   다른 확장이 그 메시지 첫머리를 같은 높이에 두는 값을 쓰면 같은 일 → 쉼, 다른 값을 우리 되돌림과 번갈아 두 번 넘게 쓰면 → 물러남.
//   실리태번 자체, 실리태번 안 확장, breeze 가 쓴 것은 실리 기본으로 봄(브라우저가 초점 따라 굴리는 것은 스크립트가 아니라 안 잡힘)
import { watchScrollRival } from '../lib/scroll-rival.js';
import { restOnce } from '../lib/rest-once.js';
const NARROW = '(max-width: 768px)';
// 키보드가 다 올라올 때까지 붙잡아 두는 한도(안 잰 값)
const HOLD_MS = 1200;
const GESTURES = ['touchstart', 'wheel', 'pointerdown'];

let chat = null, hold = null, endTimer = 0, api = null;
const resting = restOnce(() => api);
const narrow = () => window.matchMedia(NARROW).matches;
// 메시지 위치 재기: 지우는 사이 고치기(delete_then_edit.js)도 같이 씀. 이 파일은 실리태번 파일을 import 하지 않아 그쪽이 가져가도 불러오기 실패가 옮지 않음
/** 채팅 칸 맨 위에서 그 메시지 첫머리까지의 화면 높이 */
export const offsetIn = (box, mes) => mes.getBoundingClientRect().top - box.getBoundingClientRect().top;
/** 채팅 칸 바로 아래의 그 번호 메시지 */
export const mesById = (box, id) => box.querySelector(`:scope > .mes[mesid="${id}"]`);

// 보이는 채팅 칸(키보드에 가린 아래쪽은 뺌)의 위 · 아래 화면 높이
function visibleBand() {
    const r = chat.getBoundingClientRect();
    const vv = window.visualViewport;
    const top = Math.max(r.top, vv ? vv.offsetTop : 0);
    const bottom = Math.min(r.bottom, vv ? vv.offsetTop + vv.height : window.innerHeight);
    return { top, bottom };
}

// 첫머리 아래로 두 줄은 보여야 메시지를 알아봄
function lineRoom(mes) {
    const text = mes.querySelector('.mes_text') || mes;
    const lh = parseFloat(getComputedStyle(text).lineHeight);
    return 2 * (Number.isFinite(lh) ? lh : parseFloat(getComputedStyle(text).fontSize) * 1.5);
}

// 첫머리를 둘 자리까지 옮기려면 더할 값
function deltaOf(mes) {
    const band = visibleBand();
    let want = chat.getBoundingClientRect().top + hold.offset;
    if (want < band.top || want > band.bottom - lineRoom(mes)) want = band.top;
    return mes.getBoundingClientRect().top - want;
}

function pin() {
    if (!hold) return;
    const mes = mesById(chat, hold.id);
    if (!mes) return end();
    const delta = deltaOf(mes);
    if (Math.abs(delta) > 1) chat.scrollTop += delta;
}

function watchOthers() {
    hold.writes = watchScrollRival(chat, {
        ms: HOLD_MS,
        // 지키는 자리: 그 메시지 첫머리를 둘 scrollTop. 숫자로 쓴 것만 봄
        spot: () => { const mes = !resting.on && hold && mesById(chat, hold.id); return mes ? chat.scrollTop + deltaOf(mes) : undefined; },
        aim: (value) => (typeof value === 'number' ? value : undefined),
        close: (v, spot) => Math.abs(v - spot) <= 2,
        onSame: (who) => { resting.rest('same', { saw: '휴대폰에서 고치기를 누른 뒤 다른 확장도 그 메시지 첫머리를 같은 자리에 붙잡아요', who }); end(); },
        onClash: (who) => { resting.rest('clash', { saw: '휴대폰에서 고치기를 누른 뒤 breeze가 메시지 첫머리를 붙잡는 동안 다른 확장이 채팅을 다른 자리로 거듭 옮겼어요', who }); end(); },
    });
}

function end() {
    if (!hold) return;
    hold.writes?.stop();
    hold = null;
    clearTimeout(endTimer);
    chat.removeEventListener('scroll', pin);
    window.visualViewport?.removeEventListener('resize', pin);
    window.removeEventListener('resize', pin);
    for (const g of GESTURES) chat.removeEventListener(g, end, true);
}

function onClick(e) {
    // 다른 스크립트가 연필을 대신 누르면(.click(), isTrusted false) 그 스크립트가 고칠 칸 자리를 직접 정하므로 붙잡지 않음
    if (!e.isTrusted || !narrow() || resting.on) return;
    const pencil = e.target instanceof Element ? e.target.closest('#chat .mes_edit') : null;
    const mes = pencil?.closest('.mes');
    if (!mes) return;
    end();
    hold = { id: Number(mes.getAttribute('mesid')), offset: offsetIn(chat, mes) };
    chat.addEventListener('scroll', pin, { passive: true });
    window.visualViewport?.addEventListener('resize', pin);
    window.addEventListener('resize', pin);
    // 연필을 누른 손이 떨어진 뒤의 새 손짓만 셈(이 click 은 이미 끝난 손짓)
    for (const g of GESTURES) chat.addEventListener(g, end, { capture: true, passive: true });
    endTimer = setTimeout(end, HOLD_MS);
    watchOthers();
    // 칸이 열리고 초점 · 글쇠 자리로 굴러간 첫 화면 전에 한 번
    requestAnimationFrame(pin);
}

export function start(a) {
    api = a;
    chat = document.getElementById('chat');
    if (!chat) return;
    // 실리태번의 연필 처리(문서에 단 jQuery)보다 먼저 위치를 재야 칸이 열리기 전 자리가 남음
    window.addEventListener('click', onClick, true);
}

export function stop() {
    window.removeEventListener('click', onClick, true);
    end();
    resting.reset();
}

// 겹침 감지(메시지 글을 누를 때만):
//   ① 사람이 메시지 글을 누른 직후 연필이 스크립트로 눌리면(호출 기록, lib/who.js fromScripted) 다른 확장이 누름으로 고치기를 연다 → 쉼.
//      연필 없이 고치는 칸이 생겨도(우리가 안 열었고 사람이 연필을 안 누름) 같은 일 → 쉼(누가는 모름)
//   ② 메시지 글 누름이 우리 처리기에 오기 전에 멈춤(lib/stopped.js catchStop)이 세 번 이어지면 → 물러남
//   실리태번 자체, 실리태번 안 확장, breeze 가 누른 것은 실리 기본으로 봄
// 메시지 글을 세 번 이어 누르면 그 메시지의 연필(실리태번 .mes_edit)을 누른 것과 같게 고치는 칸을 연다.
// 글쇠 자리와 화면 높이는 누른 자리에 맞춘다(lib/edit-place.js).
// breeze 번역이 켜져 있고 번역문이 보이는 메시지만 건너뛴다: 그 메시지는 문단을 누르면 번역 수정이 열려서 세 번 누름과 겹친다.
// breeze 번역이 꺼져 있으면(다른 번역 확장이 붙인 번역문) 그 누름이 없으니 연다. 원문으로 돌려 보는 중이어도 연다.
// 켜짐은 breeze 번역이 채팅 칸에 다는 btr-view 클래스로, 보이는 쪽은 메시지 자료로 본다(viewOf: extra.display_text, 원문 보기 때 치워 둔 번역문).
// 건너뛰는 곳: 버튼, 링크, 입력 칸, 펼치는 칸 제목, 상태창 틀과 iframe, 코드 블록 복사 버튼. 이미 고치는 칸이 열려 있으면 안 연다.
import { useEditPlace, openAt } from '../lib/edit-place.js';
import { viewOf } from '../translator/store/message.js';
import { catchStop } from '../lib/stopped.js';
import { fromScripted, fromStack, isOther } from '../lib/who.js';
import { restOnce } from '../lib/rest-once.js';

// 앞 누름과 이 누름 사이 한도(안 잰 값). 브라우저의 세 번 누름(문단 고르기)과 비슷한 빠르기
const GAP_MS = 500;
// 앞 누름과 이 누름이 이만큼 넘게 떨어지면 새로 센다(px, 안 잰 값)
const MOVE_PX = 24;
const NOT_HERE = 'a, button, input, textarea, select, label, summary, iframe, [role="button"], [contenteditable=""], [contenteditable="true"], .code-copy, .TH-render';

let api = null, chat = null, release = null, last = null;
let tap = null, opening = false, stops = 0;
const resting = restOnce(() => api);
const restSame = (saw, who) => resting.rest('same', { saw, who: who || { kind: 'unknown', name: '' } });
// 메시지 글 누름을 맨 앞(창 capture)에서 받아: 멈춤 기록을 걸고, 누른 직후 다른 쪽이 고치는 칸을 열었는지 봄
function onEarly(e) {
    if (resting.on) return;
    const target = e.target instanceof Element ? e.target : null;
    const body = target?.closest('#chat .mes_text');
    if (!body || target.closest(NOT_HERE) || chat.querySelector('#curEditTextarea')) return;
    const mes = body.closest('.mes');
    const seen = catchStop(e), me = { mes, at: Date.now(), reached: false };
    tap = me;
    setTimeout(() => {
        if (resting.on) return;
        if (!opening && mes.querySelector('#curEditTextarea') && !me.pencil) restSame('메시지 글을 누르자 연필을 안 거치고 다른 쪽이 고치는 칸을 열었어요');
        if (me.reached || !seen.stack) { stops = 0; return; }
        fromStack(seen.stack).then(who => {
            if (!isOther(who) || resting.on || ++stops < 3) return;
            resting.rest('clash', { saw: '메시지 글을 누르는 것을 다른 확장이 breeze보다 먼저 가로채서 세 번 눌렀는지 셀 수 없어요', who });
        });
    }, 0);
}
// 연필이 눌릴 때: 사람이 누름이면 적어 두고, 메시지 글을 누른 직후 스크립트가 누름이면 누가
function onPencil(e) {
    const target = e.target instanceof Element ? e.target : null;
    const mes = target?.closest('#chat .mes_edit')?.closest('.mes');
    if (!mes || resting.on || !tap || tap.mes !== mes || Date.now() - tap.at > GAP_MS * 2) return;
    tap.pencil = true;
    if (e.isTrusted || opening) return;
    fromScripted(e).then(who => { if (isOther(who)) restSame('메시지 글을 누르자 다른 확장이 연필을 대신 눌러 고치는 칸을 열었어요', who); }).catch(() => {});
}

// 메시지 글이 정규식이나 카드가 그린 틀(실리태번이 custom- 를 붙인 클래스) 안이면 상태창으로 본다.
// 본문 전체를 감싼 틀(바로 아래 클래스 없는 문단이 둘 이상)은 이야기 본문이라 건너뛰지 않는다
function inDrawnFrame(target, body) {
    for (let node = target; node && node !== body; node = node.parentElement) {
        const drawn = [...node.classList].some(name => name.startsWith('custom-'));
        if (drawn && node.querySelectorAll(':scope > p:not([class])').length < 2) return true;
    }
    return false;
}

function translationEditable(mes) {
    const message = api.ctx().chat?.[Number(mes.getAttribute('mesid'))];
    return !message || (chat.classList.contains('btr-view') && viewOf(message) === 'shown');
}

function onClick(e) {
    if (tap) tap.reached = true;
    if (resting.on) return;
    const target = e.target instanceof Element ? e.target : null;
    const body = target?.closest('#chat .mes_text');
    if (!body || target.closest(NOT_HERE) || inDrawnFrame(target, body) || chat.querySelector('#curEditTextarea')) {
        last = null;
        return;
    }
    const mes = body.closest('.mes'), now = e.timeStamp;
    const near = last && last.mes === mes && now - last.at < GAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < MOVE_PX;
    last = { mes, at: now, x: e.clientX, y: e.clientY, count: near ? last.count + 1 : 1 };
    if (last.count < 3) return;
    last = null;
    if (translationEditable(mes)) return;
    // 세 번 누르면 브라우저가 문단을 골라 두므로 풀고 연다
    window.getSelection()?.removeAllRanges();
    opening = true;
    try { openAt(mes, e.clientX, e.clientY); } finally { opening = false; }
}

export function start(a) {
    api = a;
    chat = document.getElementById('chat');
    if (!chat) return;
    release = useEditPlace(a);
    chat.addEventListener('click', onClick);
    chat.addEventListener('click', onPencil, true);
    window.addEventListener('click', onEarly, true);
}

export function stop() {
    chat?.removeEventListener('click', onClick);
    chat?.removeEventListener('click', onPencil, true);
    window.removeEventListener('click', onEarly, true);
    resting.reset(); tap = null; stops = 0;
    release?.();
    release = null;
    last = null;
}

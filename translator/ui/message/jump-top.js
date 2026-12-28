// 번역이 끝나면 그 답의 첫머리를 화면 맨 위로(번역 설정 > 고급 > '번역 끝나면 첫 줄로', 기본 켜짐).
// 까닭: 번역이 다 되면 맨 위로 올라와 고정.
//   답 받기 끝의 첫 줄로(features/reply_jump_start.js)와 같은 일을 번역 끝에 한다. 번역문은 원문과 길이가 달라 첫머리가 화면 밖으로 밀린다.
// 하는 일: 번역 끝 이벤트(api.js DONE)를 받으면 상태창 번역까지 기다린 뒤, 그 답이 통째로 보이지 않고 첫머리가 화면 위에 붙어 있지 않으면 옮긴다.
//   옮긴 뒤 잠깐(HOLD_MS) 동안 칸이 다시 그려지거나 자라 어긋나면 다시 맞춘다. 사람이 채팅을 만지면 그만둔다.
// 안 하는 때: 멈춘 번역, 재번역(읽던 자리를 job/redo-link.js 가 지킨다: 여기서 첫 줄로 옮기면 서로 부딪혔다), 채팅 전부 번역(답마다 화면이 튐), 다른 채팅, 수정 칸이 열림, 번역이 끝난 뒤 상태창 번역을 기다리는 동안 사람이 채팅을 만짐,
//   그 답이 화면에 조금도 보이지 않음(멀리 올려 다른 곳을 읽는 중).
import { readSettings } from '../../store/settings.js';
import { watchPerson, watchSizes } from '../../../lib/hold-reply.js';

const DONE = 'EXTENSION_LLM_TRANSLATE_DONE';
const NEAR = 5;            // 첫머리가 맨 위에서 이만큼 안쪽이면 이미 위로 봄(reply_jump_start 와 같은 값)
const HOLD_MS = 3000;
const GESTURES = ['wheel', 'touchmove', 'pointerdown'];

let context = null, wait = null, chat = null;
let touchedAt = 0, hold = null;

const topOf = mes => mes.getBoundingClientRect().top - chat.getBoundingClientRect().top;
const mesOf = id => chat.querySelector(`:scope > .mes[mesid="${id}"]`);
/** 통째로 보이면 아니고, 화면보다 긴데 첫머리가 맨 위에 붙어 있지 않으면 어긋남 */
function off(mes) {
    const top = topOf(mes), view = chat.clientHeight;
    if (top >= 0 && top + mes.offsetHeight <= view) return false;
    return Math.abs(top) >= NEAR;
}
const seen = mes => { const top = topOf(mes); return top < chat.clientHeight && top + mes.offsetHeight > 0; };
const log = why => console.debug(`[번역] 첫 줄로: ${why}`);

function endHold() {
    if (!hold) return;
    clearTimeout(hold.timer);
    hold.size.stop();
    hold.person.stop();
    chat.removeEventListener('scroll', hold.onScroll);
    hold.grow.disconnect();
    hold = null;
}

function jump(message) {
    const id = context().chat.indexOf(message);
    const mes = id < 0 ? null : mesOf(id);
    if (mes && off(mes)) chat.scrollTop += topOf(mes);
}

function jumpAndHold(message) {
    endHold();
    jump(message);
    const el = () => { const id = context().chat.indexOf(message); return id < 0 ? null : mesOf(id); };
    const person = watchPerson(chat, el);
    const onScroll = () => { if (person.check()) onGesture(); };
    const again = () => requestAnimationFrame(() => {
        if (!hold) return;
        hold.size.follow(el());
        jump(message);
        person.settle();
    });
    hold = { timer: setTimeout(endHold, HOLD_MS), size: watchSizes(again), grow: new MutationObserver(again), person, onScroll };
    hold.size.follow(el());
    hold.grow.observe(chat, { childList: true });
    chat.addEventListener('scroll', onScroll, { passive: true });
}

async function onDone(detail) {
    if (!detail || detail.stopped || detail.batch || detail.type === 'retranslation') return;
    const c = context();
    if (!readSettings(c.extensionSettings).topWhenDone) return;
    const message = c.chat?.[detail.messageId];
    if (!message || detail.chatId !== (c.getCurrentChatId?.() ?? '')) return;
    const since = Date.now();
    try { await wait?.(detail.messageId); } catch { /* 상태창 번역이 실패해도 본문 번역은 붙었음 */ }
    // 두 화면 뒤: 번역문을 붙인 뒤 실리태번이나 다른 코드가 칸을 다시 그리는 것보다 나중에
    requestAnimationFrame(() => requestAnimationFrame(() => {
        if (touchedAt > since - 1) return log('안 옮김(상태창 번역을 기다리는 동안 채팅을 만짐)');
        if (chat.querySelector('#curEditTextarea')) return log('안 옮김(수정 칸 열림)');
        const id = context().chat.indexOf(message), mes = id < 0 ? null : mesOf(id);
        if (!mes) return log('안 옮김(답 칸을 못 찾음)');
        if (!seen(mes)) return log('안 옮김(답이 화면에 안 보임)');
        jumpAndHold(message);
        log(`옮김(${id}번 답)`);
    }));
}

/** 만진 때를 적어 둠(onDone 이 since 와 견줌). 지키는 중이면 그만둠 */
function onGesture() { touchedAt = Date.now(); endHold(); }

/**
 * @param {{ context: () => object, wait?: (id: number) => Promise<void> }} o wait: 상태창 번역까지 끝나기를 기다림(api.js)
 * @returns {() => void} 끄는 함수
 */
export function startJumpTop(o) {
    context = o.context; wait = o.wait ?? null;
    chat = document.getElementById('chat');
    if (!chat) return () => {};
    const es = context().eventSource;
    const handler = detail => { onDone(detail).catch(e => console.warn('[번역] 첫 줄로 옮기지 못했어요', e)); };
    es.on(DONE, handler);
    for (const g of GESTURES) chat.addEventListener(g, onGesture, { capture: true, passive: true });
    return () => {
        es.removeListener?.(DONE, handler);
        for (const g of GESTURES) chat.removeEventListener(g, onGesture, true);
        endHold();
    };
}

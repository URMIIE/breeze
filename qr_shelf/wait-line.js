// QR 을 보낸 뒤 답 칸이 생기기 전까지 입력창 바로 위에 '보냈어요, 답 기다리는 중 (3초)' 한 줄.
// 까닭: QR 이 보내는 지시문 메시지는 숨겨서(qrs-sent-hide), 답 칸이 생길 때까지 화면에 아무 변화가 없어 보내졌는지 알 수 없었음(자동사냥).
// 언제: 그 QR 실행 중 실리태번이 답 받기를 시작하면(/input 창에 답을 치는 동안은 안 보임).
// 걷기: 채팅에 보이는 새 칸이 붙거나 AI 메시지 칸의 글이 바뀌면(답 칸, 다른 확장의 실시간 칸), 받는 글이 흐르기 시작하면, 답 받기가 끝나거나 멈추면, 실행이 끝나면.
// 채팅 칸 안에 넣지 않음: 채팅 칸의 변화를 보는 기능(빈칸 지키기, 답 끝나면 첫 줄로)이 새 칸으로 세지 않게 입력창 위에 띄움.
import { eventGroup } from '../lib/events.js';
import { ctx } from './state.js';

let line = null, tick = 0, since = 0, events = null, watch = null, label = '';

function place() {
    if (!line) return;
    const form = document.getElementById('form_sheld'), sheld = document.getElementById('sheld');
    const f = form?.getBoundingClientRect(), s = (sheld ?? form)?.getBoundingClientRect();
    if (!f || !s) return;
    // 입력창 칸 윗선에서 12px 위(2026-12-09 사용자: 2px 걸침, 6px, 3px, 1px 을 거쳐 '6이 아니라 더 늘려줘'. 1~6px 차이는 줄 그림자에 묻혀 안 보였음)
    line.style.bottom = `${Math.round(window.innerHeight - f.top + 12)}px`;
    line.style.left = `${Math.round(s.left + s.width / 2)}px`;
    line.style.maxWidth = `${Math.round(s.width - 24)}px`;
}
function paint() {
    if (!line) return;
    line.querySelector('.qrs-wait-text').textContent = `보냈어요, 답 기다리는 중 (${Math.floor((Date.now() - since) / 1000)}초)`;
    place();
}
function hide() {
    clearInterval(tick); tick = 0;
    watch?.disconnect(); watch = null;
    line?.remove(); line = null;
    window.removeEventListener('resize', place);
}
function show() {
    if (line) return;
    since = Date.now();
    line = document.createElement('div');
    line.className = 'qrs-wait';
    line.setAttribute('role', 'status');
    // QR 이름은 옅은 칸에(2026-12-09 사용자 'qr이름이라는 표시가 있고 그 뒤부터 평서문'), 뒤 문장은 보통 글씨
    line.innerHTML = '<i class="fa-solid fa-paper-plane"></i><span class="qrs-wait-name"></span><span class="qrs-wait-text"></span>';
    line.querySelector('.qrs-wait-name').textContent = label;
    document.body.append(line);
    paint();
    tick = setInterval(paint, 1000);
    window.addEventListener('resize', place);
    const chat = document.getElementById('chat');
    if (!chat) return;
    // 보이는 새 칸이 붙거나, 보이는 AI 메시지 칸 안의 글이 바뀌면 답이 오기 시작한 것(숨긴 보낸 말과 빈칸 지키기의 빈칸은 뺌)
    // 안쪽 글도 봄: 답 칸이 숨긴 채 붙었다가 나중에 보이면 붙는 순간만 봐서는 못 잡아, 답 글이 흐르는데도 줄이 남았음(8000, 134초)
    const shown = (n) => n?.nodeType === 1 && !n.classList.contains('qrs-gap') && !n.classList.contains('qrs-sent-hide') && n.getClientRects().length > 0;
    // 안쪽 글은 이번에 생긴 메시지 칸만(앞 답 칸을 다른 확장이 고쳐 그리는 것은 안 셈)
    const from = ctx().chat.length;
    const newMes = (node) => {
        const el = node?.nodeType === 1 ? node : node?.parentElement;
        const mes = el?.closest?.('#chat > .mes:not([is_user="true"])');
        return mes && Number(mes.getAttribute('mesid')) >= from ? mes : null;
    };
    watch = new MutationObserver((records) => {
        for (const r of records) {
            if (r.target === chat ? [...r.addedNodes].some(shown) : shown(newMes(r.target))) return hide();
        }
    });
    watch.observe(chat, { childList: true, subtree: true, characterData: true });
}

/** QR 실행 직전에. name = 줄에 적을 QR 이름. 돌려주는 함수를 실행이 끝날 때 부름 */
export function waitLine(name) {
    stop();
    label = String(name || 'QR').trim() || 'QR';
    events = eventGroup(ctx());
    events.on('GENERATION_STARTED', (_type, _opts, dryRun) => { if (!dryRun) show(); });
    events.on('GENERATION_ENDED', hide);
    events.on('STREAM_TOKEN_RECEIVED', hide);   // 받는 글(생각 글 포함)이 흐르기 시작함
    events.on('MESSAGE_RECEIVED', hide);
    events.on('GENERATION_STOPPED', hide);
    events.on('CHAT_CHANGED', hide);
    return stop;
}
function stop() {
    events?.off(); events = null;
    hide();
}

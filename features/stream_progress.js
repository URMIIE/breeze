// 겹침: 없음(다른 쪽도 받은 글자 수를 보여 주는 것은 부딪치지 않고 사용자가 할 일도 없어 쉬지도 알리지도 않음)
// 답 받는 중 표시: 답이 써지는 동안 그 메시지 아래에 ‘받는 중 · 1,234자’를 보여 줌. 추론 글이 있으면 ‘추론 N자’도(추론만 오는 동안은 ‘받는 중: 추론 N자’).
// 까닭: 답에 상태창 코드(<style> · HTML)가 들어 있으면, 다 올 때까지 화면에는 반쯤 온 코드가 안 그려지거나 실리태번이 ‘CSS ERROR: …’ 한 줄만 보여 줘서
//       답이 멈춘 것처럼 보였다(실제로는 안 보이는 코드를 받는 중).
// 하는 일: 생성이 시작되면 0.4초마다 지금 받는 메시지의 글자 수만 읽어 메시지 글 끝(글 칸의 ::after)에 적고,
//          새 글이 5초 넘게 없으면 그 시간도 같이 적음. 받는 동안 글 칸에 뜬 ‘CSS ERROR: …’ 줄은 ‘상태창 꾸밈을 받는 중이에요’로 바꿔 보여 줌(화면만).
//          생성이 끝나거나 멈추면 지움. 생성 중이 아닐 때는 아무것도 돌지 않음.
import { eventGroup } from '../lib/events.js';

let api = null, timer = 0, shownOn = null, line = null, lastLen = -1, lastAt = 0, events = null;
const ctx = () => api.ctx();

const ATTR = 'data-etk-stream-progress';
const hide = () => { shownOn?.removeAttribute(ATTR); shownOn = null; line?.remove(); line = null; };
// 글 칸의 ::after 를 없애는 꾸밈이면 속성만으로는 안 보인다: 그때만 글 칸 바로 뒤에 줄을 하나 둔다
function spareLine(text) {
    if (getComputedStyle(text, '::after').content !== 'none') return;
    line = document.createElement('div');
    line.className = 'etk-stream-line';
    line.style.setProperty('display', 'block', 'important');
    text.after(line);
}
function clear() {
    clearInterval(timer); timer = 0;
    hide();
    lastLen = -1;
}
function tick() {
    const c = ctx(), p = c.streamingProcessor;
    // 생성이 시작된 직후엔 아직 받는 줄이 없다(첫 글자 전) → 기다림. 끝은 생성 끝 · 멈춤 이벤트로만
    if (!p || p.isFinished || p.isStopped) { hide(); return; }
    const id = Number(p.messageId), mes = document.querySelector(`#chat .mes[mesid="${id}"]`), text = mes?.querySelector('.mes_text');
    // 첫 글자가 오기 전 실리태번이 받는 칸에 넣어 두는 '...'(script.js StreamingProcessor firstMessageText)은 받은 글이 아님:
    // 0자로 세되 줄은 보여서, 첫 글자가 늦게 오는 동안에도 'N초째 새 글 없음'이 뜨게
    const got = String(c.chat?.[id]?.mes || '');
    const waiting = got === '...';
    const len = waiting ? 0 : got.length;
    // 추론 글: 실리태번이 받는 조각마다 extra.reasoning 에 저장함(reasoning.js process → updateReasoning persist). 추론을 받는 동안 본문은 '...' 이라 따로 셈
    const rlen = String(c.chat?.[id]?.extra?.reasoning || '').length;
    if (!text || (!len && !waiting && !rlen)) { hide(); return; }
    // 새 글 없음 시간은 본문과 추론 어느 쪽이든 늘면 다시 셈
    if (len + rlen !== lastLen) { lastLen = len + rlen; lastAt = Date.now(); }
    const quiet = Math.floor((Date.now() - lastAt) / 1000);
    const num = x => x.toLocaleString('ko-KR');
    const body = !len && rlen ? `추론 ${num(rlen)}자` : `${num(len)}자${rlen ? ` (추론 ${num(rlen)}자)` : ''}`;
    const label = `받는 중: ${body}${quiet >= 5 ? `, ${quiet}초째 새 글 없음` : ''}`;
    // 글 칸 끝에 글 칸 자신의 꾸밈(::after)으로 적음: 메시지 안에 줄을 따로 끼우면 테마가 메시지 안을 격자 · 순서로 다시 짜 놓은 곳에서 자리가 제각각이었음.
    // 실리태번이 글 칸 안을 글자마다 다시 그려도 글 칸에 붙인 속성은 남음
    if (shownOn !== text) { hide(); shownOn = text; }
    const first = !text.hasAttribute(ATTR);
    if (text.getAttribute(ATTR) !== label) text.setAttribute(ATTR, label);
    if (first) spareLine(text);
    if (line) line.textContent = label;
    // 반쯤 온 <style> 을 실리태번이 오류 글로 바꿔 보여 준 줄. 0.4초마다 글 조각을 하나씩 다 훑지 않게, 글 칸 전체에 그 글이 있을 때만 찾아 바꿈
    if (!text.textContent.includes('CSS ERROR: ')) return;
    const w = document.createTreeWalker(text, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) if (n.nodeValue.includes('CSS ERROR: ')) n.nodeValue = n.nodeValue.replace(/CSS ERROR: [^\n]*/g, '상태창 꾸밈을 받는 중이에요');
}

// 메시지를 만들지 않는 생성(/gen)은 streamingProcessor 도 채팅 메시지도 없어 위의 방식으로는 셀 글이 없음.
// 받는 글이 채팅 맨 아래의 '생성 중' 칸(#chat 바로 아래, 메시지가 아니고 data-job 이 붙은 칸)에 그려지면 그 칸에 글자 수를 적음.
// 칸은 글만 다시 그려서 글 칸의 속성은 남고, 칸이 사라지면 속성도 같이 사라짐. 속성만 바꾸므로 아래 감시(#chat 바로 아래의 칸 추가만)를 다시 부르지 않음
const JOB_CARD = '#chat > [data-job]:not(.mes)';
let cardTimer = 0, cardWatch = null;
const cardSeen = new WeakMap();   // 줄 → { len: 마지막으로 본 글자 수, at: 그 수가 된 시각 }
// 칸 = [프로필 그림, [이름 줄, 글 칸]]
const cardText = card => card.lastElementChild?.children[1] ?? null;
function labelCard(card) {
    const text = cardText(card);
    if (!text) return;
    // 아직 글이 없으면 꾸밈 요소 없이 안내 글만 들어 있음
    const len = text.firstElementChild ? text.textContent.trim().length : 0;
    // 글자 수가 5초 넘게 그대로면 그 시간도 같이 적음(메시지에 바로 받는 답과 같은 규칙)
    const seen = cardSeen.get(card);
    if (!seen || seen.len !== len) cardSeen.set(card, { len, at: Date.now() });
    const quiet = Math.floor((Date.now() - cardSeen.get(card).at) / 1000);
    const label = len ? `받는 중: ${len.toLocaleString('ko-KR')}자${quiet >= 5 ? `, ${quiet}초째 새 글 없음` : ''}` : '';
    if (!label) text.removeAttribute(ATTR);
    else if (text.getAttribute(ATTR) !== label) text.setAttribute(ATTR, label);
}
function stopCards() {
    clearInterval(cardTimer); cardTimer = 0;
}
function tickCards() {
    const cards = document.querySelectorAll(JOB_CARD);
    if (!cards.length) { stopCards(); return; }
    cards.forEach(labelCard);
}
function beginCards() {
    if (!cardTimer) cardTimer = setInterval(tickCards, 400);
}
function watchCards() {
    const chat = document.getElementById('chat');
    if (!chat) return;
    cardWatch = new MutationObserver(records => {
        if (records.some(r => [...r.addedNodes].some(n => n.nodeType === 1 && n.matches(JOB_CARD)))) beginCards();
    });
    cardWatch.observe(chat, { childList: true });
    if (document.querySelector(JOB_CARD)) beginCards();
}
function unwatchCards() {
    cardWatch?.disconnect(); cardWatch = null;
    stopCards();
    document.querySelectorAll(JOB_CARD).forEach(card => cardText(card)?.removeAttribute(ATTR));
}

const begin = () => { if (!timer) { lastLen = -1; lastAt = Date.now(); timer = setInterval(tick, 400); } };

export function start(a) {
    api = a;
    const ev = events = eventGroup(ctx());
    ev.on('GENERATION_STARTED', (_type, _options, dryRun) => { if (!dryRun) begin(); });
    ev.on('GENERATION_ENDED', clear);
    ev.on('GENERATION_STOPPED', clear);
    ev.on('CHAT_CHANGED', clear);
    if (ctx().streamingProcessor && !ctx().streamingProcessor.isFinished) begin();
    watchCards();
}
export function stop() {
    events?.off(); events = null;
    clear();
    unwatchCards();
}

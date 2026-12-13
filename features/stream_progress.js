// 답 받는 중 표시: 답이 써지는 동안 그 메시지 아래에 ‘받는 중 · 1,234자’를 보여 줌. 추론 글이 있으면 ‘추론 N자’도(추론만 오는 동안은 ‘받는 중: 추론 N자’).
// 까닭: 답에 상태창 코드(<style> · HTML)가 들어 있으면, 다 올 때까지 화면에는 반쯤 온 코드가 안 그려지거나 실리태번이 ‘CSS ERROR: …’ 한 줄만 보여 줘서
//       답이 멈춘 것처럼 보였다(실제로는 안 보이는 코드를 받는 중).
// 하는 일: 생성이 시작되면 0.4초마다 지금 받는 메시지의 글자 수만 읽어 메시지 글 끝(글 칸의 ::after)에 적고,
//          새 글이 5초 넘게 없으면 그 시간도 같이 적음. 받는 동안 글 칸에 뜬 ‘CSS ERROR: …’ 줄은 ‘상태창 꾸밈을 받는 중이에요’로 바꿔 보여 줌(화면만).
//          생성이 끝나거나 멈추면 지움. 생성 중이 아닐 때는 아무것도 돌지 않음.
import { eventGroup } from '../lib/events.js';
import { fromClasses, isCoreOrBuiltIn } from '../lib/who.js';

let api = null, timer = 0, shownOn = null, line = null, lastLen = -1, lastAt = 0, events = null, reported = false;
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
// 다른 쪽 진행 표시 알아채기(알리기만, breeze 는 계속 함): 받는 동안 메시지 안(글 칸 밖)에 실리태번 메시지 틀에도 우리 것도 아닌 요소가 있고
// 그 글의 숫자가 0.4초 사이에 바뀌면 다른 쪽도 같은 일(받는 중 글자 수)을 보여 주는 것. 생성 중에만, tick 마다 글 칸 밖 요소 몇십 개를 봄
let stock = null, shown = new WeakMap();   // 메시지 틀에 있는 클래스와 요소 글 기억
const stockClasses = () => {
    if (stock) return stock;
    const t = document.querySelector('#message_template');
    if (!t) return null;
    stock = new Set([...t.querySelectorAll('*')].flatMap(x => [...x.classList]));
    return stock;
};
function* outsideText(node) { for (const c of node.children) { if (c.classList.contains('mes_text')) continue; yield c; yield* outsideText(c); } }
function watchOther(mes) {
    const known = stockClasses();
    if (reported || !known) return;
    for (const el of outsideText(mes)) {
        if (!el.classList.length || [...el.classList].every(c => known.has(c) || c.startsWith('etk-'))) continue;
        const now = el.textContent;
        if (!/\d/.test(now)) continue;
        const before = shown.get(el);
        shown.set(el, now);
        if (before === undefined || before === now) continue;
        reported = true;
        // 실리태번 내장 확장(폴더 없음)이 붙인 것은 실리태번 기본 동작이라 알리지 않음
        fromClasses(el).then(who => {
            if (isCoreOrBuiltIn(who)) return;
            api?.rest('notice', { saw: `받는 동안 메시지 안에 그쪽이 숫자가 바뀌는 표시(${now.trim().slice(0, 30)})를 그리고 있어요`, who });
        }).catch(() => { reported = false; });
        return;
    }
}
function tick() {
    const c = ctx(), p = c.streamingProcessor;
    // 생성이 시작된 직후엔 아직 받는 줄이 없다(첫 글자 전) → 기다림. 끝은 생성 끝 · 멈춤 신호로만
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
    // 글 칸 끝에 글 칸 자신의 꾸밈(::after)으로 적음 — 메시지 안에 줄을 따로 끼우면 테마가 메시지 안을 격자 · 순서로 다시 짜 놓은 곳에서 자리가 제각각이었음.
    // 실리태번이 글 칸 안을 글자마다 다시 그려도 글 칸에 붙인 속성은 남음
    if (shownOn !== text) { hide(); shownOn = text; }
    const first = !text.hasAttribute(ATTR);
    if (text.getAttribute(ATTR) !== label) text.setAttribute(ATTR, label);
    if (first) spareLine(text);
    if (line) line.textContent = label;
    watchOther(mes);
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
// 칸 = [프로필 그림, [이름 줄, 글 칸]]
const cardText = card => card.lastElementChild?.children[1] ?? null;
function labelCard(card) {
    const text = cardText(card);
    if (!text) return;
    // 아직 글이 없으면 꾸밈 요소 없이 안내 글만 들어 있음
    const len = text.firstElementChild ? text.textContent.trim().length : 0;
    const label = len ? `받는 중: ${len.toLocaleString('ko-KR')}자` : '';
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
    reported = false; shown = new WeakMap();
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

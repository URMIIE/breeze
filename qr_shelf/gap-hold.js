// QR 을 돌리는 동안 채팅이 위로 튀었다 내려오는 것 막기.
// 답을 받는 동안 다른 확장(백그라운드 답장 등)이 채팅 맨 아래에 실시간 카드를 그리다가, 받기가 끝나면 카드를 지우고
// 조금 뒤(/sendas 등) 진짜 메시지가 붙음. 그 사이 채팅이 카드 높이만큼 짧아져 화면이 앞 메시지까지 올라갔다가,
// 메시지가 붙으면 실리태번이 맨 아래로 내렸음(8001 에서 잼: 카드 지움 → 0.9초 뒤 새 메시지).
// 맨 아래를 보던 중에 채팅 안 무엇이 지워져 크게 짧아지면, 그 높이만큼 빈칸을 맨 끝에 잠깐 두고 자리를 그대로 둠.
// 새 메시지가 붙으면(같은 화면 그리기 전에) 빈칸을 걷고, 안 붙으면 GAP_MS 뒤 걷음. 누가 지웠는지는 안 봄(동작만)
const AT_BOTTOM = 40;      // 맨 아래로 볼 거리(px)
const MIN_DROP = 300;      // 이보다 작게 줄어든 것은 안 막음(받는 동안 카드가 잠깐 줄어드는 것 182px 을 봄, 카드를 치울 땐 1500~3600px)
const GAP_MS = 4000;
// 부를 때 읽음(모듈 맨 위에서 Element 를 읽으면 노드 시험에서 이 파일을 부르는 run.js 까지 못 열렸음)
const protoTop = { get: { call: (el) => el.scrollTop }, set: { call: (el, v) => { Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop').set.call(el, v); } } };

let chat = null, observer = null, gap = null, gapTimer = 0, holds = 0;   // holds: 지금 지키는 QR 실행 수(늦은 답을 기다리는 사이 다른 QR 을 돌려도 앞 것이 끝날 때 끄지 않게)
let answers = 0;   // 지키는 실행 가운데 답 메시지가 붙은 수: 다 붙었으면 빈칸을 더 안 둠(그 뒤 정리로 지워지는 것까지 막으면 안 됨)
let lastTop = 0, lastHeight = 0;
let keepTop = 0, keepHeight = 0;   // 빈칸을 둔 뒤 지킬 자리와 높이(카드가 여러 번에 나뉘어 지워져도 그만큼 빈칸을 늘림)

function note() { lastTop = protoTop.get.call(chat); lastHeight = chat.scrollHeight; }
function dropGap() {
    clearTimeout(gapTimer);
    gap?.remove();
    gap = null;
    if (!holds) stop();
}
function stop() {
    observer?.disconnect();
    observer = null;
    chat?.removeEventListener('scroll', note);
    chat = null;
}

function onChange(records) {
    // 빈칸 자신을 붙이고 걷는 것은 안 셈: 걷을 때 채팅이 그만큼 짧아져 '지워짐'으로 보고 빈칸을 또 둬서, 4초마다 다시 생기며 빈 화면이 오래 갔음
    const isGap = (n) => n.nodeType === 1 && n.classList.contains('qrs-gap');
    records = records.filter(r => ![...r.removedNodes, ...r.addedNodes].some(isGap));
    if (!records.length) { if (chat) note(); return; }
    const addedMes = records.flatMap(r => [...r.addedNodes]).filter(n => n.nodeType === 1 && n.classList.contains('mes') && n.parentElement === chat);
    const added = addedMes.length;
    if (added) {
        // 답으로 세는 것은 한두 개 붙을 때만(채팅을 통째로 다시 그리면 여럿이 붙음)
        if (added <= 2 && answers < holds && addedMes.some(n => n.getAttribute('is_user') !== 'true')) answers++;
        // 카드 지움과 새 메시지가 한 번에 오면 빈칸 틈이 없음: 그새 앞 메시지로 당겨졌으면 맨 아래 보던 자리로 돌림.
        // 메시지가 여럿 붙은 것(채팅을 통째로 다시 그림)은 다른 화면이라 안 돌림
        const el = chat, top = gap ? keepTop : lastTop, wasBottom = !!gap || lastHeight - lastTop - el.clientHeight < AT_BOTTOM;
        if (gap) dropGap();   // 지키는 QR 이 없으면 여기서 감시도 멈춤(chat 이 비워짐)
        if (added <= 2 && wasBottom && protoTop.get.call(el) < top - AT_BOTTOM) protoTop.set.call(el, top);
        if (chat) note();
        return;
    }
    if (gap) {
        const more = keepHeight - chat.scrollHeight;
        if (more > 0) { gap.style.height = `${gap.offsetHeight + more}px`; protoTop.set.call(chat, keepTop); }
        return;
    }
    if (answers >= holds) return;
    // 지우기만 한 것(받기가 끝나 카드를 치움)만 봄: 받는 동안 카드를 바꿔 그리는 것은 요소를 지우고 붙이기를 같이 함.
    // 글자 칸만 붙은 것은 셈(다른 확장이 같은 순간 채팅 안 개수 글자를 바꿈, ST-QuickActions 에서 봄)
    // 그리고 맨 아래에서 지운 것만: 새 메시지를 붙일 때 실리태번이 맨 위 옛 메시지를 걷는 것(보이는 메시지 수 상한)도 '지우기만'이라
    // 빈칸을 둬서 화면이 빈칸으로 넘어갔음(자동사냥에서 봄). 지운 자리 뒤에 메시지가 남아 있으면 위에서 지운 것
    // 안쪽 요소에서 지운 것은 그것을 품은 채팅 칸 바로 밑 요소의 자리로 봄
    const mesAfter = (r) => {
        let from = r.nextSibling;
        if (r.target !== chat) { let up = r.target; while (up && up.parentElement !== chat) up = up.parentElement; from = up ? up.nextSibling : null; }
        for (let n = from; n; n = n.nextSibling) if (n.nodeType === 1 && n.classList.contains('mes')) return true;
        return false;
    };
    // 같은 때 위에서 메시지를 걷었으면(그 안쪽 변화가 같이 와도) 빈칸을 두지 않음
    if (records.some(r => r.target === chat && [...r.removedNodes].some(n => n.nodeType === 1) && mesAfter(r))) return note();
    const pureRemove = records.some(r => r.removedNodes.length && !mesAfter(r)) && !records.some(r => [...r.addedNodes].some(n => n.nodeType === 1));
    if (!pureRemove) return note();   // 카드가 자라는 동안에도 높이를 따라 적음(굴림 신호가 없을 수 있음)
    const drop = lastHeight - chat.scrollHeight;
    const wasBottom = lastHeight - lastTop - chat.clientHeight < AT_BOTTOM;
    if (drop < MIN_DROP || !wasBottom) return note();
    keepTop = lastTop; keepHeight = lastHeight;
    gap = Object.assign(document.createElement('div'), { className: 'qrs-gap' });
    gap.style.cssText = `height:${drop}px;flex:none;pointer-events:none`;   // 채팅 칸이 flex 라 내용 없는 칸은 높이를 줘도 0 으로 줄어듦
    gap.setAttribute('aria-hidden', 'true');
    chat.append(gap);
    protoTop.set.call(chat, keepTop);
    gapTimer = setTimeout(dropGap, GAP_MS);
}

/** QR 을 돌리기 직전에. 돌려주는 함수를 그 실행이 다 끝날 때 한 번 부름(남은 빈칸은 새 메시지가 붙거나 GAP_MS 가 지나면 걷힘) */
export function holdGap() {
    holds++;
    let done = false;
    const release = () => {
        if (done) return;
        done = true;
        holds--;
        // 끝나는 실행이 받은 답 하나를 가져감(어느 답이 어느 실행 것인지는 모름: 답 없이 끝나면 다른 실행의 답을 하나 덜 셈 → 그쪽 정리 때 빈칸이 4초 남을 수 있음)
        answers = Math.min(Math.max(0, answers - 1), holds);
        if (!holds && !gap) stop();
    };
    if (chat) return release;
    chat = document.getElementById('chat');
    if (!chat) return release;
    note();
    chat.addEventListener('scroll', note, { passive: true });
    observer = new MutationObserver(onChange);
    observer.observe(chat, { childList: true, subtree: true });
    return release;
}

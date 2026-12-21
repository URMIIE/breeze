// 채팅을 연 뒤 맨 아래 지키기.
// 실리태번은 채팅을 열 때 맨 아래로 한 번만 내린다. 그 뒤 마지막 메시지 안의 상태창이나 번역이 늦게 그려져 길어지면
// 화면은 제자리인데 아래가 늘어나 맨 아래에서 멀어졌음(화면 높이의 1.7배).
// 메시지 높이가 바뀔 때마다 다시 맨 아래로 맞춘다. 정해 둔 시간이 지나거나, 사람이 만지거나, 다른 쪽이 위로 크게 옮기면 끝.

const FIRST_MS = 20000;     // 메시지가 붙은 때부터: 채팅이 다 열렸다는 이벤트가 끝내 오지 않아도 여기까지만
const OPENED_MS = 10000;    // 채팅이 다 열린 뒤부터
const NEAR = 2;             // 맨 아래로 보는 차이(px)

/** @param {HTMLElement} chat 스크롤되는 채팅 요소 */
export function createBottomKeeper(chat) {
    let key = null, firstMes = null, active = false, before = null, timer = 0;
    const sizes = new ResizeObserver(keep);
    const children = new MutationObserver(watchMessages);

    function measure() {
        const list = chat.querySelectorAll(':scope > .mes'), last = list[list.length - 1];
        const top = last ? last.getBoundingClientRect().top - chat.getBoundingClientRect().top : 0;
        return { height: chat.scrollHeight, gap: chat.scrollHeight - chat.scrollTop - chat.clientHeight, last: top };
    }
    /** 다른 쪽이 위로 옮겼는가: 늘어난 높이보다 더 멀어졌고, 마지막 메시지도 화면에서 그만큼 내려갔을 때 */
    function movedUp(now) {
        if (!before) return false;
        const far = chat.clientHeight / 2;
        return now.gap - before.gap - Math.max(0, now.height - before.height) > far && now.last - before.last > far;
    }
    function watchMessages() {
        for (const mes of chat.querySelectorAll(':scope > .mes')) sizes.observe(mes);
    }
    function keep() {
        if (!active) return;
        const now = measure();
        if (movedUp(now)) { end(); return; }
        if (now.gap > NEAR) chat.scrollTop = chat.scrollHeight;
        before = measure();
    }
    function onScroll() {
        if (active && movedUp(measure())) end();
    }
    function endIn(ms) {
        clearTimeout(timer);
        timer = setTimeout(end, ms);
    }
    function end() {
        active = false;
        clearTimeout(timer);
        sizes.disconnect();
        children.disconnect();
        chat.removeEventListener('scroll', onScroll);
    }
    return {
        /** 메시지가 붙은 채팅에서 시작. 새로 그린 것이 아니면 다시 시작하지 않음(사람이 만져 끝난 채팅을 또 내리지 않게) */
        start(chatKey) {
            if (key === chatKey && firstMes?.isConnected) return;
            end();
            key = chatKey;
            firstMes = chat.querySelector(':scope > .mes');
            active = true;
            before = null;
            watchMessages();
            children.observe(chat, { childList: true });
            chat.addEventListener('scroll', onScroll, { passive: true });
            endIn(FIRST_MS);
        },
        /** 채팅이 다 열림: 여기서부터 남은 시간을 다시 잼 */
        opened() { if (active) endIn(OPENED_MS); },
        end,
    };
}

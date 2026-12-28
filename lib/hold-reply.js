// 답의 첫머리를 화면 위에 붙잡아 두는 동안 같이 쓰는 두 가지(features/reply_jump_start.js, translator/ui/message/jump-top.js).
import { fromWrite } from './who.js';

const SMOOTH_MS = 1000;   // 부드러운 스크롤을 부른 뒤 이만큼은 움직임을 코드가 한 것으로 봄
const PRESS_MS = 1000;    // 채팅창 밖 버튼을 누른 뒤 이 안에 코드가 위로 옮기면 사람이 시킨 것으로 봄
const NEAR_END = 5;

/**
 * 붙잡는 동안 사람이 스크롤했는지를 화면이 움직인 모양으로 봄. 사람이 했으면 check() 가 true.
 * 까닭: 휠과 손가락 신호만 보면, 메시지 안 코드 블록(iframe) 위에서 한 스크롤은 신호가 채팅창에 오지 않고 화면만 움직여서
 *   다른 코드가 옮긴 줄 알고 첫머리로 끌어내렸음. 채팅창 밖의 이동 버튼도 같음.
 * 사람: 코드가 scrollTop 을 쓰지 않았고 답의 자리와 높이도 그대로인데 화면만 움직임, 또는 밖의 버튼을 누른 직후 코드가 위로 옮김.
 * 맨 아래에 닿은 것은 내용이 줄어 브라우저가 옮긴 것일 수 있어 사람으로 보지 않음.
 * @param {HTMLElement} chat
 * @param {() => HTMLElement|null} replyEl 붙잡는 답 요소(다시 그려지면 새것)
 * @returns {{ check(): boolean, settle(): void, stop(): void }} settle: 우리가 옮긴 뒤 지금 자리를 기준으로 삼음
 */
export function watchPerson(chat, replyEl) {
    let codeTop = NaN, smoothUntil = 0, pressedAt = 0;
    const read = () => {
        const el = replyEl();
        if (!el) return null;
        const top = chat.scrollTop;
        return { top, at: top + el.getBoundingClientRect().top - chat.getBoundingClientRect().top, height: el.offsetHeight };
    };
    let last = read();
    const writes = fromWrite(chat, 'scrollTop', { ms: Infinity, onWrite: null, onWritten: (smooth) => {
        codeTop = chat.scrollTop;
        if (smooth) smoothUntil = Date.now() + SMOOTH_MS;
    } });
    const onPress = (e) => { if (!chat.contains(e.target)) pressedAt = Date.now(); };
    window.addEventListener('pointerdown', onPress, { capture: true, passive: true });
    return {
        check() {
            const now = read(), was = last;
            last = now;
            if (!now || !was) return false;
            const moved = now.top - was.top;
            if (Math.abs(moved) < 1) { now.top = was.top; return false; }   // 아주 느린 스크롤은 모아서 봄
            if (Math.abs(now.at - was.at) > 1.5 || Math.abs(now.height - was.height) > 1) return false;
            if (chat.scrollHeight - now.top - chat.clientHeight < NEAR_END) return false;
            const byCode = Math.abs(now.top - codeTop) < 1 || Date.now() < smoothUntil;
            return !byCode || (moved < 0 && Date.now() - pressedAt < PRESS_MS);
        },
        settle() { last = read(); },
        stop() { writes.stop(); window.removeEventListener('pointerdown', onPress, true); },
    };
}

/**
 * 답과 그 위 요소들의 크기가 바뀌면 fn.
 * 까닭: 답만 보면, 옮긴 뒤 위 메시지의 높이가 줄 때 답이 딸려 올라가 첫머리가 가려진 채 끝났음.
 * @returns {{ follow(el: HTMLElement|null): void, stop(): void }} follow: 다시 그려진 답이나 새로 끼어든 위 요소까지 봄
 */
export function watchSizes(fn) {
    const size = new ResizeObserver(fn);
    let seen = new Set();
    return {
        follow(el) {
            const now = new Set();
            for (let e = el; e; e = e.previousElementSibling) now.add(e);
            for (const e of seen) if (!now.has(e)) size.unobserve(e);
            for (const e of now) if (!seen.has(e)) size.observe(e);   // 보던 것을 또 걸면 바뀌지 않아도 다시 불림
            seen = now;
        },
        stop() { size.disconnect(); seen.clear(); },
    };
}

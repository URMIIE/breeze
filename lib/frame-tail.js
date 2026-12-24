/**
 * poke() 를 부른 화면에서 다른 코드의 requestAnimationFrame 이 다 돈 뒤, 그려지기 직전에 fn 을 부름.
 * 까닭: 본체의 맨 아래로 내리기(scrollChatToBottom)가 우리보다 늦게 예약되면 내려간 화면이 한 번 그려짐.
 *   메시지 1435개 채팅에서는 저장하느라 다음 화면이 늦어 0.6초 동안 맨 아래가 보였음.
 * 크기 감시(ResizeObserver)가 그 차례에 불리므로 안 보이는 칸의 크기를 바꿔 부름. 칸은 그림자 DOM 안이라 다른 확장의 화면 감시에 안 걸림
 */
export function frameTail(fn) {
    const host = document.createElement('div'), dot = document.createElement('i');
    host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;overflow:hidden;visibility:hidden;contain:strict;pointer-events:none';
    dot.style.cssText = 'display:block;width:1px;height:1px';
    host.attachShadow({ mode: 'closed' }).append(dot);
    document.body.append(host);
    const size = new ResizeObserver(fn);
    size.observe(dot);
    let wide = false;
    return {
        poke() { wide = !wide; dot.style.width = wide ? '2px' : '1px'; },
        off() { size.disconnect(); host.remove(); },
    };
}

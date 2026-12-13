// 목록 판 머리(찾기 칸, 편집 줄)를 목록 위에 반투명하게 띄움(2026-12-09 사용자 '좀 반투명하게, 위에 바가 있는 느낌이 드는 게 싫어').
// 머리는 CSS 로 판 맨 위에 겹쳐 놓고(position: absolute), 목록 칸 위쪽 여백을 머리 높이만큼 늘려 첫 줄이 머리에 가리지 않게 한다.
// 머리 높이는 글자 크기, 편집 버튼 바뀜으로 달라져서 잴 때마다 다시 맞춘다.
export function floatHead(head, body) {
    const base = parseFloat(getComputedStyle(body).paddingTop) || 0;
    const fit = () => {
        const h = head.offsetHeight;
        body.style.paddingTop = `${base + h}px`;
        body.style.scrollPaddingTop = `${h}px`;   // 지금 프리셋으로 굴릴 때 머리 밑에 숨지 않게
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(head);
    return () => ro.disconnect();
}

// 글을 클립보드에 복사한다. 됐으면 true, 못 했으면 false
export async function copyText(text) {
    try {
        if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch { /* 아래 방법으로 */ }
    // 집 안 주소(http)로 열었거나 브라우저가 막으면 클립보드 기능을 못 쓴다: 잠깐 만든 글 상자로 복사한다
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    Object.assign(ta.style, { position: 'fixed', top: '-1000px', opacity: '0' });
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
}

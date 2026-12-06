// 답 이름 줄의 작은 표시(칩)를 누르면 그 옆에 펼치는 작은 목록. '들어간 월드인포'와 '사용된 정규식'이 같은 꼴을 따로 짜던 것을 모았다.
// 큰 창 대신 표시 옆에 작게 펼침(가운데 창은 채팅을 가리고 컸고, 아래로 펼치면 메시지가 밀렸음). 옆에 자리가 없으면(휴대폰) 표시 아래, 아래도 모자라면 위에 겹쳐서.
// 표시를 다시 누르거나 · 바깥을 누르거나 · Esc · 채팅을 굴리면 닫힘. 항목은 .etk-wif-item, 모양 규칙은 style.css 의 .etk-wif-pop.

/**
 * 기능마다 하나씩 만든다(열린 목록은 기능마다 하나).
 * @returns {{ close: () => void, toggle: (chip: Element, o: { className: string, html: string, pick: (item: HTMLElement) => void, keys?: boolean }) => void, inside: (el: Element) => boolean }}
 *   toggle: chip 의 목록을 연다(같은 표시의 목록이 열려 있으면 닫기만). 항목을 누르면 목록을 닫고 pick(항목). keys 면 Enter · 띄어쓰기로도 고름
 *   inside: el 안에 열린 목록의 표시가 있는지(스와이프 · 다시 그리면 그 답의 목록이 아니라서 닫을 때)
 */
export function chipPopup() {
    let pop = null;
    const onOutside = (e) => { if (pop && !pop.el.contains(e.target) && e.target !== pop.chip) close(); };
    const onEsc = (e) => { if (e.key === 'Escape' && pop) { e.stopPropagation(); close(); } };
    function close() {
        if (!pop) return;
        pop.chip?.classList.remove('etk-on');
        pop.el.remove(); pop = null;
        document.removeEventListener('pointerdown', onOutside, true); document.removeEventListener('keydown', onEsc, true);
        document.getElementById('chat')?.removeEventListener('scroll', close);
    }
    function toggle(chip, { className, html, pick, keys = false }) {
        const same = pop?.chip === chip;
        close();
        if (same) return;
        const el = document.createElement('div');
        el.className = className;
        el.innerHTML = html;
        el.addEventListener('click', (e) => { const it = e.target.closest('.etk-wif-item'); if (it) { close(); pick(it); } });
        if (keys) el.addEventListener('keydown', (e) => { if (e.key !== 'Enter' && e.key !== ' ') return; const it = e.target.closest('.etk-wif-item'); if (it) { e.preventDefault(); close(); pick(it); } });
        // 테마 바탕색이 반투명이면 뒤 글이 비쳐서 같은 색을 불투명하게
        const v = getComputedStyle(document.documentElement).getPropertyValue('--SmartThemeBlurTintColor').trim().match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
        if (v) el.style.setProperty('--wif-bg', `rgb(${v[1]}, ${v[2]}, ${v[3]})`);
        document.body.append(el);
        pop = { el, chip };
        chip.classList.add('etk-on');
        // 자리: 오른쪽 → 왼쪽 → 아래 → 위(화면 안으로)
        const c = chip.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, gap = 8, m = 8;
        let x, y;
        if (innerWidth - c.right - gap >= w + m) { x = c.right + gap; y = c.top - 6; }
        else if (c.left - gap >= w + m) { x = c.left - gap - w; y = c.top - 6; }
        else { x = c.left; y = innerHeight - c.bottom - 6 >= h + m || c.top < h + 6 + m ? c.bottom + 6 : c.top - 6 - h; }   // 옆에 자리가 없으면 아래, 아래도 모자라면 위(표시를 가리지 않게)
        el.style.left = `${Math.max(m, Math.min(x, innerWidth - w - m))}px`;
        el.style.top = `${Math.max(m, Math.min(y, innerHeight - h - m))}px`;
        document.addEventListener('pointerdown', onOutside, true); document.addEventListener('keydown', onEsc, true);
        document.getElementById('chat')?.addEventListener('scroll', close, { passive: true });
    }
    return { close, toggle, inside: (el) => !!pop && el.contains(pop.chip) };
}

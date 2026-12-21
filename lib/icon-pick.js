// 설정 창의 아이콘 고르기: 입력창 버튼 줄 미리보기 + 묶음별 아이콘 칸 격자.
// 입력창 버튼(연결 프로필, 프리셋)의 아이콘 고르기에 씀.
// 칸 하나를 누르면 바로 고름. 키보드는 라디오 묶음처럼: 화살표로 옮기면 고름, Tab 은 고른 칸 하나로만 들어옴.

import { esc } from './util.js';

/** 묶음 목록을 [아이콘, 이름] 한 줄로 */
const flat = (groups) => groups.flatMap(g => g.items);

/** 고른 아이콘이 후보에 없으면(옛 값, 잘못된 값) 첫 후보 */
export const pickedIcon = (value, groups) => (flat(groups).some(([i]) => i === value) ? value : groups[0].items[0][0]);

/**
 * @param {HTMLElement} box 넣을 곳
 * @param {object} o
 * @param {string} o.label 제목
 * @param {{ group: string, items: [string, string][] }[]} o.groups 묶음별 [fa 아이콘 이름, 이름]
 * @param {string} o.value 지금 아이콘
 * @param {string} o.buttonId 입력창에 놓이는 그 버튼의 id
 * @param {string} o.slot 그 버튼이 꺼져 있을 때 미리보기에서 그 버튼 자리(이 선택자 버튼 바로 앞)
 * @param {(icon: string) => void} o.onPick
 */
export function iconPicker(box, { label, groups, value, buttonId, slot, onPick }) {
    const all = flat(groups);
    let cur = pickedIcon(value, groups);
    const nameOf = (icon) => all.find(([i]) => i === icon)?.[1] ?? '';

    const root = document.createElement('div');
    root.className = 'etk-ip';
    root.innerHTML = `
        <div class="etk-ip-head">
            <span class="etk-ip-title">${esc(label)}</span>
            <span class="etk-ip-bar" aria-hidden="true"></span>
        </div>
        <div class="etk-ip-now">고른 아이콘: <b>${esc(nameOf(cur))}</b></div>
        <div class="etk-ip-grid" role="radiogroup" aria-label="${esc(label)}">
            ${groups.map(g => `<div class="etk-ip-group">${esc(g.group)}</div>` + g.items.map(([icon, name]) =>
                `<button type="button" class="etk-ip-cell" role="radio" data-icon="${icon}" aria-checked="${icon === cur}" tabindex="${icon === cur ? 0 : -1}" title="${esc(name)}" aria-label="${esc(name)}"><i class="fa-solid ${icon}" aria-hidden="true"></i></button>`).join('')).join('')}
        </div>`;
    const cells = [...root.querySelectorAll('.etk-ip-cell')];
    const now = root.querySelector('.etk-ip-now b');
    const bar = root.querySelector('.etk-ip-bar');
    let me = drawBar(bar, { buttonId, slot, icon: cur });

    function pick(cell, focus = false) {
        const icon = cell.dataset.icon;
        for (const c of cells) { const on = c === cell; c.setAttribute('aria-checked', String(on)); c.tabIndex = on ? 0 : -1; }
        if (focus) cell.focus();
        if (icon === cur) return;
        cur = icon;
        if (me) me.className = `fa-solid ${icon}`;
        now.textContent = nameOf(icon);
        onPick(icon);
    }
    root.addEventListener('click', (e) => { const c = e.target.closest('.etk-ip-cell'); if (c) pick(c); });
    root.addEventListener('keydown', (e) => {
        const at = cells.indexOf(document.activeElement);
        if (at < 0) return;
        // 격자 한 줄의 칸 수는 화면 폭 따라 달라서 실제 위치로 위아래 칸을 찾음
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        let next = null;
        if (step) next = cells[(at + step + cells.length) % cells.length];
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const r = cells[at].getBoundingClientRect(), down = e.key === 'ArrowDown';
            const row = cells.filter(c => { const t = c.getBoundingClientRect().top; return down ? t > r.top + 4 : t < r.top - 4; });
            const lineTop = row.length ? (down ? Math.min(...row.map(c => c.getBoundingClientRect().top)) : Math.max(...row.map(c => c.getBoundingClientRect().top))) : null;
            if (lineTop !== null) next = row.filter(c => Math.abs(c.getBoundingClientRect().top - lineTop) < 4).reduce((a, c) => (Math.abs(c.getBoundingClientRect().left - r.left) < Math.abs(a.getBoundingClientRect().left - r.left) ? c : a));
        } else if (e.key === 'Home') next = cells[0];
        else if (e.key === 'End') next = cells[cells.length - 1];
        if (!next) return;
        e.preventDefault();
        pick(next, true);
    });
    box.append(root);
    return root;
}

// 미리보기: 지금 입력창 오른쪽 버튼들을 실제 순서, 크기, 색 그대로 옮겨 그림(실제와 다른 예시를 보이지 않게).
// 전에는 이웃 버튼을 고정으로(전개지시, 플러그, 보내기) 그려서 플러그를 꺼 둔 화면과 달랐음.
const ICON_CLASS = (el) => [...el.classList].filter(c => /^fa-/.test(c) || c === 'fa');
function drawBar(bar, { buttonId, slot, icon }) {
    const row = document.getElementById('nonQRFormItems');
    const seen = (el) => el.getBoundingClientRect().width > 0;
    const list = row ? [...row.querySelectorAll(':scope > .dm-compact--button, :scope > [id$="-quick"], #rightSendForm > *')].filter(seen) : [];
    list.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    let own = list.find(el => el.id === buttonId);
    const items = list.map(el => ({ el, own: el === own }));
    if (!own) {   // 버튼을 꺼 두었으면 놓일 자리에 끼워 보임
        const at = items.findIndex(x => x.el.matches(slot));
        items.splice(at < 0 ? items.length : at, 0, { el: null, own: true });
    }
    const ref = list.find(el => el.closest('#rightSendForm') && el.id !== 'send_but');
    let me = null;
    // 버튼 칸 폭과 사이 간격도 실제대로(끼워 넣은 칸은 이웃 폭과 이웃 간격)
    const rect = (el) => el?.getBoundingClientRect();
    // 테마가 버튼을 두 줄로 나누거나 양 끝에 벌려 놓으면(보내기는 오른쪽 끝, 나머지는 아래 줄 왼쪽) 실제 간격이 수백 px 이라
    // 미리보기가 칸 밖으로 넘치고 제목이 세로로 접힘. 미리보기 간격은 GAP_MAX 까지만
    const GAP_MAX = 16;
    const gaps = list.slice(1).map((el, k) => Math.min(GAP_MAX, Math.max(0, rect(el).left - rect(list[k]).right)));
    const gapUsual = gaps.length ? gaps.sort((a, b) => a - b)[gaps.length >> 1] : 6;
    bar.replaceChildren(...items.map(({ el, own: mine }, k) => {
        const src = el?.querySelector('i') ?? el ?? ref;
        const c = src ? getComputedStyle(src) : null, box = el ? getComputedStyle(el) : null;
        const span = document.createElement('span');
        span.className = 'etk-ip-b' + (mine ? ' etk-ip-mine' : '');
        span.style.width = `${Math.round(rect(el ?? ref)?.width || 24)}px`;
        const prev = items[k - 1]?.el;
        if (k) span.style.marginLeft = `${Math.round(el && prev ? Math.min(GAP_MAX, Math.max(0, rect(el).left - rect(prev).right)) : gapUsual)}px`;
        const i = document.createElement('i');
        i.className = mine ? `fa-solid ${icon}` : ICON_CLASS(el?.querySelector('i') ?? el).join(' ');
        if (c) Object.assign(i.style, { fontSize: c.fontSize, color: c.color });
        span.style.opacity = (box ?? (ref ? getComputedStyle(ref) : null))?.opacity ?? '';
        if (el?.id === 'send_but') Object.assign(span.style, { width: box.width, height: box.height, borderRadius: box.borderRadius, background: box.backgroundColor });
        span.append(i);
        if (mine) me = i;
        return span;
    }));
    return me;
}

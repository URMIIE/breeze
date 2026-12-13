// 터미널 기록 창의 테마. 색 값은 style.css 의 .etk-tl-t-<id> 에 있다. 여기는 목록과 고르는 줄만.
import { esc } from '../lib/util.js';

export const THEMES = [
    { id: 'dark', name: '어두움' },
    { id: 'light', name: '밝음' },
    { id: 'st', name: '실리태번 테마 따라가기' },
    { id: 'dracula', name: 'Dracula' },
    { id: 'solarized', name: 'Solarized Dark' },
    { id: 'onelight', name: 'One Light' },
];
export const DEFAULT_THEME = 'dark';

export const themeOf = (id) => (THEMES.some(t => t.id === id) ? id : DEFAULT_THEME);

/** 테마 고르는 칸들: 칸마다 그 테마 색으로 칠한 작은 예시 줄. onPick(id) 는 고를 때마다 */
export function themePicker(box, value, onPick) {
    const now = themeOf(value);
    box.innerHTML = THEMES.map(t => `<button type="button" class="etk-tl-sw etk-tl-t-${t.id}" data-id="${t.id}" aria-pressed="${t.id === now}">
        <span class="etk-tl-sw-demo" aria-hidden="true"><span class="etk-tl-c2">200</span> <span class="etk-tl-c3">wait</span> <span class="etk-tl-c1">504</span></span>
        <span class="etk-tl-sw-name">${esc(t.name)}</span></button>`).join('');
    box.addEventListener('click', (e) => {
        const b = e.target.closest('.etk-tl-sw');
        if (!b) return;
        for (const x of box.querySelectorAll('.etk-tl-sw')) x.setAttribute('aria-pressed', String(x === b));
        onPick(b.dataset.id);
    });
}

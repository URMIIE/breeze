// 확장 설정 목록에 두는 breeze 칸(런처): 전체 설정 열기, 요술봉 메뉴 체크, 꺼내 둔 기능 줄과 그 세부 설정.
import { FEATURES } from '../features.js';
import { esc } from '../lib/util.js';
import { showVersion } from './changelog.js';

// index.js 가 가진 것(설정 · 창 · 목록): 순환 import 를 만들지 않게 index.js 가 읽힐 때 connect 로 넘겨 받음
let LOGO, WAND_SELF, addWandCheck, dialog, inWand, makeApi, openDialog, quick, rememberUi, running, setEnabled, settings, toggleWand, ui;
export function connect(host) { ({ LOGO, WAND_SELF, addWandCheck, dialog, inWand, makeApi, openDialog, quick, rememberUi, running, setEnabled, settings, toggleWand, ui } = host); }

// 확장 설정 목록에 두는 칸: 다른 확장처럼 접는 줄. 펼치면 맨 위에 전체 설정 열기, 그 아래 ★ 로 꺼내 둔 기능의 스위치가 바로 나온다.
export function refreshLauncher() {
    const root = document.getElementById('etk_settings');
    if (!root) return;
    showVersion(root.querySelector('.etk-launch-count'));
    const s = settings();
    root.querySelector('.etk-wand-self input').checked = inWand(WAND_SELF);
    const rows = quick().map(id => FEATURES.find(f => f.id === id)).filter(Boolean).map(f => {
        const on = !!s.enabled[f.id], open = on && ui.quickOpen.has(f.id);
        return `
        <div class="etk-quick-row" data-id="${f.id}">
            <label class="checkbox_label"><input type="checkbox" ${on ? 'checked' : ''}><span>${esc(f.name)}</span></label>
            ${f.hasOptions && on ? `<div class="etk-quick-more fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'} interactable" tabindex="0" title="세부 설정 ${open ? '접기' : '펼치기'}"></div>` : ''}
        </div>
        ${open ? `<div class="etk-options etk-quick-options" data-quick-options="${f.id}"></div>` : ''}`;
    }).join('');
    const kept = new Map([...root.querySelectorAll('[data-quick-options]')].map(el => [el.dataset.quickOptions, el]));
    root.querySelector('.etk-quick').innerHTML = rows || '<small class="etk-quick-empty">설정 창에서 ☆를 누르면 자주 쓰는 기능을 여기에 꺼내 둘 수 있어요</small>';
    // 펼친 세부 설정은 이 칸 안에 바로 그림(설정 창을 열지 않고 고치기). 이미 그려 둔 칸은 그대로 다시 끼움
    for (const box of root.querySelectorAll('[data-quick-options]')) {
        const id = box.dataset.quickOptions, mod = running.get(id), old = kept.get(id);
        if (old) { box.replaceWith(old); continue; }
        if (mod?.options) { mod.options(box, makeApi(id)); addWandCheck(box, id); }
    }
}
// 확장 목록의 이름은 테마 글꼴을 따라 굵기 500 으로 그리는데, 글꼴에 500 이 없으면 400 으로 내려가 가늘게 보임.
//   그럴 때만 글자 테두리를 얇게 더해 중간 굵기처럼 보이게 함. 웹글꼴은 선언된 굵기로, 깔린 글꼴은 400 · 500 폭이 같은지로 판단.
export function fitBrandWeight() {
    const el = document.querySelector('#etk_settings .etk-brand-name');
    if (!el) return;
    const cs = getComputedStyle(el), family = cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
    const faces = [...document.fonts].filter(f => f.family.replace(/^["']|["']$/g, '') === family);
    let lacks500;
    if (faces.length) {
        lacks500 = !faces.some(f => { const [lo, hi = lo] = String(f.weight).split(/\s+/).map(w => (w === 'normal' ? 400 : w === 'bold' ? 700 : Number(w))); return lo <= 500 && 500 <= hi; });
    } else {
        const c = document.createElement('canvas').getContext('2d');
        const width = (w) => { c.font = `${cs.fontStyle} ${w} 40px ${cs.fontFamily}`; return c.measureText('breeze').width; };
        lacks500 = width(400) === width(500) && width(400) !== width(700);
    }
    el.classList.toggle('etk-weight-fill', lacks500);
}

export function addLauncher() {
    if (document.getElementById('etk_settings')) return;
    buildLauncher();
    const root = document.getElementById('etk_settings');
    wireLauncher(root);
    refreshLauncher();
}
// 확장 설정 목록(두 번째 줄)에 접는 칸을 붙임
function buildLauncher() {
    document.getElementById('extensions_settings2')?.insertAdjacentHTML('beforeend', `
    <div id="etk_settings" class="etk-settings etk-launcher">
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b class="etk-brand">${LOGO}<span class="etk-brand-name">breeze<i class="etk-brand-wave" aria-hidden="true"></i></span><span class="etk-launch-count"></span></b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <div class="etk-open interactable" tabindex="0" role="button"><span class="etk-open-face"><i class="fa-solid fa-sliders"></i>전체 설정 열기</span></div>
                <label class="checkbox_label etk-wand-self"><input type="checkbox"><span>요술봉 메뉴에서도 열기</span></label>
                <div class="etk-quick"></div>
            </div>
        </div>
    </div>`);
}
// 칸의 이벤트 잇기: 전체 설정 열기 · 닫기, 요술봉 체크와 꺼내 둔 기능 켜고 끄기, 세부 설정 펼치고 접기
function wireLauncher(root) {
    // 한 번 더 누르면 닫힘(창이 떠 있으면 그 창의 닫기를 누른 것과 같게)
    root.querySelector('.etk-open').addEventListener('click', () => { const d = dialog(); if (d) d.querySelector('.etk-close')?.click(); else openDialog(); });
    root.addEventListener('change', async (e) => {
        if (e.target.closest('.etk-wand-self')) return void toggleWand(WAND_SELF);
        const row = e.target.closest('.etk-quick-row');
        if (!row || e.target.type !== 'checkbox') return;
        if (!(await setEnabled(row.dataset.id, e.target.checked))) toastr.info(`‘${FEATURES.find(f => f.id === row.dataset.id)?.name}’ 기능은 새로고침해야 완전히 꺼져요.`, 'breeze');
    });
    root.addEventListener('click', (e) => {
        const more = e.target.closest('.etk-quick-more');
        if (!more) return;
        const id = more.closest('.etk-quick-row').dataset.id;
        const box = root.querySelector(`[data-quick-options="${id}"]`);
        if (box) {
            // 닫기: 높이를 줄인 뒤에 지움
            ui.quickOpen.delete(id);
            more.classList.replace('fa-chevron-up', 'fa-chevron-down');
            box.animate([{ height: `${box.offsetHeight}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 180, easing: 'ease-in' }).onfinish = () => refreshLauncher();
            return;
        }
        ui.quickOpen.add(id);
        rememberUi();
        refreshLauncher();
        const opened = root.querySelector(`[data-quick-options="${id}"]`);
        opened?.animate([{ height: '0px', opacity: 0 }, { height: `${opened.offsetHeight}px`, opacity: 1 }], { duration: 220, easing: 'ease-out' });
    });
}

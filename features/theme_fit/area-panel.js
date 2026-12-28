// 테마 맞추기: 레이아웃 창(목록 줄 간격 · 메시지 간격 · 사진 크기처럼 결과만 고르는 조절).
import { themeName, themeOpt, tidy } from './settings.js';
import { mode } from './session.js';
import { GAP_LOOSE, LOOSE, TIGHT, avatarMes, avatarSettled, avatarWidthNow, build, dropAvatarWork, fitAvatar, fitGap, gapTight, measureListRow, measurePad0 } from './area-css.js';
import { commit, keepPanels, paintBar, paintTint, remember, sheet } from './bar.js';
import { closeZapChip } from './hide.js';
import { closeCard } from './card.js';
import { startPicking, stopPicking } from './picking.js';

// 고친 항목이 많아도 찾기 쉽게: 찾기 · 정렬(최근 고친 순 · 화면 위치 순 · 이름 순) · 화면 자리별로 접는 묶음. 줄을 누르면 그 칸을 골라 조절 카드를 엶
// 영역 창이 맞추는 패널을 덮으면 바뀐 모습이 안 보여서, 열린 패널 · 설정 창과 덜 겹치는 쪽(왼쪽 · 오른쪽 아래)에 둠. 휴대폰은 낮은 아래 시트(CSS)
function placeArea(win) {
    if (sheet()) return;
    const open = [...document.querySelectorAll('#left-nav-panel, #right-nav-panel, .drawer-content.openDrawer')].map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
    // 막대(맞추기 버튼 줄)도 덮지 않게: 막대가 아래에 있으면 그 위로
    const br = mode?.bar?.getBoundingClientRect(), w = win.offsetWidth, h = win.offsetHeight;
    const top = Math.max(8, (br && br.top > innerHeight / 2 ? br.top : innerHeight) - h - 10);
    const cover = (x) => open.reduce((n, r) => n + Math.max(0, Math.min(x + w, r.right) - Math.max(x, r.left)) * Math.max(0, Math.min(top + h, r.bottom) - Math.max(top, r.top)), 0);
    const xs = [8, innerWidth - w - 8, Math.round((innerWidth - w) / 2)];
    const x = xs.reduce((b, v) => (cover(v) < cover(b) ? v : b), xs[0]);
    Object.assign(win.style, { left: `${x}px`, top: `${top}px`, right: 'auto', bottom: 'auto', transform: 'none' });
}
// 테마 원래 사진 폭(처음 맞출 때 잼, 아직이면 지금 화면)에서: 작게 = 100px(원래 100 이하면 3/4), 크게 = 1.5배(최소 +40, 최대 400)
const avNow = () => { const t2 = themeOpt().area; const w0 = t2?.avW0 || avatarWidthNow(); if (w0) return w0; const m = avatarMes(); return m ? Math.round(m.querySelector('.avatar').getBoundingClientRect().width) : 100; };
// 크게는 메시지 폭을 넘지 않게(휴대폰에서 400px 이 화면 폭보다 커서 사진이 화면 밖으로 나갔음)
const avPreset = (v) => { const w = avNow(), room = Math.round((avatarMes()?.getBoundingClientRect().width || 800) * 0.9); return v === 'small' ? (w > 100 ? 100 : Math.max(24, Math.round(w * 0.75))) : Math.min(400, room, Math.round(Math.max(w * 1.5, w + 40))); };
export function toggleArea() {
    if (!mode) return;
    if (mode.area) { mode.area.remove(); mode.area = null; paintBar(); return; }
    stopPicking(); closeCard(); closeZapChip(); mode.list?.remove(); mode.list = null;
    const win = document.createElement('div');
    win.className = 'etk-tf-list etk-tf-area';
    let avMsg = '', avWhy = '', mgMsg = '';
    const draw = () => {
        const a = themeOpt().area || {}, p0 = a.pad0?.prompt;
        const tight = p0 != null ? TIGHT - p0 : -10, d = a.d;
        const on = (v) => (v === 'tight' ? d != null && d === tight : v === 'loose' ? d === LOOSE : d == null);
        const max = Math.max(20, LOOSE + 10), min = -Math.max(p0 ?? 12, 12);
        const mgOn = (v) => (v === 'tight' ? a.mg != null && a.mgV0 != null && a.mg === gapTight(a.mgV0) - a.mgV0 : v === 'loose' ? a.mg === GAP_LOOSE : a.mg == null);
        win.innerHTML = `<div class="etk-tf-list-head"><b>${themeName() || '기본 테마'} 레이아웃</b><div class="etk-tf-list-x fa-solid fa-xmark interactable" title="닫기"></div></div>
            <div class="etk-tf-list-body">
                <div class="etk-tf-area-row"><span>프롬프트와 캐릭터 목록 줄 간격</span><div class="etk-tf-seg" data-a="list">${[['tight', '좁게'], ['', '테마대로'], ['loose', '넓게']].map(([v, l]) => `<span class="interactable ${on(v) ? 'etk-on' : ''}" data-v="${v}">${l}</span>`).join('')}</div>
                    <small>좁게 하면 한 화면에 더 많은 줄이 보여요. 테마대로는 테마 원래 간격이에요.</small></div>
                <div class="etk-tf-row etk-tf-area-slide"><span>세세하게</span><input type="range" min="${min}" max="${max}" step="1" value="${d ?? 0}"><b>${d == null ? '테마대로' : `${d > 0 ? '+' : ''}${d}px`}</b></div>
                <div class="etk-tf-area-row"><span>메시지 사이 간격</span><div class="etk-tf-seg" data-a="mg">${[['tight', '좁게'], ['', '테마대로'], ['loose', '넓게']].map(([v, l]) => `<span class="interactable ${mgOn(v) ? 'etk-on' : ''}" data-v="${v}">${l}</span>`).join('')}</div>
                    <small>메시지와 메시지 사이 빈 곳을 바꿔요. 테마마다 간격을 만드는 곳이 달라서, 눈에 보이는 간격을 재서 맞춰요.</small></div>
                <div class="etk-tf-row etk-tf-mg-slide"><span>세세하게</span><input type="range" min="${-Math.max(a.mgV0 ?? 60, 20)}" max="80" step="1" value="${a.mg ?? 0}"><b>${a.mg == null ? '테마대로' : `${a.mg > 0 ? '+' : ''}${a.mg}px`}</b></div>
                ${mgMsg ? `<small class="etk-tf-av-msg">${mgMsg}</small>` : ''}
                ${!a.av && !avatarMes() ? `<div class="etk-tf-area-row"><span>사진 크기</span><small>프로필 사진이 보이는 메시지가 없어요. 채팅을 연 뒤에도 그대로면 이 테마에선 사진 크기를 바꿀 수 없어요.</small></div>` : `<div class="etk-tf-area-row"><span>사진 크기</span><div class="etk-tf-seg" data-a="av">${[['small', '작게'], ['', '테마대로'], ['big', '크게']].map(([v, l]) => `<span class="interactable ${(v === '' ? !a.av : a.av && a.av === avPreset(v)) ? 'etk-on' : ''}" data-v="${v}">${l}</span>`).join('')}</div>
                    <small>메시지의 프로필 사진 크기를 바꿔요. 테마에 맞는 방법을 찾아 바꾸고, 사진이 이름이나 글을 덮으면 비켜 놓아요.</small></div>
                <div class="etk-tf-row etk-tf-av-slide"><span>세세하게</span><input type="range" min="24" max="${Math.min(800, Math.max(400, Math.round((a.avW0 ?? avNow()) * 2)))}" step="2" value="${a.av ?? avNow()}"><b>${a.av ? `${a.av}px` : '테마대로'}</b></div>
                ${avMsg ? `<small class="etk-tf-av-msg" data-why="${avWhy}">${avMsg}</small>` : ''}`}
                <div class="etk-tf-area-row etk-tf-area-pick"><span>하나씩 손보기</span><div class="menu_button etk-tf-area-pickbtn"><i class="fa-solid fa-crosshairs"></i> 화면에서 고르기</div>
                    <small>위 조절로 안 되는 곳은 화면에서 직접 눌러 고를 수 있어요. 고른 곳 옆에 크기, 자리, 글자, 색 조절이 떠요.</small></div>
            </div>`;
        win.querySelector('.etk-tf-list-x').addEventListener('click', toggleArea);
        win.querySelector('.etk-tf-area-pickbtn').addEventListener('click', () => startPicking());
        // 제목 줄을 잡고 끌어 옮김(휴대폰은 아래 시트라 그대로). 다시 그려도 옮긴 자리는 그대로
        const grip = win.querySelector('.etk-tf-list-head b');
        grip.classList.add('etk-tf-grip');
        grip.addEventListener('pointerdown', (e) => {
            if (sheet()) return;
            e.preventDefault();
            const r0 = win.getBoundingClientRect(), dx = e.clientX - r0.left, dy = e.clientY - r0.top;
            grip.setPointerCapture(e.pointerId);
            const mv = (ev) => Object.assign(win.style, { left: `${Math.max(0, Math.min(ev.clientX - dx, innerWidth - r0.width))}px`, top: `${Math.max(0, Math.min(ev.clientY - dy, innerHeight - 40))}px`, right: 'auto', bottom: 'auto', transform: 'none' });
            const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); };
            grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
        });
        const apply = (fn) => { const tt = themeOpt(true); tt.area ??= {}; measurePad0(tt.area); fn(tt.area); delete tt.area.rowH; tidy(); commit(); paintBar(); requestAnimationFrame(() => requestAnimationFrame(measureListRow)); };
        for (const o of win.querySelectorAll('.etk-tf-seg[data-a="list"] [data-v]')) o.addEventListener('click', () => {
            remember();
            apply((ar) => {
                const q = ar.pad0?.prompt;
                if (o.dataset.v === 'tight') ar.d = q != null ? TIGHT - q : -10;
                else if (o.dataset.v === 'loose') ar.d = LOOSE;
                else delete ar.d;
            });
            draw();
        });
        const setAv = async (T) => {
            remember();
            if (T == null) { dropAvatarWork(); await avatarSettled(); const tt = themeOpt(true); if (tt.area) { tt.area.av = tt.area.avCss = tt.area.avW0 = null; if (tt.area.mg != null) { tt.area.mgX = {}; build(); await fitGap(tt.area.mg); } } avMsg = ''; tidy(); commit(); paintBar(); draw(); return; }
            const r = await fitAvatar(T);
            if (r.why === 'late') return;   // 그 사이 다른 크기를 고르거나 되돌림: 그쪽이 창을 다시 그림
            const ar = themeOpt().area;
            if (r.ok && ar?.mg != null) { ar.mgX = {}; await fitGap(ar.mg); }
            avWhy = r.ok ? '' : r.why;
            avMsg = r.ok ? '' : r.why === 'nomes' ? '채팅에 프로필 사진이 보이는 메시지가 있을 때 맞출 수 있어요.' : '이 테마에선 사진 크기를 자동으로 맞추지 못해 그대로 뒀어요. \'하나씩 손보기\'에서 직접 고칠 수 있어요.';
            tidy(); commit(); paintBar(); draw();
        };
        const setMg = async (d) => {
            remember();
            if (d == null) { const tt = themeOpt(true); if (tt.area) { delete tt.area.mg; delete tt.area.mgX; } mgMsg = ''; tidy(); commit(); paintBar(); draw(); return; }
            const r = await fitGap(d);
            mgMsg = r.ok || r.why === 'busy' ? '' : '채팅에 메시지가 둘 이상 보일 때 맞출 수 있어요.';
            tidy(); commit(); paintBar(); draw();
        };
        for (const o of win.querySelectorAll('.etk-tf-seg[data-a="mg"] [data-v]')) o.addEventListener('click', () => setMg(o.dataset.v === 'tight' ? (v0) => gapTight(v0) - v0 : o.dataset.v === 'loose' ? GAP_LOOSE : null));
        const mgRange = win.querySelector('.etk-tf-mg-slide input');
        mgRange.addEventListener('input', () => { const v = Number(mgRange.value); win.querySelector('.etk-tf-mg-slide b').textContent = `${v > 0 ? '+' : ''}${v}px`; });
        mgRange.addEventListener('change', () => setMg(Number(mgRange.value)));
        for (const o of win.querySelectorAll('.etk-tf-seg[data-a="av"] [data-v]')) o.addEventListener('click', () => setAv(o.dataset.v ? avPreset(o.dataset.v) : null));
        const avRange = win.querySelector('.etk-tf-av-slide input');
        avRange?.addEventListener('input', () => { win.querySelector('.etk-tf-av-slide b').textContent = `${avRange.value}px`; });
        avRange?.addEventListener('change', () => setAv(Number(avRange.value)));
        const range = win.querySelector('.etk-tf-area-slide input');
        range.addEventListener('pointerdown', remember);
        range.addEventListener('keydown', (e) => { if (e.key.startsWith('Arrow')) remember(); });
        range.addEventListener('input', () => { const v = Number(range.value); apply((ar) => { ar.d = v; }); win.querySelector('.etk-tf-area-slide b').textContent = `${v > 0 ? '+' : ''}${v}px`; });
        range.addEventListener('change', draw);
    };
    draw();
    document.body.append(keepPanels(win));
    mode.area = win;
    mode.redrawArea = () => { avMsg = avWhy = mgMsg = ''; draw(); };
    placeArea(win);
    paintTint();
    paintBar();
}

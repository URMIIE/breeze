// 테마 맞추기: 이 테마에서 고친 것 목록 창.
import { SCREEN_KEYS, api, dev, devCount, isOff, opts, shareOf, themeName, themeOpt, tidy } from './settings.js';
import { mode, ours } from './session.js';
import { PROP_TEXT } from './element-style.js';
import { SLIDERS } from './element-walk.js';
import { commit, keepPanels, paintBar, paintTint, remember } from './bar.js';
import { addHide, closeZapChip } from './hide.js';
import { closeCard, openCard } from './card.js';
import { stopPicking } from './picking.js';
import { exportFit, importFit } from './fit-file.js';

// 이 테마에서 고친 것(모든 테마에 걸린 화면 값도 같이): 하나씩 지우기
// 고친 칸이 화면 어디인지(목록 묶음)
const AREAS = [['all', '테마 전체'], ['chat', '메시지'], ['input', '입력창'], ['panel', '패널'], ['top', '맨 위 줄'], ['etc', '그 밖']];
function areaOf(sel) {
    if (/#chat\b|\.mes\b/.test(sel)) return 'chat';
    if (/#send_form|#form_sheld|#send_textarea|#nonQRFormItems|#qr|#leftSendForm|#rightSendForm|#file_form|#vc_player/.test(sel)) return 'input';
    if (/#left-nav-panel|#right-nav-panel|drawer-content|#rm_|#UI-|#extensions|#AdvancedFormatting|#WorldInfo|#user-settings|#character|#persona|#completion_prompt_manager|#openai|#Instruct|#ContextSettings|#SystemPrompt|#extensions_settings|#range_block|#ai_response/i.test(sel)) return 'panel';
    if (/#top-bar|#top-settings-holder|drawer-toggle|drawer-icon/.test(sel)) return 'top';
    return 'etc';
}
function fixItems() {
    const t = themeOpt(), s = opts().screen[dev()], items = [];
    const unit = (k) => SLIDERS[k].unit;
    const offKey = (key, it) => Object.assign(it, { off: isOff(key, t), toggle: () => { const tt = themeOpt(true); tt.offs ??= []; if (tt.offs.includes(key)) tt.offs = tt.offs.filter(x => x !== key); else tt.offs.push(key); } });
    const whole = (name, text, drop, key) => items.push(key ? offKey(key, { area: 'all', name, text, drop }) : { area: 'all', name, text, drop });
    for (const k of SCREEN_KEYS) if (s[k]) whole(SLIDERS[k].label, `${s[k]}${unit(k)}, 모든 테마(예전 값)`, () => { delete s[k]; }, `scr:${k}`);
    for (const k of SCREEN_KEYS) { const g = shareOf(k); if (g) whole(SLIDERS[k].label, `${g.v ? `${g.v}${unit(k)}` : '테마대로'}, 테마 ${g.themes.length}개에 함께 적용`, () => { g.themes = g.themes.filter(n => n !== themeName()); if (g.themes.length < 2) delete opts().share[dev()][k]; }, `scr:${k}`); }
    for (const [k, v] of Object.entries(t.scr?.[dev()] || {})) whole(SLIDERS[k]?.label || k, `${v ? `${v}${unit(k)}` : '테마대로'}, 이 테마만`, () => { delete t.scr[dev()][k]; }, `scr:${k}`);
    if (t.avatar > 0) whole('프로필 사진 최대 폭', `${t.avatar}px`, () => { delete t.avatar; }, 'avatar');
    if (t.noFont) whole('테마 글꼴', '끔', () => { delete t.noFont; delete t.font; }, 'noFont');
    if (t.area?.mg != null) items.push(offKey('mg', { area: 'chat', name: '메시지 사이 간격', text: `${t.area.mg > 0 ? '+' : ''}${t.area.mg}px`, drop: () => { delete t.area.mg; delete t.area.mgX; delete t.area.mgV0; } }));
    if (t.area?.av) items.push(offKey('av', { area: 'chat', name: '사진 크기', text: `${t.area.av}px`, drop: () => { t.area.av = t.area.avCss = t.area.avW0 = null; } }));
    if (t.area?.d != null) items.push(offKey('d', { area: 'panel', name: '프롬프트와 캐릭터 목록 줄 간격', text: `${t.area.d > 0 ? '+' : ''}${t.area.d}px`, drop: () => { delete t.area.d; delete t.area.rowH; } }));
    // 지금 기기에서 고친 것만 보이고, 지우면 이 기기 값만 지움(다른 기기 값이 남으면 항목은 둠)
    (t.styles || []).forEach((x, i) => { if (Object.keys(x.props).length) items.push({ area: areaOf(x.sel), name: x.label || x.sel, text: PROP_TEXT(x.props), sel: x.sel, at: x.at || 0, order: i, obj: x, drop: () => { delete x.dev[dev()]; if (!devCount(x)) t.styles = t.styles.filter(y => y !== x); } }); });
    (t.fixes || []).forEach((f, i) => items.push({ area: areaOf(f.sel), name: f.label || f.sel, text: f.how === 'hide' ? '숨김, 이 테마만' : '뒤에 있는 것 누르기', sel: f.sel, at: f.at || 0, order: 1000 + i, obj: f, hide: f.how === 'hide' ? 'theme' : null, drop: () => { t.fixes = t.fixes.filter(x => x !== f); } }));
    (opts().hideAll || []).forEach((f, i) => items.push({ area: areaOf(f.sel), name: f.label || f.sel, text: '숨김, 모든 테마', sel: f.sel, at: f.at || 0, order: 2000 + i, obj: f, hide: 'all', drop: () => { opts().hideAll = opts().hideAll.filter(x => x !== f); } }));
    return items;
}
// 화면에서 그 칸 찾기(보이는 것 먼저)
function findOnScreen(sel) {
    let all = [];
    try { all = [...document.querySelectorAll(sel)].filter(e => !ours(e)); } catch { return null; }
    const seen = all.filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height; });
    return seen.find(e => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }) || seen[0] || null;
}
/** 고친 것 목록 창 껍데기(머리 · 찾기 · 정렬 · 파일 버튼) */
function listWindow() {
    const list = document.createElement('div');
    list.className = 'etk-tf-list';
    const sorts = [['recent', '최근 고친 순'], ['screen', '화면 위치 순'], ['name', '이름 순']];
    list.innerHTML = `<div class="etk-tf-list-head"><b></b><div class="etk-tf-list-x fa-solid fa-xmark interactable" title="닫기"></div></div>
        <div class="etk-tf-list-tools"><input type="search" class="text_pole etk-tf-list-find" placeholder="찾기"><select class="text_pole etk-tf-list-sort">${sorts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>
        <div class="etk-tf-list-body"></div>
        <div class="etk-tf-list-file"><div class="menu_button etk-tf-list-export" title="이 테마에서 맞춘 값을 파일로 저장해요. 같은 테마를 쓰는 사람에게 줄 수 있어요"><i class="fa-solid fa-file-export"></i> 내보내기</div><div class="menu_button etk-tf-list-import" title="내보낸 파일을 골라 이 테마에 넣어요"><i class="fa-solid fa-file-import"></i> 불러오기</div></div>`;
    const find = list.querySelector('.etk-tf-list-find'), sortSel = list.querySelector('.etk-tf-list-sort'), body = list.querySelector('.etk-tf-list-body');
    return { list, find, sortSel, body };
}
/** 찾기 · 정렬 · 내보내기 · 불러오기 · 닫기 */
function wireListTools(list, find, sortSel, draw) {
    find.addEventListener('input', draw);
    sortSel.addEventListener('change', () => { opts().listSort = sortSel.value; api.save(); draw(); });
    list.querySelector('.etk-tf-list-export').addEventListener('click', exportFit);
    list.querySelector('.etk-tf-list-import').addEventListener('click', () => importFit(draw));
    list.querySelector('.etk-tf-list-x').addEventListener('click', toggleList);
}
export function toggleList() {
    if (!mode) return;
    if (mode.list) { mode.list.remove(); mode.list = null; return; }
    stopPicking(); closeCard(); closeZapChip(); mode.area?.remove(); mode.area = null;
    const { list, find, sortSel, body } = listWindow();
    sortSel.value = opts().listSort || 'recent';
    mode.listOpen ??= new Set();
    let first = true;
    const draw = () => {
        const q = find.value.trim().toLowerCase(), sort = sortSel.value, all = fixItems();
        list.querySelector('.etk-tf-list-head b').textContent = `${themeName() || '기본 테마'}에서 고친 것 ${all.length}개`;
        const items = q ? all.filter(it => `${it.name} ${it.text}`.toLowerCase().includes(q)) : all;
        // 화면 위치 순: 정렬하며 같은 칸을 여러 번 찾지 않게 항목마다 한 번만 재 둠
        const tops = new Map();
        if (sort === 'screen') for (const it of items) { const e = it.sel && findOnScreen(it.sel), r = e?.getBoundingClientRect(); tops.set(it, !it.sel ? -1e9 : r ? r.top + scrollY + r.left / 1e4 : 1e9); }
        const top = (it) => tops.get(it);
        const cmp = sort === 'name' ? (a, b) => a.name.localeCompare(b.name, 'ko')
            : sort === 'screen' ? (a, b) => top(a) - top(b)
            : (a, b) => (b.at || 0) - (a.at || 0) || (a.order ?? -1) - (b.order ?? -1);
        const groups = AREAS.map(([k, label]) => ({ k, label, rows: items.filter(it => it.area === k).sort(cmp) })).filter(g => g.rows.length);
        if (sort === 'recent') groups.sort((a, b) => (a.k === 'all') - (b.k === 'all') || Math.max(...b.rows.map(r => r.at || 0)) - Math.max(...a.rows.map(r => r.at || 0)));
        // 처음 열 때: 15개 이하면 다 펼치고, 많으면 맨 위 묶음만
        if (first) { first = false; for (const [i, g] of groups.entries()) if (all.length <= 15 || i === 0) mode.listOpen.add(g.k); }
        body.innerHTML = '';
        if (!all.length) { body.innerHTML = '<small class="etk-tf-empty">아직 고친 것이 없어요. 레이아웃 창에서 고르거나 \'화면에서 고르기\'를 눌러 이상한 곳을 골라 주세요</small>'; return; }
        if (!items.length) { body.innerHTML = '<small class="etk-tf-empty">찾는 항목이 없어요</small>'; return; }
        for (const g of groups) {
            const open = !!q || mode.listOpen.has(g.k);
            const head = Object.assign(document.createElement('div'), { className: `etk-tf-list-group interactable${open ? ' etk-open' : ''}` });
            head.innerHTML = `<i class="fa-solid fa-chevron-right"></i><span></span><small>${g.rows.length}</small>`;
            head.querySelector('span').textContent = g.label;
            head.addEventListener('click', () => { if (mode.listOpen.has(g.k)) mode.listOpen.delete(g.k); else mode.listOpen.add(g.k); draw(); });
            body.append(head);
            if (!open) continue;
            for (const it of g.rows) {
                const row = document.createElement('div');
                const off = it.toggle ? it.off : !!it.obj?.off;
                row.className = `etk-tf-list-row${off ? ' etk-off' : ''}${it.sel && !it.hide ? ' interactable' : ''}`;
                row.innerHTML = `<div class="etk-tf-list-txt"><b></b><small></small></div>${it.hide ? `<div class="fa-solid fa-layer-group interactable etk-tf-list-scope" title="${it.hide === 'all' ? '이 테마에서만 숨기기로 바꾸기' : '모든 테마에서 숨기기로 바꾸기'}"></div>` : ''}${it.obj || it.toggle ? `<div class="fa-solid ${off ? 'fa-eye-slash' : 'fa-eye'} interactable etk-tf-list-off" title="${off ? '다시 켜기' : '잠깐 끄기(지우지 않고 원래 테마대로 보기)'}"></div>` : ''}<div class="fa-solid fa-xmark interactable etk-tf-list-del" title="지우기"></div>`;
                row.querySelector('b').textContent = it.name;
                row.querySelector('small').textContent = off ? `꺼 둠, ${it.text}` : it.text;
                row.querySelector('.etk-tf-list-del').addEventListener('click', (e) => { e.stopPropagation(); remember(); it.drop(); tidy(); commit(); paintBar(); draw(); });
                row.querySelector('.etk-tf-list-off')?.addEventListener('click', (e) => { e.stopPropagation(); remember(); if (it.toggle) it.toggle(); else if (it.obj.off) delete it.obj.off; else it.obj.off = true; tidy(); commit(); draw(); });
                row.querySelector('.etk-tf-list-scope')?.addEventListener('click', (e) => { e.stopPropagation(); remember(); addHide(it.sel, it.name, it.hide !== 'all', it.obj); tidy(); commit(); paintBar(); draw(); });
                if (it.sel && !it.hide) row.addEventListener('click', () => {
                    const el = findOnScreen(it.sel);
                    if (!el) { row.querySelector('small').textContent = `지금 화면에 없어요, ${it.text}`; return; }
                    el.scrollIntoView({ block: 'center', behavior: 'instant' });
                    const r = el.getBoundingClientRect();
                    toggleList();
                    openCard(el, r.right, r.top);
                });
                body.append(row);
            }
        }
    };
    wireListTools(list, find, sortSel, draw);
    draw();
    document.body.append(keepPanels(list));
    mode.list = list;
    paintTint();
}

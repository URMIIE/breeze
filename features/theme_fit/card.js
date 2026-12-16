// 테마 맞추기: 고른 칸 옆에 뜨는 조절 칸(이 칸) 열기 · 그리기, 같이 쓸 테마 고르기.
import { api, opts, setScreen, setShare, shareOf, themeList, themeName, themeOpt, tidy, tidyTheme, wireStyle } from './settings.js';
import { mode } from './session.js';
import { SKIP, STATE, describe, isFlex, knownName, selectorFor, styleEntry } from './element-style.js';
import { SLIDERS, downOf, hexOf, isClipped, kidsOf, listOf, rowKinds, sidesOf, spaceHint, spread, upOf, valOf, wideKey } from './element-walk.js';
import { commit, covers, fitMinH, keepPanels, minBase, paintBar, paintTint, place, placeBeside, remember, sheet, solidTint } from './bar.js';
import { hideEl } from './hide.js';

// 테마 고르는 작은 창(체크 목록). 지금 테마는 늘 포함
function pickThemes(anchor, chosen, onDone) {
    document.querySelector('.etk-tf-themes')?.remove();
    const pop = keepPanels(Object.assign(document.createElement('div'), { className: 'etk-tf-themes' }));
    const now = themeName();
    pop.innerHTML = `<div class="etk-tf-themes-head">같이 적용할 테마</div><input class="text_pole etk-tf-themes-find" type="search" placeholder="테마 찾기"><div class="etk-tf-themes-list"></div><div class="etk-tf-themes-foot"><div class="menu_button etk-tf-themes-ok">적용</div><div class="menu_button etk-tf-themes-no">취소</div></div>`;
    const list = pop.querySelector('.etk-tf-themes-list'), set = new Set(chosen);
    for (const n of themeList()) {
        const row = document.createElement('label');
        row.className = 'etk-tf-themes-row';
        row.innerHTML = '<input type="checkbox"><span></span>';
        row.querySelector('span').textContent = n === now ? `${n} (지금 테마)` : n;
        const cb = row.querySelector('input');
        cb.checked = n === now || set.has(n); cb.disabled = n === now;
        cb.addEventListener('change', () => { if (cb.checked) set.add(n); else set.delete(n); });
        row.dataset.name = n.toLowerCase();
        list.append(row);
    }
    pop.querySelector('.etk-tf-themes-find').addEventListener('input', (e) => { const q = e.target.value.trim().toLowerCase(); for (const r of list.children) r.hidden = !!q && !r.dataset.name.includes(q); });
    pop.querySelector('.etk-tf-themes-ok').addEventListener('click', () => { pop.remove(); onDone([...set].filter(n => n !== now)); });
    pop.querySelector('.etk-tf-themes-no').addEventListener('click', () => pop.remove());
    document.body.append(pop);
    const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    pop.style.top = `${r.bottom + 6 + h > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`;
    pop.style.setProperty('--tf-bg', solidTint());
}

export function closeCard() { mode?.card?.remove(); if (mode) { mode.card = null; mode.el = null; } }
export function openCard(el, x, y) {
    if (!mode) return;
    closeCard();
    mode.el = el; mode.group = null;
    const card = document.createElement('div');
    card.className = 'etk-tf-card';
    mode.card = card;
    document.body.append(keepPanels(card));
    drawCard(card, el);
    paintTint();
    if (sheet()) { const q = el.getBoundingClientRect(); if (q.bottom > innerHeight * 0.5) el.scrollIntoView({ block: 'start', behavior: 'instant' }); }
    else placeBeside(card, el, x, y);
}
function entryBySel(sel, el) {
    const tt = themeOpt(true);
    tt.styles ??= [];
    let x = tt.styles.find(y => y.sel === sel);
    if (!x) { x = wireStyle({ sel, label: describe(el), dev: {} }); tt.styles.push(x); }
    x.at = Date.now();
    return x;
}
// 무게: 화면을 읽는 일(크기 · 계산된 스타일)을 카드에 쓰기 전에 모두 끝냄. 쓰고 읽기를 섞으면 읽을 때마다 화면 전체 스타일을 다시 계산해 손을 뗄 때 200ms 넘게 걸렸음
export function drawCard(card, el) {
    const m = measureCard(el);
    drawCardHtml(card, el, m);
    attachCard(card, el, m);
}
/** 조절 칸에 쓸 값 재기(화면 읽기만, 고른 칸을 놓을 자리 mode.placeEl 도 정함) */
function measureCard(el) {
    const t = themeOpt(), r = el.getBoundingClientRect(), cs = getComputedStyle(el), img = /^(IMG|VIDEO|CANVAS|SVG)$/i.test(el.tagName), whatText = describe(el);
    const own = (t.styles || []).find(x => x.sel === selectorFor(el))?.props || {};
    const wide = wideKey(el), space = spaceHint(el, cs), clipped = isClipped(el, cs);
    const floating = /absolute|fixed|sticky/.test(cs.position) || own.unfloat;
    const flex = isFlex(cs);
    const textish = !img && ([...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || el.matches('p, span, q, em, b, i, h1, h2, h3, h4, h5, h6, li, a, label, .mes_text, textarea, input'));
    const sp = sidesOf(cs), list = listOf(el);
    const path = [];
    for (let e = el, i = 0; e && i < 6; e = upOf(e), i++) { if (i === 0 || knownName(e) || e.id) path.unshift(e); }
    // 감싸는 칸 안에 남는 가로 자리: 감싸는 칸이 이 칸에 꼭 맞게 줄어 있으면 왼쪽 · 가운데 · 오른쪽을 눌러도 안 움직였음
    // 크기가 똑같이 겹친 감싸는 칸(화면에선 한 칸)은 하나로 보고, 자리는 그 바깥쪽 칸에 걸음
    const layoutParent = (e) => { let q = e.parentElement; while (q && q !== document.body && getComputedStyle(q).display === 'contents') q = q.parentElement; return q && q !== document.body ? q : null; };
    // 내용 폭(fit-content)으로 줄였을 때의 폭: 원래 폭과 같으면 제 크기가 정해진 칸(사진 등)이라, 감싸는 칸이 옆에 다른 칸을 품고 있어도 그 감싸는 칸째 옮겨야 함
    const fitW = (e) => { const was = [e.style.getPropertyValue('width'), e.style.getPropertyPriority('width')]; e.style.setProperty('width', 'fit-content', 'important'); const w = e.getBoundingClientRect().width; e.style.setProperty('width', was[0], was[1]); return w; };
    let fixedW = null;
    const isFixedW = () => (fixedW ??= Math.abs(fitW(el) - r.width) < 1);
    let pt = el;
    for (let q = layoutParent(pt); q && !SKIP.has(q.tagName) && Math.abs(q.getBoundingClientRect().width - pt.getBoundingClientRect().width) < 1 && (kidsOf(q).length === 1 || isFixedW()); q = layoutParent(pt)) pt = q;
    mode.placeEl = pt;
    const ptOwn = pt === el ? own : (styleEntry(pt, false)?.props || {});
    let room = Infinity, rowFull = false;
    const par = layoutParent(pt), pr = pt.getBoundingClientRect();
    if (par && !ptOwn.place) {
        const pc = getComputedStyle(par), inner = par.clientWidth - (parseFloat(pc.paddingLeft) || 0) - (parseFloat(pc.paddingRight) || 0);
        if (isFlex(pc) && !/column/.test(pc.flexDirection)) { rowFull = true; room = inner - kidsOf(par).reduce((n, k) => n + k.getBoundingClientRect().width, 0); }
        else {
            let w = pr.width;
            if (ptOwn.width == null) w = fitW(pt);
            room = inner - w;
        }
    }
    let alike = 0;
    // 생김새 이름(클래스)이 없는 칸은 이름을 빼면 'div' 같은 태그만 남아 화면의 칸 수천 개가 같은 모양으로 잡혔음 → 자기 클래스가 있을 때만
    if (el.id && [...el.classList].some(c => !STATE.test(c) && !/\d{3,}/.test(c))) { try { alike = document.querySelectorAll(selectorFor(el, true)).length; } catch { alike = 0; } }
    let same = 1;
    try { same = document.querySelectorAll(selectorFor(el)).length || 1; } catch { /* 셀렉터 못 씀 */ }
    const px = (v) => Math.round(parseFloat(v) || 0);
    return { t, r, cs, img, whatText, own, wide, space, clipped, floating, flex, sp, list, path, ptOwn, room, alike, same, px };
}
/** 조절 칸 글 쓰기 */
function drawCardHtml(card, el, { t, r, cs, img, own, wide, space, clipped, floating, flex, sp, list, ptOwn, room, alike, same, px }) {
    // 숫자 칸 하나(바꾼 값은 진하게, × 로 원래대로). 위아래 방향키 · 휠로도 바뀜
    const num = (key, now, unit = 'px', step = 1, title = '') => {
        const v = own[key], set = v != null;
        return `<label class="etk-tf-n ${set ? 'etk-set' : ''}" data-k="${key}" title="${title}"><input type="number" step="${step}" value="${set && v !== 'auto' ? v : now}" ${v === 'auto' ? 'placeholder="자동" data-auto="1"' : ''}>${unit ? `<small>${v === 'auto' ? '' : unit}</small>` : ''}${set ? '<i class="etk-tf-nx" title="원래대로">×</i>' : ''}</label>`;
    };
    // 공간: 안쪽 · 바깥 여백을 나누지 않고 '그쪽 공간' 하나로(화면에선 둘 다 그냥 빈 곳이라). 줄이면 안쪽부터, 늘리면 바깥을
    const spaceRow = (k, label, now) => `<div class="etk-tf-row etk-tf-space" data-s="${k}"><span>${label}</span><input type="range" min="${Math.min(-40, now)}" max="${Math.max(80, now * 2)}" step="1" value="${now}"><b>${now}px</b></div>`;
    // 정해진 범위 안의 값은 끌어서 맞추는 막대로(숫자를 치지 않아도 되게)
    const range = (key, label, now, min, max, step, show) => {
        const v = own[key], set = v != null, cur = set ? v : now;
        return `<div class="etk-tf-row etk-tf-range ${set ? 'etk-set' : ''}" data-k="${key}"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${cur}"><b>${show(cur)}</b>${set ? '<i class="etk-tf-nx interactable" title="원래대로">×</i>' : ''}</div>`;
    };
    const seg = (key, opts2, title) => `<div class="etk-tf-seg" data-k="${key}" title="${title || ''}">${opts2.map(([v, label, icon]) => `<span class="interactable ${(key === 'place' ? ptOwn : own)[key] === v ? 'etk-on' : ''}" data-v="${v}" title="${label}">${icon ? `<i class="fa-solid ${icon}"></i>` : ''}${icon ? '' : label}</span>`).join('')}</div>`;
    card.innerHTML = `
        <div class="etk-tf-card-head">
            <div class="menu_button etk-tf-out" title="감싸는 부분 고르기"><i class="fa-solid fa-arrow-up"></i></div>
            <span class="etk-tf-what"></span>
            <div class="menu_button etk-tf-in" title="안에 있는 부분 고르기"><i class="fa-solid fa-arrow-down"></i></div>
            <div class="etk-tf-x fa-solid fa-xmark interactable" title="닫기"></div>
        </div>
        <div class="etk-tf-path"></div>
        <div class="etk-tf-stack"></div>
        ${space ? `<div class="etk-tf-hint"><span>${space.text}</span><div class="menu_button etk-tf-gokid">${space.button}</div></div>` : ''}
        ${clipped || own.unclip ? `<label class="etk-tf-check etk-tf-warn"><input type="checkbox" data-flag="unclip" ${own.unclip ? 'checked' : ''}> 잘린 내용 보이기 <small>${clipped ? '안의 내용이 잘려 있어요' : ''}</small></label>` : ''}
        ${alike > 1 ? `<div class="etk-tf-alike"><span class="etk-tf-chip interactable ${mode.group === el ? '' : 'etk-on'}" data-g="0">이 부분만</span><span class="etk-tf-chip interactable ${mode.group === el ? 'etk-on' : ''}" data-g="1">같은 모양 ${alike}곳 모두</span></div>` : ''}
        ${same > 1 ? `<div class="etk-tf-same">${el.closest('#chat .mes') ? '모든 메시지의 같은 자리에 적용' : `같은 부분 ${same}곳에 함께 적용`}</div>` : ''}

        <div class="etk-tf-sec">크기와 공간 <small>화면에서 고른 부분의 띠나 손잡이를 드래그해도 돼요</small></div>
        ${wide ? `<div class="etk-tf-wide"></div>` : ''}
        ${list ? `<div class="etk-tf-row etk-tf-dense" title="이 목록에서 되풀이되는 줄들의 위아래 공간을 한꺼번에 줄이거나 늘려요"><span>목록 촘촘하게</span><small>촘촘</small><input type="range" min="-16" max="24" step="1" value="0"><small>넉넉</small></div>` : ''}
        ${spaceRow('v', '위아래 공간', sp.pt + sp.pb + sp.mt + sp.mb)}
        ${spaceRow('h', '양옆 공간', sp.pl + sp.pr + sp.ml + sp.mr)}
        <details class="etk-tf-sides"><summary>한쪽씩 조절</summary>
            ${spaceRow('t', '위', sp.pt + sp.mt)}${spaceRow('b', '아래', sp.pb + sp.mb)}${spaceRow('l', '왼쪽', sp.pl + sp.ml)}${spaceRow('r', '오른쪽', sp.pr + sp.mr)}
        </details>
        <div class="etk-tf-row"><span>크기</span>${wide ? '' : `<span class="etk-tf-auto interactable ${own.width === 'auto' ? 'etk-on' : ''}" data-auto="width" title="폭을 안의 내용에 맞춰요(다시 누르면 원래대로)">폭 내용에 맞추기</span>`}<span class="etk-tf-auto interactable ${own.height === 'auto' ? 'etk-on' : ''}" data-auto="height" title="높이를 안의 내용에 맞춰요(다시 누르면 원래대로)">높이 내용에 맞추기</span>${own.height == null && parseFloat(cs.minHeight) > 0 ? `<small class="etk-tf-minh" title="이 부분은 이 높이보다 작아지지 않게 정해져 있어요. 위아래 공간을 줄이면 같이 낮아져요">최소 ${Math.round(parseFloat(own.minH ?? cs.minHeight))}px</small>` : ''}</div>

        <div class="etk-tf-sec">자리 <small>위쪽 손잡이(<i class="fa-solid fa-up-down-left-right"></i>)를 드래그해서 옮길 수 있어요. 나란히 놓인 것들 사이에선 순서가 바뀌어요</small></div>
        ${room >= 2 || ptOwn.place ? `<div class="etk-tf-row"><div class="etk-tf-seg" data-k="place"><span class="interactable ${ptOwn.place === 'center' ? 'etk-on' : ''}" data-v="center" title="감싸는 부분 안에서 가운데로(다시 누르면 원래대로)"><i class="fa-solid fa-align-center"></i> 가운데 놓기</span></div></div>` : ''}
        <label class="etk-tf-check" title="켜면 손잡이를 드래그할 때 다른 것들 사이에 끼우지 않고, 다른 것 위로 겹쳐 자유롭게 옮겨요(모든 부분 공통)"><input type="checkbox" data-o="freeMove" ${opts().freeMove ? 'checked' : ''}> 겹쳐 놓기</label>
        ${floating ? `<label class="etk-tf-check" title="테마가 다른 것 위에 띄워 둔 부분이에요. 켜면 다른 것들 사이로 들어가서, 위에 뭐가 끼어들어도 밀려나 겹치지 않아요"><input type="checkbox" data-flag="unfloat" ${own.unfloat ? 'checked' : ''}> 겹치지 않게 놓기</label>` : ''}
        ${flex ? range('gap', '안에 있는 것끼리 간격', px(cs.rowGap || cs.gap), 0, Math.max(40, px(cs.rowGap || cs.gap) * 2), 1, (v) => `${v}px`) : ''}

        ${img ? '' : `<div class="etk-tf-sec">글자</div>
        ${range('fontSize', '글자 크기', px(cs.fontSize), 8, Math.max(48, px(cs.fontSize) + 10), 1, (v) => `${v}px`)}
        <label class="etk-tf-check"><input type="checkbox" data-t="noFont" ${t.noFont ? 'checked' : ''}> 테마 글꼴 끄기 <small>이 테마 전체</small></label>`}

        <div class="etk-tf-sec">색</div>
        <div class="etk-tf-color" data-c="color"><span>글자색</span><input type="color" value="${hexOf(own.color || cs.color)}"><i></i><div class="etk-tf-undo1 fa-solid fa-rotate-left interactable ${own.color ? '' : 'etk-off'}" title="원래대로"></div></div>
        <div class="etk-tf-color" data-c="bg"><span>바탕색</span><input type="color" value="${hexOf(own.bg && own.bg !== 'none' ? own.bg : cs.backgroundColor, '#ffffff')}"><div class="menu_button etk-tf-cnone ${own.bg === 'none' ? 'etk-on' : ''}" title="바탕에 칠한 색이나 무늬를 지워요(형광펜 같은 것)">없애기</div><div class="etk-tf-undo1 fa-solid fa-rotate-left interactable ${own.bg ? '' : 'etk-off'}" title="원래대로"></div></div>

        <div class="etk-tf-acts">
            <div class="menu_button" data-how="hide" title="이 부분을 화면에서 숨겨요"><i class="fa-solid fa-eye-slash"></i> 숨기기</div>
            <div class="menu_button" data-how="pass" title="이 부분은 그대로 보이고, 누르면 그 뒤에 가려진 것이 눌려요(버튼을 덮고 있을 때)">뒤에 있는 것 누르기</div>
            <div class="menu_button etk-tf-copy" title="이 부분에서 고친 내용을 다른 테마에도 똑같이 적용해요"><i class="fa-solid fa-layer-group"></i> 다른 테마에도</div>
        </div>
        <details class="etk-tf-more"><summary>더 보기 (투명도, 전체 배율, 줄 간격, 정확한 크기)</summary>
            ${range('opacity', '투명도', Number(cs.opacity), 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`)}
            ${range('zoom', '전체 배율', 1, 0.3, 2.5, 0.05, (v) => `${Math.round(v * 100)}%`)}
            <div class="etk-tf-row"><span>정확한 크기</span>${wide ? '' : num('width', Math.round(r.width), '', 1, '폭')}<span class="etk-tf-x2">×</span>${num('height', Math.round(r.height), 'px', 1, '높이')}</div>
            ${img ? '' : range('lineHeight', '줄 간격', Math.round((parseFloat(cs.lineHeight) / parseFloat(cs.fontSize) || 1.4) * 20) / 20, 0.8, 3, 0.05, (v) => `${v.toFixed(2)}배`)}
        </details>`;
}
/** 조절 칸의 줄마다 듣기 붙이기 */
function attachCard(card, el, { r, own, wide, list, path, ptOwn, space, whatText }) {
    const sel = selectorFor(el);
    // 배치를 바꾸면 고른 칸이 화면 밖으로 밀려나 안 보였음 → 보이게 스크롤(휴대폰은 아래 시트를 피해 위쪽에)
    if (!mode.dragging && card.isConnected) { const q = r, low = sheet() ? card.getBoundingClientRect().top : innerHeight; if (q.bottom < 40 || q.top > low - 20) el.scrollIntoView({ block: sheet() ? 'start' : 'center', behavior: 'instant' }); }
    function move(to) { if (to && !SKIP.has(to.tagName)) { mode.el = to; const r2 = card.getBoundingClientRect(); drawCard(card, to); if (covers(card, to)) placeBeside(card, to, r2.left, r2.top); else place(card, r2.left - 14, r2.top - 14); } }
    const entry = (create) => styleEntry(el, create);
    const save = () => { tidy(); commit(); paintBar(); };
    for (const row of card.querySelectorAll('.etk-tf-space')) {
        const k = row.dataset.s, input = row.querySelector('input'), sides = k === 'v' ? ['t', 'b'] : k === 'h' ? ['l', 'r'] : [k];
        let st = null;
        const begin = () => { if (st) return; remember(); const x = entry(true); minBase(el, x); st = { x, props0: { ...x.props }, base: sidesOf(getComputedStyle(el)), v0: Number(input.value) }; };
        input.addEventListener('pointerdown', begin);
        input.addEventListener('keydown', (e) => { if (e.key.startsWith('Arrow')) begin(); });
        input.addEventListener('input', () => {
            begin();
            const d = Number(input.value) - st.v0, first = sides.length > 1 ? Math.trunc(d / 2) : d;
            for (const key of Object.keys(st.x.props)) delete st.x.props[key];
            Object.assign(st.x.props, st.props0);
            sides.forEach((side, i) => spread(st.x, side, i ? d - first : first, st.base, (k === 'h' || side === 'l' || side === 'r') && !!(ptOwn.place || own.place)));
            fitMinH(st.x);
            row.querySelector('b').textContent = `${input.value}px`;
            save();
        });
        input.addEventListener('change', () => { st = null; drawCard(card, el); });
    }
    // 목록 촘촘하게: 목록 안에서 되풀이되는 줄 모양마다 위아래 공간을 같은 만큼 바꿈(줄 종류마다 따로 고치지 않게)
    card.querySelector('.etk-tf-dense input')?.addEventListener('pointerdown', function () { this._st = null; });
    card.querySelector('.etk-tf-dense input')?.addEventListener('input', function () {
        if (!this._st) { remember(); this._st = rowKinds(list).map(k => { const x = entryBySel(k.sel, k.e); minBase(k.e, x); return { x, props0: { ...x.props }, base: sidesOf(getComputedStyle(k.e)) }; }); }
        const d = Number(this.value), first = Math.trunc(d / 2);
        for (const k of this._st) {
            for (const key of Object.keys(k.x.props)) delete k.x.props[key];
            Object.assign(k.x.props, k.props0);
            spread(k.x, 't', first, k.base); spread(k.x, 'b', d - first, k.base); fitMinH(k.x);
        }
        save();
    });
    card.querySelector('.etk-tf-dense input')?.addEventListener('change', function () { this._st = null; this.value = 0; paintBar(); });
    const shows = { opacity: (v) => `${Math.round(v * 100)}%`, zoom: (v) => `${Math.round(v * 100)}%`, lineHeight: (v) => `${v.toFixed(2)}배`, gap: (v) => `${v}px`, fontSize: (v) => `${v}px` };
    for (const rg of card.querySelectorAll('.etk-tf-range')) {
        const key = rg.dataset.k, input = rg.querySelector('input');
        input.addEventListener('pointerdown', remember);
        input.addEventListener('keydown', (e) => { if (e.key.startsWith('Arrow')) remember(); });
        input.addEventListener('input', () => { const v = Number(input.value); entry(true).props[key] = v; rg.querySelector('b').textContent = shows[key](v); rg.classList.add('etk-set'); save(); });
        rg.querySelector('.etk-tf-nx')?.addEventListener('click', () => { remember(); const x = entry(false); if (x) delete x.props[key]; save(); drawCard(card, el); });
    }
    // 숫자 칸: 바꾸는 즉시 반영. 좌우로 끌면 값이 바뀜(Shift 는 10씩), 그냥 누르면 직접 입력
    for (const n of card.querySelectorAll('.etk-tf-n')) {
        const key = n.dataset.k, input = n.querySelector('input');
        input.addEventListener('focus', () => { remember(); if (key === 'pt' || key === 'pb') minBase(el, entry(true)); });
        input.addEventListener('pointerdown', (e) => {
            if (document.activeElement === input) return;
            const x0 = e.clientX, v0 = Number(input.value) || 0, step = Number(input.step) || 1;
            let scrub = false;
            const mv = (ev) => {
                const dx = ev.clientX - x0;
                if (!scrub && Math.abs(dx) < 4) return;
                if (!scrub) { scrub = true; remember(); if (key === 'pt' || key === 'pb') minBase(el, entry(true)); input.setPointerCapture(e.pointerId); }
                ev.preventDefault();
                input.value = String(Math.round((v0 + Math.round(dx / 3) * step * (ev.shiftKey ? 10 : 1)) * 100) / 100);
                input.dispatchEvent(new Event('input'));
            };
            const up = () => { input.removeEventListener('pointermove', mv); input.removeEventListener('pointerup', up); input.removeEventListener('pointercancel', up); if (scrub) { input.blur(); n.classList.add('etk-set'); } };
            input.addEventListener('pointermove', mv); input.addEventListener('pointerup', up); input.addEventListener('pointercancel', up);
        });

        input.addEventListener('input', () => {
            if (input.value === '' || input.value === '-') return;
            let v = Number(input.value);
            if (!Number.isFinite(v)) return;
            if (/^p[trbl]$|^(width|height|gap|fontSize)$/.test(key)) v = Math.max(0, v);
            const x = entry(true); x.props[key] = v; if (key === 'pt' || key === 'pb') { fitMinH(x); const mh = card.querySelector('.etk-tf-minh'); if (mh && x.props.minH != null) mh.textContent = `최소 ${x.props.minH}px`; } n.classList.add('etk-set'); input.removeAttribute('data-auto'); save();
        });
        n.querySelector('.etk-tf-nx')?.addEventListener('click', (e) => { e.preventDefault(); remember(); const x = entry(false); if (x) { delete x.props[key]; fitMinH(x); } save(); drawCard(card, el); });
    }
    for (const a of card.querySelectorAll('[data-auto]').values()) if (a.classList.contains('etk-tf-auto')) a.addEventListener('click', () => { remember(); const x = entry(true); if (x.props[a.dataset.auto] === 'auto') delete x.props[a.dataset.auto]; else x.props[a.dataset.auto] = 'auto'; save(); drawCard(card, el); });
    // 고르는 칸(자리 · 안쪽 칸 놓기): 다시 누르면 원래대로
    for (const sg of card.querySelectorAll('.etk-tf-seg[data-k]')) for (const o of sg.querySelectorAll('[data-v]')) o.addEventListener('click', () => {
        remember();
        const key = sg.dataset.k, x = key === 'place' ? styleEntry(mode.placeEl || el, true) : entry(true);
        if (key === 'dir') { delete x.props.oneLine; delete x.props.stack; delete x.props.wrap; }
        if (key === 'place') {
            const t2 = mode.placeEl || el, q = t2.getBoundingClientRect(), pp = t2.parentElement, pc = pp && getComputedStyle(pp);
            x.display = getComputedStyle(t2).display;
            if (!x.props.place) { const inner = pp ? pp.clientWidth - (parseFloat(pc.paddingLeft) || 0) - (parseFloat(pc.paddingRight) || 0) : 0; if (inner - q.width < 2) x.props.fit = true; else delete x.props.fit; }
        }
        if (x.props[key] === o.dataset.v) { delete x.props[key]; if (key === 'place') delete x.props.fit; } else x.props[key] = o.dataset.v;
        save(); drawCard(card, el);
    });
    for (const cb of card.querySelectorAll('input[data-flag]')) cb.addEventListener('change', () => { remember(); const x = entry(true); if (cb.checked) x.props[cb.dataset.flag] = true; else delete x.props[cb.dataset.flag]; save(); drawCard(card, el); });
    card.querySelector('.etk-tf-goout')?.addEventListener('click', () => { const up = upOf(mode.placeEl || el); if (up) { mode.trail = el; move(up); } });
    card.querySelector('.etk-tf-gokid')?.addEventListener('click', () => { mode.trail = space.kid; move(space.kid); if (space.kid.id) { mode.group = space.kid; drawCard(card, space.kid); } });
    for (const c of card.querySelectorAll('.etk-tf-alike [data-g]')) c.addEventListener('click', () => { mode.group = c.dataset.g === '1' ? el : null; drawCard(card, el); });
    card.querySelector('.etk-tf-copy')?.addEventListener('click', (e) => {
        const all = opts().themes, now = themeName();
        const has = (n) => (all[n]?.styles || []).some(x => x.sel === sel) || (all[n]?.fixes || []).some(f => f.sel === sel);
        const before = themeList().filter(n => n !== now && has(n));
        pickThemes(e.currentTarget, before, (themes) => {
            remember();
            const mine = (themeOpt().styles || []).find(x => x.sel === sel), fix = (themeOpt().fixes || []).find(f => f.sel === sel);
            for (const n of themeList()) {
                if (n === now) continue;
                const want = themes.includes(n);
                if (!want && !has(n)) continue;
                all[n] ??= {};
                const t2 = all[n];
                t2.styles = (t2.styles || []).filter(x => x.sel !== sel);
                t2.fixes = (t2.fixes || []).filter(f => f.sel !== sel);
                if (want) { if (mine) t2.styles.push(JSON.parse(JSON.stringify(mine))); if (fix) t2.fixes.push({ ...fix }); }
                tidyTheme(n);
            }
            commit(); paintBar();
            toastr.success(themes.length ? `테마 ${themes.length}개에 이 부분에서 고친 내용을 적용했어요.` : '이 부분에서 고친 내용을 다른 테마에서 뺐어요.', 'breeze');
        });
    });
    for (const row of card.querySelectorAll('.etk-tf-color')) {
        const key = row.dataset.c, input = row.querySelector('input'), back = row.querySelector('.etk-tf-undo1'), none = row.querySelector('.etk-tf-cnone');
        const set = (v) => { const x = entry(true); if (v == null) delete x.props[key]; else x.props[key] = v; back.classList.toggle('etk-off', v == null); none?.classList.toggle('etk-on', v === 'none'); save(); };
        input.addEventListener('focus', remember);
        input.addEventListener('pointerdown', remember);
        input.addEventListener('input', () => set(input.value));
        none?.addEventListener('click', () => { remember(); set(none.classList.contains('etk-on') ? null : 'none'); });
        back.addEventListener('click', () => { remember(); set(null); });
    }
    for (const cb of card.querySelectorAll('input[data-o]')) cb.addEventListener('change', () => { if (cb.checked) opts()[cb.dataset.o] = true; else delete opts()[cb.dataset.o]; api.save(); });
    for (const cb of card.querySelectorAll('input[data-t]')) cb.addEventListener('change', () => { remember(); const tt = themeOpt(true); if (cb.checked) tt[cb.dataset.t] = true; else delete tt[cb.dataset.t]; save(); });
    for (const b of card.querySelectorAll('[data-how]')) b.addEventListener('click', () => {
        const target = mode.el || el;
        if (b.dataset.how === 'hide') {
            const r = card.getBoundingClientRect(), grouped = mode.group === target;
            closeCard(); hideEl(target, r.left, r.top, grouped ? selectorFor(target) : null); return;
        }
        remember();
        const sel2 = selectorFor(target), tt = themeOpt(true);
        tt.fixes = [...(tt.fixes || []).filter(f => f.sel !== sel2), { sel: sel2, how: b.dataset.how, label: describe(target), at: Date.now() }];
        tidy(); commit(); closeCard(); paintBar();
    });
    // 채팅 폭 · 패널 폭(실리태번 값)은 그 칸을 골랐을 때 크기 칸 위에
    if (wide) {
        const box = card.querySelector('.etk-tf-wide'), s = SLIDERS[wide], v = valOf(wide), g = shareOf(wide), others = (g?.themes || []).filter(n => n !== themeName()).length;
        box.innerHTML = `<div class="etk-tf-row"><span>${s.label}</span><label class="etk-tf-n ${v ? 'etk-set' : ''}"><input type="number" step="${s.step}" value="${v || s.now(el)}"><small>${s.unit}</small>${v ? '<i class="etk-tf-nx" title="테마대로">×</i>' : ''}</label></div><div class="menu_button etk-tf-scope" title="같은 값을 함께 쓸 다른 테마를 고를 수 있어요. 기본은 지금 테마에만 적용돼요"><i class="fa-solid fa-layer-group"></i> ${others ? `테마 ${others + 1}개가 함께 씀` : '지금 테마만 (같이 쓸 테마 고르기)'}</div>`;
        const input = box.querySelector('input');
        input.addEventListener('focus', remember);
        input.addEventListener('input', () => { const n = Number(input.value); if (Number.isFinite(n) && n > 0) { setScreen(wide, n); commit(); paintBar(); } });
        box.querySelector('.etk-tf-nx')?.addEventListener('click', (e) => { e.preventDefault(); remember(); setScreen(wide, 0); commit(); paintBar(); drawCard(card, el); });
        box.querySelector('.etk-tf-scope').addEventListener('click', (e) => pickThemes(e.currentTarget, shareOf(wide)?.themes || [], (themes) => { remember(); setShare(wide, themes); commit(); paintBar(); drawCard(card, el); }));
        // 채팅 칸을 넓혀도 메시지 안 왼쪽 빈자리(이름 칸을 왼쪽에 두는 테마는 160px 넘게 비워 둠) 때문에 글은 그대로 좁았음 → 모든 메시지의 왼쪽 빈자리도 여기서
        if (wide === 'chat') {
            const SEL = '#chat .mes', mes = [...document.querySelectorAll('#chat .mes')].pop();
            const cur = themeOpt().styles?.find(x => x.sel === SEL)?.props?.pl;
            const now = cur ?? (mes ? Math.round(parseFloat(getComputedStyle(mes).paddingLeft)) || 0 : 0);
            box.insertAdjacentHTML('beforeend', `<div class="etk-tf-row"><span>메시지 왼쪽 빈자리</span><label class="etk-tf-n ${cur != null ? 'etk-set' : ''}"><input type="number" class="etk-tf-mespl" min="0" step="1" value="${now}"><small>px</small>${cur != null ? '<i class="etk-tf-nx etk-tf-mesx" title="테마대로">×</i>' : ''}</label></div>`);
            const pl = box.querySelector('.etk-tf-mespl');
            pl.addEventListener('focus', remember);
            pl.addEventListener('input', () => {
                const n = Number(pl.value); if (!Number.isFinite(n) || n < 0) return;
                const tt = themeOpt(true); tt.styles ??= [];
                let x = tt.styles.find(y => y.sel === SEL);
                if (!x) { x = wireStyle({ sel: SEL, label: '모든 메시지', dev: {} }); tt.styles.push(x); }
                x.props.pl = n; commit(); paintBar();
            });
            box.querySelector('.etk-tf-mesx')?.addEventListener('click', (e) => { e.preventDefault(); remember(); const x = themeOpt(true).styles?.find(y => y.sel === SEL); if (x) delete x.props.pl; tidy(); commit(); paintBar(); drawCard(card, el); });
        }
    }
    card.querySelector('.etk-tf-what').textContent = whatText;
    const pathBox = card.querySelector('.etk-tf-path');
    if (path.length > 1) for (const [i, e] of path.entries()) {
        if (i) pathBox.append(Object.assign(document.createElement('span'), { className: 'etk-tf-sep', textContent: '›' }));
        const chip = Object.assign(document.createElement('span'), { className: `etk-tf-chip interactable${e === el ? ' etk-on' : ''}`, textContent: knownName(e) || (e.id ? `#${e.id}` : e.tagName.toLowerCase()) });
        chip.addEventListener('pointerenter', () => { chip.title ||= describe(e); mode.hover = e; mode.peek = true; });
        chip.addEventListener('pointerleave', () => { mode.peek = false; });
        if (e !== el) chip.addEventListener('click', () => { mode.peek = false; move(e); });
        pathBox.append(chip);
    } else pathBox.remove();
    const stackBox = card.querySelector('.etk-tf-stack');
    const others2 = (mode.stack || []).filter(e => e.isConnected && e !== el && !e.contains(el) && !path.includes(e) && !el.contains(e)).slice(0, 5);
    if (others2.length) {
        stackBox.append(Object.assign(document.createElement('span'), { className: 'etk-tf-stack-label', textContent: '이 자리에 겹친 것' }));
        for (const e of others2) {
            const chip = Object.assign(document.createElement('span'), { className: 'etk-tf-chip interactable', textContent: knownName(e) || (e.id ? `#${e.id}` : e.tagName.toLowerCase()) });
            chip.addEventListener('pointerenter', () => { chip.title ||= describe(e); mode.hover = e; mode.peek = true; });
            chip.addEventListener('pointerleave', () => { mode.peek = false; });
            chip.addEventListener('click', () => { mode.peek = false; mode.trail = e; move(e); });
            stackBox.append(chip);
        }
    } else stackBox.remove();
    const grip = card.querySelector('.etk-tf-what');
    grip.addEventListener('pointerdown', (e) => {
        if (sheet()) return;
        const r2 = card.getBoundingClientRect(), dx = e.clientX - r2.left, dy = e.clientY - r2.top;
        grip.setPointerCapture(e.pointerId);
        const mv = (ev) => { card.style.left = `${Math.max(0, Math.min(ev.clientX - dx, innerWidth - r2.width))}px`; card.style.top = `${Math.max(0, Math.min(ev.clientY - dy, innerHeight - 40))}px`; };
        const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); };
        grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up);
    });
    card.querySelector('.etk-tf-x').addEventListener('click', closeCard);
    const upTo = upOf(el), downTo = downOf(el);
    card.querySelector('.etk-tf-out').addEventListener('click', () => move(upTo));
    card.querySelector('.etk-tf-in').addEventListener('click', () => move(downTo));
    card.querySelector('.etk-tf-out').classList.toggle('disabled', !upTo);
    card.querySelector('.etk-tf-in').classList.toggle('disabled', !downTo);
}

// 테마 맞추기: 숨기기(누른 곳 숨기고 범위 알림 띄우기, 숨긴 목록 넣고 빼기).
import { opts, themeOpt, tidy } from './settings.js';
import { mode, ours } from './session.js';
import { SKIP, hideName, selectorFor } from './element-style.js';
import { upOf } from './element-walk.js';
import { commit, keepPanels, paintBar, paintTint, remember } from './bar.js';

// ── 숨기기: 켜 두면 누르는 곳마다 바로 숨김(고르기처럼 계속 누를 수 있음). 숨긴 뒤 작은 알림에서 범위(이 테마만 · 모든 테마) · 감싼 칸까지 · 다시 보이기.
// 범위 기본: 설정 창 · 양옆 패널 안은 실리태번 화면이라 테마가 바뀌어도 같은 줄이 있어 모든 테마, 그 밖(테마가 꾸민 곳)은 이 테마만
const defaultAll = (el) => !!el.closest('.drawer-content, #left-nav-panel, #right-nav-panel');
const scopeOf = (sel) => ((opts().hideAll || []).some(f => f.sel === sel) ? 'all' : 'theme');
function dropHide(sel) {
    const o = opts(), t = themeOpt();
    if (o.hideAll) o.hideAll = o.hideAll.filter(f => f.sel !== sel);
    if (t.fixes) t.fixes = t.fixes.filter(f => !(f.sel === sel && f.how === 'hide'));
}
export function addHide(sel, label, all, keep = {}) {
    dropHide(sel);
    const f = { sel, label, at: keep.at || Date.now(), ...(keep.off ? { off: true } : {}) };
    if (all) (opts().hideAll ??= []).push(f);
    else { const t = themeOpt(true); t.fixes = [...(t.fixes || []).filter(x => x.sel !== sel), { ...f, how: 'hide' }]; }
}
// 숨길 칸: 글자 조각(span · small · b)을 누르면 그 글자만 사라지고 체크 칸 · 버튼 프레임이 남아서, 그 줄(label · 버튼)째로. 줄 앞 아이콘(i · svg)도 그 줄로
export function zapTarget(stack) {
    let el = stack[0];
    if (!el) return null;
    if (el.matches('i, svg, svg *') && el.parentElement && !SKIP.has(el.parentElement.tagName)) el = el.closest('svg')?.parentElement || el.parentElement;
    const row = el.parentElement?.closest('label, button, .menu_button, .list-group-item');
    if (row && /^(SPAN|SMALL|B|STRONG|EM|I|INPUT|SELECT)$/.test(el.tagName) && !el.closest('#chat .mes_text')) el = row;
    return el;
}
const tooBig = (el) => { const r = el.getBoundingClientRect(); return SKIP.has(el.tagName) || el.matches('#sheld, #chat, #form_sheld') || r.width * r.height > innerWidth * innerHeight * 0.6; };
// 메시지 본문(메시지 · 안쪽 · 글)은 숨기지 않음: 테마가 시간 · 버튼을 안 보이게 해 둔 자리를 누르면 그 밑의 메시지 안쪽이 잡혀 모든 메시지 글이 사라졌음
// 글 안에 정규식으로 넣은 상태창 같은 칸(div · details 등)은 숨길 수 있게 둠
const isMesBody = (el) => el.matches('#chat .mes, #chat .mes_block, #chat .mes_text, #chat .mes_text > :not(div, details, section, table, iframe, img, figure)');
// 메시지 밖은 누른 그 칸 하나만: 모양(태그 · 클래스) 셀렉터는 같은 형식 줄(체크 칸 줄 등)에 모두 걸려 설정 줄이 한꺼번에 사라짐 →
// 안에 든 고유 이름(id) · 번역 키(data-i18n, 언어가 바뀌어도 같음)로 집고, 없으면 가까운 이름 있는 칸에서 몇 번째인지로. 메시지 안은 모든 메시지에 같이
function oneSel(el) {
    if (el.closest('#chat .mes')) return selectorFor(el);
    if (el.id && !/^\d/.test(el.id)) return `#${CSS.escape(el.id)}`;
    const only = (q) => { try { const m = document.querySelectorAll(q); return m.length === 1 && m[0] === el; } catch { return false; } };
    const base = selectorFor(el);
    if (only(base)) return base;
    for (const k of [...el.querySelectorAll('[id]')].slice(0, 5)) if (!/^\d/.test(k.id) && only(`${base}:has(#${CSS.escape(k.id)})`)) return `${base}:has(#${CSS.escape(k.id)})`;
    const key = (e) => `[data-i18n="${e.getAttribute('data-i18n').replace(/["\\]/g, '\\$&')}"]`;
    if (el.hasAttribute('data-i18n') && only(`${base}${key(el)}`)) return `${base}${key(el)}`;
    for (const k of [...el.querySelectorAll('[data-i18n]')].slice(0, 5)) if (only(`${base}:has(${key(k)})`)) return `${base}:has(${key(k)})`;
    const path = [];
    let e = el;
    for (; e && e !== document.body && !(e.id && !/^\d/.test(e.id)); e = e.parentElement) path.unshift(`${e.tagName.toLowerCase()}:nth-child(${[...e.parentElement.children].indexOf(e) + 1})`);
    const q = (e && e !== document.body ? `#${CSS.escape(e.id)} > ` : 'body > ') + path.join(' > ');
    return only(q) ? q : base;
}
export function hideEl(el, x, y, sel) {
    if (!el || !mode) return;
    if (isMesBody(el)) { zapChip({ x, y, msg: '메시지 글은 숨길 수 없어요. 시간이나 버튼처럼 글 주변에 있는 것을 눌러 주세요.' }); return; }
    if (tooBig(el)) { zapChip({ x, y, msg: '화면 대부분을 차지하는 부분이라 숨기지 않았어요.' }); return; }
    remember();
    sel ??= oneSel(el);
    const z = { el, sel, label: hideName(el), x, y };
    addHide(sel, z.label, defaultAll(el));
    tidy(); commit(); paintBar();
    zapChip(z);
}
export function closeZapChip() { if (!mode?.zapChip) return; mode.zapChip.remove(); mode.zapChip = null; }
function zapChip(z) {
    closeZapChip();
    const c = document.createElement('div');
    c.className = 'etk-tf-zap';
    mode.zapChip = c;
    const draw = () => {
        if (!z.sel) { c.innerHTML = `<div class="etk-tf-zap-head"><small></small><div class="etk-tf-list-x fa-solid fa-xmark interactable" title="닫기"></div></div>`; c.querySelector('small').textContent = z.msg; }
        else {
            const all = scopeOf(z.sel) === 'all', up0 = z.el && upOf(z.el), up = up0 && !tooBig(up0) && !isMesBody(up0) ? up0 : null;
            let n = 0;
            try { n = [...document.querySelectorAll(z.sel)].filter(e => !ours(e)).length; } catch { /* 셀렉터가 깨진 경우 */ }
            c.innerHTML = `<div class="etk-tf-zap-head"><b></b><div class="etk-tf-list-x fa-solid fa-xmark interactable" title="닫기"></div></div>
                <div class="etk-tf-seg">${[['theme', '이 테마만'], ['all', '모든 테마']].map(([v, l]) => `<span class="interactable ${(v === 'all') === all ? 'etk-on' : ''}" data-v="${v}">${l}</span>`).join('')}</div>
                <small class="etk-tf-zap-n">${n > 1 ? `같은 부분 ${n}곳이 함께 숨겨졌어요` : '숨긴 것은 고친 것 목록에서 다시 보이게 할 수 있어요'}</small>
                <div class="etk-tf-zap-acts"><div class="menu_button etk-tf-zap-up ${up ? '' : 'disabled'}" title="이 부분을 감싼 더 큰 부분을 숨겨요(줄 전체 등)"><i class="fa-solid fa-up-right-and-down-left-from-center"></i> 감싼 부분까지</div><div class="menu_button etk-tf-zap-back" title="숨긴 것을 다시 보이게 해요"><i class="fa-solid fa-eye"></i> 다시 보이기</div></div>`;
            c.querySelector('b').textContent = `'${z.label}' 숨김`;
            for (const o of c.querySelectorAll('.etk-tf-seg [data-v]')) o.addEventListener('click', () => {
                if ((o.dataset.v === 'all') === (scopeOf(z.sel) === 'all')) return;
                remember();
                const old = [...(opts().hideAll || []), ...(themeOpt().fixes || [])].find(f => f.sel === z.sel);
                addHide(z.sel, z.label, o.dataset.v === 'all', old);
                tidy(); commit(); paintBar(); draw();
            });
            c.querySelector('.etk-tf-zap-up').addEventListener('click', () => {
                const p = up;
                if (!p) return;
                remember();
                const all2 = scopeOf(z.sel) === 'all';
                dropHide(z.sel);
                Object.assign(z, { el: p, sel: oneSel(p), label: hideName(p) });
                addHide(z.sel, z.label, all2);
                tidy(); commit(); paintBar(); draw();
            });
            c.querySelector('.etk-tf-zap-back').addEventListener('click', () => { remember(); dropHide(z.sel); tidy(); commit(); paintBar(); closeZapChip(); });
        }
        c.querySelector('.etk-tf-list-x').addEventListener('click', closeZapChip);
    };
    draw();
    document.body.append(keepPanels(c));
    paintTint();
    // 누른 자리 옆(아래, 모자라면 위). 막대와 겹치지 않게
    const w = c.offsetWidth, h = c.offsetHeight, br = mode.bar.getBoundingClientRect(), low = br.top > innerHeight / 2;
    const ceil = low ? 8 : br.bottom + 8, floor = low ? br.top - 8 : innerHeight - 8;
    const top = z.y + 14 + h <= floor ? z.y + 14 : z.y - 14 - h;
    c.style.left = `${Math.max(8, Math.min(z.x + 14, innerWidth - w - 8))}px`;
    c.style.top = `${Math.max(ceil, Math.min(top, floor - h))}px`;
}

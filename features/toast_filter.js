// 겹침: 다른 쪽이 먼저 알림을 걸러 막거나 CSS 로 숨기면 쉼(lib/rest-once.js restIfOther, 아래 겹침 감지)
// 자꾸 뜨는 알림 숨기기.
// 알림이 뜰 때마다 최근 것 60개까지 기억해 두었다가(메모리에만 — 새로고침하면 비워짐), 설정 창에서 ‘최근에 뜬 알림’ 목록으로 보여 준다.
// 거기서 숨기기를 누르면 그 알림의 제목(없으면 내용 앞부분)을 차단 글귀로 적어 두고, 제목이나 내용에 그 글귀가 든 알림은 띄우지 않는다.
// 숫자는 빼고 견준다: 걸린 시간, 개수처럼 숫자만 바뀌는 알림도 한 번 숨기면 다 숨는다.
// 실리태번이 화면 언어로 번역해 띄우는 알림도 걸리게, 차단 글귀의 번역문도 같이 견준다.
// 겹침 감지(알림이 뜰 때만):
//   ① 우리가 막지 않았는데 우리 아래 겹(우리보다 먼저 알림 함수를 감싼 쪽)이 빈 묶음이나 undefined 를 돌려주면 다른 쪽이 알림을 숨김 → 쉼.
//      누가는 그 아래 함수의 글(lib/who.js fromSource), 실리태번 원래 함수면 아님
//   ② 뜬 알림이 사람 손 없이 CSS 로 바로 숨겨지면(display none) → 쉼, 누가는 그 규칙의 시트(styledBy)
//   우리 위 겹이 알림 함수 부름 자체를 삼키면 우리 함수가 안 불려 흔적이 없어 판정 못 함.
//   실리태번 안 확장이나 breeze 는 실리 기본으로 봄
import { wrapMethod } from '../lib/wrap.js';
import { fromSource, styledBy } from '../lib/who.js';
import { restOnce } from '../lib/rest-once.js';

const KINDS = ['info', 'success', 'warning', 'error'];
const KEEP = 60;
let api = null, recent = [], redraw = null;
const resting = restOnce(() => api);
const wraps = [];
const restSame = (saw, who) => resting.restIfOther('same', { saw, who });
// 뜬 알림이 나타나는 움직임(0.25초)이 끝난 뒤에도 CSS 로 숨겨져 있으면 그 규칙의 주인
function checkHidden(el) {
    setTimeout(() => {
        if (resting.on || !el?.isConnected || getComputedStyle(el).display !== 'none' || el.style.display === 'none') return;
        styledBy(el, 'display', v => v === 'none').then(who => restSame('뜬 알림을 다른 쪽 CSS가 바로 숨겨요(다른 쪽도 알림을 걸러요)', who)).catch(() => {});
    }, 400);
}

// 알림 글을 한 줄로: 줄마다 · 칸마다 나뉜 글 사이에 띄어쓰기를 넣고(안 넣으면 글이 붙어 버림), 누르는 글(되돌리기 같은 밑줄 · 링크 · 버튼)은 뺌
const plain = (v) => {
    const d = document.createElement('div');
    d.innerHTML = String(v ?? '');
    d.querySelectorAll('u, a, button').forEach(el => el.remove());
    const parts = [];
    const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) parts.push(w.currentNode.nodeValue);
    return parts.join(' ').replace(/\s+/g, ' ').trim();
};
const phrases = () => (api.options().phrases ??= []);
// 실리태번은 알림을 영어 원문으로 받아 화면 언어로 바꿔 띄워서, 적어 둔 글귀가 영어일 수 있음 — 목록에는 화면 언어로 보여 줌
const inUiLang = (text) => { try { const tr = api.ctx().t([text]); return tr && tr !== text ? tr : text; } catch { return text; } };

// 목록에 보일 첫 줄: 줄바꿈 · 칸이 나뉜 곳에서 끊어 맨 앞 줄만(여러 줄 알림의 오류 내용 · 안내가 한 줄로 길게 이어졌음). 숨기는 기준은 그대로 전체 글
const firstLine = (v) => {
    const d = document.createElement('div');
    d.innerHTML = String(v ?? '');
    d.querySelectorAll('u, a, button').forEach(el => el.remove());
    d.querySelectorAll('br').forEach(el => el.replaceWith('\n'));
    d.querySelectorAll('div, p, li, small').forEach(el => el.append('\n'));
    const parts = [];
    const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) parts.push(w.currentNode.nodeValue);
    return parts.join(' ').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).find(Boolean) || '';
};

// 숨길 글귀: 제목이 있으면 ‘제목 + 내용 첫 줄’ 두 조각(줄바꿈으로 이음) — 제목만 적으면 제목이 같은 다른 알림(다른 오류 내용)까지 숨었음
const phraseOf = (title, line, message = '') => (title ? `${title}\n${String(line || '').slice(0, 60)}`.trim() : String(message).slice(0, 40));
// 숫자만 다른 알림은 같은 알림으로 봄: 견줄 때 숫자(3, 1.25, 12:30 같은 묶음)를 # 하나로 바꿔서
// 까닭: 2026-12-09 사용자 '같은 종류 알림은 다 숨기게, 블루레몬에이드의 로딩시간 알려주는거 숨겨도 매번 시간이 달라서 매번 떠'
const shape = (s) => String(s ?? '').replace(/\d+(?:[.,:]\d+)*/g, '#');
const samePhrase = (a, b) => shape(a) === shape(b);
const addPhrase = (p) => { if (!phrases().some(x => samePhrase(x, p))) phrases().push(p); };
function blocked(title, message) {
    const text = shape(`${title}\n${message}`);
    const t = api.ctx().t;
    const has = (part) => { if (text.includes(shape(part))) return true; try { const tr = t([part]); return !!tr && tr !== part && text.includes(shape(tr)); } catch { return false; } };
    return phrases().some(p => { const parts = p.split('\n').map(x => x.trim()).filter(Boolean); return parts.length > 0 && parts.every(has); });
}
const shownPhrase = (p) => p.split('\n').map(x => x.trim()).filter(Boolean).map(inUiLang).join(': ');

function remember(kind, title, message, line = message) {
    const key = shape(`${title}\n${message}`).slice(0, 120);   // 숫자만 다른 알림은 한 줄로 묶어 셈(글은 마지막에 뜬 것으로)
    const hit = recent.find(r => r.key === key);
    if (hit) { hit.count++; hit.at = Date.now(); Object.assign(hit, { title, message, line }); } else recent.unshift({ key, kind, title, message, line, count: 1, at: Date.now() });
    recent.sort((a, b) => b.at - a.at);
    recent.length = Math.min(recent.length, KEEP);
    redraw?.();
}

export function start(a) {
    api = a;
    if (!window.toastr) return;
    for (const kind of KINDS) {
        const w = wrapMethod(toastr, kind, (orig) => function (message, title, options) {
            if (!w.active() || resting.on) return orig.apply(this, arguments);   // 꺼진 채 남아 있거나 쉬는 동안은 그냥 지나가게
            const tt = plain(title), mm = plain(message);
            // 숨긴 알림도 빈 알림 묶음을 돌려줌 — 아무것도 안 돌려주면 그 알림을 지우려고 부르는 toastr.clear(알림)이 toastr.clear() 가 되어 떠 있는 알림을 전부 지웠음
            if (blocked(tt, mm)) return $();
            remember(kind, tt, mm, firstLine(message));
            const $t = orig.apply(this, arguments);
            if (!$t || !$t[0]) fromSource(orig).then(who => restSame('breeze가 막지 않은 알림을 다른 쪽이 먼저 걸러서 띄우지 않았어요', who)).catch(() => {});
            else checkHidden($t[0]);
            addHideButton($t, tt, mm, firstLine(message));
            return $t;
        });
        wraps.push(w);
    }
}

// 알림창 오른쪽 아래 작은 ‘숨기기’ — 설정 창을 열어 그 알림이 다시 뜨길 기다리지 않고, 뜬 그 자리에서 다음부터 안 뜨게
function addHideButton($t, tt, mm, line) {
    const el = $t?.[0];
    if (!el || el.querySelector('.etk-toast-hide') || api.options().toastButton === false) return;   // 숨길 알림이 더 없으면 설정에서 버튼을 끌 수 있음
    const phrase = phraseOf(tt, plain(line), mm);
    if (!phrase) return;
    const btn = document.createElement('div');
    btn.className = 'etk-toast-hide fa-solid fa-eye-slash';
    btn.title = '이 알림 다음부터 안 띄우기';
    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        addPhrase(phrase);
        api.save(); redraw?.();
        toastr.clear($t);
    });
    el.append(btn);
    requestAnimationFrame(() => alignUnderClose(el, btn));
}

// 숨기기 버튼을 × 아래 같은 세로줄로: × 자리는 테마마다 달라(오른쪽 여백 · 안쪽 여백) 고정 값으로는 어긋났음. × 가 없으면 원래 자리
function alignUnderClose(el, btn) {
    const x = el.querySelector(':scope > .toast-close-button');
    if (!x || !btn.isConnected) return;
    const box = el.getBoundingClientRect(), xr = x.getBoundingClientRect(), br = btn.getBoundingClientRect();
    if (!xr.width || !br.width) return;
    btn.style.right = `${Math.round(box.right - (xr.left + xr.width / 2) - br.width / 2)}px`;
}

// 우리 뒤에 다른 확장이 알림 띄우기를 또 감쌌으면 우리 것만 빼낼 수 없음: 무조건 원래 것으로 되돌리면 그 확장이 감싼 것까지 지워짐.
// 그럴 땐 그대로 두고 그냥 지나가게만 하고 false 를 돌려줌(새로고침해야 완전히 빠짐)
export function stop() {
    redraw = null;
    return wraps.splice(0).map(w => w.unwrap()).every(Boolean);
}

export function options(box, a) {
    api ??= a;
    const render = () => {
        if (!box.isConnected) { redraw = null; return; }
        box.innerHTML = '<label class="checkbox_label"><input type="checkbox" class="etk-toast-btn-on"><span>알림에 숨기기 버튼 띄우기</span></label><div class="etk-sub">최근에 뜬 알림</div><small>알림 오른쪽 아래 눈 모양이나 여기서 ‘숨기기’를 누르면 다음부터 안 떠요.</small><div class="etk-toast-recent"></div><div class="etk-sub">숨긴 알림</div><div class="etk-toast-hidden"></div>';
        const rec = box.querySelector('.etk-toast-recent');
        const shown = recent.filter(r => !blocked(r.title, r.message));
        if (!shown.length) rec.innerHTML = '<div class="etk-empty-line">아직 없어요. 알림이 뜬 뒤 다시 열면 보여요.</div>';
        for (const r of shown) {
            const row = document.createElement('div');
            row.className = 'etk-flex etk-toast-row';
            row.innerHTML = '<span></span><div class="menu_button"><i class="fa-solid fa-eye-slash"></i> 숨기기</div>';
            const name = [r.title, r.line ?? r.message].filter(Boolean).map(inUiLang).join(': ');
            const span = row.querySelector('span');
            span.textContent = name + (r.count > 1 ? ` (${r.count}번)` : r.count === 0 ? ' (방금 다시 보이게 함)' : '');
            span.title = [r.title, r.message].filter(Boolean).join('\n');   // 마우스를 올리면 알림 글 전체
            row.querySelector('.menu_button').addEventListener('click', () => { addPhrase(phraseOf(r.title, r.line ?? r.message, r.message)); a.save(); render(); });
            rec.append(row);
        }
        const onBox = box.querySelector('.etk-toast-btn-on');
        onBox.checked = api.options().toastButton !== false;
        onBox.addEventListener('change', () => { api.options().toastButton = onBox.checked; a.save(); });
        const hid = box.querySelector('.etk-toast-hidden');
        if (!phrases().length) hid.innerHTML = '<div class="etk-empty-line">아직 없어요.</div>';
        phrases().forEach((p, i) => {
            const row = document.createElement('div');
            row.className = 'etk-flex etk-toast-row';
            row.innerHTML = '<span></span><div class="menu_button"><i class="fa-solid fa-eye"></i> 다시 보이기</div>';
            row.querySelector('span').textContent = shownPhrase(p);
            row.querySelector('.menu_button').addEventListener('click', () => {
                phrases().splice(i, 1); a.save();
                // 다시 보이게 한 알림은 위 ‘최근에 뜬 알림’에 바로 올려 둠 — 마음이 바뀌면 그 알림이 다시 뜰 때까지 기다리지 않고 바로 숨길 수 있게
                if (!recent.some(r => samePhrase(phraseOf(r.title, r.line ?? r.message, r.message), p))) { const [title, line = ''] = p.split('\n'); recent.unshift({ key: shape(`${p}\n`), kind: 'info', title: line ? title : '', message: line || title, line: line || title, count: 0, at: Date.now() }); }
                render();
            });
            hid.append(row);
        });
    };
    redraw = render;
    render();
}

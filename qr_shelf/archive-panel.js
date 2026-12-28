// QR 기록 창: 이 채팅의 QR 기록과 채팅에 남긴 QR 답을 넘겨 보고 고치고 내보냄(정규식 · 번역 · 프런트엔드 보기 포함)
// 나눠 둔 파일: archive-render.js(답 그리기), archive-views.js(목록과 자세히 보기 화면)
import { esc } from '../lib/util.js';
import { ctx, el, displayText } from './state.js';
import { dropPage, mesElement, restoreEntry } from './messages.js';
import { panelHeight, PHONE, dragToClose, edgeHeight } from './drawer.js';
import { taggedChatItems, copyText, exportItemsText } from './transfer.js';
import {
    htmlToText, downloadText, entryPages, askStamp, setLineMode, loadHiddenRes, forgetHiddenRes,
} from './archive-render.js';
import {
    archivePanelHtml, panelLineView, panelAnswerBody, panelLineDetail, panelChatView, panelAnswerJump,
} from './archive-views.js';
export { entryPages, pageInputs, loadHiddenRes, withoutHidden, keepEntryRegex } from './archive-render.js';
export { dropPage } from './messages.js';

/** 여러 개 지우기에서 끌어서 고르기(마우스 끌기, 손가락 길게 누른 뒤 끌기) */
function bindPanelPickDrag(P) {
    const { list, picked } = P;
    // ── 여러 개 지우기: 끌어서 고르기 ──
    // 사진 앱처럼 지나간 카드를 한꺼번에 고르고, 이미 고른 카드에서 시작하면 한꺼번에 푼다. 처음 카드와 지금 카드 사이만 바뀌고,
    // 되돌아오면 벗어난 카드는 끌기 전 상태로 돌아간다. 마우스는 누른 채 끌면 바로. 손가락은 목록을 위아래로 넘기는 손짓과 겹치지 않게
    // 체크 자리에서 시작하거나, 카드를 길게 누른 뒤 끌 때만(Gmail · 사진 앱과 같은 길). 목록 위 · 아래 끝에 닿으면 저절로 넘어간다.
    const paintPick = (card, on) => {
        card.classList.toggle('picked', on);
        const icon = card.querySelector('.qln-pick');
        if (icon) icon.className = `qln-pick fa-${on ? 'solid fa-square-check' : 'regular fa-square'}`;
    };
    const dragPick = { on: false, swallow: false, start: -1, cur: -1, add: true, before: null, y: 0, raf: 0, timer: 0 };
    const pickCards = () => [...list.querySelectorAll('.qln-card2[data-i]')];
    const cardAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('#qsp_line .qln-card2[data-i]') ?? null;
    const dragTo = card => {
        if (!card) return;
        const cards = pickCards(), at = cards.indexOf(card);
        if (at < 0 || at === dragPick.cur) return;
        dragPick.cur = at;
        const [a, b] = dragPick.start < at ? [dragPick.start, at] : [at, dragPick.start];
        cards.forEach((cd, k) => {
            const en = P.stops[Number(cd.dataset.i)]?.en;
            if (!en) return;
            const on = k >= a && k <= b ? dragPick.add : dragPick.before.has(en);
            if (on) picked.add(en); else picked.delete(en);
            if (cd.classList.contains('picked') !== on) paintPick(cd, on);
        });
        P.updatePick();
    };
    const EDGE = 48;
    const autoScroll = () => {
        dragPick.raf = 0;
        if (!dragPick.on) return;
        const r = list.getBoundingClientRect();
        const speed = dragPick.y < r.top + EDGE ? -Math.ceil((r.top + EDGE - dragPick.y) / 4) : dragPick.y > r.bottom - EDGE ? Math.ceil((dragPick.y - r.bottom + EDGE) / 4) : 0;
        if (!speed) return;
        list.scrollTop += speed;
        dragTo(cardAt(r.left + r.width / 2, Math.min(Math.max(dragPick.y, r.top + 4), r.bottom - 4)));
        dragPick.raf = requestAnimationFrame(autoScroll);
    };
    const dragMove = (x, y) => {
        dragPick.y = y;
        dragTo(cardAt(x, y));
        if (!dragPick.raf) dragPick.raf = requestAnimationFrame(autoScroll);
    };
    const beginDrag = (card, immediate) => {
        const cards = pickCards();
        dragPick.start = cards.indexOf(card);
        if (dragPick.start < 0) return false;
        const en = P.stops[Number(card.dataset.i)]?.en;
        dragPick.add = !picked.has(en);
        dragPick.before = new Set(picked);
        dragPick.cur = -1;
        dragPick.on = true;
        list.classList.add('qln-dragging');
        if (immediate) { dragTo(card); dragPick.swallow = true; }
        return true;
    };
    const endDrag = () => {
        clearTimeout(dragPick.timer);
        if (!dragPick.on) return;
        dragPick.on = false;
        cancelAnimationFrame(dragPick.raf); dragPick.raf = 0;
        list.classList.remove('qln-dragging');
        setTimeout(() => { dragPick.swallow = false; }, 350);   // 손을 뗀 뒤 누름이 안 오는 경우(다른 카드에서 뗌)에도 다음 누름은 살림
    };
    // 마우스: 누른 채 다른 카드로 넘어가면 끌기
    list.addEventListener('pointerdown', e => {
        if (!P.picking || e.pointerType === 'touch' || e.button !== 0) return;
        const card = e.target.closest('.qln-card2[data-i]');
        if (!card) return;
        e.preventDefault();   // 끄는 동안 글자가 골라지지 않게
        let begun = false;
        const move = ev => {
            if (!begun) { const over = cardAt(ev.clientX, ev.clientY); if (!over || over === card) return; begun = beginDrag(card, true); dragPick.swallow = true; }
            if (begun) dragMove(ev.clientX, ev.clientY);
        };
        const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); endDrag(); };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
    });
    // 손가락: 체크 자리에서 시작하면 바로, 그 밖은 길게 누른 뒤(그 전에 움직이면 보통 넘기기)
    // touchmove 는 늘 붙여 둔다(손을 댄 뒤에 붙이면 브라우저가 이미 넘기기로 정해 막을 수 없었음)
    const HOLD_MS = 350, SLOP = 8;
    const touch = { card: null, x: 0, y: 0, armed: false };
    list.addEventListener('touchstart', e => {
        touch.card = null;
        if (!P.picking || e.touches.length !== 1) return;
        const card = e.target.closest('.qln-card2[data-i]');
        if (!card) return;
        const t = e.touches[0];
        Object.assign(touch, { card, x: t.clientX, y: t.clientY, armed: !!e.target.closest('.qln-pick') });
        if (!touch.armed) dragPick.timer = setTimeout(() => { touch.armed = true; beginDrag(card, true); navigator.vibrate?.(10); }, HOLD_MS);
    }, { passive: true });
    list.addEventListener('touchmove', e => {
        if (!touch.card) return;
        const t = e.touches[0];
        if (!touch.armed) { if (Math.hypot(t.clientX - touch.x, t.clientY - touch.y) > SLOP) { clearTimeout(dragPick.timer); touch.card = null; } return; }
        e.preventDefault();   // 고르는 동안은 목록이 손을 따라 넘어가지 않게(끝에 닿으면 저절로 넘김)
        if (!dragPick.on) beginDrag(touch.card, true);
        dragMove(t.clientX, t.clientY);
    }, { passive: false });
    const touchEnd = () => { touch.card = null; endDrag(); };
    list.addEventListener('touchend', touchEnd);
    list.addEventListener('touchcancel', touchEnd);
    list.addEventListener('contextmenu', e => { if (P.picking && e.target.closest('.qln-card2[data-i]')) e.preventDefault(); });   // 길게 누를 때 뜨는 메뉴 막기
    Object.assign(P, { dragPick, paintPick });
}

/** 목록 누르기: 카드를 열거나, 고르는 중이면 체크 */
function bindPanelListClick(P) {
    const { items, list, detail, picked } = P;
    const markSel = row => {
        for (const x of list.querySelectorAll('.qln-card2.sel, .qln-ev.qr.sel, .qln-crow.sel')) x.classList.remove('sel');
        row.classList.add('sel');
        row.closest('.qln-ev.qr')?.classList.add('sel');
    };
    list.addEventListener('click', e => {
        const f = e.target.closest('[data-set]');
        if (f) return;
        const crow = e.target.closest('.qln-crow[data-id]');
        if (crow) {
            P.chatSel = Number(crow.dataset.id);
            P.chatPage = Math.max(0, P.chatPages(items.find(x => x.id === P.chatSel) ?? { id: -1 }).findIndex(p => p.k === (items.find(x => x.id === P.chatSel)?.viewIdx ?? 0)));
            markSel(crow);
            detail.scrollTop = 0;
            P.renderChatDetail();
            P.showDetail();
            return;
        }
        const row = e.target.closest('.qln-card2[data-i]');
        if (!row) return;
        if (P.picking) {
            if (P.dragPick.swallow) { P.dragPick.swallow = false; return; }   // 끌기로 이미 고름: 손을 뗄 때 오는 누름은 버림
            const en = P.stops[Number(row.dataset.i)]?.en;
            if (!en) return;
            if (picked.has(en)) picked.delete(en); else picked.add(en);
            P.paintPick(row, picked.has(en));
            P.updatePick();
            return;
        }
        P.sel = P.stops[Number(row.dataset.i)]?.en ?? null;
        P.page = 0;
        // 고른 표시만 옮긴다: 목록 전체를 다시 그리면 항목이 많을 때 누를 때마다 멈췄다.
        // 맨 위로 되돌리기는 새 글을 넣기 전에(넣은 뒤에 하면 새 글 배치를 그 자리에서 다시 재야 해서 느림)
        markSel(row);
        detail.scrollTop = 0;
        P.renderDetail();
        P.showDetail();
    });
    Object.assign(P, { markSel });
}

// 상세의 답 하나 지우기(되돌리기 알림 포함)
async function detailDelOne(P, s, c, store) {
    const pages = entryPages(s.en);
    const pg = pages[P.page];
    if (!pg) return;
    const last = pages.length <= 1;
    const ok = await c.Popup.show.confirm(last ? '마지막 답이에요. 이 기록을 통째로 지울까요?' : `이 답(${P.page + 1}/${pages.length})만 지울까요?`, '지운 뒤에 뜨는 알림을 누르면 되돌릴 수 있어요.');
    if (!ok) return;
    const en = s.en;
    const at = store.indexOf(en);
    const before = structuredClone(en.msgs);
    if (last) store.splice(at, 1);
    else dropPage(en, pg);
    await c.saveMetadata();
    if (last) P.sel = null; else P.page = Math.min(P.page, entryPages(en).length - 1);
    P.render();
    toastr.info('답을 지웠어요.<br><b><u>되돌리기</u></b>', 'QR 책장', {
        timeOut: 10000, extendedTimeOut: 5000, escapeHtml: false,
        onclick: async () => {
            en.msgs = before;
            if (!store.includes(en)) store.splice(Math.min(at, store.length), 0, en);
            await c.saveMetadata();
            if (document.getElementById('qsp_line')) { P.sel = en; P.render(); }
            toastr.success('되돌렸어요.');
        },
    });
}
// 상세의 채팅에 넣기
async function detailRestore(P, s, c, store) {
    // 스와이프가 여러 개인 답: 보고 있는 답만 넣을지, 통째로(보던 답을 펼친 채로) 넣을지 물음
    const pages = entryPages(s.en);
    const pg = pages[P.page] ?? pages[0];
    const n = Array.isArray(pg?.m?.swipes) ? pg.m.swipes.length : 1;
    let pick = null;
    if (pg && n > 1) {
        const r = await c.Popup.show.confirm('채팅에 넣기', `이 답은 스와이프가 ${n}개예요. 보고 있는 답(${pg.k + 1}번째)만 넣을까요, 전부 넣을까요?`, { okButton: '보고 있는 답만', cancelButton: '취소', customButtons: ['전부'] });
        if (r === 1) pick = { msg: pg.m, k: pg.k, only: true };
        else if (r === 2) pick = { msg: pg.m, k: pg.k, only: false };
        else return;
    }
    if (!await restoreEntry(s.en, s.pos, pick)) return;
    c.chatMetadata = ctx().chatMetadata;   // 중간에 넣으면 채팅을 다시 읽어 채팅 정보가 새 객체가 됨
    // 이 답만 넣었고 남은 답이 있으면 그 기록을 그대로 보여 줌
    if (store.includes(s.en)) { P.page = Math.min(P.page, entryPages(s.en).length - 1); P.render(); return; }
    P.sel = null; P.render();
}
/** 보관함 상세 안 버튼(넘기기, 이름 바꾸기, 답 지우기, 채팅에 넣기, 복사, 지우기) */
function bindPanelDetailClick(P) {
    const { c, store, detail } = P;
    detail.addEventListener('click', async e => {
        if (P.view === 'chat') { await P.chatDetailClick(e); return; }
        const s = P.stops.find(x => x.en === P.sel);
        const nav = e.target.closest('[data-nav]')?.dataset.nav;
        if (nav && s) { const n = entryPages(s.en).length; P.page = (P.page + Number(nav) + n) % n; P.renderDetail(); return; }
        const md = e.target.closest('[data-mode]')?.dataset.mode;
        if (md) { setLineMode(md); P.renderDetail(); return; }
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'back') { P.hideDetail(); return; }
        // 긴 답: 답 맨 위 · 맨 아래로
        if (act === 'mesbottom' || act === 'mestop') { P.jumpInAnswer(act === 'mestop'); return; }
        if (!s) return;
        if (act === 'stamp') { askStamp(entryPages(s.en)[P.page]); return; }
        if (act === 'rename') {
            const h = detail.querySelector('.qln-title');
            if (!h || h.querySelector('input')) return;
            const old = s.en.name || '';
            h.innerHTML = `<input class="qln-title-in" value="${esc(displayText(old) || s.en.label || '')}">`;
            const inp = h.querySelector('input');
            inp.focus(); inp.select();
            let done = false;
            const finish = async (keep) => {
                if (done) return; done = true;
                const v = inp.value.trim();
                if (keep && v && v !== (displayText(old) || s.en.label)) { s.en.name = v; await c.saveMetadata(); }
                P.renderList(); P.renderDetail();
            };
            inp.addEventListener('keydown', ev => {
                if (ev.isComposing || ev.keyCode === 229) return;
                if (ev.key !== 'Enter' && ev.key !== 'Escape') return;
                ev.preventDefault();
                ev.stopPropagation();
                finish(ev.key === 'Enter');
            });
            inp.addEventListener('blur', () => finish(true));
            return;
        }
        if (act === 'delone') { await detailDelOne(P, s, c, store); return; }
        if (act === 'jump') await P.jumpTo(s.pos);
        if (act === 'restore') await detailRestore(P, s, c, store);
        if (act === 'export1') P.openExport(e.target.closest('.qln-more'), () => [archiveExportItem(s, P)].filter(Boolean), true);
        if (act === 'del') {
            const ok = await c.Popup.show.confirm('이 QR 기록을 지울까요?', '지운 뒤에 뜨는 알림을 누르면 되돌릴 수 있어요.');
            if (!ok) return;
            const en = s.en, at = store.indexOf(en);
            if (at < 0) return;
            store.splice(at, 1);
            await c.saveMetadata();
            P.sel = null; P.render();
            // 답 하나 지우기, 여러 개 지우기와 같은 되돌리기(지운 자리에 다시 넣음)
            toastr.info('QR 기록을 지웠어요.<br><b><u>되돌리기</u></b>', 'QR 책장', {
                timeOut: 10000, extendedTimeOut: 5000, escapeHtml: false,
                onclick: async () => {
                    if (!store.includes(en)) store.splice(Math.min(at, store.length), 0, en);
                    await c.saveMetadata();
                    if (document.getElementById('qsp_line')) { P.sel = en; P.render(); }
                    toastr.success('되돌렸어요.');
                },
            });
        }
    });
}

/** 탭 · 고르기 상태에 맞춰 창 전체를 다시 그림 */
function panelRender(P) {
    const { store, items, root, main, list, detail, selbar, pickBtn } = P;
    const render = () => {
        root.querySelectorAll('.qln-tabs button').forEach(b => b.classList.toggle('on', b.dataset.view === P.view));
        main.classList.toggle('is-chat', P.view === 'chat');
        root.querySelector('.qln-filters').classList.toggle('qrs-hidden', P.view === 'chat');
        P.hideDetail();
        if (P.view === 'chat') P.picking = false;
        P.closeExport();
        pickBtn.classList.toggle('qln-vacant', P.view === 'chat' || P.picking || !store.length);
        selbar.classList.toggle('qrs-hidden', !P.picking);
        main.classList.toggle('is-picking', P.picking);
        // 상세 칸은 숨겨지기만 하니 그 안 상태창 iframe 을 치워 둔다(돌아오면 renderDetail 이 다시 그림)
        if (P.view === 'chat') {
            // 처음엔 맨 아래(최근) 항목을 골라 둠(휴대폰은 목록부터)
            if (P.chatSel == null && !window.matchMedia('(max-width: 760px)').matches) P.chatSel = items[items.length - 1]?.id ?? null;
            detail.innerHTML = '';
            P.renderChat(); P.renderChatDetail();
            if (!chatShown) { chatShown = true; list.scrollTop = list.scrollHeight; }
            return;
        }
        P.buildStops();
        if (!P.sel || !P.stops.some(s => s.en === P.sel)) P.sel = window.matchMedia('(max-width: 760px)').matches ? null : P.stops[P.stops.length - 1]?.en ?? null;
        P.renderList(); P.renderDetail();
        // 위가 이야기 앞쪽: 처음 열면 맨 아래(최근)가 보이게
        if (!listShown) { listShown = true; list.scrollTop = list.scrollHeight; }
        else list.querySelector('.qln-card2.sel')?.scrollIntoView({ block: 'nearest' });
    };
    let listShown = false, chatShown = false;
    Object.assign(P, { render });
}

/** 보관함 기록 하나를 내보내기 글 형식(taggedChatItems 와 같은 칸)로: 기록 안의 답 하나하나가 변형 하나, 펼친 답은 상세에서 보고 있는 답 */
export function archiveExportItem(s, P) {
    const pages = entryPages(s.en);
    if (!pages.length) return null;
    const shown = s.en === P.sel ? P.page : pages.findIndex(p => p.k === (p.m.swipe_id ?? 0));
    const label = s.en.label ?? null;
    return {
        id: Math.max(0, s.pos),
        name: displayText(s.en.name) || label || 'QR',
        date: pages[0].date ?? '',
        current: Math.min(Math.max(shown, 0), pages.length - 1),
        srcLabel: label,
        sources: pages.map(() => (label ? { label } : null)),
        swipes: pages.map(p => p.text),
        translations: pages.map(p => p.trans),
    };
}

/** 내보내기 칸: 머리 줄 버튼(보이는 답들) · 답 상세 ⋯ 메뉴(그 답 하나) 바로 아래에 펼침 */
function bindExportPanel(P) {
    const { root } = P;
    const expBtn = root.querySelector('.qln-expbtn');
    const pop = root.querySelector('.qln-exp');
    const host = root.querySelector('.qln-pop');
    // 고른 값은 창이 열려 있는 동안 두 자리(목록 전체 · 답 하나)가 같이 씀.
    // 내보낼 목록(list)은 칸을 열 때 한 번 만든다: 칸 밖을 누르면 접히니 열린 동안 목록이 바뀌지 않음
    const exp = { scope: 'current', text: 'orig', anchor: null, list: [], swipes: 0, one: false };
    const seg = (k, v, label) => `<button type="button" data-k="${k}" data-v="${v}" class="${exp[k] === v ? 'on' : ''}" aria-pressed="${exp[k] === v}">${label}</button>`;
    const draw = () => {
        // 답 하나에 스와이프도 하나면 고를 것이 없어 '답' 줄을 뺌
        const scopeRow = exp.one && exp.swipes <= 1 ? ''
            : `<div class="qln-exp-row"><div class="qln-exp-seg">${seg('scope', 'current', exp.one ? '이 답만' : '보이는 답들만')}${seg('scope', 'all', '스와이프 전부')}</div></div>`;
        pop.innerHTML = `${scopeRow}
            <div class="qln-exp-row"><div class="qln-exp-seg">${seg('text', 'orig', '원문')}${seg('text', 'trans', '번역문')}${seg('text', 'both', '둘 다')}</div></div>
            <div class="qln-exp-acts"><button type="button" class="qln-b" data-act="exp-copy"><i class="fa-solid fa-copy"></i> 복사</button><button type="button" class="qln-b" data-act="exp-file"><i class="fa-solid fa-download"></i> txt 저장</button></div>`;
    };
    // 누른 자리 바로 아래, 그 자리의 오른쪽 끝에 맞춤. 좁은 화면에서 왼쪽으로 넘치면 창 안쪽 12px 까지만 밀어 둠
    const place = () => {
        const h = host.getBoundingClientRect(), r = exp.anchor.getBoundingClientRect();
        const most = h.width - pop.offsetWidth - 12;
        pop.style.top = `${Math.round(r.bottom - h.top + 6)}px`;
        pop.style.right = `${Math.round(Math.max(12, Math.min(h.right - r.right, most)))}px`;
    };
    P.closeExport = () => {
        pop.classList.add('qrs-hidden');
        exp.anchor = null;
        expBtn.classList.remove('on');
        expBtn.setAttribute('aria-pressed', 'false');
    };
    /** anchor 아래에 칸을 펼침. getItems 는 내보낼 답 목록을 만드는 함수, one 은 답 하나짜리 */
    P.openExport = (anchor, getItems, one = false) => {
        if (!anchor) return;
        const again = exp.anchor === anchor;
        P.closeExport();
        if (again) return;   // 같은 버튼을 다시 누르면 접기
        if (anchor.tagName === 'DETAILS') anchor.open = false;   // ⋯ 메뉴는 닫고 그 자리에 칸을 폄
        const list = getItems();
        Object.assign(exp, { anchor, list, swipes: list.reduce((n, it) => n + it.swipes.length, 0), one });
        draw();
        pop.classList.remove('qrs-hidden');
        place();
        if (anchor === expBtn) { expBtn.classList.add('on'); expBtn.setAttribute('aria-pressed', 'true'); }
    };
    // 지금 탭에서 보이는 답들(찾기 · 세트 필터를 거친 목록)
    const listItems = () => (P.view === 'chat'
        ? P.shown.map(it => ({ ...it, current: it.viewIdx ?? it.current }))
        : P.stops.map(s => archiveExportItem(s, P)).filter(Boolean));
    expBtn.addEventListener('click', () => P.openExport(expBtn, listItems));
    // 칸 밖을 누르면 접음(머리 줄 버튼은 그 버튼의 누르기가 접기를 맡음)
    root.addEventListener('pointerdown', e => {
        if (!exp.anchor || pop.contains(e.target)) return;
        if (exp.anchor === expBtn && expBtn.contains(e.target)) return;
        P.closeExport();
    }, true);
    const exportText = () => {
        if (!exp.list.length) { toastr.warning('내보낼 답이 없어요.'); return null; }
        return { text: exportItemsText(exp.list, { scope: exp.scope, text: exp.text, htmlToText }), n: exp.list.length };
    };
    pop.addEventListener('click', async e => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.k) { exp[b.dataset.k] = b.dataset.v; draw(); return; }
        if (b.dataset.act !== 'exp-copy' && b.dataset.act !== 'exp-file') return;
        const out = exportText();
        if (!out) return;
        const what = exp.one ? '이 답을' : `답 ${out.n}개를`;
        if (b.dataset.act === 'exp-copy') {
            if (await copyText(out.text)) toastr.success(`${what} 복사했어요.`); else toastr.error('복사하지 못했어요.');
            return;
        }
        const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '_');
        downloadText(`QR답_${stamp}.txt`, out.text);
        toastr.success(`${what} txt 파일로 저장했어요.`);
    });
}

/** 여러 개 지우기 고르기 줄 */
function bindPanelBars(P) {
    const { c, store, selbar, pickBtn, picked } = P;
    const updatePick = () => {
        for (const en of [...picked]) if (!store.includes(en)) picked.delete(en);
        selbar.querySelector('.qln-selcount').textContent = `${picked.size}개 골랐어요`;
        const all = P.stops.length && P.stops.every(s => picked.has(s.en));
        selbar.querySelector('[data-act="sel-all"]').textContent = all ? '전체 선택 풀기' : '보이는 것 전체 선택';
    };
    const setPicking = on => { P.picking = on; picked.clear(); updatePick(); P.render(); };
    pickBtn.addEventListener('click', () => setPicking(true));
    selbar.addEventListener('click', async e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'sel-cancel') setPicking(false);
        if (act === 'sel-all') {
            const all = P.stops.length && P.stops.every(s => picked.has(s.en));
            for (const s of P.stops) { if (all) picked.delete(s.en); else picked.add(s.en); }
            updatePick(); P.renderList();
        }
        if (act === 'sel-del') {
            if (!picked.size) { toastr.info('지울 기록을 먼저 골라 주세요.'); return; }
            const gone = store.map((en, at) => ({ en, at })).filter(x => picked.has(x.en));
            const ok = await c.Popup.show.confirm(`QR 기록 ${gone.length}개를 지울까요?`, '지운 뒤에 뜨는 알림을 누르면 되돌릴 수 있어요.');
            if (!ok) return;
            for (const { en } of gone) store.splice(store.indexOf(en), 1);
            await c.saveMetadata();
            if (picked.has(P.sel)) P.sel = null;
            setPicking(false);
            toastr.info(`${gone.length}개를 지웠어요.<br><b><u>되돌리기</u></b>`, 'QR 책장', {
                timeOut: 10000, extendedTimeOut: 5000, escapeHtml: false,
                onclick: async () => {
                    for (const { en, at } of gone) if (!store.includes(en)) store.splice(Math.min(at, store.length), 0, en);
                    await c.saveMetadata();
                    if (document.getElementById('qsp_line')) P.render();
                    toastr.success('되돌렸어요.');
                },
            });
        }
    });
    Object.assign(P, { updatePick });
}

export function openPanel(startView = null) {
    document.getElementById('qsp_line')?.remove();
    const c = ctx();
    const store = (c.chatMetadata.qrShelfArchive ??= []);
    // 채팅에 남긴 QR: 메시지 번호 작은 것(오래된 것)이 위
    const items = taggedChatItems(c.chat).sort((a, b) => a.id - b.id);
    for (const it of items) it.viewIdx = it.current;
    const closeBtn = '<button class="qln-x" title="닫기" aria-label="닫기"><i class="fa-solid fa-xmark"></i></button>';
    const root = el(archivePanelHtml(items, c, closeBtn));
    // the theme's panel tint is see-through; the window takes the same color, solid, so the chat behind doesn't show
    const tint = String(getComputedStyle(document.documentElement).getPropertyValue('--SmartThemeBlurTintColor')).match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
    if (tint && !document.body.classList.contains('salty')) root.style.setProperty('--qln-bg', `rgb(${tint[1]}, ${tint[2]}, ${tint[3]})`);
    document.body.append(root);
    forgetHiddenRes();   // regexes may have changed since last time
    const search = root.querySelector('.qln-search');
    // 창 안 화면들이 같이 쓰는 것: 칸과, 화면을 오가며 바뀌는 상태(고른 기록, 넘긴 답 등). 화면마다 나눈 함수가 여기에 처리기를 붙임
    const P = {
        c, store, items, root, closeBtn, search,
        main: root.querySelector('.qln-main'),
        list: root.querySelector('.qln-list'),
        detail: root.querySelector('.qln-detail'),
        sub: root.querySelector('.qln-cur small'),
        selbar: root.querySelector('.qln-selbar'),
        pickBtn: root.querySelector('.qln-pickbtn'),
        view: startView === 'chat' && items.length ? 'chat' : 'line',
        sel: null,
        shown: [],
        page: 0,
        // 여러 개 골라 한꺼번에 지우기: 고르는 동안엔 카드를 누르면 열지 않고 체크만
        picking: false,
        picked: new Set(),
        stops: [],   // [{ en, pos }] in story order
        setFilter: '',
        chatSel: null,
        chatPage: 0,
    };
    loadHiddenRes().then(() => {
        if (!root.isConnected) return;
        if (P.view === 'line') P.renderDetail(); else { P.renderChat(); P.renderChatDetail(); }
    });

    const close = () => { root.remove(); document.removeEventListener('keydown', onKey, true); window.removeEventListener('blur', onFrameFocus); };
    const onKey = e => {
        if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229 || e.target.matches?.('.qln-title-in')) return;
        if (document.querySelector('dialog[open]')) return;
        e.stopPropagation();
        close();
    };
    document.addEventListener('keydown', onKey, true);
    P.jumpTo = async (pos) => {
        close();
        try { await c.executeSlashCommandsWithOptions(`/chat-jump ${Math.max(0, pos)}`, { handleParserErrors: true }); }
        catch { mesElement(pos)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    };
    // 그리는 함수만 만들어 붙이는 것(아무것도 그리지 않음)
    panelLineView(P);
    panelAnswerBody(P);
    panelLineDetail(P);
    panelChatView(P);
    panelAnswerJump(P);
    panelRender(P);
    // 처리기를 다는 것: 원래 차례대로(목록 끌기 → 목록 누르기 → 상세 누르기 → 아래 줄)
    bindPanelPickDrag(P);
    bindPanelListClick(P);
    bindPanelDetailClick(P);
    bindExportPanel(P);
    bindPanelBars(P);
    root.querySelectorAll('.qln-tabs button').forEach(b => b.addEventListener('click', () => { P.view = b.dataset.view; P.render(); }));
    root.querySelector('.qln-filters').addEventListener('click', e => {
        const b = e.target.closest('[data-set]');
        if (!b) return;
        P.setFilter = b.dataset.set;
        P.sel = null;
        P.render();
    });
    let t = null;
    search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(P.render, 200); });
    root.addEventListener('click', e => { if (e.target.closest('.qln-x')) close(); });
    // 열린 ⋯ 메뉴(details)는 그 밖을 누르면 닫음: details 는 제 요약 줄을 다시 눌러야만 닫혀 메뉴가 떠 있었다
    const closeMenus = (keep = null) => { for (const d of root.querySelectorAll('details.qln-more[open]')) if (!d.contains(keep)) d.open = false; };
    root.addEventListener('pointerdown', e => closeMenus(e.target), true);
    // 답 본문이 iframe(HTML 카드)이면 그 안 누르기는 이 문서에 오지 않음: 초점이 창 안 iframe 으로 넘어간 것을 보고 메뉴와 내보내기 칸을 닫음
    function onFrameFocus() {
        setTimeout(() => {
            const f = document.activeElement;
            if (f?.tagName !== 'IFRAME' || !root.contains(f)) return;
            closeMenus();
            P.closeExport();
        });
    }
    window.addEventListener('blur', onFrameFocus);
    const pop = root.querySelector('.qln-pop');
    const popSize = panelHeight(pop, 'record', () => Math.round(window.innerHeight - (matchMedia(PHONE).matches ? 0 : 32)));
    dragToClose(pop, '.qln-top', close, { height: popSize });
    edgeHeight(pop, popSize, { centered: true });
    root.querySelector('.qln-backdrop').addEventListener('click', close);
    P.render();
}

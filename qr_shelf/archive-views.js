// QR 기록 창의 뼈대와 화면들: 줄 목록, 답 본문, 자세히, 채팅 보기, 답 안에서 찾아가기
import { dressFonts, drawTranslation } from '../translator/api.js';
import { esc } from '../lib/util.js';
import { ctx, el, displayText, S } from './state.js';
import { textHas } from './drawer.js';
import { paintSaved } from './marks.js';
import {
    htmlToText, makePlacer, entryPages, answerNameHtml, askStamp, inputsBlockHtml, pageInputs, shortDate, lineMode,
    setLineMode, HTML_BLOCK_RE, pairInline, withoutHidden, keepPageRegex, pageListOf, vaultKeysOf, previewMemo,
    withPage, drawSpeakers, sameText, drawChunks, pairsRecordOf, pairWay, tuckOriginals, showFrontends,
    withoutBlocks,
} from './archive-render.js';

/** QR 기록 창의 뼈대: 위 줄(탭, 찾기, 여러 개 지우기, 닫기), 필터, 목록과 자세히, 내보내기 줄, 고르기 줄 */
function archivePanelHtml(items, c, closeBtn) {
    return `<div id="qsp_line" data-bl-native-ext-colors>
        <div class="qln-backdrop"></div>
        <div class="qln-pop" role="dialog" aria-label="QR 기록">
          <div class="qln-top">
            <div class="qln-logo"><span class="ttl">QR 기록</span></div>
            <div class="qln-tabs">
              <button data-view="line" data-label="보관함">보관함</button>
              ${items.length ? `<button data-view="chat" data-label="채팅에 남긴 QR">채팅에 남긴 QR</button>` : ''}
            </div>
            <span class="qln-cur"><span class="qln-cur-name">${esc(c.getCurrentChatId() ? c.name2 || '' : '')}</span><small></small></span>
            <input class="qln-search" type="search" placeholder="QR 이름이나 답 내용으로 찾기">
            <button class="qln-b qln-expbtn" data-act="export" title="보이는 답들을 복사하거나 txt로 저장" aria-label="내보내기" aria-pressed="false"><i class="fa-solid fa-file-export"></i></button>
            <button class="qln-b qln-pickbtn" data-act="pick" title="여러 개를 골라서 한꺼번에 지우기" aria-label="여러 개 지우기"><i class="fa-solid fa-list-check"></i> <span>여러 개 지우기</span></button>
            ${closeBtn}
          </div>
          <div class="qln-filters"></div>
          <div class="qln-main">
            <div class="qln-list"></div>
            <div class="qln-detail"></div>
          </div>
          <div class="qln-selbar qrs-hidden">
            <span class="qln-selcount">0개 골랐어요</span>
            <button class="qln-b" data-act="sel-all">보이는 것 전체 선택</button>
            <button class="qln-b" data-act="sel-cancel">취소</button>
            <button class="qln-b d" data-act="sel-del"><i class="fa-solid fa-trash-can"></i> 지우기</button>
          </div>
          <div class="qln-exp qrs-hidden" role="dialog" aria-label="내보내기"></div>
        </div></div>`;
}

/** 보관함 목록: 찾기 · 세트 필터로 기록을 고르고, 이야기 차례대로 시간 줄에 카드로 그림 */
function panelLineView(P) {
    const { c, store, root, list, search, sub, picked } = P;
    // ---- line ----
    const buildStops = () => {
        const place = makePlacer(c.chat);
        const q = search.value.trim().toLowerCase();
        const hit = en => !q || [en.label, en.name, displayText(en.name), en.set, ...(en.msgs ?? []).flatMap(m => [m.mes, m.extra?.display_text])]
            .some(v => textHas(String(v ?? '').toLowerCase(), q));
        // in the order the QRs were used (oldest first)
        const usedAt = en => { const p = entryPages(en)[0]; const m = momentOf(p?.date ?? en.msgs?.[0]?.send_date, en.ts); return m.valueOf(); };
        P.stops = store.filter(en => hit(en) && (!P.setFilter || (en.set || '') === P.setFilter))
            .map(en => ({ en, pos: place(en), t: usedAt(en) }))
            .sort((a, b) => a.t - b.t || a.pos - b.pos);
    };
    // 미리 보는 글에는 읽는 글만: 화면용 정규식이 답 앞에 그려 넣는 코드 덩어리(HTML 문서 통째)가 먼저 오면 태그 글자가 미리 보기에 그대로 나왔다
    const noCode = html => String(html).replace(/<pre\b[\s\S]*?<\/pre>/gi, ' ').replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, ' ');
    const noMarkup = text => String(text).replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/<!DOCTYPE[\s\S]*?(?:<\/html>|$)/gi, ' ');
    const plain = (t, n = 140) => htmlToText(noCode(c.messageFormatting(noMarkup(withoutBlocks(withoutHidden(t))), '', false, false, -1))).replace(/\s+/g, ' ').trim().slice(0, n);
    /** 보관함 답의 미리 보기 글(raw 는 그 답의 번역문이나 원문). 보관 표에 아직 안 적힌 답은 null(쉬는 틈에 채움) */
    const previewOf = (pg, raw, n = 140) => {
        const keys = vaultKeysOf(pg);
        if (!keys) return null;
        let box = previewMemo.get(pg.m);
        if (!box) previewMemo.set(pg.m, box = new Map());
        const id = `${pg.k}|${n}|${raw === pg.trans ? 't' : 'o'}|${keys.join(',')}`;
        const hit = box.get(id);
        if (hit && hit.raw === raw) return hit.value;
        const value = withPage(pageListOf(pg, c.chatMetadata, true), () => plain(raw, n));
        box.set(id, { raw, value });
        return value;
    };
    const momentOf = (d, ts) => { try { const m = d ? c.timestampToMoment(d) : null; if (m?.isValid?.()) return m; } catch { /* below */ } return c.timestampToMoment(ts || Date.now()); };
    const renderFilters = () => {
        const counts = new Map();
        for (const en of store) counts.set(en.set || '', (counts.get(en.set || '') ?? 0) + 1);
        const box = root.querySelector('.qln-filters');
        if (counts.size < 2) { box.innerHTML = ''; return; }
        box.innerHTML = `<button data-set="" class="${P.setFilter === '' ? 'on' : ''}">전체 <b>${store.length}</b></button>`
            + [...counts].sort((x, y) => y[1] - x[1]).map(([k, n]) => `<button data-set="${esc(k)}" class="${P.setFilter === k ? 'on' : ''}">${esc(k || '세트 모름')} <b>${n}</b></button>`).join('');
    };
    // when a search matched inside the answer (not the name), show the text around the match instead of the opening lines
    const searchSnip = (en, pages) => {
        const q = search.value.trim().toLowerCase();
        if (!q || [en.label, en.name, displayText(en.name), en.set].some(v => String(v ?? '').toLowerCase().includes(q))) return '';
        for (const p of pages) for (const raw of [p.trans, p.text]) {
            if (raw == null) continue;
            const t = previewOf(p, raw, Infinity) ?? withPage(pageListOf(p, c.chatMetadata, true), () => plain(raw, Infinity));
            const i = t.toLowerCase().indexOf(q);
            if (i < 0) continue;
            const a = Math.max(0, i - 30), b = Math.min(t.length, i + q.length + 50);
            return `${a > 0 ? '…' : ''}${esc(t.slice(a, i))}<mark>${esc(t.slice(i, i + q.length))}</mark>${esc(t.slice(i + q.length, b))}${b < t.length ? '…' : ''}`;
        }
        return '';
    };
    const renderList = () => {
        const chat = c.chat;
        // 채팅을 안 연 홈 화면에서는 이름 · 개수 대신 안내(홈 화면의 안내 글이 메시지로 세어졌음)
        sub.textContent = c.getCurrentChatId() ? ` 메시지 ${chat.length}개, QR ${store.length}개` : '채팅을 열면 QR 기록이 보여요';
        renderFilters();
        if (!P.stops.length) {
            list.innerHTML = `<div class="qln-empty">${store.length ? '찾는 QR이 없어요.' : '이 채팅에선 아직 치운 QR 답이 없어요.<br><small>책장에서 QR을 돌리면 다음 메시지를 보낼 때 여기로 와요.</small>'}</div>`;
            return;
        }
        const rows = ['<div class="qln-tl">', '<div class="qln-ev cap"><div class="qln-when"></div><div class="qln-pin"></div><div class="qln-cap">채팅 시작</div></div>'];
        // QRs used at the same point of the story (same message, or one or two messages apart) share one spot;
        // the further the story moved on before the next QR, the more room on the line
        const NEAR = 2;
        const groups = [];
        P.stops.forEach((s, i) => {
            const pages = entryPages(s.en);
            const mo = momentOf(pages[0]?.date ?? s.en.msgs?.[0]?.send_date, s.en.ts);
            const it = { s, i, pages, mo };
            const g = groups[groups.length - 1];
            if (g && Math.abs(s.pos - g.lastPos) <= NEAR) { g.items.push(it); g.lastPos = s.pos; g.firstPos = Math.min(g.firstPos, s.pos); g.maxPos = Math.max(g.maxPos, s.pos); }
            else groups.push({ items: [it], firstPos: s.pos, lastPos: s.pos, maxPos: s.pos });
        });
        let prevPos = -1;
        for (const g of groups) {
            const skipped = Math.max(0, g.firstPos - prevPos - 1);
            // log scale: 1 message ≈ 8px, 10 ≈ 30px, 100 ≈ 54px, capped at 72px
            const room = skipped <= 0 || prevPos < 0 ? 6 : Math.round(Math.min(40, 8 + Math.log2(skipped + 1) * 4));
            rows.push(`<div class="qln-ev skip" style="--room:${room}px"><div class="qln-when"></div><div class="qln-pin"></div><div class="qln-cap">${skipped > 0 ? `메시지 ${skipped}개` : ''}</div></div>`);
            const many = g.items.length > 1;
            const anchor = chat[g.firstPos];
            const cards = g.items.map(({ s, i, pages, mo }) => {
                const en = s.en;
                const first = pages[0];
                const preview = first ? previewOf(first, first.trans ?? first.text) : '';
                const snip = searchSnip(en, pages);
                return `<div class="qln-card2 ${!P.picking && P.sel === en ? 'sel' : ''} ${P.picking && picked.has(en) ? 'picked' : ''}" data-i="${i}">
                    <div class="qln-card2-top">${P.picking ? `<i class="qln-pick fa-${picked.has(en) ? 'solid fa-square-check' : 'regular fa-square'}"></i>` : ''}<span class="t">${esc(displayText(en.name) || en.label || 'QR')}</span><span class="tm">${esc(mo.format('HH:mm'))}</span></div>
                    <div class="qln-card2-set">${esc([en.set, pages.length > 1 ? `답 ${pages.length}개` : '', many && s.pos !== g.firstPos ? `#${s.pos} 뒤` : ''].filter(Boolean).join(' · '))}</div>
                    ${snip ? `<div class="qln-card2-pv">${snip}</div>` : preview ? `<div class="qln-card2-pv">${esc(preview)}</div>` : preview === null ? '<div class="qln-card2-pv" data-wait>&nbsp;</div>' : ''}
                </div>`;
            }).join('');
            const sel_ = g.items.some(x => x.s.en === P.sel);
            rows.push(`<div class="qln-ev qr ${sel_ ? 'sel' : ''} ${many ? 'many' : ''}">
                <div class="qln-when"><b>#${Math.max(0, g.firstPos)}</b><small>${esc(shortDate(anchor?.send_date, g.items[0].s.en.ts))}</small></div>
                <div class="qln-pin"><i></i>${many ? `<em>${g.items.length}</em>` : ''}</div>
                <div class="qln-group">${cards}</div></div>`);
            prevPos = Math.max(prevPos, g.maxPos);
        }
        const rest = chat.length - 1 - prevPos;
        if (rest > 0) rows.push(`<div class="qln-ev skip" style="--room:6px"><div class="qln-when"></div><div class="qln-pin"></div><div class="qln-cap">메시지 ${rest}개</div></div>`);
        rows.push(`<div class="qln-ev cap now"><div class="qln-when"></div><div class="qln-pin"></div><div class="qln-cap">지금: #${chat.length - 1}</div></div>`, '</div>');
        list.innerHTML = rows.join('');
    };
    Object.assign(P, { buildStops, plain, previewOf, renderList });
}

/** 답 본문(번역 · 원문 · 같이)을 그리고 그린 뒤 상태창 · 글꼴 · 원문 끼우기를 마무리 */
function panelAnswerBody(P) {
    const { c, detail } = P;
    // 답 본문: 번역 · 원문 · 같이(보관함 상세와 채팅에 남긴 QR 상세가 같이 씀)
    const answerBody = (pg, mode, fmt, bothPairs) => (!pg ? '<div class="qln-muted">내용이 없어요.</div>'
        // 카드 안 끼워 넣기는 짝 기록이 없을 때만(있으면 기록으로 문단 짝을 그림)
        : mode === 'both' && HTML_BLOCK_RE.test(pg.text) && !pairsRecordOf(pg) ? `<div class="mes_text qln-inline-pair">${drawTranslation(() => fmt(withoutHidden(pg.trans)))}</div>`
        : mode === 'both' ? bothPairs()
        : `<div class="mes_text">${mode === 'trans' ? drawTranslation(() => fmt(withoutHidden(pg.trans))) : fmt(withoutHidden(pg.text))}</div>`);
    let lastWay = null;   // 방금 그린 '같이' 의 짝(큰 덩어리 안에 원문을 끼울 때 씀)
    const pairsHtml = (pg, fmt) => {
        const way = lastWay = pairWay(pg, c);
        detail.dataset.pairWay = way.kind;
        detail.dataset.pairs = String(way.pairs.length);
        detail.dataset.pairMiss = String(way.miss);
        return way.pairs.map(([t, o, tail]) => {
            // a paragraph left untranslated would show twice: once is enough
            if (t && o && sameText(t, o)) o = '';
            return `<div class="qln-pair">${t ? `<div class="mes_text">${drawTranslation(() => drawChunks(t, fmt, way.rules.t, tail))}</div>` : ''}${o ? `<div class="mes_text qln-pair-o">${drawChunks(o, fmt, way.rules.o)}</div>` : ''}</div>`;
        }).join('');
    };
    const finishBody = (pg, mode, fmt) => {
        const inline = detail.querySelector('.qln-inline-pair');
        if (inline && pg) {
            detail.dataset.pairWay = 'inline';
            // 원문을 하나도 못 끼웠으면 문단 짝(차례 짝 또는 두 덩어리)으로 다시 그림
            if (!pairInline(inline, fmt(pg.text))) inline.outerHTML = pairsHtml(pg, fmt);
        }
        if (mode === 'both' && lastWay?.raw) tuckOriginals(detail, lastWay, fmt);
        drawSpeakers(detail.querySelector('.qln-mes'));
        const answer = detail.querySelector('.qln-mes');
        dressFonts(answer);
        showFrontends(answer, { dropOrig: mode === 'both' }).then(() => dressFonts(answer));   // 상태창 iframe 은 나중에 생긴다
        // 원문 쪽이 그려 보니 빈 칸(추론 글 · 숨기는 정규식만 든 조각, 번역 쪽과 같아 뺀 상태창)이면 왼쪽 선만 덩그러니 보였다 → 그 칸은 뺀다
        for (const box of detail.querySelectorAll('.qln-pair-o')) if (!box.textContent.trim() && !box.querySelector('img,iframe,pre,svg,video,canvas,table,hr')) box.remove();
        if (answer) void paintSaved(answer, pg);
    };
    const segHtml = (pg, mode) => (pg?.trans ? `<div class="qln-seg">
                        <button data-mode="trans" class="${mode === 'trans' ? 'on' : ''}">번역</button>
                        <button data-mode="orig" class="${mode === 'orig' ? 'on' : ''}">원문</button>
                        <button data-mode="both" class="${mode === 'both' ? 'on' : ''}">같이</button></div>` : '<span class="qln-muted small">번역 없음</span>');
    Object.assign(P, { answerBody, finishBody, pairsHtml, segHtml });
}

/** 보관함 상세: 고른 기록의 답을 그리고, 보관 표에 안 적힌 옛 답을 쉬는 틈에 적음 */
function panelLineDetail(P) {
    const { c, store, root, closeBtn, main, list, detail } = P;
    // 휴대폰은 답을 여는 동안 머리 줄이 숨어 목록이 길어지고, 길어진 만큼 목록 끝자리가 당겨진다 → 닫을 때 보던 자리로
    let listTop = 0;
    const showDetail = () => {
        listTop = list.scrollTop;
        main.classList.add('show-detail');
    };
    const hideDetail = () => {
        if (!main.classList.contains('show-detail')) return;
        main.classList.remove('show-detail');
        if (window.matchMedia('(max-width: 760px)').matches) list.scrollTop = listTop;
    };
    const renderDetail = () => {
        const s = P.stops.find(x => x.en === P.sel);
        const pg0 = s ? entryPages(s.en)[P.page] ?? entryPages(s.en)[0] : null;
        if (pg0 && keepPageRegex(c.chatMetadata, pg0)) vaultDirty = true;
        withPage(pg0 ? pageListOf(pg0, c.chatMetadata, true) : null, () => drawDetail(s));
        fillVault();
    };
    // 보관 표에 아직 안 적힌 옛 답은 창을 연 뒤 쉬는 틈에 하나씩 적고(답마다 정규식 목록을 정하느라 수십 ms), 카드 미리 보기를 채운다.
    // 다 적은 뒤에만 한 번 저장한다: 적을 때마다 저장하면 채팅 파일 통째를 쓰느라(큰 채팅은 1초 넘게) 멈췄다
    let vaultDirty = false, filling = false;
    const meta = c.chatMetadata;
    const idle = fn => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 500 }) : setTimeout(() => fn({ timeRemaining: () => 8 }), 30));
    const fillCard = en => {
        const i = P.stops.findIndex(x => x.en === en);
        const slot = i < 0 ? null : list.querySelector(`.qln-card2[data-i="${i}"] .qln-card2-pv[data-wait]`);
        if (!slot) return;
        const first = entryPages(en)[0];
        const text = first ? P.previewOf(first, first.trans ?? first.text) : '';
        if (text) { slot.textContent = text; slot.removeAttribute('data-wait'); } else slot.remove();
    };
    const fillVault = () => {
        if (filling) return;
        const todo = store.filter(en => entryPages(en).some(pg => !vaultKeysOf(pg)));
        if (!todo.length) { if (vaultDirty) { vaultDirty = false; c.saveMetadataDebounced(); } return; }
        filling = true;
        // 맨 아래(최근)가 먼저 보이므로 뒤에서부터
        const step = deadline => {
            if (ctx().chatMetadata !== meta) { filling = false; return; }   // 다른 채팅으로 옮김: 그 채팅 정보에 적지 않음
            do {
                const en = todo.pop();
                if (!en) break;
                for (const pg of entryPages(en)) if (keepPageRegex(meta, pg)) vaultDirty = true;
                if (root.isConnected) fillCard(en);
            } while (todo.length && deadline.timeRemaining() > 10);
            if (todo.length) { idle(step); return; }
            filling = false;
            if (vaultDirty) { vaultDirty = false; c.saveMetadataDebounced(); }
        };
        idle(step);
    };
    const drawDetail = (s) => {
        if (!s) { detail.innerHTML = '<div class="qln-empty">왼쪽 목록에서 QR을 골라 주세요.</div>'; return; }
        const en = s.en;
        const pages = entryPages(en);
        if (P.page >= pages.length) P.page = 0;
        const pg = pages[P.page];
        let mode = lineMode();
        if (!pg?.trans) mode = 'orig';
        const fmt = t => c.messageFormatting(t ?? '', pg.m.name, false, false, -1);
        const bothPairs = () => P.pairsHtml(pg, fmt);
        const anchor = c.chat[s.pos];
        const meta = en.key ? S().meta?.[en.key] : null;
        const body = P.answerBody(pg, mode, fmt, bothPairs);
        // 자리 · 세트 · 답 수는 제목 아래 한 줄(옛 형식)에만, 작은 칸에는 그 줄에 없는 쓴 때 · 원래 버튼만(같은 말이 두 번 나오지 않게)
        const headSub = [`${en.set || '세트 모름'} · #${Math.max(0, s.pos)}${anchor?.name ? ` ${anchor.name}` : ''} 메시지 뒤`, pages.length > 1 ? `답 ${pages.length}개` : ''].filter(Boolean).join(' · ');
        const chips = [shortDate(pg?.date, en.ts), en.label && displayText(en.name) && en.label !== en.name ? `원래 버튼 ${en.label}` : ''].filter(Boolean);
        detail.innerHTML = `<div class="qln-detail-inner">
            <div class="qln-head">
                <div class="qln-head-row">
                    <button class="qln-back" data-act="back" title="목록으로"><i class="fa-solid fa-arrow-left"></i></button>
                    <h2 class="qln-title" data-act="rename" title="눌러서 이름 바꾸기">${esc(displayText(en.name) || en.label || 'QR')} <i class="fa-solid fa-pen qln-title-pen"></i></h2>
                    <div class="qln-head-acts">
                        <button class="qln-b qln-wide" data-act="restore" title="${S().restoreAtUse ? '이 QR을 쓴 자리에' : '채팅 맨 끝에'} 메시지로 다시 넣어요"><i class="fa-solid fa-arrow-up-from-bracket"></i> 채팅에 넣기</button>
                        <button class="qln-b d qln-wide" data-act="del"><i class="fa-solid fa-trash-can"></i> 지우기</button>
                        <details class="qln-more"><summary class="qln-b" title="더 보기"><i class="fa-solid fa-ellipsis"></i></summary>
                            <div class="qln-more-menu">
                                <button class="qln-b qln-narrow" data-act="restore"><i class="fa-solid fa-arrow-up-from-bracket"></i> 채팅에 넣기</button>
                                <button class="qln-b" data-act="jump"><i class="fa-solid fa-location-crosshairs"></i> 그 시점으로 가기</button>
                                <button class="qln-b" data-act="export1"><i class="fa-solid fa-copy"></i> 복사 및 내보내기</button>
                                <button class="qln-b d qln-narrow" data-act="del"><i class="fa-solid fa-trash-can"></i> 지우기</button>
                            </div></details>
                        ${closeBtn}
                    </div>
                </div>
                <div class="qln-head-sub">${esc(headSub)}</div>
                ${meta?.desc ? `<div class="qln-desc">${esc(displayText(meta.desc))}</div>` : ''}
                <div class="qln-chips">${chips.map(x => `<span class="qln-tag">${esc(x)}</span>`).join('')}</div>
                ${inputsBlockHtml(pageInputs(pg) ?? en.inputs)}
            </div>
            <div class="qln-body">
                <div class="qln-bar">
                    ${P.segHtml(pg, mode)}
                    ${pages.length > 1 ? `<div class="qln-nav"><button data-nav="-1" title="이전 답"><i class="fa-solid fa-chevron-left"></i></button><span>${P.page + 1} / ${pages.length}</span><button data-nav="1" title="다음 답"><i class="fa-solid fa-chevron-right"></i></button><button data-act="delone" class="qln-delone" title="이 답만 지우기"><i class="fa-solid fa-trash-can"></i></button></div>` : ''}
                    <button class="qln-jump" data-act="mesbottom" title="답 맨 아래로"><i class="fa-solid fa-arrow-down"></i></button>
                </div>
                <div class="qln-mes">
                    ${answerNameHtml(pg)}
                    ${body}
                    <div class="qln-mes-foot"><button class="qln-jump" data-act="mestop" title="답 맨 위로"><i class="fa-solid fa-arrow-up"></i></button></div>
                </div>
                ${anchor ? `<details class="qln-ctx"><summary><small>바로 앞 이야기: #${s.pos} ${esc(anchor.name ?? '')}</small></summary><div>${esc(P.plain(anchor.extra?.display_text ?? anchor.mes, 160))}</div></details>` : ''}
            </div></div>`;
        P.finishBody(pg, mode, fmt);
    };
    Object.assign(P, { hideDetail, renderDetail, showDetail });
}

/** 채팅에 남긴 QR: 목록 줄과 상세, 상세 안 버튼 처리 */
function panelChatView(P) {
    const { c, items, closeBtn, list, detail, search, sub } = P;
    // 채팅에 남긴 QR 상세: 보관함 상세와 같은 형식(번역 · 원문 · 같이, 답 본문). 답은 채팅의 그 메시지 그대로라 고치기 · 지우기는 없음
    const chatPages = it => entryPages({ msgs: [c.chat[it.id]].filter(Boolean) });
    const renderChatDetail = () => {
        const it = items.find(x => x.id === P.chatSel);
        const pg0 = it && c.chat[it.id] ? chatPages(it)[P.chatPage] ?? chatPages(it)[0] : null;
        withPage(pg0 ? pageListOf(pg0) : null, drawChatDetail);
    };
    const drawChatDetail = () => {
        const it = items.find(x => x.id === P.chatSel);
        if (!it || !c.chat[it.id]) { detail.innerHTML = '<div class="qln-empty">왼쪽 목록에서 QR을 골라 주세요.</div>'; return; }
        const pages = chatPages(it);
        if (P.chatPage >= pages.length) P.chatPage = 0;
        const pg = pages[P.chatPage];
        let mode = lineMode();
        if (!pg?.trans) mode = 'orig';
        const fmt = t => c.messageFormatting(t ?? '', pg.m.name, false, false, -1);
        const src = it.sources[pg?.k ?? it.current];
        const meta = src?.key ? S().meta?.[src.key] : null;
        const headSub = [`${src?.set || '세트 모름'} · #${it.id}${pg?.m?.name ? ` ${pg.m.name}` : ''} 메시지`, pages.length > 1 ? `답 ${pages.length}개` : ''].filter(Boolean).join(' · ');
        const chips = [shortDate(pg?.date, 0)].filter(Boolean);
        detail.innerHTML = `<div class="qln-detail-inner">
            <div class="qln-head">
                <div class="qln-head-row">
                    <button class="qln-back" data-act="back" title="목록으로"><i class="fa-solid fa-arrow-left"></i></button>
                    <h2 class="qln-title">${esc(src?.label || it.name || 'QR')}</h2>
                    <div class="qln-head-acts">
                        <details class="qln-more"><summary class="qln-b" title="더 보기"><i class="fa-solid fa-ellipsis"></i></summary>
                            <div class="qln-more-menu">
                                <button class="qln-b" data-act="jump"><i class="fa-solid fa-location-crosshairs"></i> 그 메시지로 가기</button>
                                <button class="qln-b" data-act="export1"><i class="fa-solid fa-copy"></i> 복사 및 내보내기</button>
                            </div></details>
                        ${closeBtn}
                    </div>
                </div>
                <div class="qln-head-sub">${esc(headSub)}</div>
                ${meta?.desc ? `<div class="qln-desc">${esc(displayText(meta.desc))}</div>` : ''}
                <div class="qln-chips">${chips.map(x => `<span class="qln-tag">${esc(x)}</span>`).join('')}</div>
                ${inputsBlockHtml(pageInputs(pg))}
            </div>
            <div class="qln-body">
                <div class="qln-bar">
                    ${P.segHtml(pg, mode)}
                    ${pages.length > 1 ? `<div class="qln-nav"><button data-nav="-1" title="이전 답"><i class="fa-solid fa-chevron-left"></i></button><span>${P.chatPage + 1} / ${pages.length}</span><button data-nav="1" title="다음 답"><i class="fa-solid fa-chevron-right"></i></button></div>` : ''}
                    <button class="qln-jump" data-act="mesbottom" title="답 맨 아래로"><i class="fa-solid fa-arrow-down"></i></button>
                </div>
                <div class="qln-mes">
                    ${answerNameHtml(pg)}
                    ${P.answerBody(pg, mode, fmt, () => P.pairsHtml(pg, fmt))}
                    <div class="qln-mes-foot"><button class="qln-jump" data-act="mestop" title="답 맨 위로"><i class="fa-solid fa-arrow-up"></i></button></div>
                </div>
            </div></div>`;
        P.finishBody(pg, mode, fmt);
    };
    const chatDetailClick = async (e) => {
        const it = items.find(x => x.id === P.chatSel);
        const nav = e.target.closest('[data-nav]')?.dataset.nav;
        if (nav && it) {
            const pages = chatPages(it), n = pages.length;
            P.chatPage = (P.chatPage + Number(nav) + n) % n;
            // 창에서 넘겨 본 답을 이 항목의 '펼친 답'으로: 내보내기 '보이는 답들만' · 목록 카드 이름 · 미리 보기가 이 답을 따른다
            it.viewIdx = pages[P.chatPage]?.k ?? it.viewIdx;
            const row = list.querySelector(`.qln-crow[data-id="${it.id}"]`);
            if (row) { const fresh = rowFor(it); row.replaceWith(fresh); P.markSel(fresh); }
            renderChatDetail();
            return;
        }
        const md = e.target.closest('[data-mode]')?.dataset.mode;
        if (md) { setLineMode(md); renderChatDetail(); return; }
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'back') { P.hideDetail(); return; }
        if (act === 'mesbottom' || act === 'mestop') { P.jumpInAnswer(act === 'mestop'); return; }
        if (!it) return;
        if (act === 'stamp') { askStamp(chatPages(it)[P.chatPage]); return; }
        if (act === 'jump') await P.jumpTo(it.id);
        if (act === 'export1') {
            const k = chatPages(it)[P.chatPage]?.k ?? it.current;
            P.openExport(e.target.closest('.qln-more'), () => [{ ...it, current: k }], true);
        }
    };
    // ---- QR answers still in the chat: 한 줄 = QR 이름 · #번호 · 답 첫 줄, 누르면 그 메시지로 ----
    const rowFor = (it) => {
        const src = it.sources[it.viewIdx]?.label ?? '';
        // 보관함 카드와 같은 길로(추론 글 · 코드 덩어리 · 숨기는 정규식 대상 뺀 뒤 자름), 번역이 있으면 번역 글
        const shownPage = chatPages(it).find(p => p.k === it.viewIdx);
        const preview = withPage(shownPage ? pageListOf(shownPage) : null, () => P.plain(it.translations[it.viewIdx] ?? it.swipes[it.viewIdx] ?? '', 200));
        return el(`<button class="qln-crow ${it.id === P.chatSel ? 'sel' : ''}" data-id="${it.id}"><span class="qln-crow-head"><span class="t">${esc(src || it.name)}</span><small>#${it.id}</small></span><span class="pv">${esc(preview || '(내용 없음)')}</span></button>`);
    };
    const renderChat = () => {
        const q = search.value.trim().toLowerCase();
        sub.textContent = c.getCurrentChatId() ? ` 채팅에 남은 QR 답 ${items.length}개` : '채팅을 열면 QR 기록이 보여요';
        P.shown = items.filter(it => !q || textHas(`${it.name} ${it.sources.filter(Boolean).map(s => `${s.label} ${s.set ?? ''}`).join(' ')} ${it.swipes.join(' ')}`.toLowerCase(), q));
        list.innerHTML = '';
        if (!P.shown.length) { list.innerHTML = '<div class="qln-empty">찾는 답이 없어요.</div>'; return; }
        P.shown.forEach(it => list.append(rowFor(it)));
    };
    Object.assign(P, { chatDetailClick, chatPages, renderChat, renderChatDetail });
}

/** 답 맨 위 · 맨 아래로 가기 */
function panelAnswerJump(P) {
    const { detail } = P;
    /**
     * 답의 맨 위나 맨 아래로: 답이 있는 칸(detail)만 움직인다(scrollIntoView 는 바깥 창까지 밀었다).
     * 화면 가까이 와야 불러와지는 상태창이 가는 동안 커져 목표가 밀리므로, 멈춘 뒤와 그 뒤 잠깐 크기가 바뀔 때 자리를 다시 맞춘다.
     */
    const JUMP_STILL_MS = 150, JUMP_GROW_MS = 1000;
    let endJump = null;
    const jumpInAnswer = toTop => {
        endJump?.();
        const mes = detail.querySelector('.qln-mes');
        if (!mes) return;
        const move = behavior => {
            const box = detail.getBoundingClientRect(), answer = mes.getBoundingClientRect();
            detail.scrollTo({ top: detail.scrollTop + (toTop ? answer.top - box.top : answer.bottom - box.bottom), behavior });
        };
        const stop = new AbortController();
        let timer = 0, grow = null;
        const end = () => { clearTimeout(timer); grow?.disconnect(); stop.abort(); };
        endJump = end;
        const settle = () => {
            if (grow) return;
            grow = new ResizeObserver(() => { if (mes.isConnected) move('auto'); else end(); });
            grow.observe(mes);   // 걸자마자 한 번 불린다: 멈춘 뒤의 자리 맞추기
            timer = setTimeout(end, JUMP_GROW_MS);
        };
        const wait = () => { if (!grow) { clearTimeout(timer); timer = setTimeout(settle, JUMP_STILL_MS); } };
        detail.addEventListener('scroll', wait, { passive: true, signal: stop.signal });
        // 손으로 넘기면 그만둔다. 상태창 위에서 넘기는 손짓은 이 창에 오지 않아 상태창 안에서도 듣는다
        const hands = [detail, ...[...mes.querySelectorAll('.qln-front')].map(frame => frame.contentWindow).filter(Boolean)];
        for (const hand of hands) for (const type of ['wheel', 'touchstart']) hand.addEventListener(type, end, { passive: true, signal: stop.signal });
        move('smooth');
        wait();
    };
    Object.assign(P, { jumpInAnswer });
}

export { archivePanelHtml, panelLineView, panelAnswerBody, panelLineDetail, panelChatView, panelAnswerJump };

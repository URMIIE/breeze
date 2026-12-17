// QR 보기 창: 출처, 탭, 즐겨찾기, 카테고리, 메모, 실행 버튼
import { esc } from '../lib/util.js';
import { S, save, displayText, ctx, hash, shelfHooks } from './state.js';
import { categories, currentAvatar, charNameByAvatar } from './data.js';
import { runQr, autoAside } from './run.js';

const renderDrawer = () => shelfHooks.renderDrawer();
const renderFavStrip = () => shelfHooks.renderFavStrip();

/** QR 제목 칸에 적힌 출처(주소)와 그 앞 글(링크 이름). 제목 칸은 실리태번 QR 의 것이라 읽기만 한다 */
function titleSource(qr) {
    const title = String(qr.title ?? '');
    const src = title.match(/https?:\/\/\S+/)?.[0] ?? '';
    const rest = title.replace(/https?:\/\/\S+/, '').replace(/^\s*출처\s*:\s*/, '').replace(/[「」]/g, '').trim();
    return { src, name: src ? rest : '', note: src ? '' : rest };
}
/** 출처: 책장에서 넣은 것(meta.src)이 먼저, 없으면 제목 칸의 주소 */
function sourceOf(item) {
    const meta = S().meta[item.key] ?? {};
    if (meta.src) return { src: meta.src, name: meta.srcName || '' };
    const t = titleSource(item.qr);
    return { src: t.src, name: t.name };
}
const hostOf = url => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; } };

/**
 * QR 하나를 보는 창: 무엇인지 · 출처 · 실행과 고치기 · 명령 전체 · 이름과 분류 바꾸기를 한 창에.
 * 예전엔 눈 모양(읽기)과 길게 누르기(상세) 두 창으로 나뉘어 같은 정보가 반씩 흩어져 있었다
 */
export function openView(item) {
    const s = S();
    const { set, qr, key } = item;
    const meta = s.meta[key] ?? {};
    const fav = s.favorites.includes(key);
    const info = s.setInfo[set.name] ?? {};
    const curAv = currentAvatar();
    const cats = categories();
    const source = sourceOf(item);
    const note = titleSource(qr).note;
    const sourceRow = source.src
        ? `<span class="qrs-src-k">출처</span><span class="qrs-src-v"><a href="${esc(source.src)}" target="_blank" rel="noopener noreferrer">${esc(source.name || source.src)}</a>${source.name ? `<small>${esc(hostOf(source.src))}</small>` : ''}</span>
           <button class="qrs-btn qrs-mini" data-act="srcedit"><i class="fa-solid fa-link"></i> 편집</button>`
        : `<span class="qrs-src-k">출처</span><span class="qrs-src-v qrs-muted">없음</span><button class="qrs-btn qrs-mini" data-act="srcedit"><i class="fa-solid fa-plus"></i> 출처 넣기</button>`;
    const sheet = shelfHooks.openSheet(viewSheetHtml({ s, set, qr, key, meta, fav, info, curAv, cats, source, note, sourceRow, item }), 'view');
    sheet.querySelector('.qrs-sheet-inner').classList.add('qrs-view-sheet');
    bindViewTabs(sheet);
    bindViewActions(sheet, { item, s, key, meta, set, qr, curAv });
}

/** QR 보기 창의 글: 머리, 설명, 출처, 실행 줄, 더 보기, 명령 전체 / 이름과 카테고리 탭 */
function viewSheetHtml({ s, set, qr, key, meta, fav, info, curAv, cats, source, note, sourceRow, item }) {
    return `
      <div class="qrs-detail-head">
        <div class="qrs-detail-emoji">${esc(qr.label || '?')}</div>
        <div>
          <div class="qrs-detail-name">${esc(displayText(meta.name) || qr.label || '이름 없음')}</div>
          <div class="qrs-detail-set"><span>${esc(set.name)} 세트</span>${meta.cat ? `<span class="qrs-detail-sep" aria-hidden="true">|</span><span>${esc(meta.cat)}</span>` : ''}</div>
        </div>
      </div>
      <div class="qrs-view-body">
      <div class="qrs-detail-desc">${esc(displayText(meta.desc) || note || '아직 설명이 없어요. 설정의 한방 정리로 만들 수 있어요.')}</div>
      <div class="qrs-view-src">${sourceRow}</div>
      <div class="qrs-src-edit qrs-hidden" style="display:none">
        <label>주소 <input class="qrs-in" data-f="src" type="url" placeholder="https://" value="${esc(meta.src ?? source.src ?? '')}"></label>
        <label>링크 이름 <small>(비우면 주소 그대로 보여요)</small> <input class="qrs-in" data-f="srcName" value="${esc(meta.src ? meta.srcName ?? '' : source.name ?? '')}"></label>
        <div class="qrs-actions"><button class="qrs-btn" data-act="srccancel">취소</button><button class="qrs-btn qrs-btn-main" data-act="srcsave">저장</button></div>
      </div>
      <div class="qrs-actions qrs-view-acts">
        <button class="qrs-btn qrs-btn-main" data-act="run"><i class="fa-solid fa-play"></i> 실행</button>
        <button class="qrs-btn" data-act="fav"><i class="fa-${fav ? 'solid' : 'regular'} fa-star"></i> ${fav ? '즐겨찾기 해제' : '즐겨찾기'}</button>
        <button class="qrs-btn" data-act="edit"><i class="fa-solid fa-pen"></i> 고치기</button>
        <button class="qrs-btn" data-act="more" aria-expanded="false"><i class="fa-solid fa-ellipsis"></i> 더 보기</button>
      </div>
      <div class="qrs-actions qrs-view-more qrs-hidden" style="display:none">
        <button class="qrs-btn" data-act="hideqr"><i class="fa-solid fa-eye-slash"></i> 이 QR만 책장에서 빼기</button>
        <button class="qrs-btn" data-act="hideset"><i class="fa-solid fa-eye-slash"></i> 세트 통째로 빼기</button>
        <button class="qrs-btn qrs-btn-danger" data-act="delqr"><i class="fa-solid fa-trash-can"></i> QR 삭제</button>
        <small class="qrs-view-more-note">빼면 책장 목록에서만 빠지고, 설정의 책장에서 뺀 항목에서 다시 넣을 수 있어요. 삭제하면 QR이 아예 지워져요.</small>
      </div>
      <div class="qrs-view-tabs" role="tablist">
        <button type="button" class="on" data-vtab="cmd" role="tab" aria-selected="true">명령 전체</button>
        <button type="button" data-vtab="meta" role="tab" aria-selected="false">이름과 카테고리 바꾸기</button>
      </div>
      <div class="qrs-view-pane" data-vpane="cmd"><pre class="qrs-pre qrs-view-pre">${esc(qr.message)}</pre></div>
      <div class="qrs-view-pane qrs-view-meta" data-vpane="meta" style="display:none">
        <label>이름 <input class="qrs-in" data-f="name" value="${esc(meta.name ?? '')}"></label>
        <label>설명 <input class="qrs-in" data-f="desc" value="${esc(meta.desc ?? '')}"></label>
        <label>카테고리 <select class="qrs-in" data-f="cat">
          <option value="">미분류</option>
          ${cats.map(c => `<option ${c.label === meta.cat ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
        </select></label>
        <label>결과 처리 <select class="qrs-in" data-f="archive">
          <option value="auto">자동 (${autoAside(item) ? 'QR 기록으로' : '채팅에 남김'}${meta.result ? ', AI 판단' : ''})</option>
          <option value="always" ${s.qrOverride[key]?.archive === 'always' ? 'selected' : ''}>항상 QR 기록으로</option>
          <option value="never" ${s.qrOverride[key]?.archive === 'never' ? 'selected' : ''}>항상 채팅에 남기기 (이야기의 일부)</option>
        </select></label>
        <label>이 세트(${esc(set.name)})는 <select class="qrs-in" data-f="scope">
          <option value="general" ${!info.owner && info.scope !== 'world' ? 'selected' : ''}>공용 (카테고리로 정리)</option>
          <option value="world" ${!info.owner && info.scope === 'world' ? 'selected' : ''}>세계관 전용</option>
          ${curAv ? `<option value="owner" ${info.owner === curAv ? 'selected' : ''}>지금 봇(${esc(charNameByAvatar(curAv))}) 전용</option>` : ''}
        </select></label>
        <div class="qrs-actions"><button class="qrs-btn qrs-btn-main" data-act="savemeta">저장</button></div>
      </div>
      </div>`;
}

/** QR 보기 창: 두 탭 중 하나만 보이게 */
function bindViewTabs(sheet) {
    // 명령 전체 / 이름과 카테고리 바꾸기: 둘 중 하나만 보임(긴 명령을 다 내려가지 않아도 바로 옮겨 감)
    sheet.querySelectorAll('[data-vtab]').forEach(tab => tab.addEventListener('click', () => {
        sheet.querySelectorAll('[data-vtab]').forEach(x => { const on = x === tab; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
        sheet.querySelectorAll('[data-vpane]').forEach(x => { x.style.display = x.dataset.vpane === tab.dataset.vtab ? '' : 'none'; });
    }));
}

/** QR 보기 창: 버튼 눌림(실행, 즐겨찾기, 고치기, 출처, 빼기, 삭제, 저장) */
function bindViewActions(sheet, { item, s, key, meta, set, qr, curAv }) {
    // 접고 펴기는 스타일 파일에 기대지 않고 바로 건다(옛 스타일 파일이 남은 탭에서도 눌리게)
    const toggle = (sel, on) => { const box = sheet.querySelector(sel); box.classList.toggle('qrs-hidden', !on); box.style.display = on ? '' : 'none'; };
    sheet.addEventListener('click', async e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'run') { sheet.remove(); await runQr(item); }
        if (act === 'fav') {
            const i = s.favorites.indexOf(key);
            if (i >= 0) s.favorites.splice(i, 1); else s.favorites.push(key);
            save(); renderFavStrip(); renderDrawer(); openView(item);
        }
        if (act === 'edit') shelfHooks.openQuickEdit(item);
        if (act === 'more') {
            const btn = e.target.closest('[data-act]'), on = btn.getAttribute('aria-expanded') !== 'true';
            btn.setAttribute('aria-expanded', String(on));
            toggle('.qrs-view-more', on);
        }
        if (act === 'srcedit') { toggle('.qrs-src-edit', true); toggle('.qrs-view-src', false); sheet.querySelector('[data-f="src"]').focus(); }
        if (act === 'srccancel') { toggle('.qrs-src-edit', false); toggle('.qrs-view-src', true); }
        if (act === 'srcsave') {
            const v = f => sheet.querySelector(`[data-f="${f}"]`).value.trim();
            const src = v('src');
            if (src && !/^https?:\/\//i.test(src)) { toastr.warning('주소는 http:// 나 https:// 로 시작해야 해요.'); return; }
            const next = { ...(s.meta[key] ?? meta) };
            if (src) { next.src = src; next.srcName = v('srcName'); } else { delete next.src; delete next.srcName; }
            s.meta[key] = next;
            save(); openView(item);
            toastr.success(src ? '출처를 저장했어요.' : '직접 넣은 출처를 지웠어요.');
        }
        if (act === 'delqr') { sheet.remove(); shelfHooks.deleteQr(item); }
        if (act === 'hideqr') {
            s.hiddenQrs = [...new Set([...(s.hiddenQrs ?? []), key])];
            save(); sheet.remove(); renderDrawer(); renderFavStrip();
            toastr.success(`'${qr.label}' QR을 책장에서 뺐어요. 설정의 '책장에서 뺀 항목'에서 다시 넣을 수 있어요.`);
        }
        if (act === 'hideset') {
            const sample = esc(set.qrList.slice(0, 8).map(q => q.label).join(' '));
            const ok = await ctx().Popup.show.confirm(`'${esc(set.name)}' 세트를 통째로 책장에서 뺄까요?`, `이 세트의 QR ${set.qrList.length}개가 책장에서 빠져요: ${sample}${set.qrList.length > 8 ? ' …' : ''}<br>다른 세트의 QR은 그대로 보여요. QR이 지워지지는 않아요.`);
            if (!ok) return;
            s.hiddenSets = [...new Set([...(s.hiddenSets ?? []), set.name])];
            save(); sheet.remove(); renderDrawer(); renderFavStrip();
            toastr.success(`'${set.name}' 세트를 책장에서 뺐어요. 설정의 '책장에서 뺀 항목'에서 다시 넣을 수 있어요.`);
        }
        if (act === 'savemeta') {
            const v = f => sheet.querySelector(`[data-f="${f}"]`).value;
            s.meta[key] = { ...(s.meta[key] ?? meta), name: v('name').trim(), desc: v('desc').trim(), cat: v('cat'), hash: meta.hash ?? hash(qr.label + qr.message), manual: true };
            if (v('archive') !== 'auto') s.qrOverride[key] = { archive: v('archive') }; else delete s.qrOverride[key];
            const scope = v('scope');
            const ni = { ...(s.setInfo[set.name] ?? {}) };
            if (scope === 'owner') { ni.owner = curAv; } else { delete ni.owner; ni.scope = scope; }
            s.setInfo[set.name] = ni;
            save(); renderDrawer(); toastr.success('저장했어요.');
        }
    });
}

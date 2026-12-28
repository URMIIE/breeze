// 책장 위 창들: 빠른 고치기, 지우기, 하위 메뉴, 정리와 설정, 카테고리 편집, 대상 캐릭터
import { esc } from '../lib/util.js';
import { el, S, hash, save, ctx, keyOf, DEFAULT_CATEGORIES, getTarget, LOG, shelfState } from './state.js';
import { collect, categories, cardName, castList, currentAvatar, setTarget, setCastList } from './data.js';
import { findItemAnySection } from './messages.js';
import { shelfItems } from './add-qr.js';
import { needsOrganize, connectionProfiles, organize } from './organize.js';
import { runQr } from './run.js';
import { panelHeight, dragToClose, edgeHeight, closeDrawer, renderDrawer, renderFavStrip, cardHtml, bindPress, openView, hasSavedHeight, getShelfHeight, getCardSize, setCardSize, setShelfHeight, applyLayout, renderList } from './drawer.js';
import { openTraceCleaner, exportShelf, importShelf } from './transfer.js';

// ---------- sheets ----------
/** kind: 높이를 기억하는 창 종류(없으면 높이를 바꾸지 않음: 정리 · 설정 패널은 책장 높이를 그대로 따름) */
// canClose: 닫기 전에 물어볼 것이 있는 창이 넘김(false 를 돌려주면 닫지 않음). 닫기 버튼, 바깥 누르기, 끌어서 닫기에 다 걸림
export function openSheet(html, kind = 'sheet', { canClose } = {}) {
    const d = document.getElementById('qrs_drawer');
    d.querySelector('.qrs-sheet')?.remove();
    const sheet = el(`<div class="qrs-sheet"><div class="qrs-sheet-inner">
        <button class="qrs-sheet-close fa-solid fa-xmark" title="닫기"></button>${html}</div></div>`);
    const openedAt = Date.now();
    // ignore the click that a touch long-press fires right after the sheet opens
    let asking = false;
    const close = async () => {
        if (asking) return;
        asking = true;
        try { if (canClose && !await canClose(sheet)) return; } finally { asking = false; }
        sheet.remove();
    };
    sheet.addEventListener('click', e => { if (e.target === sheet && Date.now() - openedAt > 450) close(); });
    sheet.querySelector('.qrs-sheet-close').addEventListener('click', close);
    const inner = sheet.querySelector('.qrs-sheet-inner');
    d.append(sheet);
    const size = kind ? panelHeight(inner, kind, () => Math.round(d.clientHeight * 0.98)) : null;
    dragToClose(inner, '.qrs-sheet-inner > .qrs-detail-name, .qrs-sheet-inner > .qrs-detail-head', close, size ? { height: size } : {});
    if (size) edgeHeight(inner, size);
    return sheet;
}

/** Edit the button name, the subtitle and the command right in the shelf. */
export function openQuickEdit(item) {
    const s = S();
    const { qr, key } = item;
    const meta = s.meta[key] ?? {};
    const sheet = openSheet(`
      <div class="qrs-detail-name">QR 고치기</div>
      <label>버튼 이름 <input class="qrs-in" data-f="label" value="${esc(qr.label)}"></label>
      <label>부제목 <small>(카드에서 이름 아래 나오는 설명)</small> <input class="qrs-in" data-f="desc" value="${esc(meta.desc ?? '')}"></label>
      <label>내용 <small>(실제로 실행되는 명령)</small> <textarea class="qrs-in qrs-qr-text" data-f="message" rows="12">${esc(qr.message ?? '')}</textarea></label>
      <div class="qrs-actions">
        <button class="qrs-btn qrs-btn-main" data-act="save">저장</button>
        <button class="qrs-btn" data-act="full" title="실리태번 원래 QR 편집기 (자동 실행, 하위 메뉴 등)">원래 편집기</button>
      </div>`, 'edit');
    sheet.querySelector('[data-act="full"]').addEventListener('click', async () => { closeDrawer(); await qr.showEditor(); });
    sheet.querySelector('[data-act="save"]').addEventListener('click', () => {
        const v = f => sheet.querySelector(`[data-f="${f}"]`).value;
        const label = v('label').trim();
        if (!label) { toastr.warning('버튼 이름을 적어 주세요.'); return; }
        if (label !== qr.label) qr.updateLabel(label);
        if (v('message') !== qr.message) qr.updateMessage(v('message'));
        // edited by hand: keep it out of "새 QR만 정리"
        s.meta[key] = { ...meta, desc: v('desc').trim(), hash: hash(qr.label + qr.message), manual: true };
        save();
        sheet.remove();
        const scroll = document.querySelector('#qrs_drawer .qrs-list')?.scrollTop ?? 0;
        renderDrawer();
        const list = document.querySelector('#qrs_drawer .qrs-list');
        if (list) list.scrollTop = scroll;
        renderFavStrip();
        toastr.success('저장했어요.');
    });
}

/** Asks, then deletes the QR from its set; the toast still puts it back in the same spot. */
export async function deleteQr(item) {
    const { set, qr, key } = item;
    const ok = await ctx().Popup.show.confirm(`'${esc(qr.label)}' QR을 지울까요?`, `'${esc(set.name)}' 세트에서 지워져요. 지운 뒤에 뜨는 알림을 누르면 되돌릴 수 있어요.`);
    if (!ok) return;
    const at = set.qrList.indexOf(qr);
    const data = qr.toJSON();
    qr.delete();
    const scroll = document.querySelector('#qrs_drawer .qrs-list')?.scrollTop ?? 0;
    renderDrawer();
    const list = document.querySelector('#qrs_drawer .qrs-list');
    if (list) list.scrollTop = scroll;
    renderFavStrip();
    toastr.info(`'${esc(qr.label)}' QR을 지웠어요.<br><b><u>되돌리기</u></b>`, 'QR 책장', {
        timeOut: 10000, extendedTimeOut: 5000, escapeHtml: false,
        onclick: () => {
            const back = set.addQuickReply({ ...data });
            // addQuickReply gives a new id and puts it last: restore the old spot
            set.qrList.splice(set.qrList.indexOf(back), 1);
            set.qrList.splice(Math.min(at, set.qrList.length), 0, back);
            set.save();
            rekey(key, keyOf(set, back));
            renderDrawer();
            renderFavStrip();
            toastr.success(`'${qr.label}' QR을 되돌렸어요.`);
        },
    });
}
/** Moves everything the shelf remembers about a QR to its new key (id changes on re-adding). */
function rekey(from, to) {
    const s = S();
    if (from === to) return;
    if (s.meta[from]) { s.meta[to] = s.meta[from]; delete s.meta[from]; }
    if (s.qrOverride[from]) { s.qrOverride[to] = s.qrOverride[from]; delete s.qrOverride[from]; }
    const swap = list => (list ?? []).map(k => (k === from ? to : k));
    s.favorites = swap(s.favorites);
    s.recent = swap(s.recent);
    s.hiddenQrs = swap(s.hiddenQrs);
    for (const k of Object.keys(s.cardOrder ?? {})) s.cardOrder[k] = swap(s.cardOrder[k]);
    save();
}

export function openSubmenu(item) {
    const subs = [];
    for (const link of item.qr.contextList ?? []) {
        const set = link.set;
        if (!set) continue;
        for (const qr of set.qrList) {
            if (qr.isHidden && !S().showHidden) continue;
            const key = keyOf(set, qr);
            subs.push({ set, qr, key, meta: S().meta[key] ?? null, section: 'general' });
        }
    }
    const sheet = openSheet(`<div class="qrs-detail-name">${esc(item.qr.label)} 하위 메뉴</div>
        <div class="qrs-grid">${subs.map(cardHtml).join('')}</div>`);
    const byKey = new Map(subs.map(i => [i.key, i]));
    sheet.querySelectorAll('.qrs-card').forEach(card => {
        const it = byKey.get(card.dataset.key);
        bindPress(card, () => runQr(it), () => {});
        const view = card.querySelector('.qrs-view');
        if (view) { for (const ev of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart']) view.addEventListener(ev, e => e.stopPropagation()); view.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); openView(it); }); }
    });
}

export function openSettingsSheet() {
    const s = S();
    const items = collect();
    const total = items.length;
    const done = items.filter(i => !needsOrganize(i)).length;
    const sheet = openSheet(settingsSheetHtml(s, done, total), null, { canClose: sh => okToDropCats(sh, '카테고리를 저장하지 않고 닫을까요?') });

    bindSettingsInputs(sheet, s);
    bindSettingsActions(sheet, s);
    // 저장 전 고친 카테고리를 들고 다시 여는 길(뺀 항목 다시 넣기)에서는 고친 것을 그대로 둠
    if (!keepCatEdits) catModel = textToCatModel(s.categoriesText);
    // 패널을 새로 열면 그룹은 전부 접힌 채(머리 줄만). 저장 뒤 다시 그린 패널은 펼쳐 둔 그대로
    if (!settingsReopen) { catUnfolded = new Set(); catMenu = null; catRenaming = null; }
    renderCatEditor(sheet);
    const hiddenN = (s.hiddenQrs ?? []).length + (s.hiddenSets ?? []).length;
    addSettingsNav(sheet, {
        0: `${done}/${total}`,
        1: String(categories().length),
        2: connectionProfiles().find(p => p.id === s.qrProfileId)?.name ?? '',
        7: hiddenN ? String(hiddenN) : '',
    });
}

/** 정리와 설정 패널의 글: 한방 정리, 카테고리, 실행 연결, 기록, 옮기기, 기억 청소, 모양, 뺀 항목 */
function settingsSheetHtml(s, done, total) {
    return `
      <div class="qrs-detail-name">정리와 설정</div>
      <div class="qrs-section">
        <div class="qrs-section-title">한방 정리 <small>${done}/${total} 정리됨</small></div>
        <div class="qrs-help">AI가 QR 내용을 읽고 이름, 한 줄 설명, 카테고리를 붙여요. 원본 QR은 그대로예요.</div>
        <label>정리에 쓸 연결 <select class="qrs-in" data-k="profileId">
          <option value="">지금 연결된 API</option>
          ${connectionProfiles().map(p => `<option value="${esc(p.id)}" ${s.profileId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select></label>
        <label>동시에 보낼 묶음 수 <select class="qrs-in" data-k="concurrency">
          ${[1, 2, 3, 4, 6].map(n => `<option value="${n}" ${Number(s.concurrency ?? 3) === n ? 'selected' : ''}>${n}개${n === 1 ? ' (느리지만 안전)' : n === 3 ? ' (기본)' : n === 6 ? ' (가장 빠름, 요청 한도 주의)' : ''}</option>`).join('')}
        </select></label>
        <label>한 번에 보낼 QR 수 <select class="qrs-in" data-k="batchSize">
          ${[10, 20, 30, 40].map(n => `<option value="${n}" ${Number(s.batchSize) === n ? 'selected' : ''}>${n}개${n === 20 ? ' (기본)' : n === 40 ? ' (빠름, 긴 응답 필요)' : ''}</option>`).join('')}
        </select></label>
        <div class="qrs-actions">
          <button class="qrs-btn qrs-btn-main" data-act="org-new">새 QR만 정리</button>
          <button class="qrs-btn" data-act="org-all">전부 다시 정리</button>
        </div>
        <label>한 카테고리만 다시 정리 <small>(새 카테고리를 만들었을 때 거기로 옮길 것만 다시 나눠요)</small>
          <select class="qrs-in" data-recat>${categories().map(c => `<option>${esc(c.label)}</option>`).join('')}</select></label>
        <div class="qrs-actions">
          <button class="qrs-btn" data-act="org-cat">이 카테고리 다시 정리</button>
        </div>
      </div>
      <div class="qrs-section">
        <div class="qrs-section-title">내 카테고리</div>
        <div class="qrs-help">그룹은 책장 윗줄 탭, 그 안의 카테고리는 그룹을 눌렀을 때 둘째 줄에 나와요. 설명을 적어 두면 AI가 더 잘 나눠 줘요. 이름을 바꾸면 그 안의 QR도 같이 따라가요.</div>
        <div class="qrs-cated"></div>
        <div class="qrs-actions"><button class="qrs-btn" data-act="cated-addgroup"><i class="fa-solid fa-folder-plus"></i>그룹 추가</button><button class="qrs-btn" data-act="cated-addcat"><i class="fa-solid fa-plus"></i>카테고리 추가</button></div>
        <div class="qrs-actions"><button class="qrs-btn qrs-btn-main" data-act="cats-save">카테고리 저장</button><button class="qrs-btn" data-act="cats-text">글로 한꺼번에 고치기</button><button class="qrs-btn" data-act="cats-reset">기본값으로</button></div>
        <textarea class="qrs-in qrs-cats qrs-hidden" rows="8">${esc(s.categoriesText)}</textarea>
      </div>
      <div class="qrs-section">
        <div class="qrs-section-title">QR 실행용 연결</div>
        <div class="qrs-help">책장에서 QR을 돌릴 때만 이 연결 프로필(API, 모델, 프리셋)로 잠깐 바꿨다가, 끝나면 원래 채팅 연결로 돌아와요. 가벼운 모델이나 짧은 프롬프트 프리셋을 쓰면 빠르고 저렴해요.</div>
        <label><select class="qrs-in" data-k="qrProfileId">
          <option value="">바꾸지 않기 (지금 채팅 연결 그대로)</option>
          ${connectionProfiles().map(p => `<option value="${esc(p.id)}" ${s.qrProfileId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select></label>
        <div class="qrs-help">채팅 연결도 <b>프로필로 저장된 상태</b>여야 원래대로 돌아올 수 있어요. 저장 안 한 연결 설정 변경은 돌아올 때 프로필 값으로 되돌아가요.</div>
      </div>
      <div class="qrs-section">
        <div class="qrs-section-title">QR 기록</div>
        <div class="qrs-help">QR 답은 채팅에서 치워져 이 채팅의 QR 기록(상자 아이콘)에 쓴 자리, 시간과 함께 남아요. AI는 읽지 않고, 여기서 언제든 채팅으로 꺼낼 수 있어요.</div>
        <label class="qrs-check"><input type="checkbox" data-k="autoArchive" ${s.autoArchive ? 'checked' : ''}> 책장에서 돌린 QR 답은 다음 메시지를 보낼 때 채팅에서 치워 QR 기록에 두기</label>
        <label class="qrs-check"><input type="checkbox" data-k="excludePending" ${s.excludePending ? 'checked' : ''}> 치우기 전에도 다음 답변에서 QR 답을 읽지 않게</label>
        <label class="qrs-check"><input type="checkbox" data-k="hideFromMemory" ${s.hideFromMemory ? 'checked' : ''}> QR 답이 나오자마자 기억/요약 확장에서 숨기기</label>
        <label class="qrs-check"><input type="checkbox" data-k="archiveSystem" ${s.archiveSystem ? 'checked' : ''}> 시스템 메시지(/sys 메뉴)도 치우기</label>
        <label class="qrs-check"><input type="checkbox" data-k="restoreAtUse" ${s.restoreAtUse ? 'checked' : ''}> 채팅에 넣을 때 맨 끝 대신 QR을 쓴 자리에 넣기 (다른 확장의 요약, 기록이 어긋날 수 있어요)</label>
      </div>
      <div class="qrs-section">
        <div class="qrs-section-title">정리 결과 옮기기</div>
        <div class="qrs-help">이름, 설명, 카테고리 같은 <b>정리 결과만</b> 파일 하나로 옮겨요. QR 내용 자체는 기본 Quick Reply에 있어서, 다른 기기에서도 같은 QR 세트가 먼저 있어야 해요. 세트 이름이나 순서가 달라도 <b>내용이 같은 QR을 찾아서</b> 붙여요.</div>
        <label class="qrs-check"><input type="checkbox" data-exp-mine checked> 내 즐겨찾기, 카드 순서, 탭 순서도 같이 넣기</label>
        <div class="qrs-actions">
          <button class="qrs-btn" data-act="export">내보내기</button>
          <button class="qrs-btn" data-act="import">가져오기</button>
        </div>
      </div>
      <div class="qrs-section">
        <div class="qrs-section-title">기억 청소</div>
        <div class="qrs-help">책장을 쓰기 전에 돌린 QR 결과가 요약이나 장기기억에 들어가 있다면, 이 채팅에서 흔적을 찾아 QR 기록으로 옮겨요. 옮기면 기억 확장도 그 부분을 지워요.</div>
        <div class="qrs-actions"><button class="qrs-btn" data-act="traces">예전 QR 흔적 찾기</button></div>
      </div>
      <div class="qrs-section">
        <div class="qrs-section-title">모양</div>
        <label>책장 높이 <small>(이 기기에만 적용)</small> <select class="qrs-in" data-shelf-height>
          ${hasSavedHeight() ? '<option value="custom" selected>직접 맞춘 크기</option>' : ''}
          <option value="full" ${!hasSavedHeight() && getShelfHeight() === 'full' ? 'selected' : ''}>많이: 화면 대부분</option>
          <option value="half" ${!hasSavedHeight() && getShelfHeight() === 'half' ? 'selected' : ''}>절반 (기본)</option>
          <option value="peek" ${!hasSavedHeight() && getShelfHeight() === 'peek' ? 'selected' : ''}>살짝: 두세 줄만</option>
        </select></label>
        <label>카드 크기 <small>(이 기기에만 적용)</small> <select class="qrs-in" data-size>
          <option value="small" ${getCardSize() === 'small' ? 'selected' : ''}>작게: 이모지만, 한 화면에 많이</option>
          <option value="normal" ${getCardSize() === 'normal' ? 'selected' : ''}>보통: 이모지 + 이름</option>
          <option value="large" ${getCardSize() === 'large' ? 'selected' : ''}>크게: 설명까지</option>
        </select></label>
        <label>여는 방법 <select class="qrs-in" data-k="openMode">
          <option value="handle" ${s.openMode !== 'icon' ? 'selected' : ''}>입력창 위 손잡이</option>
          <option value="icon" ${s.openMode === 'icon' ? 'selected' : ''}>입력창 안 아이콘</option>
        </select></label>
        <label>손잡이 위치 <select class="qrs-in" data-k="handlePos">
          <option value="center" ${!['left', 'right'].includes(s.handlePos) ? 'selected' : ''}>가운데</option>
          <option value="left" ${s.handlePos === 'left' ? 'selected' : ''}>왼쪽</option>
          <option value="right" ${s.handlePos === 'right' ? 'selected' : ''}>오른쪽</option>
        </select></label>
        <label>즐겨찾기 고정 줄 <select class="qrs-in" data-k="favRows">
          ${[0, 1, 2].map(n => `<option value="${n}" ${s.favRows === n ? 'selected' : ''}>${n ? `${n}줄` : '안 함'}</option>`).join('')}
        </select></label>
        <label class="qrs-check"><input type="checkbox" data-k="hideQrBar" ${s.hideQrBar ? 'checked' : ''}> 기본 QR바 숨기기</label>
        <label class="qrs-check"><input type="checkbox" data-k="showHidden" ${s.showHidden ? 'checked' : ''}> 숨김 처리된 QR도 보기</label>
      </div>
      <div class="qrs-section">
        <div class="qrs-section-title">책장에서 뺀 항목</div>
        ${(s.hiddenQrs ?? []).length
            ? `<div class="qrs-help">뺀 QR</div><div class="qrs-hidden-sets">${s.hiddenQrs.map(k => { const it = findItemAnySection(k); return `<span class="qrs-target-row"><span class="qrs-target-item">${esc(it?.qr.label ?? k)}</span><button class="qrs-x" data-unhide-qr="${esc(k)}" title="책장에 다시 넣기"><i class="fa-solid fa-rotate-left"></i></button></span>`; }).join('')}</div>`
            : ''}
        ${(s.hiddenSets ?? []).length
            ? `<div class="qrs-help">책장에서만 뺀 세트예요. QR은 지워지지 않았어요.</div>
               <div class="qrs-hidden-sets">${s.hiddenSets.map(n => `<span class="qrs-target-row"><span class="qrs-target-item">${esc(n)}</span><button class="qrs-x" data-unhide="${esc(n)}" title="책장에 다시 넣기"><i class="fa-solid fa-rotate-left"></i></button></span>`).join('')}</div>`
            : ((s.hiddenQrs ?? []).length ? '' : '<div class="qrs-help">책장에서 뺀 QR이 없어요. QR의 눈 모양 버튼을 누른 뒤 더 보기에서 <b>이 QR만 책장에서 빼기</b>나 <b>세트 통째로 빼기</b>를 누르면 뺄 수 있어요.</div>')}
        <label>설명 언어 <input class="qrs-in" data-k="outputLang" value="${esc(s.outputLang)}"></label>
        <label>'캐릭터' 대신 쓸 말 <input class="qrs-in" data-k="charWord" value="${esc(s.charWord ?? '')}" placeholder="비우면 '캐릭터' 그대로"></label>
        <label>'유저' 대신 쓸 말 <input class="qrs-in" data-k="userWord" value="${esc(s.userWord ?? '')}" placeholder="비우면 '유저' 그대로"></label>
        <div class="qrs-help">QR 이름의 '캐릭터 ○○'나 '유저 ○○'를 이 말로 바꿔 보여 줘요 (예: 깡통 해리포터 / 깡캐 해리포터). 설명 속 실제 봇이나 페르소나 이름은 그대로예요. 이미 정리된 것도 바로 바뀌어요.</div>
      </div>`;
}

/** 정리와 설정 패널: 고르기 칸 · 체크 칸을 바꾸면 바로 저장 */
function bindSettingsInputs(sheet, s) {
    sheet.querySelector('[data-size]')?.addEventListener('change', e => setCardSize(e.target.value));
    sheet.querySelector('[data-shelf-height]')?.addEventListener('change', e => setShelfHeight(e.target.value));
    sheet.querySelectorAll('[data-k]').forEach(inp => inp.addEventListener('change', () => {
        const k = inp.dataset.k;
        s[k] = inp.type === 'checkbox' ? inp.checked : (['favRows', 'batchSize', 'concurrency'].includes(k) ? Number(inp.value) : inp.value);
        save(); shelfState.dtNames = null; applyLayout();
        if (['charWord', 'userWord', 'showHidden'].includes(k)) {
            const d = document.getElementById('qrs_drawer');
            if (d?.querySelector('.qrs-list')) renderList(d, shelfItems()); // refresh the cards behind the sheet
        }
    }));
}

/** 정리와 설정 패널: 버튼 눌림(정리, 다시 보이기, 옮기기, 카테고리 손질) */
function bindSettingsActions(sheet, s) {
    sheet.addEventListener('click', e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act?.startsWith('org-')) { startOrganize(sheet, act); return; }
        if (act === 'traces') openTraceCleaner();
        const unhideQr = e.target.closest('[data-unhide-qr]')?.dataset.unhideQr;
        if (unhideQr) {
            s.hiddenQrs = (s.hiddenQrs ?? []).filter(k => k !== unhideQr);
            save(); renderDrawer(); reopenSettings(sheet);
            toastr.success('책장에 다시 넣었어요.');
        }
        const unhide = e.target.closest('[data-unhide]')?.dataset.unhide;
        if (unhide) {
            s.hiddenSets = (s.hiddenSets ?? []).filter(n => n !== unhide);
            save(); renderDrawer(); reopenSettings(sheet);
            toastr.success(`'${unhide}' 세트를 책장에 다시 넣었어요.`);
        }
        if (act === 'export') exportShelf(!!sheet.querySelector('[data-exp-mine]')?.checked);
        if (act === 'import') importShelf();
        if (act === 'cats-save') saveCatEditor(sheet);
        if (act === 'cats-reset') { catModel = textToCatModel(DEFAULT_CATEGORIES); sheet.querySelector('.qrs-cats').value = DEFAULT_CATEGORIES; renderCatEditor(sheet); }
        if (act === 'cats-text') {
            const ta = sheet.querySelector('.qrs-cats');
            if (ta.classList.contains('qrs-hidden')) { ta.value = catModelToText(catModel); ta.classList.remove('qrs-hidden'); }
            else { catModel = textToCatModel(ta.value); ta.classList.add('qrs-hidden'); renderCatEditor(sheet); }
        }
        if (act === 'cated-addgroup') { const c = { label: '새 카테고리', hint: '', orig: '' }; catOpen.add(c); catModel.push({ group: '새 그룹', cats: [c] }); catUnfolded.add('새 그룹'); renderCatEditor(sheet); }
        if (act === 'cated-addcat') { const c = { label: '새 카테고리', hint: '', orig: '' }; catOpen.add(c); catUnfolded.add(''); (catModel.find(g => !g.group) ?? catModel[catModel.push({ group: '', cats: [] }) - 1]).cats.push(c); renderCatEditor(sheet); }
    });
}

/** 정리 시작: 정리는 책장을 닫으므로 저장 전 카테고리가 있으면 먼저 묻고, 다시 정리(전부, 한 카테고리)는 개수를 보여 주고 물음 */
async function startOrganize(sheet, act) {
    if (!await okToDropCats(sheet, '카테고리를 저장하지 않고 정리할까요?')) return;
    if (act === 'org-new') { organize(false); return; }
    const again = 'AI가 이름, 설명, 카테고리를 다시 정해요. 직접 고친 QR은 바뀌지 않아요.';
    if (act === 'org-all') {
        const n = collect().filter(i => String(i.qr.message ?? '').trim() && !i.meta?.manual).length;
        if (await ctx().Popup.show.confirm(`QR ${n}개를 전부 다시 정리할까요?`, again)) organize(true);
        return;
    }
    const cat = sheet.querySelector('[data-recat]')?.value;
    const n = collect().filter(i => i.section === 'general' && i.meta?.cat === cat && !i.meta?.manual).length;
    if (await ctx().Popup.show.confirm(`'${esc(cat)}' 안의 QR ${n}개를 다시 정리할까요?`, again)) organize(false, cat);
}

// ---------- category editor ----------
let catModel = [];
// 펼친 카테고리 줄 · 접은 그룹: 다시 그려도(위아래로 옮기기 등) 그대로 두려고 모델의 항목으로 기억
let catOpen = new WeakSet();
// 펼친 그룹은 이름으로 기억: 저장하면 모델을 글에서 다시 지어 항목이 새것이 된다
let catUnfolded = new Set();
// ⋯ 를 눌러 손질 줄을 연 그룹 · 이름을 고치는 중인 그룹(이름)
let catMenu = null;
let catRenaming = null;
function textToCatModel(text) {
    const model = [{ group: '', cats: [] }];
    for (const raw of String(text || '').split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        if (line.startsWith('#')) { model.push({ group: line.replace(/^#+/, '').trim() || '그룹', cats: [] }); continue; }
        const i = line.indexOf(':');
        const label = (i >= 0 ? line.slice(0, i) : line).trim();
        if (label) model[model.length - 1].cats.push({ label, hint: i >= 0 ? line.slice(i + 1).trim() : '', orig: label });
    }
    return model;
}
function catModelToText(model) {
    const line = c => c.hint ? `${c.label} : ${c.hint}` : c.label;
    const free = model.filter(g => !g.group).flatMap(g => g.cats);
    return [...free.map(line), ...model.filter(g => g.group).flatMap(g => [`# ${g.group}`, ...g.cats.map(line)])].join('\n');
}
function renderCatEditor(sheet) {
    const box = sheet.querySelector('.qrs-cated');
    if (!box) return;
    if (!catModel.some(g => !g.group)) catModel.unshift({ group: '', cats: [] });
    const counts = {};
    for (const m of Object.values(S().meta ?? {})) counts[m?.cat] = (counts[m?.cat] ?? 0) + 1;
    const groups = catModel.filter(g => g.group).map(g => g.group);
    const opts = cur => `<option value="">그룹 없음</option>${groups.map(n => `<option ${n === cur ? 'selected' : ''}>${esc(n)}</option>`).join('')}`;
    box.innerHTML = catModel.map((g, gi) => `
      <div class="qrs-cated-group ${catUnfolded.has(g.group) ? '' : 'folded'}" data-g="${gi}">
        ${catGroupHead(g)}
        ${g.cats.map((c, ci) => `
          <div class="qrs-cated-row ${catOpen.has(c) ? 'open' : ''}" data-c="${ci}">
            <div class="qrs-cated-line" data-copen>
              <span class="qrs-cated-label">${esc(c.label || '(이름 없음)')}</span>
              <span class="qrs-cated-desc">${esc(c.hint)}</span>
              <span class="qrs-cated-n" title="이 카테고리의 QR 수">${counts[c.orig] ?? 0}</span>
            </div>
            ${catOpen.has(c) ? `<div class="qrs-cated-edit">
              <label>이름 <input class="qrs-in" data-cname value="${esc(c.label)}"></label>
              <label>그룹 <select class="qrs-in" data-cgroup>${opts(g.group)}</select></label>
              <label class="qrs-cated-wide">설명 (AI 정리용) <input class="qrs-in" data-chint value="${esc(c.hint)}"></label>
              <div class="qrs-cated-tools">
                <button class="qrs-mini" data-cmv="-1" title="위로"><i class="fa-solid fa-chevron-up"></i> 위로</button>
                <button class="qrs-mini" data-cmv="1" title="아래로"><i class="fa-solid fa-chevron-down"></i> 아래로</button>
                <button class="qrs-mini qrs-cated-del" data-cdel><i class="fa-solid fa-xmark"></i> 지우기</button>
              </div>
            </div>` : ''}
          </div>`).join('') || (g.group ? '<div class="qrs-help">아직 카테고리가 없어요. 다른 카테고리를 누른 뒤 \'그룹\'에서 이 그룹을 고르면 여기로 옮겨져요.</div>' : '')}
      </div>`).join('');
    const gOf = el => catModel[Number(el.closest('[data-g]').dataset.g)];
    const cOf = el => gOf(el).cats[Number(el.closest('[data-c]').dataset.c)];
    box.querySelectorAll('[data-gname]').forEach(i => {
        i.focus();
        i.select();
        i.addEventListener('keydown', e => {
            if (e.isComposing || e.keyCode === 229) return;
            if (e.key !== 'Enter' && e.key !== 'Escape') return;
            e.stopPropagation();
            e.preventDefault();
            if (e.key === 'Escape') i.value = gOf(i).group;
            i.blur();
        });
        i.addEventListener('blur', () => renameCatGroup(sheet, gOf(i), i.value.trim() || '그룹'));
    });
    box.querySelectorAll('[data-gmenu]').forEach(b => b.addEventListener('click', () => {
        const name = gOf(b).group;
        catMenu = catMenu === name ? null : name;
        renderCatEditor(sheet);
    }));
    box.querySelectorAll('[data-grename]').forEach(b => b.addEventListener('click', () => { catRenaming = gOf(b).group; renderCatEditor(sheet); }));
    box.querySelectorAll('[data-cname]').forEach(i => i.addEventListener('change', () => { cOf(i).label = i.value.trim(); renderCatEditor(sheet); }));
    box.querySelectorAll('[data-chint]').forEach(i => i.addEventListener('change', () => { cOf(i).hint = i.value.trim(); renderCatEditor(sheet); }));
    box.querySelectorAll('[data-copen]').forEach(n => n.addEventListener('click', () => {
        const c = cOf(n);
        if (catOpen.has(c)) catOpen.delete(c); else catOpen.add(c);
        renderCatEditor(sheet);
    }));
    box.querySelectorAll('[data-gfold]').forEach(b => b.addEventListener('click', () => {
        const name = gOf(b).group;
        if (catUnfolded.has(name)) catUnfolded.delete(name); else catUnfolded.add(name);
        renderCatEditor(sheet);
    }));
    box.querySelectorAll('[data-cgroup]').forEach(sel => sel.addEventListener('change', () => {
        const g = gOf(sel); const c = cOf(sel);
        g.cats.splice(g.cats.indexOf(c), 1);
        (catModel.find(x => x.group === sel.value) ?? catModel[0]).cats.push(c);
        renderCatEditor(sheet);
    }));
    box.querySelectorAll('[data-gmv]').forEach(b => b.addEventListener('click', () => {
        const i = catModel.indexOf(gOf(b)), j = i + Number(b.dataset.gmv);
        if (j < 1 || j >= catModel.length) return;
        [catModel[i], catModel[j]] = [catModel[j], catModel[i]]; renderCatEditor(sheet);
    }));
    box.querySelectorAll('[data-gdel]').forEach(b => b.addEventListener('click', () => {
        const g = gOf(b); catModel[0].cats.push(...g.cats); catModel.splice(catModel.indexOf(g), 1); renderCatEditor(sheet);
    }));
    box.querySelectorAll('[data-cmv]').forEach(b => b.addEventListener('click', () => {
        const list = gOf(b).cats, i = list.indexOf(cOf(b)), j = i + Number(b.dataset.cmv);
        if (j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]]; renderCatEditor(sheet);
    }));
    box.querySelectorAll('[data-cdel]').forEach(b => b.addEventListener('click', async () => {
        const c = cOf(b); const n = counts[c.orig] ?? 0;
        if (n && !await ctx().Popup.show.confirm(`'${esc(c.label)}' 카테고리를 지울까요?`, `이 카테고리의 QR ${n}개는 '미분류'가 돼요. '카테고리 저장'을 누르기 전까지는 바뀌지 않아요.`)) return;
        gOf(b).cats.splice(gOf(b).cats.indexOf(c), 1); renderCatEditor(sheet);
    }));
}
/** 그룹 머리 줄: 접기 화살표 · 이름 · 개수 · ⋯(그룹 없음은 ⋯ 없음). 이름은 고칠 때만 글 칸, ⋯ 를 누르면 그 아래 손질 줄 */
function catGroupHead(g) {
    const fold = `<button class="qrs-mini qrs-cated-fold" data-gfold title="접기/펼치기"><i class="fa-solid fa-chevron-${catUnfolded.has(g.group) ? 'down' : 'right'}"></i></button>`;
    const n = `<span class="qrs-cated-n">${g.cats.length}</span>`;
    if (!g.group) return `<div class="qrs-cated-ghead">${fold}<span class="qrs-cated-gname" data-gfold>그룹 없음 <small>(윗줄 탭에 바로 나와요)</small></span>${n}</div>`;
    const name = catRenaming === g.group
        ? `<input class="qrs-in qrs-cated-gin" data-gname value="${esc(g.group)}">`
        : `<span class="qrs-cated-gname" data-gfold>${esc(g.group)}</span>`;
    const tools = catMenu === g.group ? `<div class="qrs-cated-gtools">
          <button class="qrs-mini" data-grename><i class="fa-solid fa-pen"></i> 이름 바꾸기</button>
          <button class="qrs-mini" data-gmv="-1"><i class="fa-solid fa-chevron-up"></i> 위로</button>
          <button class="qrs-mini" data-gmv="1"><i class="fa-solid fa-chevron-down"></i> 아래로</button>
          <button class="qrs-mini qrs-cated-del" data-gdel title="그룹 안의 카테고리는 '그룹 없음'으로 옮겨져요"><i class="fa-solid fa-folder-minus"></i> 그룹 지우기</button>
        </div>` : '';
    return `<div class="qrs-cated-ghead">${fold}${name}${n}<button class="qrs-mini qrs-cated-more ${tools ? 'on' : ''}" data-gmenu title="그룹 고치기"><i class="fa-solid fa-ellipsis"></i></button></div>${tools}`;
}
/** 그룹 이름을 바꾸면 펼침 · 손질 줄 기억도 새 이름으로 */
function renameCatGroup(sheet, g, name) {
    if (catRenaming === null) return;
    catRenaming = null;
    if (catUnfolded.delete(g.group)) catUnfolded.add(name);
    if (catMenu === g.group) catMenu = name;
    g.group = name;
    renderCatEditor(sheet);
}
/** 지금 편집 중인 카테고리(글로 고치는 중이면 그 글) */
function catModelNow(sheet) {
    const ta = sheet.querySelector('.qrs-cats');
    return ta && !ta.classList.contains('qrs-hidden') ? textToCatModel(ta.value) : catModel;
}
/** 저장된 카테고리와 다르게 고쳐 둔 것이 있는지 */
function catDirty(sheet) {
    const text = model => catModelToText(model.map(g => ({ ...g, cats: g.cats.filter(c => c.label) })));
    return text(catModelNow(sheet)) !== text(textToCatModel(S().categoriesText));
}
/** 저장 전 카테고리가 있으면 버려도 되는지 물음. 없으면 바로 true */
async function okToDropCats(sheet, title) {
    if (!sheet.querySelector('.qrs-cated') || !catDirty(sheet)) return true;
    return !!await ctx().Popup.show.confirm(title, '고친 카테고리는 아직 저장되지 않았어요. 이대로 가면 고친 내용이 사라져요.');
}
function saveCatEditor(sheet) {
    const s = S();
    const ta = sheet.querySelector('.qrs-cats');
    if (!ta.classList.contains('qrs-hidden')) catModel = textToCatModel(ta.value);
    const all = catModel.flatMap(g => g.cats).filter(c => c.label);
    // renamed categories carry their QRs (and the remembered tab) along
    const renames = Object.fromEntries(all.filter(c => c.orig && c.orig !== c.label).map(c => [c.orig, c.label]));
    let moved = 0;
    for (const m of Object.values(s.meta ?? {})) if (m && renames[m.cat]) { m.cat = renames[m.cat]; moved++; }
    s.pickExcluded = s.pickExcluded.map(id => (id.startsWith('cat:') && renames[id.slice(4)] ? `cat:${renames[id.slice(4)]}` : id));
    for (const [from, to] of Object.entries(renames)) {
        s.tabOrder = s.tabOrder.map(t => t === `cat:${from}` ? `cat:${to}` : t);
        if (s.lastTab === `cat:${from}`) s.lastTab = `cat:${to}`;
    }
    s.categoriesText = catModelToText(catModel.map(g => ({ ...g, cats: g.cats.filter(c => c.label) })));
    save(); renderDrawer(); reopenSettings();
    toastr.success(moved ? `카테고리를 저장했어요. 이름을 바꾼 카테고리의 QR ${moved}개도 새 이름으로 옮겼어요.` : '카테고리를 저장했어요.');
}

const SETTINGS_TAB_KEY = 'qrShelf.settingsTab';
const NARROW_SHEET = '(max-width: 600px)';
/**
 * 정리 · 설정 패널: 넓은 화면은 왼쪽 세로 메뉴 + 오른쪽 내용, 좁은 화면은 메뉴 목록 → 누른 화면(왼쪽 위 뒤로).
 * values: 메뉴 줄 오른쪽에 작게 보일 지금 값(칸 번호 → 글)
 */
function addSettingsNav(sheet, values = {}) {
    const inner = sheet.querySelector('.qrs-sheet-inner');
    const secs = [...sheet.querySelectorAll('.qrs-section')];
    const names = secs.map(sec => sec.querySelector('.qrs-section-title')?.childNodes[0]?.textContent.trim() || '…');
    inner.classList.add('qrs-settings');
    secs.forEach(groupChecks);
    const menu = el(`<div class="qrs-set-menu">${names.map((n, i) => `<button class="qrs-set-item" data-i="${i}"><span>${esc(n)}</span>${values[i] ? `<small>${esc(values[i])}</small>` : ''}<i class="fa-solid fa-chevron-right"></i></button>`).join('')}</div>`);
    const body = el('<div class="qrs-set-body"><button class="qrs-set-back" title="메뉴로"><i class="fa-solid fa-arrow-left"></i> <span></span></button></div>');
    const wrap = el('<div class="qrs-set-wrap"></div>');
    wrap.append(menu, body);
    body.append(...secs);
    inner.append(wrap);
    let cur = 0;
    try { cur = Math.min(Number(localStorage.getItem(SETTINGS_TAB_KEY)) || 0, secs.length - 1); } catch { /* storage blocked */ }
    const show = i => {
        cur = i;
        secs.forEach((sec, k) => sec.classList.toggle('qrs-hidden', k !== i));
        menu.querySelectorAll('.qrs-set-item').forEach((b, k) => b.classList.toggle('on', k === i));
        body.querySelector('.qrs-set-back span').textContent = names[i];
        body.scrollTop = 0;
        try { localStorage.setItem(SETTINGS_TAB_KEY, String(i)); } catch { /* storage blocked */ }
    };
    menu.addEventListener('click', e => {
        const b = e.target.closest('[data-i]');
        if (!b) return;
        show(Number(b.dataset.i));
        inner.classList.add('qrs-set-page');
    });
    body.querySelector('.qrs-set-back').addEventListener('click', () => inner.classList.remove('qrs-set-page'));
    show(cur);
    // 좁은 화면은 늘 메뉴부터(다시 그려 연 패널은 보던 화면 그대로)
    if (!matchMedia(NARROW_SHEET).matches || settingsReopen) inner.classList.add('qrs-set-page');
}
/**
 * 한 칸 안의 체크 칸들을 고르는 줄들 아래 한 묶음으로 모은다(두 칸 격자에 섞이면 체크 상자 세로선이 줄마다 달랐다).
 * 묶음 자리는 마지막 고르는 줄 바로 뒤, 고르는 줄이 없으면 첫 체크 칸 자리
 */
function groupChecks(sec) {
    const checks = [...sec.querySelectorAll(':scope > label.qrs-check')];
    if (!checks.length) return;
    const rows = [...sec.querySelectorAll(':scope > label:not(.qrs-check)')].filter(l => l.querySelector('select'));
    const box = el('<div class="qrs-checks"></div>');
    const after = rows[rows.length - 1];
    if (after) after.after(box); else checks[0].before(box);
    box.append(...checks);
}
let settingsReopen = false;
let keepCatEdits = false;
/** from: 저장 전 카테고리를 들고 갈 지금 창(카테고리를 저장한 뒤 다시 열 때는 넘기지 않음) */
function reopenSettings(from = null) {
    settingsReopen = true;
    keepCatEdits = !!from;
    if (from) catModel = catModelNow(from);
    try { openSettingsSheet(); } finally { settingsReopen = false; keepCatEdits = false; }
}

// ---------- target character sheet ----------
export function openTargetSheet() {
    const s = S();
    const card = cardName();
    const cur = getTarget();
    const cast = castList();
    const canCast = !!currentAvatar();
    const sheet = openSheet(`
      <div class="qrs-detail-name">QR 대상 캐릭터</div>
      <div class="qrs-help">QR 속 <code>{{char}}</code>를 누구로 바꿀지 고를 수 있어요. <b>이 채팅에만</b> 적용돼요. 봇카드 하나에 여러 명이 들어 있는 다인봇용이에요.</div>
      <div class="qrs-target-list">
        <button class="qrs-target-item ${!cur ? 'on' : ''}" data-name="">${esc(card)} <small>봇카드 그대로</small></button>
        ${cast.map(n => `<span class="qrs-target-row"><button class="qrs-target-item ${n === cur ? 'on' : ''}" data-name="${esc(n)}">${esc(n)}</button><button class="qrs-x" data-del="${esc(n)}" title="목록에서 빼기"><i class="fa-solid fa-xmark"></i></button></span>`).join('')}
      </div>
      ${canCast ? `
        <div class="qrs-target-add"><input class="qrs-in" data-f="newname" placeholder="봇카드 속 캐릭터 이름 추가"><button class="qrs-btn" data-act="add">추가</button></div>
        <button class="qrs-btn" data-act="wi">월드인포에서 불러오기</button>
        <div class="qrs-wi-box"></div>`
        : '<div class="qrs-help">그룹 채팅이나 캐릭터가 없는 채팅에서는 목록을 저장할 수 없어요.</div>'}
      <div class="qrs-section">
        <div class="qrs-section-title">결과 메시지 이름</div>
        <label><select class="qrs-in" data-k="speakerMode">
          <option value="target" ${s.speakerMode === 'target' ? 'selected' : ''}>대상 캐릭터 이름으로 (기본)</option>
          <option value="card" ${s.speakerMode === 'card' ? 'selected' : ''}>봇카드 이름 그대로</option>
          <option value="custom" ${s.speakerMode === 'custom' ? 'selected' : ''}>직접 정하기</option>
        </select></label>
        <label class="qrs-speaker-custom ${s.speakerMode === 'custom' ? '' : 'qrs-hidden'}">보낼 이름
          <input class="qrs-in" data-k="speakerName" value="${esc(s.speakerName)}" placeholder="예: 시스템, 나레이터"></label>
        <div class="qrs-help">QR 끝의 <code>/sendas name={{char}}</code>(send 모드면 답장 이름)을 이 이름으로 바꿔요. 프로필 사진은 봇카드 사진을 그대로 써요.</div>
      </div>`);

    const reopen = () => { renderDrawer(); openTargetSheet(); };
    sheet.querySelectorAll('.qrs-target-item').forEach(b => b.addEventListener('click', () => {
        setTarget(b.dataset.name);
        toastr.info(b.dataset.name ? `이제 이 채팅에서는 QR 속 {{char}} 자리에 '${b.dataset.name}' 이름이 들어가요.` : '이제 이 채팅에서는 QR 속 {{char}} 자리에 원래 캐릭터 이름이 들어가요.');
        reopen();
    }));
    sheet.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
        setCastList(castList().filter(n => n !== b.dataset.del));
        if (getTarget() === b.dataset.del) setTarget('');
        reopen();
    }));
    sheet.querySelector('[data-act="add"]')?.addEventListener('click', () => {
        const v = sheet.querySelector('[data-f="newname"]').value.trim();
        if (!v) return;
        setCastList([...castList(), v]);
        reopen();
    });
    sheet.querySelector('[data-act="wi"]')?.addEventListener('click', () => loadWorldNames(sheet, reopen));
    sheet.querySelectorAll('[data-k]').forEach(inp => inp.addEventListener('change', () => {
        s[inp.dataset.k] = inp.value;
        save();
        sheet.querySelector('.qrs-speaker-custom').classList.toggle('qrs-hidden', s.speakerMode !== 'custom');
    }));
}

async function loadWorldNames(sheet, reopen) {
    const c = ctx();
    const box = sheet.querySelector('.qrs-wi-box');
    const books = new Set();
    const ch = c.characters[c.characterId];
    if (ch?.data?.extensions?.world) books.add(ch.data.extensions.world);
    if (c.chatMetadata?.world_info) books.add(c.chatMetadata.world_info);
    if (!books.size) { box.innerHTML = '<div class="qrs-help">이 캐릭터에 연결된 월드인포가 없어요.</div>'; return; }
    box.innerHTML = '<div class="qrs-help">불러오는 중…</div>';
    const names = [];
    for (const book of books) {
        try {
            const data = await c.loadWorldInfo(book);
            for (const e of Object.values(data?.entries ?? {})) {
                if (e.disable) continue;
                const n = String(e.comment || (Array.isArray(e.key) ? e.key[0] : '') || '').trim();
                if (n && n.length <= 40) names.push(n);
            }
        } catch (err) { console.warn(LOG, 'loadWorldInfo', book, err); }
    }
    const have = new Set(castList());
    const uniq = [...new Set(names)].filter(n => !have.has(n));
    if (!uniq.length) { box.innerHTML = '<div class="qrs-help">새로 추가할 항목이 없어요.</div>'; return; }
    box.innerHTML = `<div class="qrs-help">캐릭터인 항목만 골라 주세요 (장소나 설정은 빼고요).</div>
        <div class="qrs-wi-list">${uniq.map(n => `<label class="qrs-wi-chip"><input type="checkbox" value="${esc(n)}"> ${esc(n)}</label>`).join('')}</div>
        <button class="qrs-btn qrs-btn-main" data-act="wi-add">선택한 것 추가</button>`;
    box.querySelector('[data-act="wi-add"]').addEventListener('click', () => {
        const picked = [...box.querySelectorAll('input:checked')].map(i => i.value);
        if (!picked.length) return;
        setCastList([...castList(), ...picked]);
        reopen();
    });
}

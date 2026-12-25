// 내보내기 · 들여오기: 옛 QR 답 흔적 정리, 복사, 정리 결과 내보내기 · 들여오기, 채팅에 남은 QR 답 목록 글
import { esc } from '../lib/util.js';
import { ctx, el, isGenerating, S, keyOf, hash, save, SRC_FALLBACK_KEY, shelfState, shelfHooks } from './state.js';
import { allSets } from './data.js';
import { anchorAbove, cutIndices, SRC_KEY } from './messages.js';
import { carryMarks } from './marks.js';
import { QR_PROMPT_RE } from './run.js';
import { panelHeight, dragToClose, edgeHeight, renderDrawer, renderFavStrip } from './drawer.js';

function findTraces() {
    const chat = ctx().chat;
    const out = [];
    for (let i = 1; i < chat.length; i++) {
        const m = chat[i];
        if (!m || m.extra?.qrShelf || m.extra?.type) continue;
        const prev = out[out.length - 1];
        // 미리 체크하지 않음: 짐작으로 찾은 것이라 그냥 숨긴 일반 메시지까지 QR 기록으로 옮겨질 수 있음, 하나씩 보고 고르게
        if (m.is_system && !m._summarizedHidden) out.push({ i, reason: '내가 숨긴 메시지', checked: false });
        else if (m.is_user && QR_PROMPT_RE.test(m.mes ?? '')) out.push({ i, reason: 'QR 지시문 같아요', checked: false });
        else if (!m.is_user && prev?.i === i - 1 && prev.reason === 'QR 지시문 같아요') out.push({ i, reason: '위 지시문의 답', checked: false });
        else if (!m.is_user && !m.is_system && chat[i - 1] && !chat[i - 1].is_user && !chat[i - 1].is_system) out.push({ i, reason: '봇 메시지가 연달아 있어요 (QR 결과일 수도 있어요)', checked: false });
    }
    return out;
}

export function openTraceCleaner() {
    document.getElementById('qrs_traces')?.remove();
    const c = ctx();
    const traces = findTraces();
    const modal = el(`<div id="qrs_traces" class="qrs-modal" data-bl-native-ext-colors><div class="qrs-modal-inner">
        <div class="qrs-modal-head"><b>예전 QR 흔적 정리</b> <small>${traces.length}개 찾음</small><button class="qrs-sheet-close fa-solid fa-xmark" title="닫기"></button></div>
        <div class="qrs-arch-list">
          <div class="qrs-help">책장을 쓰기 전에 돌린 QR 결과를 찾아봤어요. 체크한 메시지는 <b>QR 기록으로 옮겨지고 채팅에서 빠져요.</b>
          메시지가 빠지면 그 메시지로 기억이나 요약을 만드는 확장도 대개 그 부분을 지워요. QR 기록(상자 아이콘)에서 언제든 다시 꺼낼 수 있어요.</div>
          <div class="qrs-trace-list">${traces.length ? traces.map((t, k) => {
            const m = c.chat[t.i];
            return `<label class="qrs-trace"><input type="checkbox" data-k="${k}" ${t.checked ? 'checked' : ''}>
              <span><b>#${t.i}</b> ${esc(m.name)} <small>· ${esc(t.reason)}</small><br><span class="qrs-trace-text">${esc(String(m.mes ?? '').replace(/\s+/g, ' ').slice(0, 120))}</span></span></label>`;
        }).join('') : '<div class="qrs-empty">찾은 흔적이 없어요.</div>'}</div>
          ${traces.length ? '<div class="qrs-actions"><button class="qrs-btn qrs-btn-main" data-act="go">체크한 메시지를 QR 기록으로 옮기기</button></div>' : ''}
          <div class="qrs-help">여러 메시지를 한데 묶은 요약(#10-20 같은 것)에 이미 들어간 내용은 같이 빠지지 않아요. 그 구간은 요약 확장에서 다시 요약해 주세요.</div>
        </div></div></div>`);
    document.body.append(modal);
    modal.querySelector('.qrs-sheet-close').addEventListener('click', () => modal.remove());
    const modalInner = modal.querySelector('.qrs-modal-inner');
    const modalSize = panelHeight(modalInner, 'modal', () => Math.round(window.innerHeight * 0.94));
    dragToClose(modalInner, '.qrs-modal-head', () => modal.remove(), { height: modalSize });
    edgeHeight(modalInner, modalSize, { centered: true });
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
    modal.querySelector('[data-act="go"]')?.addEventListener('click', async () => {
        if (shelfState.busy || isGenerating()) { toastr.info('답을 다 받은 뒤에 눌러 주세요.'); return; }
        const picked = [...modal.querySelectorAll('input[data-k]:checked')].map(i => traces[Number(i.dataset.k)].i).sort((a, b) => a - b);
        if (!picked.length) return;
        const ok = await c.Popup.show.confirm(`메시지 ${picked.length}개를 QR 기록으로 옮길까요?`, '채팅에서는 빠지고, QR 기록에서 다시 꺼낼 수 있어요.');
        if (!ok) return;
        const store = (c.chatMetadata.qrShelfArchive ??= []);
        // contiguous picks become one archive entry
        const groups = [], refs = [];
        for (const i of picked) {
            const g = groups[groups.length - 1];
            if (g && g[g.length - 1] === i - 1) g.push(i); else groups.push([i]);
        }
        for (const g of groups) {
            const run = `old${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
            const msgs = g.map(i => {
                const msg = structuredClone(c.chat[i]);
                msg.extra ??= {};
                msg.extra.qrShelf = { state: 'archived', run, label: '흔적', name: '예전 QR 흔적', set: '' };
                return carryMarks(msg, i);
            });
            const ref = anchorAbove(c.chat, g[0]);
            const entry = { run, ts: Date.now(), key: null, label: '흔적', name: '예전 QR 흔적', set: '', anchor: { at: -1, date: ref?.send_date ?? '' }, msgs };
            await shelfHooks.keepEntryRegex(c.chatMetadata, entry);
            store.push(entry);
            refs.push([entry, ref]);
        }
        await c.saveMetadata();
        await cutIndices(picked);
        for (const [entry, ref] of refs) entry.anchor.at = ref ? c.chat.indexOf(ref) : -1;
        await c.saveMetadata();
        modal.remove();
        toastr.success(`메시지 ${picked.length}개를 QR 기록으로 옮겼어요.`);
    });
}

// ---------- clipboard ----------
export async function copyText(text) {
    try {
        if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch { /* fall back below */ }
    // http on a LAN address has no clipboard API; use a temporary textarea instead
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    Object.assign(ta.style, { position: 'fixed', top: '-1000px', opacity: '0' });
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
}

// ---------- export / import of organize results ----------
export function exportShelf(includeMine) {
    const s = S();
    const entries = [];
    for (const set of allSets()) {
        for (const qr of set.qrList) {
            const key = keyOf(set, qr);
            const m = s.meta[key];
            if (!m) continue;
            entries.push({ key, label: qr.label, hash: hash(qr.label + qr.message), name: m.name, desc: m.desc, cat: m.cat, result: m.result ?? '', manual: !!m.manual });
        }
    }
    const data = {
        type: 'qr-shelf-export', version: 1, exportedAt: new Date().toISOString(),
        categoriesText: s.categoriesText,
        setInfo: Object.fromEntries(Object.entries(s.setInfo).map(([k, v]) => [k, { scope: v.scope, world: v.world }])),
        entries,
        ...(includeMine ? { mine: { favorites: s.favorites, cardOrder: s.cardOrder, tabOrder: s.tabOrder, hiddenTabs: s.hiddenTabs, qrOverride: s.qrOverride } } : {}),
    };
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `QR책장_정리결과_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toastr.success(`정리 결과 ${entries.length}개를 내보냈어요.`);
}

export function importShelf() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        let data;
        try { data = JSON.parse(await file.text()); } catch { toastr.error('파일을 읽지 못했어요.'); return; }
        if (data?.type !== 'qr-shelf-export' || !Array.isArray(data.entries)) { toastr.error('QR 책장에서 내보낸 파일이 아니에요.'); return; }
        await applyImport(data);
    });
    input.click();
}

async function applyImport(data) {
    const s = S();
    const c = ctx();
    // index local QRs by key and by content hash
    const byKey = new Map(), byHash = new Map();
    for (const set of allSets()) {
        for (const qr of set.qrList) {
            const key = keyOf(set, qr);
            const h = hash(qr.label + qr.message);
            byKey.set(key, h);
            if (!byHash.has(h)) byHash.set(h, []);
            byHash.get(h).push(key);
        }
    }
    let matched = 0, skippedManual = 0, missing = 0;
    const keyMap = new Map(); // exported key -> local key (for favorites/order)
    for (const e of data.entries) {
        let targets = [];
        if (byKey.get(e.key) === e.hash) targets = [e.key];
        else if (byHash.has(e.hash)) targets = byHash.get(e.hash);
        if (!targets.length) { missing++; continue; }
        keyMap.set(e.key, targets[0]);
        for (const t of targets) {
            if (s.meta[t]?.manual && !e.manual) { skippedManual++; continue; }
            s.meta[t] = { name: e.name ?? '', desc: e.desc ?? '', cat: e.cat ?? '', result: e.result ?? '', hash: e.hash, ...(e.manual ? { manual: true } : {}) };
            matched++;
        }
    }
    const differentCats = data.categoriesText && data.categoriesText.trim() !== String(s.categoriesText).trim();
    if (differentCats) {
        const ok = await c.Popup.show.confirm('카테고리 목록도 가져올까요?', '가져오면 지금 카테고리 목록이 파일의 목록으로 바뀌어요. 가져오지 않으면 지금 목록에 없는 카테고리의 QR은 미분류로 보여요.');
        if (ok) s.categoriesText = data.categoriesText;
    }
    for (const [name, info] of Object.entries(data.setInfo ?? {})) {
        if (!shelfState.qrApi?.getSetByName(name)) continue;
        s.setInfo[name] = { ...(s.setInfo[name] ?? {}), scope: info.scope, world: info.world };
    }
    if (data.mine) {
        const mapKey = k => keyMap.get(k) ?? k;
        const ok = await c.Popup.show.confirm('즐겨찾기와 순서도 가져올까요?', '지금 즐겨찾기, QR 순서, 탭 순서가 파일에 저장된 내용으로 바뀌어요.');
        if (ok) {
            s.favorites = [...new Set((data.mine.favorites ?? []).map(mapKey))];
            s.cardOrder = Object.fromEntries(Object.entries(data.mine.cardOrder ?? {}).map(([k, v]) => [k, v.map(mapKey)]));
            s.tabOrder = data.mine.tabOrder ?? [];
            s.hiddenTabs = data.mine.hiddenTabs ?? [];
            s.qrOverride = Object.fromEntries(Object.entries(data.mine.qrOverride ?? {}).map(([k, v]) => [mapKey(k), v]));
        }
    }
    save();
    renderDrawer();
    renderFavStrip();
    toastr.success(`${matched}개를 가져왔어요.${missing ? ` 이 기기에 없는 QR ${missing}개는 건너뛰었어요.` : ''}${skippedManual ? ` 직접 고친 ${skippedManual}개는 그대로 뒀어요.` : ''}`, '', { timeOut: 8000 });
}

// A collector outside the browser (e.g. a scheduled job) can't write settings.json safely while a tab
// is open, so it drops organize results into a file and the shelf merges them itself on start.
const AUTO_IMPORT_FILE = 'user/files/qr-shelf-import.json';
export async function autoImport() {
    const s = S();
    let data;
    try {
        const r = await fetch(`/${AUTO_IMPORT_FILE}?t=${Date.now()}`, { cache: 'no-store' });
        if (!r.ok) return;
        data = await r.json();
    } catch { return; }
    if (data?.type !== 'qr-shelf-export' || !Array.isArray(data.entries) || !data.stamp || data.stamp === s.autoImportStamp) return;
    const byHash = new Map();
    for (const set of allSets()) for (const qr of set.qrList) {
        const h = hash(qr.label + qr.message);
        if (!byHash.has(h)) byHash.set(h, []);
        byHash.get(h).push(keyOf(set, qr));
    }
    let n = 0;
    for (const e of data.entries) {
        for (const t of byHash.get(e.hash) ?? []) {
            // only fill QRs that aren't organized yet, so the user's own edits are never overwritten
            if (s.meta[t]?.hash === e.hash && !e.force) continue;
            s.meta[t] = { name: e.name ?? '', desc: e.desc ?? '', cat: e.cat ?? '', result: e.result ?? '', hash: e.hash, manual: true };
            n++;
        }
    }
    // regexes that come with collected QRs: added inside the page (a file edit would be overwritten by the open tab)
    let r = 0;
    const rx = ctx().extensionSettings.regex;
    if (Array.isArray(data.regexes) && Array.isArray(rx)) {
        const names = new Set(rx.map(x => x?.scriptName));
        for (const g of data.regexes) {
            if (!g?.scriptName || names.has(g.scriptName)) continue;
            rx.push({ ...g, id: crypto.randomUUID(), disabled: true });
            names.add(g.scriptName);
            r++;
        }
    }
    s.autoImportStamp = data.stamp;
    save();
    if (r) toastr.info(`QR에 쓰는 정규식 ${r}개를 꺼 둔 채로 추가했어요. 그 정규식을 쓰는 QR을 실행하면 켜져요.`, 'QR 책장');
    if (n) { renderDrawer(); renderFavStrip(); toastr.info(`${data.note || '새 QR'}: 정리 결과 ${n}개를 가져왔어요.`, 'QR 책장'); }
}

// ---------- 채팅에 남은 QR 답 목록 · 내보내기 글 ----------
/** 채팅에서 QR 출처 표시(qrboxSrc)가 붙은 AI 답들(스와이프마다 출처 · 번역) */
export function taggedChatItems(chat) {
    const items = [];
    (chat ?? []).forEach((m, i) => {
        if (!m || m.is_user) return;
        const swipes = Array.isArray(m.swipes) && m.swipes.length ? m.swipes : [m.mes ?? ''];
        const cur = Math.min(Math.max(m.swipe_id ?? 0, 0), swipes.length - 1);
        const srcOf = x => x?.[SRC_FALLBACK_KEY]?.src ?? x?.[SRC_KEY] ?? null;
        const sources = swipes.map((_, k) => srcOf(m.swipe_info?.[k]?.extra));
        if (!sources[cur]) sources[cur] = srcOf(m.extra);
        if (!sources.some(Boolean)) return;
        const translations = swipes.map((_, k) => (k === cur ? m.extra?.display_text : undefined) ?? m.swipe_info?.[k]?.extra?.display_text ?? null);
        items.push({ id: i, name: m.name ?? '', date: m.send_date ?? '', count: swipes.length, current: cur, srcLabel: sources[cur]?.label ?? null, sources, swipes, translations });
    });
    return items;
}
function exportItemOne(it, k, mode, toText) {
    const orig = String(it.swipes[k] ?? '');
    const trans = it.translations?.[k] ? toText(it.translations[k]) : null;
    if (mode === 'orig') return [orig];
    if (mode === 'trans') return [trans ?? '(번역 없음)'];
    return ['[원문]', orig, '', '[번역]', trans ?? '(번역 없음)'];
}
/** 내보내기 글: scope 'current'(펼친 답) | 'all'(스와이프 전부), text 'orig' | 'trans' | 'both' */
export function exportItemsText(items, { scope = 'current', text = 'orig', htmlToText: toText }) {
    const out = [];
    for (const it of items) {
        out.push(`=== ${[`#${it.id}`, it.name, it.date, it.srcLabel ? `출처: ${it.srcLabel}` : null].filter(Boolean).join(' · ')} ===`);
        if (scope === 'all' && it.swipes.length > 1) {
            it.swipes.forEach((_, k) => {
                const src = it.sources[k]?.label;
                out.push(`--- 변형 ${k + 1}/${it.swipes.length}${src ? ` (${src})` : ''} ---`, ...exportItemOne(it, k, text, toText));
            });
        } else out.push(...exportItemOne(it, it.current, text, toText));
        out.push('');
    }
    return out.join('\n');
}

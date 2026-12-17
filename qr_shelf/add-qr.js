// 책장에 넣기: 파일로 세트 넣기, 새 QR 만들기, 넣은 QR 이 들어갈 카테고리
import { addMaximize } from '../lib/textarea-max.js';
import { esc } from '../lib/util.js';
import { S, keyOf, hash, save, el, LOG, shelfState, shelfHooks } from './state.js';
import { collect, categories, allSets, groupOfTab } from './data.js';

// ---------- 넣기: 파일로 넣기와 새로 만들기, 넣은 QR 이 들어갈 카테고리. 하나씩 숨기기 · 지우기는 QR 보기 창에 ----------
const emptyNewQr = () => ({ open: false, label: '', setName: null, newSet: '', message: '' });   // setName: null 은 아직 안 고름, '' 은 새 세트
let newQr = emptyNewQr();
let lastPickedSet = null;      // 새로 만들기에서 마지막에 고른 세트
let sameNameSets = [];         // 파일로 넣다가 같은 이름 세트가 있어 물어볼 것들(앞에서부터 하나씩)

export const shelfItems = () => collect();

/** 쓰던 새 QR 글은 남기고 칸만 닫음 */
export function stopManaging() {
    shelfState.adding = false;
    shelfState.addCat = null;
    newQr.open = false;
    sameNameSets = [];
}

export function managePanelHtml() {
    const inside = sameNameSets.length ? sameNameHtml(sameNameSets[0]) : newQr.open ? newQrHtml() : '';
    const tall = newQr.open || sameNameSets.length;
    return `<div class="qrs-manage ${tall ? 'is-tall' : ''}">
        <div class="qrs-manage-row">
          <button class="qrs-mini" data-manage="file" title="QR 파일을 넣어요. PC에서는 파일을 책장 위로 드래그해도 돼요."><i class="fa-solid fa-file-import"></i> 파일로 넣기</button>
          <button class="qrs-mini ${newQr.open ? 'on' : ''}" data-manage="new" aria-expanded="${newQr.open}"><i class="fa-solid fa-plus"></i> 새로 만들기</button>
          <button class="qrs-mini qrs-manage-end" data-manage="end">끝내기</button>
        </div>
        ${addCatHtml()}
        ${inside}
      </div>`;
}
/** 넣은 QR이 들어갈 카테고리: 고른 것, 안 골랐으면 지금 보는 카테고리 탭, 그 밖의 탭이면 미분류 */
function chosenAddCat() {
    const labels = categories().map(c => c.label);
    const pick = shelfState.addCat ?? (shelfState.currentTab?.startsWith('cat:') ? shelfState.currentTab.slice(4) : '');
    return labels.includes(pick) ? pick : '';
}
/** 카테고리 버튼 줄: 미분류와 묶음 없는 카테고리가 첫 줄, 묶음마다 그 이름을 앞에 둔 줄 */
function addCatHtml() {
    const chosen = chosenAddCat();
    const pick = (label, text) => `<button type="button" class="${chosen === label ? 'on' : ''}" data-add-cat="${esc(label)}" aria-pressed="${chosen === label}">${esc(text)}</button>`;
    const groups = [{ name: '', buttons: [pick('', '미분류')] }];
    for (const c of categories()) {
        let group = groups.find(g => g.name === c.group);
        if (!group) groups.push(group = { name: c.group, buttons: [] });
        group.buttons.push(pick(c.label, c.label));
    }
    const rows = groups.map(g => `<div class="qrs-addcat-row">${g.name ? `<span class="qrs-addcat-group">${esc(g.name)}</span>` : ''}${g.buttons.join('')}</div>`).join('');
    return `<div class="qrs-addcat"><div class="qrs-addcat-title">넣을 카테고리</div>${rows}</div>`;
}
/** 방금 넣은 QR에 고른 카테고리를 붙임. 직접 고른 것으로 적어서 AI 정리가 옮기지 않음(QR 보기 창에서 고친 것과 같은 형식) */
function placeInAddCat(set, qrs = set?.qrList ?? []) {
    const cat = chosenAddCat();
    if (!cat || !set) return;
    const s = S();
    for (const qr of qrs) {
        const key = keyOf(set, qr);
        if (s.meta[key]?.cat) continue;
        s.meta[key] = { ...(s.meta[key] ?? {}), cat, hash: hash(qr.label + qr.message), manual: true };
    }
    save();
}
/** 새 QR을 넣을 수 있는 세트: 통째로 숨긴 세트에 넣으면 만들어도 책장에 안 보여서 뺌 */
function setsForNewQr() {
    const hiddenSets = new Set(S().hiddenSets ?? []);
    return allSets().map(set => set.name).filter(name => !hiddenSets.has(name));
}
function chosenSetName(names) {
    if (newQr.setName === '' || names.includes(newQr.setName)) return newQr.setName;
    return names.includes(lastPickedSet) ? lastPickedSet : names[0] ?? '';
}
function newQrHtml() {
    const names = setsForNewQr();
    const chosen = chosenSetName(names);
    const option = (value, text) => `<option value="${esc(value)}" ${value === chosen ? 'selected' : ''}>${esc(text)}</option>`;
    return `<div class="qrs-manage-form">
        <label>이름<input class="qrs-in text_pole" data-new="label" value="${esc(newQr.label)}"></label>
        <label>넣을 세트<select class="qrs-in text_pole" data-new="setName">${names.map(n => option(n, n)).join('')}${option('', '새 세트 만들기')}</select></label>
        <label data-new-set ${chosen ? 'hidden' : ''}>새 세트 이름<input class="qrs-in text_pole" data-new="newSet" value="${esc(newQr.newSet)}"></label>
        <label>내용<textarea class="qrs-in text_pole" data-new="message" rows="7">${esc(newQr.message)}</textarea></label>
        <div class="qrs-manage-row qrs-manage-right"><button class="qrs-mini" data-manage="cancel">취소</button><button class="qrs-mini qrs-mini-main" data-manage="create">만들기</button></div>
      </div>`;
}
function sameNameHtml(data) {
    const old = setOnSameFile(data.name);
    const oldCount = old?.qrList.length ?? 0;
    const left = sameNameSets.length > 1 ? ` (남은 파일 ${sameNameSets.length}개)` : '';
    return `<div class="qrs-manage-form">
        <div><b>${esc(old?.name ?? data.name)}</b> 세트가 이미 있어요.${left}</div>
        <div class="qrs-manage-help">덮어쓰면 지금 세트의 QR ${oldCount}개는 지워지고 파일의 QR ${data.qrList.length}개로 바뀌어요.</div>
        <label>다른 이름<input class="qrs-in text_pole" data-same-name value="${esc(freeSetName(data.name))}"></label>
        <div class="qrs-manage-row qrs-manage-right"><button class="qrs-mini" data-same="skip">넣지 않기</button><button class="qrs-mini qrs-btn-danger" data-same="replace">덮어쓰기</button><button class="qrs-mini" data-same="rename">다른 이름으로 넣기</button></div>
      </div>`;
}
function freeSetName(name) {
    let n = 2;
    while (setOnSameFile(`${name} (${n})`)) n++;
    return `${name} (${n})`;
}
/**
 * 서버가 세트를 저장할 파일 이름을 소문자로. 서버는 이름에서 파일에 못 쓰는 글자를 지우고(sanitize-filename) 그 이름으로 저장하므로,
 * 이 값이 같은 두 세트는 이름이 달라도 한 파일을 나눠 써서 뒤에 저장한 쪽이 앞 세트를 덮어쓴다. 맥과 윈도는 대소문자도 가리지 않는다
 */
function setFileKey(name) {
    const cleaned = `${name}.json`
        .replace(/[/?<>\\:*|"]/g, '')
        .replace(/[\x00-\x1f\x80-\x9f]/g, '')
        .replace(/^\.+$/, '')
        .replace(/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i, '')
        .replace(/[. ]+$/, '');
    // 서버처럼 255바이트에서 자름(글자 가운데에서는 자르지 않음)
    const encoder = new TextEncoder();
    let out = '', bytes = 0;
    for (const ch of cleaned) {
        bytes += encoder.encode(ch).length;
        if (bytes > 255) break;
        out += ch;
    }
    return out.toLowerCase();
}
/** 이 이름으로 저장하면 같은 파일을 쓰게 되는 세트. 이름이 똑같은 세트가 먼저, 없으면 null */
function setOnSameFile(name) {
    const key = setFileKey(name);
    return shelfState.qrApi.getSetByName(name) ?? allSets().find(set => setFileKey(set.name) === key) ?? null;
}

/** 목록을 다시 그리면 스크롤한 자리가 처음으로 돌아가므로 칸만 새로 그림 */
function refreshManagePanel() {
    const d = document.getElementById('qrs_drawer');
    d.querySelector('.qrs-manage')?.replaceWith(el(managePanelHtml()));
    bindManagePanel(d);
}
/** 카드 수가 바뀌어 책장을 다시 그려도 보던 자리는 그대로 */
function redrawKeepingScroll() {
    const scroll = document.querySelector('#qrs_drawer .qrs-list')?.scrollTop ?? 0;
    shelfHooks.renderDrawer();
    const list = document.querySelector('#qrs_drawer .qrs-list');
    if (list) list.scrollTop = scroll;
}
export function bindManagePanel(d) {
    const panel = d.querySelector('.qrs-manage');
    if (!panel) return;
    const on = (act, fn) => panel.querySelector(`[data-manage="${act}"]`)?.addEventListener('click', fn);
    on('file', pickSetFiles);
    on('new', () => { newQr.open = !newQr.open; refreshManagePanel(); });
    on('end', () => { stopManaging(); shelfHooks.renderDrawer(); });
    on('cancel', () => { newQr = emptyNewQr(); refreshManagePanel(); });
    on('create', e => createNewQr(e.currentTarget));
    panel.querySelectorAll('[data-add-cat]').forEach(b => b.addEventListener('click', () => { shelfState.addCat = b.dataset.addCat; refreshManagePanel(); }));
    addMaximize(panel);
    panel.querySelectorAll('[data-new]').forEach(field => field.addEventListener('input', () => {
        newQr[field.dataset.new] = field.value;
        if (field.dataset.new !== 'setName') return;
        if (field.value) lastPickedSet = field.value;
        panel.querySelector('[data-new-set]').hidden = field.value !== '';
    }));
    panel.querySelectorAll('[data-same]').forEach(b => b.addEventListener('click', () => answerSameName(b.dataset.same, panel)));
}

/** 만들 수 없으면 까닭을, 만들 수 있으면 null */
function newQrProblem(label, setName, isNewSet) {
    if (!label) return '이름을 적어 주세요.';
    if (!setName) return '새 세트 이름을 적어 주세요.';
    const set = isNewSet ? setOnSameFile(setName) : shelfState.qrApi.getSetByName(setName);
    if (isNewSet && set) return `'${set.name}' 세트가 이미 있어요.`;
    if (set?.qrList.some(qr => qr.label === label)) return `'${setName}' 세트에 '${label}' QR이 이미 있어요.`;
    return null;
}
async function createNewQr(button) {
    const label = newQr.label.trim(), message = newQr.message;
    const picked = chosenSetName(setsForNewQr());
    const setName = picked || newQr.newSet.trim();
    const problem = newQrProblem(label, setName, !picked);
    if (problem) { toastr.warning(problem); return; }
    button.disabled = true;
    try {
        if (!picked) await shelfState.qrApi.createSet(setName);
        // 만든 뒤 이름과 내용을 한 번 더 넣는 까닭: 열려 있는 실리태번 빠른 답장 설정 줄은 이 두 함수로만 바뀜
        const qr = shelfState.qrApi.createQuickReply(setName, label, { message });
        qr.updateLabel(label);
        qr.updateMessage(message);
        placeInAddCat(shelfState.qrApi.getSetByName(setName), [qr]);
        lastPickedSet = setName;
        newQr = emptyNewQr();
        showNewCard(keyOf(shelfState.qrApi.getSetByName(setName), qr));
        toastr.success(`'${label}' QR을 만들었어요.${hiddenSetNote(setName)}`);
    } catch (e) {
        console.warn(LOG, 'QR을 만들지 못함', e);
        button.disabled = false;
        toastr.error('QR을 만들지 못했어요.');
    }
}
/** 지금 탭이나 검색 결과에 없는 카드면 그 카드가 있는 탭으로 옮겨서 보여 줌 */
function showNewCard(key) {
    const items = shelfItems();
    const item = items.find(i => i.key === key);
    if (item && !shelfHooks.filterItems(items, shelfState.currentTab).includes(item)) {
        shelfState.searchText = '';
        const cat = item.section === 'general' && categories().some(c => c.label === item.meta?.cat) ? item.meta.cat : '';
        const home = cat ? `cat:${cat}` : { current: 'current', world: 'world', general: 'uncat' }[item.section];
        const tabs = shelfHooks.tabsFor(items);
        const shown = tabs.some(t => t.id === home) || (groupOfTab(home) && tabs.some(t => t.id === `grp:${groupOfTab(home)}`));
        shelfState.currentTab = shown ? home : 'all';
    }
    redrawKeepingScroll();
    document.querySelector(`#qrs_drawer .qrs-card[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' });
}
function hiddenSetNote(name) {
    return (S().hiddenSets ?? []).includes(name) ? ' 책장에서 뺀 세트라서 책장에는 보이지 않아요.' : '';
}

function pickSetFiles() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.multiple = true;
    input.addEventListener('change', () => importSetFiles([...input.files]));
    input.click();
}
/** 책장은 실리태번이 파일을 받는 자리(메시지 첨부, 카드 가져오기) 안에 있어, 여기서 멈추지 않으면 그쪽도 같은 파일을 받음 */
export function acceptSetDrops(d) {
    if (d.dataset.setDrops) return;
    d.dataset.setDrops = '1';
    const takes = e => shelfState.adding && e.dataTransfer?.types.includes('Files');
    d.addEventListener('dragover', e => {
        if (!takes(e)) return;
        e.preventDefault();
        e.stopPropagation();
    });
    d.addEventListener('drop', e => {
        if (!takes(e)) return;
        e.preventDefault();
        e.stopPropagation();
        importSetFiles([...e.dataTransfer.files]);
    });
}
async function importSetFiles(files) {
    for (const file of files) await importSetFile(file);
    redrawKeepingScroll();
}
async function importSetFile(file) {
    let data;
    try { data = JSON.parse(await file.text()); } catch { toastr.error(`'${file.name}' 파일을 읽지 못했어요. QR 파일이 맞는지 확인해 주세요.`); return; }
    const problem = setFileProblem(data);
    if (problem) { toastr.error(`'${file.name}' ${problem}`); return; }
    if (setOnSameFile(data.name)) { sameNameSets.push(data); return; }
    await addSetFromFile(data);
}
/** 실리태번 가져오기가 보는 것(version, name)에, 그다음 읽다가 멈출 형식까지 미리 봄 */
function setFileProblem(data) {
    if (data?.type === 'qr-shelf-export') return '파일은 책장 정리 결과예요. 설정의 가져오기에서 넣어 주세요.';
    if (!Number.isInteger(data?.version) || typeof data.name !== 'string' || !data.name.trim()) return '파일에는 QR 세트가 없어요.';
    if (Array.isArray(data.quickReplySlots) && !data.qrList) return '파일은 예전 형식의 세트라서 넣을 수 없어요.';
    const goodQr = qr => qr && typeof qr === 'object' && (qr.contextList == null || Array.isArray(qr.contextList) && qr.contextList.every(link => link && typeof link === 'object'));
    if (!Array.isArray(data.qrList) || !data.qrList.every(goodQr)) return '파일 안의 QR 목록이 깨져 있어요.';
    return null;
}
/** 실리태번 빠른 답장 설정의 세트 가져오기를 그대로 부름(같은 이름이 없을 때만: 있으면 실리태번이 창으로 물음) */
async function addSetFromFile(data) {
    await shelfState.qrApi.settingsUi.importSingleQrSet(new File([JSON.stringify(data)], `${data.name}.json`, { type: 'application/json' }));
    if (!shelfState.qrApi.getSetByName(data.name)) { toastr.error(`'${data.name}' 세트를 넣지 못했어요.`); return; }
    placeInAddCat(shelfState.qrApi.getSetByName(data.name));
    toastr.success(`'${data.name}' 세트(QR ${data.qrList.length}개)를 넣었어요.${hiddenSetNote(data.name)}`);
}
/**
 * 있는 세트에 파일 내용을 옮겨 담음. 지우고 새로 넣으면 그 세트를 켜 둔 곳(전역, 채팅, 캐릭터)이 풀렸고,
 * 다른 QR 의 하위 메뉴도 지운 세트를 가리켰다. 세트는 그대로 두고 저장되는 값만 파일 것으로 바꾼다(이름은 지금 것: 같은 파일)
 */
async function replaceSetFromFile(data) {
    const set = setOnSameFile(data.name);
    if (!set) { await addSetFromFile(data); return; }
    const { QuickReply } = await import('/scripts/extensions/quick-reply/src/QuickReply.js');
    // 새 QR 을 다 만든 뒤에 바꿈: 만들다 멈추면 지금 세트는 그대로
    const qrList = JSON.parse(JSON.stringify(data.qrList)).map(it => QuickReply.from(it));
    // 파일에 없는 값은 새로 넣을 때처럼 기본값으로. 고를 값은 실리태번이 저장하는 칸(toJSON) 그대로
    const blank = new set.constructor();
    for (const k of Object.keys(set.toJSON())) {
        if (k === 'version' || k === 'name' || k === 'qrList') continue;
        set[k] = data[k] ?? blank[k];
    }
    set.qrList.forEach(qr => qr.unrenderSettings());
    set.settingsDom?.remove();
    set.settingsDom = null;
    set.qrList = qrList;
    set.init();
    await set.save();   // 저장이 되면 실리태번이 QR 줄 버튼도 다시 그림
    set.updateColor();
    shelfState.qrApi.settingsUi.rerender();
    placeInAddCat(set);
    toastr.success(`'${set.name}' 세트를 파일 내용으로 덮어썼어요.${hiddenSetNote(set.name)}`);
}
async function answerSameName(answer, panel) {
    const data = sameNameSets[0];
    const name = panel.querySelector('[data-same-name]').value.trim();
    if (answer === 'rename' && !name) { toastr.warning('다른 이름을 적어 주세요.'); return; }
    const taken = answer === 'rename' && setOnSameFile(name);
    if (taken) { toastr.warning(`'${taken.name}' 세트가 이미 있어요.`); return; }
    panel.querySelectorAll('[data-same]').forEach(b => { b.disabled = true; });
    try {
        if (answer === 'replace') await replaceSetFromFile(data);
        if (answer === 'rename') await addSetFromFile({ ...data, name });
    } catch (e) {
        console.warn(LOG, '세트를 넣지 못함', e);
        toastr.error(`'${data.name}' 세트를 넣지 못했어요.`);
    }
    sameNameSets = sameNameSets.filter(x => x !== data);
    redrawKeepingScroll();
}

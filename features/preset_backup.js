// 프리셋 사본: 실리태번은 프리셋을 저장할 때 파일을 통째로 덮어써서, 잘못 저장하면 앞 내용으로 돌아갈 길이 없음.
// 사본을 남기는 일은 서버 플러그인이 함(저장 요청이 파일에 닿기 전에 지금 파일을 그대로 복사, 같은 내용이면 안 남김).
// 이 파일은 켜고 끌 때 서버에 알리고(끄면 서버가 사본을 안 남김), 세부 설정에서 사본 목록 · 미리 보기 · 메모 · 되돌리기 · 남길 개수를 다룬다.
// 되돌린 뒤엔 실리태번이 들고 있는 그 프리셋 값도 바꿔 둠: 안 바꾸면 화면의 프리셋 저장이 옛 값으로 다시 덮어씀. 지금 고른 프리셋이면 다시 골라 적용.
import { getPresetManager } from '../../../../preset-manager.js';

const BASE = '/api/plugins/breeze-server/preset-backups';
// 프리셋 종류 이름: 실리태번 화면(한국어)에 보이는 이름
const API_NAMES = {
    openai: 'Chat Completion', textgenerationwebui: 'Text Completion', kobold: 'KoboldAI', novel: 'NovelAI',
    instruct: '지시 템플릿', context: '컨텍스트 템플릿', sysprompt: '시스템 프롬프트', reasoning: 'Reasoning',
};
const NO_SERVER = { saw: '서버 플러그인이 없거나 옛 버전이라 사본을 남길 수 없어요' };
let api = null;

const post = (path, body) => fetch(`${BASE}/${path}`, { method: 'POST', headers: SillyTavern.getContext().getRequestHeaders(), body: JSON.stringify(body) });
const fail = () => toastr.error('서버 플러그인에 연결하지 못했어요');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function serverSettings(body) {
    let res;
    try { res = await post('settings', body); } catch { res = null; }
    if (!res?.ok) { api?.rest('server', NO_SERVER); return null; }
    const d = await res.json();
    if (!d.hooked) api?.rest('server', { saw: `이 실리태번 버전에서는 프리셋 저장에 끼울 수 없어요(${d.why})` });
    else api?.rest(null);
    return d;
}

export async function start(a) {
    api = a;
    await serverSettings({ enabled: true });
}

export async function stop() {
    try { await post('settings', { enabled: false }); } catch { /* 서버 없음: 남길 것도 없음 */ }
    api = null;
}

// ───────── 되돌린 값을 화면 쪽 목록에도 ─────────
function applyInMemory(apiId, name, text) {
    let pm = null;
    try { pm = getPresetManager(apiId); } catch { /* 이 종류 관리자 없음 */ }
    if (!pm) return 'reload';
    const { presets, preset_names } = pm.getPresetList();
    const keyed = Array.isArray(preset_names);
    const index = keyed ? preset_names.indexOf(name) : preset_names?.[name];
    if (index === undefined || index < 0) return 'reload';
    let data;
    try { data = JSON.parse(text); } catch { return 'reload'; }
    presets[index] = typeof presets[index] === 'string' ? text : data;
    if (pm.getSelectedPresetName() !== name) return 'stored';
    pm.selectPreset(keyed ? name : String(index));
    return 'applied';
}

// ───────── 미리 보기: 지금 파일과 다른 곳 ─────────
const promptKey = (p) => p?.identifier ?? p?.name;
function promptChanges(oldList, newList) {
    const was = new Map((oldList || []).map(p => [promptKey(p), p]));
    const now = new Map((newList || []).map(p => [promptKey(p), p]));
    const label = (p) => p?.name || p?.identifier || '이름 없음';
    const edited = [...was].filter(([k, p]) => now.has(k) && JSON.stringify(p) !== JSON.stringify(now.get(k))).map(([, p]) => label(p));
    const onlyBackup = [...was].filter(([k]) => !now.has(k)).map(([, p]) => label(p));
    const onlyNow = [...now].filter(([k]) => !was.has(k)).map(([, p]) => label(p));
    return [
        edited.length && `내용이 다른 프롬프트: ${edited.join(', ')}`,
        onlyBackup.length && `사본에만 있는 프롬프트: ${onlyBackup.join(', ')}`,
        onlyNow.length && `지금 파일에만 있는 프롬프트: ${onlyNow.join(', ')}`,
    ].filter(Boolean);
}
function differences(backupText, currentText) {
    if (currentText === null) return ['지금은 이 프리셋 파일이 없어요. 되돌리면 다시 생겨요.'];
    if (backupText === currentText) return ['지금 파일과 같아요.'];
    let a, b;
    try { a = JSON.parse(backupText); b = JSON.parse(currentText); } catch { return ['지금 파일과 달라요.']; }
    const keys = [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])]
        .filter(k => k !== 'prompts' && JSON.stringify(a?.[k]) !== JSON.stringify(b?.[k]));
    const lines = keys.length ? [`값이 다른 칸: ${keys.join(', ')}`] : [];
    lines.push(...promptChanges(a?.prompts, b?.prompts));
    return lines.length ? lines : ['줄바꿈이나 띄어쓰기만 달라요.'];
}

// ───────── 세부 설정 ─────────
// 사본 파일 이름 20261201102030123(-n).json → 2026-12-01 10:20:30
function whenOf(file) {
    const m = file.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/);
    return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}` : file;
}
const sizeOf = (n) => (n >= 1024 ? `${Math.round(n / 1024)}KB` : `${n}B`);

const STYLE = `
.etk-pb-group { margin: 6px 0; }
.etk-pb-head { cursor: pointer; min-height: 32px; }
.etk-pb-head > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.etk-pb-row { min-height: 32px; flex-wrap: wrap; }
.etk-pb-row > .etk-pb-when { flex: 1; min-width: 0; font-variant-numeric: tabular-nums; }
.etk-pb-note { opacity: .75; font-size: .9em; }
.etk-pb-more { margin: 2px 0 8px; }
.etk-pb-more pre { height: 200px; overflow: auto; margin: 4px 0 0; font-size: .8em; white-space: pre-wrap; word-break: break-all; }
`;
function ensureStyle() {
    if (document.getElementById('etk-pb-style')) return;
    const el = document.createElement('style');
    el.id = 'etk-pb-style';
    el.textContent = STYLE;
    document.head.append(el);
}

function keepRow(box, settings) {
    const row = document.createElement('div');
    row.innerHTML = `<div class="etk-sub">프리셋마다 남길 사본 수</div>
<div class="etk-flex"><input type="number" min="1" step="1" class="text_pole etk-pb-keep" placeholder="30"><small>넘으면 오래된 것부터 지워요. 메모를 붙인 사본은 남겨요.</small></div>`;
    const input = row.querySelector('.etk-pb-keep');
    input.value = settings.keep ?? '';
    input.addEventListener('change', async () => {
        const d = await serverSettings({ keep: input.value === '' ? null : Number(input.value) });
        if (d) input.value = d.keep ?? ''; else fail();
    });
    box.append(row);
}

// 사본 한 줄 아래에 펼치는 칸: 미리 보기 · 메모 고치기
async function showPreview(more, item) {
    more.innerHTML = '<div class="etk-empty-line">읽는 중…</div>';
    const res = await post('read', { api: item.api, name: item.name, file: item.file });
    if (!res.ok) { more.innerHTML = '<div class="etk-empty-line">사본을 읽지 못했어요.</div>'; return; }
    const { text, current } = await res.json();
    more.innerHTML = `${differences(text, current).map(l => `<div><small>${esc(l)}</small></div>`).join('')}<pre></pre>`;
    more.querySelector('pre').textContent = text;
}
function showNoteEditor(more, item, onSaved) {
    more.innerHTML = '<div class="etk-flex"><input type="text" class="text_pole" maxlength="200" placeholder="예: 말투 고치기 전"><div class="menu_button">저장</div></div>';
    const input = more.querySelector('input');
    input.value = item.note;
    const save = async () => {
        const res = await post('note', { api: item.api, name: item.name, file: item.file, note: input.value });
        if (!res.ok) { toastr.error('메모를 저장하지 못했어요'); return; }
        item.note = (await res.json()).note;
        onSaved();
    };
    more.querySelector('.menu_button').addEventListener('click', () => save().catch(fail));
    input.focus();
}

// 되돌리기는 같은 버튼을 한 번 더 눌러야 함(창을 띄워 묻지 않고 그 줄에서)
async function restore(item, button, reload) {
    if (button.dataset.armed !== '1') {
        button.dataset.armed = '1';
        button.textContent = '한 번 더 누르면 되돌려요';
        setTimeout(() => { if (button.isConnected) { button.dataset.armed = ''; button.textContent = '되돌리기'; } }, 4000);
        return;
    }
    const res = await post('restore', { api: item.api, name: item.name, file: item.file });
    if (!res.ok) { toastr.error(`프리셋 '${item.name}'을 되돌리지 못했어요`); return; }
    const out = await res.json();
    if (!out.same) toastr.warning('되돌린 파일이 사본과 달라요. 프리셋 파일을 직접 확인해 주세요.');
    const how = applyInMemory(item.api, item.name, out.text);
    const tail = how === 'applied' ? '지금 고른 프리셋이라 바로 적용했어요.' : how === 'reload' ? '새로고침하면 목록에도 보여요.' : '';
    toastr.success(`${whenOf(item.file)} 사본으로 되돌렸어요. 되돌리기 전 파일도 사본으로 남겼어요. ${tail}`, `프리셋 '${item.name}'`);
    reload();
}

function snapshotRow(item, reload) {
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="etk-flex etk-pb-row"><span class="etk-pb-when"></span><small></small>
<div class="menu_button" data-do="see">미리 보기</div><div class="menu_button" data-do="note">메모</div><div class="menu_button" data-do="restore">되돌리기</div></div>
<div class="etk-pb-note"></div><div class="etk-pb-more" hidden></div>`;
    const more = wrap.querySelector('.etk-pb-more');
    const paintNote = () => { wrap.querySelector('.etk-pb-note').textContent = item.note ? `메모: ${item.note}` : ''; };
    wrap.querySelector('.etk-pb-when').textContent = whenOf(item.file);
    wrap.querySelector('small').textContent = sizeOf(item.size);
    paintNote();
    let open = '';
    const toggle = (what, fill) => {
        if (open === what) { open = ''; more.hidden = true; return; }
        open = what; more.hidden = false; fill();
    };
    wrap.addEventListener('click', (e) => {
        const kind = e.target.closest('.menu_button')?.dataset.do;
        if (kind === 'see') toggle('see', () => showPreview(more, item).catch(fail));
        if (kind === 'note') toggle('note', () => showNoteEditor(more, item, () => { paintNote(); open = ''; more.hidden = true; }));
        if (kind === 'restore') restore(item, e.target.closest('.menu_button'), reload).catch(fail);
    });
    return wrap;
}

// 프리셋마다 한 줄, 누르면 그 자리에 사본 목록(새 것부터)
function groupRow(key, items, opened, reload) {
    const [apiId, ...rest] = key.split('/');
    const name = rest.join('/');
    const group = document.createElement('div');
    group.className = 'etk-pb-group';
    group.innerHTML = '<div class="etk-flex etk-pb-head"><i class="fa-solid fa-chevron-right"></i><span></span><small></small></div><div class="etk-pb-items" hidden></div>';
    group.querySelector('span').textContent = name;
    group.querySelector('small').textContent = `${API_NAMES[apiId] || apiId} · ${items.length}개`;
    const list = group.querySelector('.etk-pb-items');
    const icon = group.querySelector('i');
    const setOpen = (on) => {
        list.hidden = !on;
        icon.className = `fa-solid fa-chevron-${on ? 'down' : 'right'}`;
        if (on) opened.add(key); else opened.delete(key);
        if (on && !list.childElementCount) for (const item of [...items].reverse()) list.append(snapshotRow(item, reload));
    };
    group.querySelector('.etk-pb-head').addEventListener('click', () => setOpen(list.hidden));
    setOpen(opened.has(key));
    return group;
}

async function listInto(listBox, opened) {
    const reload = () => listInto(listBox, opened);
    let items = null;
    try { const res = await post('list', {}); items = res.ok ? (await res.json()).items : null; } catch { /* 아래 안내 */ }
    listBox.innerHTML = '';
    if (!items) { listBox.innerHTML = '<div class="etk-empty-line">서버 플러그인에서 사본 목록을 받지 못했어요.</div>'; return; }
    if (!items.length) { listBox.innerHTML = '<div class="etk-empty-line">아직 없어요. 프리셋을 저장하면 저장 전 파일이 여기 남아요.</div>'; return; }
    const groups = new Map();
    for (const item of items) {
        const key = `${item.api}/${item.name}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
    }
    for (const [key, list] of [...groups].sort((x, y) => x[0].localeCompare(y[0]))) listBox.append(groupRow(key, list, opened, reload));
}

export async function options(box) {
    ensureStyle();
    // 그리는 칸을 따로 두어, 기다리는 동안 설정 창이 box 에 붙인 다른 줄을 지우지 않게
    const own = document.createElement('div');
    own.innerHTML = '<div class="etk-empty-line">불러오는 중…</div>';
    box.append(own);
    const settings = await serverSettings({});
    own.innerHTML = '';
    if (!settings) { own.innerHTML = `<div class="etk-empty-line">${esc(NO_SERVER.saw)}</div>`; return; }
    keepRow(own, settings);
    own.insertAdjacentHTML('beforeend', '<div class="etk-sub">사본</div>');
    const listBox = document.createElement('div');
    own.append(listBox);
    await listInto(listBox, new Set());
}

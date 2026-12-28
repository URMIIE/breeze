// 프리셋 사본: 실리태번은 프리셋을 저장할 때 파일을 통째로 덮어써서, 잘못 저장하면 앞 내용으로 돌아갈 길이 없음.
// 사본을 남기는 일은 서버 플러그인이 함(저장 요청이 파일에 닿기 전에 지금 파일을 그대로 복사, 같은 내용이면 안 남김).
// 이 파일은 켜고 끌 때 서버에 알리고(끄면 서버가 사본을 안 남김), 세부 설정에서 사본 목록 · 미리 보기 · 메모 · 되돌리기 · 남길 개수를 다룬다.
// 되돌린 뒤엔 실리태번이 들고 있는 그 프리셋 값도 바꿔 둠: 안 바꾸면 화면의 프리셋 저장이 옛 값으로 다시 덮어씀. 지금 고른 프리셋이면 다시 골라 적용.
// 미리 보기에서 내용이 다른 프롬프트는 하나씩 따로 되돌릴 수 있음(파일의 그 프롬프트만 사본 것으로, 다른 프롬프트와 토글, 순서는 그대로).
import { getPresetManager } from '../../../../preset-manager.js';
import { pluginPost } from '../lib/plugin-api.js';
import { esc } from '../lib/util.js';
import { oai_settings, openai_settings, openai_setting_names, promptManager } from '../../../../openai.js';
import { saveSettingsDebounced } from '../../../../../script.js';
import { presetChanges, changeLines, textChanges, jsonChanges } from './preset_backup/diff.js';

// 프리셋 종류 이름: 실리태번 화면(한국어)에 보이는 이름
const API_NAMES = {
    openai: 'Chat Completion', textgenerationwebui: 'Text Completion', kobold: 'KoboldAI', novel: 'NovelAI',
    instruct: '지시 템플릿', context: '컨텍스트 템플릿', sysprompt: '시스템 프롬프트', reasoning: 'Reasoning',
};
const NO_SERVER = { saw: '서버 플러그인이 없거나 예전 버전이에요' };
let api = null;

const post = (path, body) => pluginPost(`preset-backups/${path}`, body);
const fail = () => toastr.error('서버 플러그인에 연결하지 못했어요');

async function serverSettings(body) {
    let res;
    try { res = await post('settings', body); } catch { res = null; }
    if (!res?.ok) { api?.rest('server', NO_SERVER); return null; }
    const d = await res.json();
    if (!d.hooked) api?.rest('server', { saw: `이 실리태번 버전에서는 프리셋 사본을 남길 수 없어요(${d.why})` });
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
/** 사본과 지금 파일에 다 있는데 내용이 다른 프롬프트: [{ was: 사본의 것, now: 지금 파일의 것 }] */
function editedPrompts(oldList, newList) {
    const now = new Map((newList || []).map(p => [promptKey(p), p]));
    return (oldList || [])
        .filter(p => now.has(promptKey(p)) && JSON.stringify(p) !== JSON.stringify(now.get(promptKey(p))))
        .map(p => ({ was: p, now: now.get(promptKey(p)) }));
}
// 켜고 끈 프롬프트, 정규식, 태번 헬퍼 스크립트까지 이름으로(preset_backup/diff.js)
function differences(backupText, currentText) {
    if (currentText === null) return ['지금은 이 프리셋 파일이 없어요. 되돌리면 다시 생겨요.'];
    if (backupText === currentText) return ['지금 파일과 같아요.'];
    let a, b;
    try { a = JSON.parse(backupText); b = JSON.parse(currentText); } catch { return ['지금 파일과 달라요.']; }
    const lines = changeLines(presetChanges(a, b), 'now');
    return lines.length ? lines : ['줄바꿈이나 띄어쓰기만 달라요.'];
}
/** 이 사본 바로 뒤 저장에서 바뀐 것(글 줄들). 뒤 사본을 읽지 못하면 null */
async function savedChanges(item, backupText, next) {
    try {
        const res = await post('read', { api: next.api, name: next.name, file: next.file });
        if (!res.ok) return null;
        const lines = changeLines(presetChanges(JSON.parse(backupText), JSON.parse((await res.json()).text)), 'saved');
        return lines.length ? lines : ['줄바꿈이나 띄어쓰기만 바뀌었어요.'];
    } catch { return null; }
}

// ───────── 프리셋 폴더 창에서 쓰는 것(그 프리셋의 사본만) ─────────
/** 그 프리셋의 사본을 새 것부터. 서버에서 받지 못하면 null */
export async function backupsOf(apiId, name) {
    try {
        const res = await post('list', {});
        if (!res.ok) return null;
        return (await res.json()).items.filter(item => item.api === apiId && item.name === name).reverse();
    } catch { return null; }
}
/** 그 사본이 지금 파일과 다른 곳(글 줄들). 읽지 못하면 null */
export async function backupDiff(item) {
    try {
        const res = await post('read', { api: item.api, name: item.name, file: item.file });
        if (!res.ok) return null;
        const { text, current } = await res.json();
        return differences(text, current);
    } catch { return null; }
}
/** 그 사본으로 프리셋 파일을 되돌리고 실리태번이 들고 있는 값도 맞춤 → 됐으면 true(알림은 여기서) */
export async function restoreBackup(item) {
    let res = null;
    try { res = await post('restore', { api: item.api, name: item.name, file: item.file }); } catch { res = null; }
    if (!res?.ok) { toastr.error(`'${item.name}' 프리셋을 되돌리지 못했어요`); return false; }
    const out = await res.json();
    if (!out.same) toastr.warning('되돌린 파일이 사본과 달라요. 프리셋 파일을 직접 확인해 주세요.');
    const how = applyInMemory(item.api, item.name, out.text);
    const tail = how === 'applied' ? '지금 고른 프리셋이라 바로 적용했어요.' : how === 'reload' ? '새로고침하면 프리셋 목록에 나와요.' : '';
    toastr.success(`${whenOf(item.file)} 사본으로 되돌렸어요. 되돌리기 전 파일도 사본으로 남겼어요. ${tail}`, `프리셋 '${item.name}'`);
    return true;
}

// ───────── 세부 설정 ─────────
// 사본 파일 이름 20261201102030123(-n).json → 2026-12-01 10:20:30
export function whenOf(file) {
    const m = file.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/);
    return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}` : file;
}
const sizeOf = (n) => (n >= 1024 ? `${Math.round(n / 1024)}KB` : `${n}B`);

const STYLE = `
.etk-pb-keeprow { align-items: center; gap: 10px; }
.etk-pb-keeprow > .etk-pb-keep { flex: 0 0 72px; width: 72px; margin: 0; text-align: center; }
.etk-pb-keeprow > small { flex: 1; min-width: 0; }
.etk-pb-head, .etk-pb-row { margin: 0; }
.etk-pb-group { border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent); }
.etk-pb-group.etk-pb-open { border-bottom: 0; }
.etk-pb-head { cursor: pointer; min-height: 44px; padding: 0 2px; }
.etk-pb-head > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.etk-settings .etk-options .etk-pb-head > small { flex: 0 0 auto; white-space: nowrap; overflow: visible; opacity: .6; }
.etk-pb-open > .etk-pb-head { margin-bottom: 8px; border-bottom: 2px solid currentColor; }
.etk-settings .etk-options .etk-pb-open > .etk-pb-head > small { opacity: 1; }
.etk-pb-row { min-height: 40px; gap: 6px; align-items: center; padding: 0 12px; cursor: pointer; }
.etk-pb-row > .etk-pb-when { flex: 1; min-width: 0; white-space: nowrap; font-variant-numeric: tabular-nums; }
.etk-pb-row > .menu_button { margin: 0; flex: 0 0 auto; white-space: nowrap; }
.etk-pb-row.etk-pb-on { border-radius: 8px 8px 0 0; background: color-mix(in srgb, currentColor 6%, transparent); }
.etk-pb-note { opacity: .75; font-size: .9em; padding: 0 12px; }
.etk-pb-note:empty { display: none; }
.etk-pb-more { margin: 0 0 14px; padding: 0 12px 10px; border-radius: 0 0 8px 8px; background: color-mix(in srgb, currentColor 6%, transparent); font-size: 13px; }
.etk-pb-tabs { display: flex; gap: 16px; overflow-x: auto; margin-bottom: 6px; border-bottom: 1px solid color-mix(in srgb, currentColor 14%, transparent); }
.etk-pb-tabs > span { flex: 0 0 auto; padding: 8px 0 7px; margin-bottom: -1px; white-space: nowrap; cursor: pointer; opacity: .6; border-bottom: 2px solid transparent; }
.etk-pb-tabs > span.etk-pb-on { opacity: 1; font-weight: 600; border-bottom-color: currentColor; }
/* 실리태번이 interactable 의 모서리를 둥글게 해서 밑줄 끝이 휘지 않게 */
.etk-pb-head.interactable, .etk-pb-tabs > span.interactable { border-radius: 0; outline-offset: -1px; }
.etk-pb-tabs > span > em { font-style: normal; font-weight: 400; opacity: .7; margin-left: 4px; }
.etk-pb-kind { opacity: .65; font-size: 12px; margin: 8px 0 2px; }
.etk-pb-name { display: flex; align-items: center; min-height: 34px; cursor: pointer; }
.etk-pb-name > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.etk-pb-name.etk-pb-on > span { white-space: normal; overflow-wrap: anywhere; padding: 6px 0; }
.etk-pb-rest { padding: 6px 0; cursor: pointer; opacity: .7; text-decoration: underline; }
.etk-pb-compare { margin: 0 0 8px; }
.etk-pb-compare > small { display: block; opacity: .65; margin: 8px 0 2px; }
.etk-pb-value { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 12px; padding: 6px 0; font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }
.etk-pb-value > span:first-child { opacity: .7; }
.etk-pb-value > span:last-child { margin-left: auto; text-align: right; }
.etk-pb-hunk { margin: 8px 0; font-size: 12px; line-height: 18px; white-space: pre-wrap; overflow-wrap: anywhere; }
.etk-pb-hunk > div { display: flex; gap: 8px; }
.etk-pb-hunk > div > small { flex: 0 0 28px; opacity: .65; }
.etk-pb-hunk > div > span { flex: 1; min-width: 0; opacity: .7; }
.etk-pb-hunk > div > span > b { font-weight: inherit; opacity: 1; border-radius: 3px; background: color-mix(in srgb, currentColor 18%, transparent); }
.etk-pb-hunk > div > span > i { font-style: normal; }
.etk-pb-compare > .menu_button { display: inline-block; margin: 12px 0 6px; }
.etk-pb-line { padding: 6px 0; overflow-wrap: anywhere; }
.etk-pb-next { margin-top: 10px; }
.etk-pb-next > b { display: block; font-weight: 600; }
.etk-pb-next > div { opacity: .8; overflow-wrap: anywhere; padding-top: 4px; }
.etk-pb-tail { display: flex; justify-content: space-between; gap: 12px; margin-top: 8px; }
.etk-pb-tail > span { padding: 6px 0; cursor: pointer; opacity: .75; text-decoration: underline; }
.etk-pb-edit { margin-top: 6px; }
.etk-pb-foot { justify-content: flex-end; margin: 4px 0 12px; cursor: default; }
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
<div class="etk-flex etk-pb-keeprow"><input type="number" min="1" step="1" class="text_pole etk-pb-keep" placeholder="30"><small>최근 사본은 이 수만큼 모두 남겨요. 그보다 오래된 사본은 하루에 하나씩만 30일 치를 남기고, 메모를 붙인 사본은 지우지 않아요.</small></div>`;
    const input = row.querySelector('.etk-pb-keep');
    input.value = settings.keep ?? '';
    input.addEventListener('change', async () => {
        const d = await serverSettings({ keep: input.value === '' ? null : Number(input.value) });
        if (d) input.value = d.keep ?? ''; else fail();
    });
    box.append(row);
}

// ───────── 사본 한 줄 아래에 펼치는 미리 보기 ─────────
// 바뀐 곳을 탭 넷으로 가름: 꺼짐, 켜짐, 내용 다름, 그 밖. 탭 안은 [분류 이름, 이름들]
const KINDS = [['프롬프트', 'toggles', 'prompts'], ['정규식', 'regex', 'regex'], ['태번 헬퍼 스크립트', 'scripts', 'scripts']];
function changeTabs(ch) {
    const tab = (id, label, groups) => ({ id, label, groups: groups.filter(g => g[1].length), count: groups.reduce((n, g) => n + g[1].length, 0) });
    const etc = [['값이 다른 설정', ch.keys]];
    for (const [kind, , list] of KINDS) etc.push([`사본에만 있는 ${kind}`, ch[list].gone], [`지금 파일에만 있는 ${kind}`, ch[list].added]);
    const tabs = [
        tab('off', '꺼짐', KINDS.map(([kind, turned]) => [kind, ch[turned].off])),
        tab('on', '켜짐', KINDS.map(([kind, turned]) => [kind, ch[turned].on])),
        tab('edited', '내용 다름', KINDS.map(([kind, , list]) => [kind, ch[list].edited])),
        tab('etc', '그 밖', etc),
    ];
    if (ch.order) { tabs[3].count++; tabs[3].order = true; }
    return tabs.filter(t => t.count);
}

const HUNKS = 20;   // 프롬프트 하나에서 보여 줄 달라진 곳 수
const SHOWN = 3;   // 분류마다 처음 보이는 이름 수, 나머지는 '더 보기'
// 이름 줄들. make(이름, 차례)가 줄 요소를 돌려줌. 많으면 처음 몇 개만 그리고 나머지는 눌렀을 때 그림
function nameRows(box, list, make) {
    list.slice(0, SHOWN).forEach((x, i) => box.append(make(x, i)));
    if (list.length <= SHOWN) return;
    const rest = document.createElement('div');
    rest.className = 'etk-pb-rest interactable';
    rest.textContent = `${list.length - SHOWN}개 더 보기`;
    rest.addEventListener('click', () => rest.replaceWith(...list.slice(SHOWN).map((x, i) => make(x, i + SHOWN))));
    box.append(rest);
}
// 이름 한 줄: 누르면 잘린 이름이 다 보임
function plainName(name) {
    const row = document.createElement('div');
    row.className = 'etk-pb-name interactable';
    row.innerHTML = '<span></span>';
    row.firstChild.textContent = name;
    row.addEventListener('click', () => row.classList.toggle('etk-pb-on'));
    return row;
}

function tabBody(body, tab, ctx) {
    body.innerHTML = '';
    const labels = tab.id === 'etc' || tab.groups.length > 1 || tab.groups[0]?.[0] !== '프롬프트';
    for (const [kind, list] of tab.groups) {
        if (labels) body.insertAdjacentHTML('beforeend', `<div class="etk-pb-kind">${esc(kind)}</div>`);
        if (tab.id === 'edited' && kind === '프롬프트' && ctx.pairs.length) nameRows(body, ctx.pairs, (pair) => promptRow(ctx.item, pair, ctx.reload));
        else if (kind === '값이 다른 설정') body.insertAdjacentHTML('beforeend', `<div class="etk-pb-line">${esc(list.join(', '))}</div>`);
        else nameRows(body, list, plainName);
    }
    if (tab.order) body.insertAdjacentHTML('beforeend', '<div class="etk-pb-line">프롬프트 순서가 달라요.</div>');
}

// next: 이 사본 바로 뒤에 남은 사본(가장 새 사본이면 없음: 그 뒤 저장이 곧 지금 파일)
async function showPreview(more, item, reload, next, paintNote) {
    more.innerHTML = '<div class="etk-empty-line">읽는 중…</div>';
    const res = await post('read', { api: item.api, name: item.name, file: item.file });
    if (!res.ok) { more.innerHTML = '<div class="etk-empty-line">사본을 읽지 못했어요.</div>'; return; }
    const { text, current } = await res.json();
    let a = null, b = null;
    try { a = JSON.parse(text); b = current === null ? null : JSON.parse(current); } catch { a = null; }
    const tabs = a && b && text !== current ? changeTabs(presetChanges(a, b)) : [];
    more.innerHTML = '<div class="etk-pb-tabs"></div><div class="etk-pb-body"></div><div class="etk-pb-next"></div><div class="etk-pb-tail"><span class="interactable" data-do="note"></span><span class="interactable" data-do="raw">파일 원문 보기</span></div><div class="etk-pb-edit" hidden></div>';
    const bar = more.querySelector('.etk-pb-tabs'), body = more.querySelector('.etk-pb-body');
    if (!tabs.length) {
        bar.remove();
        body.innerHTML = `<div class="etk-pb-line">${esc(differences(text, current)[0])}</div>`;
    } else {
        // 프롬프트는 Chat Completion 프리셋에만 있음. 식별자가 있는 것만 하나씩 되돌릴 수 있음
        const pairs = item.api === 'openai' ? editedPrompts(a.prompts, b.prompts) : [];
        const ctx = { item, reload, pairs };
        const pick = (tab) => {
            for (const el of bar.children) el.classList.toggle('etk-pb-on', el.dataset.tab === tab.id);
            tabBody(body, tab, ctx);
        };
        for (const tab of tabs) {
            const el = document.createElement('span');
            el.className = 'interactable';
            el.dataset.tab = tab.id;
            el.innerHTML = `${esc(tab.label)}<em>${tab.count}</em>`;
            el.addEventListener('click', () => pick(tab));
            bar.append(el);
        }
        pick(tabs[0]);
    }
    if (next) {
        // 무엇이 언제 바뀌었는지 찾을 때: 사본마다 그 바로 뒤 저장이 바꾼 것만 따로
        savedChanges(item, text, next).then(lines => {
            const box = more.querySelector('.etk-pb-next');
            if (box && lines) box.innerHTML = `<b>바로 뒤 저장(${esc(whenOf(next.file))})에서 바뀐 것</b>${lines.map(l => `<div>${esc(l)}</div>`).join('')}`;
        });
    }
    const noteLink = more.querySelector('[data-do="note"]'), edit = more.querySelector('.etk-pb-edit');
    const paintLink = () => { noteLink.textContent = item.note ? '메모 고치기' : '메모 붙이기'; };
    paintLink();
    noteLink.addEventListener('click', () => {
        edit.hidden = !edit.hidden;
        if (!edit.hidden) showNoteEditor(edit, item, () => { edit.hidden = true; paintLink(); paintNote(); });
    });
    const rawLink = more.querySelector('[data-do="raw"]');
    rawLink.textContent = `파일 원문 보기 (${sizeOf(item.size)})`;
    rawLink.addEventListener('click', () => openRaw(text));
}

// 사본 원문은 이 화면에 넣지 않고 새 탭으로 엶: 프리셋 파일은 몇 MB 까지 커지는데, 화면의 글을 훑어 바꾸는 스크립트가 있으면
// 그만한 글 하나에 화면이 몇 분씩 멈췄음(훑는 시간이 글 길이보다 훨씬 빨리 늘어남)
function openRaw(text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    if (!window.open(url, '_blank')) toastr.warning('새 탭을 열지 못했어요. 브라우저의 팝업 차단을 확인해 주세요.');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ───────── 프롬프트 하나만 되돌리기 ─────────
// 내용이 다른 프롬프트 한 줄: 이름을 누르면 사본 글과 지금 글, 그 아래 버튼은 그 프롬프트만 사본 것으로
function promptRow(item, pair, reload) {
    const name = pair.was.name || pair.was.identifier || '이름 없음';
    if (!pair.was?.identifier) return plainName(name);
    const wrap = document.createElement('div');
    wrap.innerHTML = '<div class="etk-pb-name interactable"><span></span></div><div class="etk-pb-compare" hidden><div class="etk-pb-hunks"></div><div class="menu_button">이 프롬프트만 되돌리기</div></div>';
    const row = wrap.firstChild, compare = wrap.querySelector('.etk-pb-compare');
    row.firstChild.textContent = name;
    // 글을 통째로 보이지 않고 달라진 곳만, 앞뒤 글 조금과 함께(처음 펼칠 때 계산)
    const fill = () => {
        const box = compare.querySelector('.etk-pb-hunks');
        if (box.childElementCount) return;
        // 글이 설정 묶음(JSON)이면 스크립트가 적어 두는 값이라 한 줄 안내만, 값은 '값 보기'를 눌렀을 때('이름: 사본 값 → 지금 값')
        const values = jsonChanges(pair.was.content, pair.now.content);
        if (values?.length) {
            box.innerHTML = `<small>스크립트가 스스로 적어 두는 설정값이에요. ${values.length}개가 달라요.</small><div class="etk-pb-rest interactable">값 보기</div>`;
            const open = box.lastChild;
            open.addEventListener('click', () => {
                open.outerHTML = `<small>사본 → 지금${values.length > HUNKS ? `, 처음 ${HUNKS}개만 보여요` : ''}</small>`
                    + values.slice(0, HUNKS).map(v => `<div class="etk-pb-value"><span>${esc(v.path.join(' > '))}</span><span>${esc(v.was)} → ${esc(v.now)}</span></div>`).join('');
            });
            return;
        }
        const hunks = textChanges(pair.was.content, pair.now.content);
        if (!hunks.length) { box.innerHTML = '<small>글은 같고 역할, 넣는 자리 같은 설정값이 달라요.</small>'; return; }
        const side = (label, h, text) => `<div><small>${label}</small><span>…${esc(h.before)}${text ? `<b>${esc(text)}</b>` : '<i>(없음)</i>'}${esc(h.after)}…</span></div>`;
        box.innerHTML = `<small>달라진 곳 ${hunks.length}군데${hunks.length > HUNKS ? `, 처음 ${HUNKS}군데만 보여요` : ''}</small>`
            + hunks.slice(0, HUNKS).map(h => `<div class="etk-pb-hunk">${side('사본', h, h.was)}${side('지금', h, h.now)}</div>`).join('');
    };
    row.addEventListener('click', () => {
        compare.hidden = !compare.hidden;
        row.classList.toggle('etk-pb-on', !compare.hidden);
        if (!compare.hidden) fill();
    });
    const button = compare.querySelector('.menu_button');
    button.addEventListener('click', () => restorePrompt(item, pair.was, name, button, reload).catch(fail));
    return wrap;
}

// 실리태번이 들고 있는 그 프리셋 값과, 지금 고른 프리셋이면 쓰고 있는 프롬프트 목록에도 넣음(안 넣으면 화면의 저장이 옛 글로 다시 덮어씀)
function putPromptInMemory(presetName, prompt) {
    const put = (list) => {
        const at = list?.findIndex(x => x.identifier === prompt.identifier) ?? -1;
        if (at >= 0) list[at] = structuredClone(prompt);
        return at >= 0;
    };
    put(openai_settings[openai_setting_names?.[presetName]]?.prompts);
    if (oai_settings.preset_settings_openai !== presetName || !put(oai_settings.prompts)) return false;
    if (typeof promptManager?.renderDebounced === 'function') promptManager.renderDebounced();
    else promptManager?.render?.();
    saveSettingsDebounced();
    return true;
}

// 두 번째 누름에서 확인을 끝낸다. 실패 후 재시도할 때도 다시 확인한다.
const confirmations = new WeakMap();
async function confirmAction(button, action, run) {
    if (button.getAttribute('aria-busy') === 'true') return;
    const armed = confirmations.get(button);
    if (!armed) {
        const label = button.textContent;
        const timer = setTimeout(() => {
            confirmations.delete(button);
            button.textContent = label;
        }, 4000);
        confirmations.set(button, { label, timer });
        button.textContent = `한 번 더 눌러 ${action}`;
        return;
    }
    clearTimeout(armed.timer);
    confirmations.delete(button);
    button.setAttribute('aria-busy', 'true');
    button.textContent = '처리 중…';
    try { await run(); }
    finally {
        button.removeAttribute('aria-busy');
        button.textContent = armed.label;
    }
}

// 파일의 그 프롬프트 하나만 사본 것으로 바꿈(서버가 파일에서 바꿔 넣고, 바꾸기 전 파일은 사본으로 남음). 같은 버튼을 한 번 더 눌러야 함
async function restorePrompt(item, prompt, name, button, reload) {
    await confirmAction(button, '되돌리기', async () => {
        const res = await pluginPost('preset-prompt', { name: item.name, prompt, places: [] });
        if (!res.ok) { toastr.error(`'${name}' 프롬프트를 되돌리지 못했어요`); return; }
        const applied = putPromptInMemory(item.name, prompt);
        toastr.success(`'${name}' 프롬프트를 ${whenOf(item.file)} 사본 글로 되돌렸어요. 되돌리기 전 파일도 사본으로 남겼어요.${applied ? ' 지금 고른 프리셋이라 바로 적용했어요.' : ''}`, `프리셋 '${item.name}'`);
        await reload();
    });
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
    await confirmAction(button, '되돌리기', async () => {
        if (await restoreBackup(item)) await reload();
    });
}

function snapshotRow(item, reload, next) {
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="etk-flex etk-pb-row interactable"><span class="etk-pb-when"></span><div class="menu_button" data-do="restore">되돌리기</div></div>
<div class="etk-pb-note"></div><div class="etk-pb-more" hidden></div>`;
    const row = wrap.firstChild, more = wrap.querySelector('.etk-pb-more');
    const paintNote = () => { wrap.querySelector('.etk-pb-note').textContent = item.note ? `메모: ${item.note}` : ''; };
    const when = whenOf(item.file);
    wrap.querySelector('.etk-pb-when').textContent = when.slice(2, 16);   // 26-12-20 22:47
    paintNote();
    // 날짜 줄을 누르면 그 아래에 바뀐 곳이 펼쳐짐(다시 누르면 접힘). 되돌리기 버튼은 따로
    row.addEventListener('click', (e) => {
        const button = e.target.closest('.menu_button');
        if (button) { restore(item, button, reload).catch(fail); return; }
        more.hidden = !more.hidden;
        row.classList.toggle('etk-pb-on', !more.hidden);
        if (!more.hidden) showPreview(more, item, reload, next, paintNote).catch(fail);
    });
    return wrap;
}

// 그 프리셋의 사본을 모두 지움(메모 붙은 것도). 같은 버튼을 한 번 더 눌러야 함
async function deleteAll(apiId, name, button, reload) {
    await confirmAction(button, '지우기', async () => {
        const res = await post('delete', { api: apiId, name });
        if (!res.ok) { toastr.error(`'${name}' 프리셋의 사본을 지우지 못했어요`); return; }
        const { removed } = await res.json();
        toastr.success(`사본 ${removed}개를 지웠어요.`, `프리셋 '${name}'`);
        await reload();
    });
}

// 프리셋마다 한 줄, 누르면 그 자리에 사본 목록(새 것부터)과 맨 아래 '사본 모두 지우기'(canDelete: 서버가 그 주소를 가질 때만)
function groupRow(key, items, opened, reload, canDelete) {
    const [apiId, ...rest] = key.split('/');
    const name = rest.join('/');
    const group = document.createElement('div');
    group.className = 'etk-pb-group';
    group.innerHTML = '<div class="etk-flex etk-pb-head interactable"><span></span><small></small></div><div class="etk-pb-items" hidden></div>';
    group.querySelector('span').textContent = name;
    // 종류 이름은 Chat Completion 이 아닐 때만(대부분이 그 종류라 줄마다 되풀이하지 않음)
    group.querySelector('small').textContent = `${apiId === 'openai' ? '' : `${API_NAMES[apiId] || apiId}, `}사본 ${items.length}개`;
    const list = group.querySelector('.etk-pb-items');
    const setOpen = (on) => {
        list.hidden = !on;
        group.classList.toggle('etk-pb-open', on);
        if (on) opened.add(key); else opened.delete(key);
        if (on && !list.childElementCount) {
            // items 는 오래된 것부터: 바로 뒤 사본은 다음 자리
            for (let i = items.length - 1; i >= 0; i--) list.append(snapshotRow(items[i], reload, items[i + 1]));
            if (canDelete) {
                const foot = document.createElement('div');
                foot.className = 'etk-flex etk-pb-row etk-pb-foot';
                foot.innerHTML = '<div class="menu_button">이 프리셋의 사본 모두 지우기</div>';
                const button = foot.firstElementChild;
                button.addEventListener('click', () => deleteAll(apiId, name, button, reload).catch(fail));
                list.append(foot);
            }
        }
    };
    group.querySelector('.etk-pb-head').addEventListener('click', () => setOpen(list.hidden));
    setOpen(opened.has(key));
    return group;
}

async function listInto(listBox, opened, canDelete) {
    const reload = () => listInto(listBox, opened, canDelete);
    let items = null;
    try { const res = await post('list', {}); items = res.ok ? (await res.json()).items : null; } catch { /* 아래 안내 */ }
    listBox.innerHTML = '';
    if (!items) { listBox.innerHTML = '<div class="etk-empty-line">서버 플러그인에서 사본 목록을 받지 못했어요.</div>'; return; }
    if (!items.length) { listBox.innerHTML = '<div class="etk-empty-line">아직 사본이 없어요. 프리셋을 저장하면 저장 전 파일이 여기 남아요.</div>'; return; }
    const groups = new Map();
    for (const item of items) {
        const key = `${item.api}/${item.name}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
    }
    for (const [key, list] of [...groups].sort((x, y) => x[0].localeCompare(y[0]))) listBox.append(groupRow(key, list, opened, reload, canDelete));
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
    await listInto(listBox, new Set(), settings.canDelete === true);
}

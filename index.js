// breeze: 설정 창과 기능 불러오기. 기능 코드는 features/ 아래 파일마다 하나씩.
import { saveUserFile } from './lib/files.js';
import { FEATURES, PLACES, SERVER_FEATURES } from './features.js';
import { knowFeatureIds } from './lib/who.js';
import { onThemeCss } from './lib/theme-css.js';
// readStore · writeStore 는 이 파일의 설정 파일 읽기 · 쓰기와 이름이 같아 브라우저 저장 쪽을 readLocal · writeLocal 로 부름
import { esc, readStore as readLocal, writeStore as writeLocal } from './lib/util.js';
import { isObj, same, clone, merge3, applyInPlace } from './lib/settings-merge.js';
import { pluginPost } from './lib/plugin-api.js';
// 설정 창(목록 · 세부 설정)과 그 바깥 분류(서버 플러그인 화면, 문제 보고 창, 창 프레임, 업데이트 내역, 런처)는 panel/ 에. 그쪽이 쓰는 이 파일의 것은 아래 connect 로 넘김
// 시작할 때 쓰는 것(서버 상태 · 다시 켜기 알림, 런처 버튼, 업데이트 내역)만 바로 불러오고, 설정 창 목록 · 창 프레임 · 문제 보고 창은 아래 loadDialog 가 창을 처음 열 때 불러옴
import * as serverPanel from './panel/server-plugin.js';
import { askServer, isOn, serverData, serverOf, setServer, setServerNames, usable, autoRestartServer, showRestartNotice } from './panel/server-plugin.js';
import * as changelog from './panel/changelog.js';
import * as launcher from './panel/launcher.js';
import { addLauncher, fitBrandWeight, refreshLauncher } from './panel/launcher.js';

const KEY = 'breeze';
const BASE = new URL('.', import.meta.url).href;
const running = new Map();   // id → 불러온 모듈
const loading = new Map();   // id → 불러오는 중에 아직 켜 둘 것인가(불러오는 사이 끄면 false)

function ctx() { return SillyTavern.getContext(); }

// 이름을 바꾸기 전(everyday-toolkit) 설정 · 브라우저 저장을 한 번 옮김: 켜 둔 기능 · 세부 설정 · 읽던 자리가 그대로 남게
const OLD_KEY = 'everydayToolkit';
try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (!k?.startsWith('everyday-toolkit.')) continue;
        const nk = 'breeze.' + k.slice('everyday-toolkit.'.length);
        if (localStorage.getItem(nk) === null) localStorage.setItem(nk, localStorage.getItem(k));
        localStorage.removeItem(k);
    }
} catch { /* 저장소 막힘 */ }

// 옛 이름 설정 옮기기는 설정 객체마다 한 번만(settings() 는 자주 불림). 실리태번이 설정 객체를 갈아 끼우면 그 새 객체에서 다시 한 번
let oldKeyCheckedFor = null;
function settings() {
    const ext = ctx().extensionSettings;
    if (oldKeyCheckedFor !== ext) {
        oldKeyCheckedFor = ext;
        if (ext[OLD_KEY] && !ext[KEY]) { ext[KEY] = ext[OLD_KEY]; delete ext[OLD_KEY]; ctx().saveSettingsDebounced(); }
    }
    ext[KEY] ??= {};
    ext[KEY].enabled ??= {};
    ext[KEY].options ??= {};
    return ext[KEY];
}

// 실리태번은 설정을 통째로 저장해서, 옛 설정을 들고 열려 있던 다른 탭(다른 기기 포함)이 저장하면 여기서 바꾼 값이 사라졌음.
//   그래서 이 확장 설정을 작은 파일에도 남기고, 켤 때 파일 쪽이 더 최근이면 그걸 씀. 파일에 쓸 땐 그사이 다른 탭이 쓴 것과 합침.
const STORE = 'breeze-settings.json';
let storeBase = null, storeT = 0, storing = Promise.resolve();
async function readStore() {
    const res = await fetch(`/user/files/${STORE}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    return isObj(body?.data) ? body.data : null;
}
async function writeStore() {
    const s = settings();
    const remote = await readStore();
    if (remote && storeBase && !same(remote, storeBase)) {
        const merged = merge3(storeBase, clone(s), remote);
        if (!same(merged, s)) applyInPlace(s, merged);
    }
    s.savedAt = Date.now();
    const data = clone(s);
    await saveUserFile(STORE, JSON.stringify({ data }));
    storeBase = data;
    ctx().saveSettingsDebounced();
}
async function loadStore() {
    const s = settings();
    const file = await readStore().catch(() => null);
    if (file && (file.savedAt || 0) > (s.savedAt || 0)) { applyInPlace(s, file); ctx().saveSettingsDebounced(); }
    storeBase = file ? clone(file) : null;
    if (!file || (s.savedAt || 0) > (file.savedAt || 0)) save();
}

function save() {
    ctx().saveSettingsDebounced();
    clearTimeout(storeT);
    storeT = setTimeout(() => { storing = storing.then(writeStore).catch(error => console.warn('[Breeze] 설정 파일 저장', error)); }, 800);
}

// 기능 파일에 넘기는 도구. 기능마다 자기 옵션 칸을 하나씩 가진다.
// 기능 상태 표시: 쉬는 중(다른 쪽이 같은 일을 함) · 일부 쉼 · 물러남(부딪침) · 오류.
// 기능은 api.rest('same' | 'part' | 'clash' | null, { saw, who, back })로 알림: saw = 무엇을 보고 알아챘는지, who = 누가({kind,name} 또는 그 Promise, lib/who.js), back = 언제 다시 맡는지
// 서버 플러그인이 있어야 다 되는 기능은 api.rest('server', { saw, short }): saw = 세부 화면 안내, short = 목록 줄 설명 대신 쓸 글
// api.rest('notice', …)는 이제 그 기능을 멈추고 '쉬는 중'으로 보임(stepAside). 'notice' 상태 그대로 남는 것은 서버 기능의 탭 그림뿐(lib/server-overlap.js)
// api.note(글, 누가): 쉬지 않고 계속 하면서, 그 기능의 설정 칸 안에만 한 줄 적음(목록에는 표시 없음). 글 속 {who}는 상대 이름으로 바뀜. 빈 글이면 지움.
//   사용자가 정한 것이 안 먹은 것처럼 보이는 경우에만 씀(꺼낸 버튼이 안 보임, 맞춘 값이 안 먹음, 두 번 번역됨). 할 일이 없으면 아무것도 알리지 않음
const STATE_PILL = { same: '쉬는 중', part: '일부 쉼', clash: '물러남', notice: '겹침', error: '오류' };
const STATE_HEAD = { same: '쉬는 중: 같은 일을 이미 하는 쪽이 있어서 breeze는 쉬어요.', part: '일부 쉼: 겹치는 부분만 같은 일을 하는 쪽에 맡기고 나머지는 breeze가 해요.', clash: '물러남: 비슷한 기능과 충돌해서 breeze는 이 기능을 멈췄어요.', notice: '겹침: 같은 것을 바꾸는 기능이 또 있어서 breeze가 바꾼 것이 대신 보여요.', error: '오류가 나서 멈췄어요. 껐다 켜거나 새로고침해 주세요.' };
const STATE_BACK = { same: '{who}을 끄고 새로고침하면 다시 작동해요.', part: '{who}을 끄고 새로고침하면 겹치는 부분도 breeze가 해요.', clash: '{who}을 끄고 새로고침하면 다시 작동해요.', notice: '{who}을 끄고 새로고침하면 이 알림이 없어져요.' };
// 상대 이름을 끝내 못 찾았을 때: 이름이 들어갈 셋째 줄({who})은 통째로 이 글로. 이름 없이도 말이 되는 줄은 그대로
const BACK_NO_NAME = '비슷한 기능이 있는 확장을 끄거나 테마를 바꾼 뒤 새로고침하면 다시 작동해요.';
const featureState = new Map();   // id → 'same' | 'part' | 'clash' | 'notice' | 'error'
const featureInfo = new Map();    // id → { saw, who, back }
function setState(id, st, info) {
    // 이미 찾아 둔 이름은 이어받음(같은 알림이 다시 올 때마다 '이름은 알 수 없어요'로 돌아갔다 다시 찾지 않게)
    const had = featureInfo.get(id);
    if (info?.whoLater && had?.whoAsked && had.who && had.who.kind !== 'unknown') info = { ...info, who: had.who, whoAsked: true };
    const unchanged = (featureState.get(id) || null) === (st || null) && JSON.stringify(featureInfo.get(id) || null) === JSON.stringify(info || null);
    if (unchanged && !(info?.who instanceof Promise)) return;
    if (st) featureState.set(id, st); else featureState.delete(id);
    if (st && info) featureInfo.set(id, { ...info }); else featureInfo.delete(id);
    if (info?.who instanceof Promise) {
        const keep = featureInfo.get(id);
        info.who.then(w => { if (featureInfo.get(id) === keep) { keep.who = w; paintState(id); } }).catch(() => { if (featureInfo.get(id) === keep) keep.who = null; });
        if (keep) keep.who = null;   // 찾는 동안은 '누가' 줄을 비워 둠
    }
    paintState(id);
    tellOutside(id);
}
// 설정 창 밖 알림: 켜 둔 기능이 오류로 멈추거나, 다른 쪽과 겹쳐 쉬거나 물러나면 화면에 알림을 한 번 띄움(누르면 그 기능의 까닭 글로).
// 전에는 설정 창의 목록에만 표시가 붙어서, 설정 창을 열어 보기 전에는 켠 기능이 왜 안 되는지 알 길이 없었음.
// 오류는 화면을 열 때마다 한 번. 쉼과 물러남은 상대가 켜져 있는 동안 화면을 열 때마다 생기므로 같은 상태로는 한 번만 알림(설정의 told 에 적어 둠).
// 기능을 끄면 적어 둔 것을 지워서, 다시 켠 뒤 겹치면 또 알림. 잇따라 생긴 것은 한 알림에 모음
const TELL_STATES = new Set(['error', 'clash', 'same']);
const TELL_WAIT_MS = 1500, TELL_PRUNE_MS = 30000;
const tellQueue = new Set(), toldErrors = new Set();
let tellTimer = 0;
function tellOutside(id) {
    if (id.startsWith('srv:') || !TELL_STATES.has(featureState.get(id))) return;
    tellQueue.add(id);
    clearTimeout(tellTimer);
    tellTimer = setTimeout(flushTell, TELL_WAIT_MS);
}
function flushTell() {
    const s = settings();
    s.told ??= {};
    const errors = [], rests = [];
    let changed = false;
    for (const id of tellQueue) {
        const st = shownState(id);
        if (!TELL_STATES.has(st)) continue;
        if (st === 'error') { if (!toldErrors.has(id)) { toldErrors.add(id); errors.push(id); } continue; }
        if (s.told[id] === st) continue;
        s.told[id] = st; changed = true;
        rests.push(id);
    }
    tellQueue.clear();
    if (changed) save();
    if (dialog()) return;   // 설정 창이 열려 있으면 목록의 표시로 이미 보임
    const names = (ids) => ids.map(id => `'${FEATURES.find(f => f.id === id)?.name || id}'`).join(', ');
    const opts = (ids) => ({ timeOut: 10000, extendedTimeOut: 5000, onclick: () => openOptions(ids[0]) });
    if (errors.length) toastr.warning('여기를 누르면 자세히 볼 수 있어요.', `${names(errors)} 기능이 오류로 멈췄어요`, opts(errors));
    if (rests.length) toastr.info('여기를 누르면 까닭을 볼 수 있어요.', `${names(rests)} 기능이 다른 쪽과 겹쳐서 쉬고 있어요`, opts(rests));
}
// 끈 기능은 적어 둔 것을 지움. 켜 둔 기능은 지금 겹침이 보이지 않아도 둠:
// 무언가를 눌러야 겹침을 아는 기능은 화면을 연 뒤 한참 그 상태가 아니라서, 지우면 새로고침할 때마다 같은 알림이 다시 떴음
setTimeout(() => {
    const told = settings().told;
    if (!told) return;
    let changed = false;
    for (const id of Object.keys(told)) if (!settings().enabled[id]) { delete told[id]; changed = true; }
    if (changed) save();
}, TELL_PRUNE_MS);
// 서버 기능(srv:*)은 켜고 끔이 서버 쪽이라 상태는 켜져 돌 때만 알려 옴 → 그대로 보임
const shownState = (id) => (id.startsWith('srv:') || settings().enabled[id] ? featureState.get(id) : null);
// 누가 하는지 알 때의 머리글. 이름 뒤에는 받침에 따라 바뀌지 않는 조사(도, 에)만 붙임
const STATE_HEAD_WHO = {
    same: (w) => `쉬는 중: ${w}도 같은 일을 해서 breeze는 쉬어요.`,
    part: (w) => `일부 쉼: 겹치는 부분만 ${w}에 맡기고 나머지는 breeze가 해요.`,
    clash: (w) => `물러남: ${w}도 켜져 있으면 충돌해서 breeze는 이 기능을 멈췄어요.`,
    notice: (w) => `겹침: ${w}도 같은 것을 바꿔서 breeze가 계속 되돌리고 있어요.`,
};
// 기능이 넘긴 글 속의 상대를 상대 종류에 맞는 말로 바꿈. 테마만 받침이 없어 조사를 고침
//   {who}: 상대 이름. '그 확장': 상대가 테마나 실리태번 자체면 '이 테마', '실리태번'으로
//   '그쪽': 서버가 보내 준 글처럼 예전 형식으로 남은 글('그쪽'은 말이 거칠게 들림)
const THEM = { ext: '이 확장', theme: '이 테마', core: '실리태번' };
const OFF_WAY = { theme: '다른 테마로 바꾸면', core: '실리태번 설정에서 그 기능을 끄면' };
const VOWEL_JOSA = { 이: '가', 을: '를', 은: '는', 과: '와' };
const nameKnown = (w) => (w?.kind === 'ext' && !!w.name) || w?.kind === 'theme' || w?.kind === 'core';
function callThem(text, w) {
    const kind = w?.kind, vowel = kind === 'theme';
    const josa = (j) => (j ? (vowel ? VOWEL_JOSA[j] || j : j) : '');
    let out = String(text);
    // 테마와 실리태번 자체는 '끄는' 것이 아님 → 끄라는 말을 그 종류에 맞는 할 일로
    const off = OFF_WAY[kind];
    if (off) out = out.replace(/(?:\{who\}을|그 확장을|그쪽을) 끄(?:고 새로고침하면|면)/g, off);
    if (kind === 'theme' || kind === 'core') out = out.replace(/그 확장(이|을|은|과)?/g, (m, j) => THEM[kind] + josa(j));
    out = out.replace(/그쪽(이|을|은|과)?/g, (m, j) => (THEM[kind] || '그 확장') + josa(j));
    return out.replace(/\{who\}/g, () => whoText(w));
}
// 셋째 줄(되돌리는 법): 이름이 들어갈 줄인데 이름을 못 찾았으면 정해 둔 글로
const backText = (text, w) => (String(text).includes('{who}') && !nameKnown(w) ? BACK_NO_NAME : callThem(text, w));
// 상대 이름: 셋째 줄은 'X' 확장 형식(받침과 상관없이 '{who}을'이 맞게). 머리글은 확장 'X' 형식. 못 찾았으면 빈 글
function whoText(w) {
    if (!nameKnown(w)) return '';
    if (w.kind === 'ext') return `'${w.name}' 확장`;
    if (w.kind === 'theme') return w.name ? `지금 테마 '${w.name}'` : '지금 테마';
    return '실리태번 자체';
}
const headWho = (w) => (w?.kind === 'ext' && w.name ? `확장 '${w.name}'` : whoText(w));
// 세 줄 모두 끝에 마침표. 글 끝에 이미 있으면 그대로
const withDot = (s) => (/[.?!]$/.test(s) ? s : `${s}.`);
// 본 것, 되돌리는 법 두 줄(이름과 마침표를 채운 글). 상태 알림과 기능의 세부 설정 칸이 같이 씀
function restLines(info, st) {
    const back = info.back || STATE_BACK[st];
    return { saw: info.saw ? withDot(callThem(info.saw, info.who)) : '', back: back ? withDot(backText(back, info.who)) : '' };
}
function pillHtml(id) { const st = shownState(id); return st && STATE_PILL[st] ? `<span class="etk-pill etk-state-${st}">${STATE_PILL[st]}</span>` : ''; }
function stateHtml(id) {
    const st = shownState(id);
    if (!st) return '';
    const info = featureInfo.get(id) || {};
    // 이름을 찾는 데 품이 드는 경우(whoLater): 이유를 화면에 보여 줄 때 한 번만 찾아서, 찾으면 '누가' 줄을 고쳐 그림
    if (info.whoLater && !info.whoAsked && (!info.who || info.who.kind === 'unknown')) {
        info.whoAsked = true;
        Promise.resolve(info.whoLater()).then(w => { if (w && w.kind !== 'unknown' && featureInfo.get(id) === info) { info.who = w; paintState(id); } }).catch(e => console.debug('[Breeze] 누가 같은 일을 하는지 찾기', e));
    }
    if (st === 'error') return `<div class="etk-card-state etk-state-error"><b>${esc(STATE_HEAD.error)}</b></div>`;
    if (st === 'server') return `<div class="etk-card-state etk-state-server"><i class="fa-solid fa-plug"></i><span>${esc(info.saw || '')}</span><span class="menu_button etk-go-server" tabindex="0">서버 플러그인 설치하는 법</span></div>`;
    // 글 형식: '누가' 줄에서 이름을 밝히고, 아래 줄들은 그 상대를 '그쪽'이라고 부름('누가'에서 이미 밝혔으니 밑에서 '다른 확장'이라고 모르는 것처럼 쓰지 않음)
    // 세 줄: 머리글(누가까지) / 본 것 / 되돌리는 법. '누가' 줄을 따로 두면 네 줄이 됨
    const who = headWho(info.who), head = who ? STATE_HEAD_WHO[st](who) : STATE_HEAD[st];
    const { saw, back } = restLines(info, st);
    const lines = [saw && `본 것: ${esc(saw)}`, back && esc(back)].filter(Boolean);
    return `<div class="etk-card-state etk-state-${st}"><b>${esc(head)}</b>${lines.map(l => `<div>${l}</div>`).join('')}</div>`;
}
const featureNote = new Map();   // id → 설정 칸에 적을 한 줄
const featureNoteHtml = (id) => (featureNote.has(id) ? `<div class="etk-card-state etk-state-notice">${esc(featureNote.get(id))}</div>` : '');
function setNote(id, text, who) {
    if (text && !running.has(id)) return;   // 끈 뒤에 늦게 끝난 확인
    const line = text ? String(text).replace('{who}', () => whoText(who) || '이름을 찾지 못한 다른 확장') : '';
    if ((featureNote.get(id) || '') === line) return;
    if (line) featureNote.set(id, line); else featureNote.delete(id);
    paintState(id);
}
let paintWait = 0;
function paintState(id) {
    // 목록을 다시 그림: 상태가 생기거나 없어지면 표시뿐 아니라 '자세히'와 펼친 칸의 이유 글도 같이 바뀜(펼쳐 둔 세부 설정 칸은 그대로 끼움)
    // 여러 기능의 상태가 한꺼번에 바뀌어도 다음 화면에 한 번만 그림
    if (paintWait) return;
    paintWait = requestAnimationFrame(() => { paintWait = 0; rerenderList(); });
}
// breeze 기능 파일에서 난 오류는 그 기능 칸에 표시(어느 기능인지는 오류가 난 파일 이름으로)
const errorOwner = (err) => { const st = String(err?.stack || ''); const i = st.indexOf(`${BASE}features/`); return i < 0 ? undefined : st.slice(i + BASE.length).match(/^features\/(\w+)\.js/)?.[1]; };
window.addEventListener('error', (e) => { const id = errorOwner(e.error); if (id && running.has(id)) setState(id, 'error'); });
window.addEventListener('unhandledrejection', (e) => { const id = errorOwner(e.reason); if (id && running.has(id)) setState(id, 'error'); });

function makeApi(id) {
    return {
        ctx,
        options() { const s = settings(); s.options[id] ??= {}; return s.options[id]; },
        // 여러 기능이 같이 쓰는 설정(기능 id 가 아닌 이름, 예: quick_place = 프리셋 폴더와 연결 프로필 목록의 버튼 자리)
        shared(key) { const s = settings(); s.options[key] ??= {}; return s.options[key]; },
        save,
        rest(kind, info) {
            if (featureState.get(id) === 'error' || steppedAside.has(id)) return;
            if (kind === 'notice') return stepAside(id, info);
            setState(id, kind || null, kind ? info : null);
        },
        note(text, who) { setNote(id, text, who); },
        // 쉬는 동안 세부 설정 칸에 적을 글(본 것과 되돌리는 법, 상태 알림과 같은 이름과 마침표, html 로 씀).
        // 알린 글(api.rest)이 있으면 그것을, 없으면 fallback 을 씀. only === 'back' 이면 되돌리는 법만
        restText(fallback, only) {
            const info = featureInfo.get(id) || fallback || {};
            const { saw, back } = restLines(info, featureState.get(id));
            return esc((only === 'back' ? [back] : [saw, back]).filter(Boolean).join(' '));
        },
        // 지금 알림 상태(lib/claims.js 가 더 센 알림을 약한 것으로 덮지 않게 봄)
        stateNow() { return featureState.get(id) || null; },
        // 생성 직전 프롬프트 채팅을 손볼 처리 등록(manifest 의 generate_interceptor 가 켜진 기능 것만 차례로 부름)
        intercept(fn) { interceptors.set(id, fn); },
    };
}

// 실리태번은 확장마다 generate_interceptor 함수 하나만 부른다 → breeze 는 하나를 두고 켜진 기능이 등록한 처리를 차례로 부름
const interceptors = new Map();   // id → (chat, contextSize, abort, type) => Promise
globalThis.breezeGenerateInterceptor = async function (chat, contextSize, abort, type) {
    for (const [id, fn] of interceptors) {
        if (!running.has(id) || !settings().enabled[id]) continue;
        try { await fn(chat, contextSize, abort, type); } catch (e) { console.error(`[Breeze] ${id} 생성 전 처리`, e); }
    }
};

// 겹치면 알아서 쉰다(따로 고르는 옵션 없이).
// 전에는 기능이 'notice'로 알리면 계속 돌면서 '겹침'만 보였음. 이제는 그 기능을 멈추고 '쉬는 중'으로 보임.
// 멈추면 겹침을 살피던 것도 같이 멈춰서, 상대를 끄고 새로고침해야 다시 맡음. 스위치를 껐다 켜도 다시 살핌
const steppedAside = new Set();
const ASIDE_BACK = '{who}을 끄고 새로고침하면 다시 작동해요.';
function stepAside(id, info) {
    steppedAside.add(id);
    setState(id, 'same', { ...info, back: ASIDE_BACK });
    // 기능이 제 코드 안에서 알린 것이라, 그 호출이 끝난 뒤에 멈춤
    setTimeout(async () => {
        const mod = running.get(id);
        if (!mod || !steppedAside.has(id)) return;
        try { await mod.stop?.(); } catch (e) { console.error(`[Breeze] ${id} 쉬기 실패`, e); }
        running.delete(id);
        interceptors.delete(id);
    }, 0);
}

// 떠 있는 창들은 나중에 열거나 누른 것이 위(터미널 기록도 설정 창 위에 뜸).
// 전에는 창마다 정해 둔 z-index 대로라 설정 창이 요술봉 메뉴와 터미널 기록 창을 늘 덮었음.
// 창이 body 에 붙을 때와 창 안을 누를 때 그 창을 맨 위 번호로 올림. 요술봉 메뉴는 늘 붙어 있다가 버튼으로 뜨므로 버튼을 누를 때 올림
const WINDOWS = '#etk_dialog, #bw_win, #extensionsMenu, #etk-terminal-log, #etk-chat-history, #bcs_win, #etk-preset-stamp-window, #breeze_report, .etk-pf-win, .etk-pf-panel';
const WAND_BUTTONS = '#extensionsMenuButton, #bw_dock', WAND_MENUS = '#bw_win, #extensionsMenu';
const Z_BASE = 2147481100, Z_ROOM = 400;   // 알림(2147483647)과 테마 맞춤 도구(2147482000)보다는 아래
let zTop = Z_BASE;
const stacked = new Set();
function raise(el) {
    if (!el || el.style.zIndex === String(zTop) && stacked.has(el)) return;
    if (zTop >= Z_BASE + Z_ROOM) {   // 번호가 다 차면 지금 순서 그대로 아래부터 다시 매김
        zTop = Z_BASE;
        for (const x of [...stacked].filter(x => x.isConnected).sort((a, b) => a.style.zIndex - b.style.zIndex)) x.style.zIndex = String(++zTop);
        for (const x of stacked) if (!x.isConnected) stacked.delete(x);
    }
    stacked.add(el);
    el.style.zIndex = String(++zTop);
}
document.addEventListener('pointerdown', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    if (t.closest(WAND_BUTTONS)) { for (const m of document.querySelectorAll(WAND_MENUS)) raise(m); return; }
    raise(t.closest(WINDOWS));
}, true);
new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n instanceof Element && n.matches(WINDOWS)) raise(n);
}).observe(document.body, { childList: true });

const FETCH_ORDER = ['chat_reload_guard', 'chat_file_list', 'fast_recent_chats', 'chat_list_preview'];

async function startFeature(id) {
    // 불러오는 동안에도 켜는 중으로 쳐야 두 번 켜지지 않고, 그사이 끄면 불러온 뒤 시작하지 않는다
    if (running.has(id) || loading.has(id)) { if (loading.has(id)) loading.set(id, true); return; }
    if (steppedAside.delete(id)) { featureState.delete(id); featureInfo.delete(id); }   // 쉬던 기능을 다시 켜면 새로 판단
    loading.set(id, true);
    let mod;
    try {
        mod = await import(`${BASE}features/${id}.js`);
    } catch (e) {
        loading.delete(id);
        console.error(`[Breeze] ${id} 불러오기 실패`, e);
        setState(id, 'error');   // 파일을 못 읽어도(실리태번 버전이 달라 가져올 것이 없음) 켜진 것처럼 보이지 않게
        return;
    }
    const want = loading.get(id);
    loading.delete(id);
    if (!want) return;
    running.set(id, mod);
    try { await mod.start?.(makeApi(id)); } catch (e) { console.error(`[Breeze] ${id} 시작 실패`, e); setState(id, 'error'); }
}

async function stopFeature(id) {
    if (loading.has(id)) { loading.set(id, false); return true; }
    const mod = running.get(id);
    if (!mod) { if (steppedAside.delete(id)) { featureState.delete(id); featureInfo.delete(id); } return true; }
    if (typeof mod.stop !== 'function') return false;   // 새로고침해야 꺼짐
    let left = false;   // 실리태번 공용 함수에 끼운 것을 못 뺌(우리 뒤에 다른 확장이 또 끼움) → 새로고침해야 완전히 꺼짐
    try { left = (await mod.stop()) === false; } catch (e) { console.error(`[Breeze] ${id} 끄기 실패`, e); }
    running.delete(id);
    interceptors.delete(id);
    featureNote.delete(id);
    featureState.delete(id); featureInfo.delete(id);   // 끄면 쉬는 중 · 오류 표시도 지움(다시 켜면 새로 판단)
    if (left) return false;
    return true;
}

// ───────── 설정 창 ─────────
// 확장 설정 목록에는 ‘설정 열기’ 한 줄만 두고, 설정은 따로 뜨는 작은 창에서 한다: 위에 자리 메뉴(휴대폰은 한 줄, PC 는 왼쪽 화면 그림), 그 아래 고른 자리의 기능만 한 줄씩.
// 묶음은 작은 제목 아래 늘 펼쳐 둠. 세부 설정은 줄의 '설정'을 누르면 그 자리에서 펼침(서버 플러그인만 목록을 덮는 화면, 뒤로 버튼으로 돌아옴).
// 뒤를 가리지 않는 창(PC 는 위 줄을 끌어 옮김 · 자리 기억, 휴대폰은 아래에서 올라오고 손잡이로 높이 조절). 바깥을 눌러도 닫히지 않음(다른 일을 하다 닫히지 않게)
const LOGO = '';
const SERVER_TAB = '서버 플러그인';
// 목록 줄 전부: breeze 기능 + 서버 플러그인 기능(features.js 순서 그대로)
const ALL = [...FEATURES, ...SERVER_FEATURES];
knowFeatureIds(FEATURES.map(f => f.id));
const isServer = (f) => !!f?.server;
const serverOn = (v) => v !== 'off' && !String(v).startsWith('off (');
// 마지막으로 본 화면(목록 · 기능) · 고른 분류 · 목록 스크롤 · 창 자리(PC) · 창 높이(휴대폰, 화면 높이에 대한 비율)는 브라우저에 기억
const UI_KEY = 'breeze.ui';
const uiSaved = readLocal(UI_KEY, {}) || {};
const ui = {
    view: typeof uiSaved.view === 'string' ? uiSaved.view : null,
    place: PLACES.some(p => p.key === uiSaved.place) ? uiSaved.place : 'speed',   // 고른 자리 메뉴
    opt: null, favOpen: false, jump: null,   // 그 자리에서 펼친 기능, 즐겨찾기 줄 펼침, 다음에 그릴 때 보여 줄 줄(창을 닫았다 열면 처음으로)
    query: '', quickOpen: new Set(uiSaved.quickOpen || []), scroll: uiSaved.scroll || 0, pos: uiSaved.pos || null, sheet: uiSaved.sheet || null, size: uiSaved.size || null,
};
const rememberUi = () => writeLocal(UI_KEY, { view: ui.view, place: ui.place, quickOpen: [...ui.quickOpen], scroll: ui.scroll, pos: ui.pos, sheet: ui.sheet, size: ui.size });
const dialog = () => document.getElementById('etk_dialog');
// 드롭다운에 꺼내 둔 기능(자주 켜고 끄는 것)
const quick = () => (settings().quick ??= []);

// ── 입력창 옆 마법봉 메뉴(#extensionsMenu)에 두는 줄
// 설정 wandMenu = 줄을 둘 것의 id 목록: 'breeze' 는 설정 창을, 기능 id 는 그 기능의 세부 설정을 엶. 칸이 없으면(옛 설정) 줄도 없음. 꺼진 기능은 줄을 두지 않음
const WAND_SELF = 'breeze';
// 그 메뉴에 자기 줄을 스스로 넣는 기능: 같은 기능에 줄이 둘 생기지 않게 여기서는 줄도 버튼도 두지 않음
const OWN_WAND_ROW = new Set(['theme_fit']);
// 줄을 둘 수 있는 기능: 쓰다가 자주 여는 화면이 있는 것만. 한 번 정하면 다시 안 여는 설정에까지 체크칸이 붙어 있으니 쓸데없는 곳에 다 있다는 지적을 받았다(나머지는 breeze 줄로 설정 창을 열어서 간다)
const WAND_FEATURES = new Set(['translator', 'done_sound', 'prompt_groups', 'chat_memory']);
const canWand = (f) => WAND_FEATURES.has(f.id) && !!f.hasOptions && !isServer(f) && !OWN_WAND_ROW.has(f.id);
const inWand = (id) => !!settings().wandMenu?.includes(id);
function wandRows() {
    const s = settings(), list = s.wandMenu || [];
    const self = list.includes(WAND_SELF) ? [{ id: WAND_SELF, icon: 'wind', name: 'breeze' }] : [];
    return self.concat(FEATURES.filter(f => canWand(f) && s.enabled[f.id] && list.includes(f.id)));
}
// 마법봉 줄을 눌렀을 때: 기능이 자기 화면을 따로 가졌으면(openFromWand) 그것을, 아니면 breeze 창의 그 기능 세부 설정을 연다
async function openFromWand(id) {
    try {
        const mod = await import(`${BASE}features/${id}.js`);
        if (typeof mod.openFromWand === 'function' && await mod.openFromWand() !== false) return;
    } catch (e) { console.warn('[Breeze] 요술봉 줄', id, e); }
    openOptions(id);
}
function wandRowEl(r) {
    const el = document.createElement('div');
    el.className = 'list-group-item flex-container flexGap5 interactable etk-wand-row';
    el.dataset.wand = r.id;
    el.tabIndex = 0;
    el.innerHTML = `<div class="fa-solid fa-${esc(r.icon)} extensionsMenuExtensionButton"></div>${esc(r.name)}`;
    el.addEventListener('click', () => { globalThis.jQuery?.('#extensionsMenu').hide(); r.id === WAND_SELF ? openDialog() : openFromWand(r.id); });
    return el;
}
// 메뉴의 우리 줄을 설정과 같게 맞춤: 이미 같으면 아무것도 안 건드림(그래서 아래 감시가 우리가 넣은 것에 다시 불려도 거기서 멈춤)
// 줄이 하나라도 있을 때만 그 메뉴 한 곳의 자식 목록을 지켜봄: 다른 쪽이 메뉴를 비우거나 다시 그려 줄이 사라지면 다시 넣음
let wandWatch = null;
function syncWand() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu) return;
    const want = wandRows(), have = [...menu.querySelectorAll('.etk-wand-row')];
    if (have.length !== want.length || want.some((r, i) => have[i].dataset.wand !== r.id)) {
        for (const el of have) el.remove();
        menu.append(...want.map(wandRowEl));
    }
    if (want.length && !wandWatch) { wandWatch = new MutationObserver(syncWand); wandWatch.observe(menu, { childList: true }); }
    if (!want.length && wandWatch) { wandWatch.disconnect(); wandWatch = null; }
}
function toggleWand(id) {
    const list = (settings().wandMenu ??= []), at = list.indexOf(id);
    if (at < 0) list.push(id); else list.splice(at, 1);
    save();
    syncWand();
    // 같은 체크가 설정 창과 확장 목록 칸 두 곳에 떠 있을 수 있어 둘 다 맞춤
    for (const el of document.querySelectorAll(`[data-wand-check="${id}"]`)) el.checked = at < 0;
}
// 기능의 세부 설정 본문에 끼우는 체크 줄: '확장 창에도 보이기' 체크와 그 설명 바로 아래, 그 체크가 없는 기능은 본문 맨 위. 모양도 그 줄과 같게
// 본문을 통째로 다시 그리는 기능이 있어서, 연 본문들의 자식 목록만 감시 하나로 지켜보다 줄이 사라지면 다시 끼움
const wandCheckBoxes = new WeakMap();   // 지켜보는 본문 → 그 기능
let wandCheckWatch = null;
function addWandCheck(box, id) {
    const f = FEATURES.find(x => x.id === id);
    if (!f || !canWand(f)) return;
    placeWandCheck(box, f);
    if (wandCheckBoxes.has(box)) return;
    wandCheckBoxes.set(box, f);
    wandCheckWatch ??= new MutationObserver((records) => {
        for (const target of new Set(records.map(r => r.target))) {
            const feature = wandCheckBoxes.get(target);
            if (feature && !target.querySelector(':scope > .etk-wand-check')) placeWandCheck(target, feature);
        }
    });
    wandCheckWatch.observe(box, { childList: true });
}
function placeWandCheck(box, f) {
    const id = f.id;
    box.querySelectorAll(':scope > .etk-wand-check').forEach(el => el.remove());
    const label = document.createElement('label'), note = document.createElement('small');
    label.className = 'checkbox_label etk-wand-check';
    label.innerHTML = `<input type="checkbox" data-wand-check="${esc(id)}"${inWand(id) ? ' checked' : ''}><span>요술봉 메뉴에도 보이기</span>`;
    note.className = 'etk-wand-check';
    note.textContent = `요술봉 메뉴에 ‘${f.name}’ 줄이 생겨요.`;
    label.firstElementChild.addEventListener('change', () => toggleWand(id));
    const above = box.querySelector(':scope > label:has([data-k="separate"])');
    const after = above?.nextElementSibling?.tagName === 'SMALL' ? above.nextElementSibling : above;
    if (after) after.after(label, note); else box.prepend(label, note);
}
async function openOptions(id) {
    const f = FEATURES.find(x => x.id === id);
    if (!f) return;
    const d = await loadDialog().catch(dialogLoadFailed);
    if (!d) return;
    ui.place = d.placeKeyOf(id); ui.query = ''; ui.view = null; ui.jump = id;
    ui.opt = d.hasMore(f) ? id : null;
    if (dialog()) renderDialog(); else d.openDialog();
}


// 새로 생긴 기능 N: features.js 의 added(그 기능이 들어온 버전)가 기준 버전보다 높고 아직 안 열어 본 것. 그 줄 · 묶음 줄 · 분류 버튼에 표시, 세부 화면을 열거나 켜고 끄면 사라짐.
// 기준 버전(newBase)은 처음 한 번 정함: 이미 쓰던 사람은 마지막으로 본 내역 버전(seenLog), 처음 설치한 사람은 지금 있는 기능 중 가장 새 버전(설치할 때 있던 기능은 NEW 아님)
const verNum = (v) => String(v || '').split('.').slice(0, 3).reduce((a, n) => a * 1000 + (Number(n) || 0), 0);
function newBase() {
    const s = settings();
    if (s.newBase == null) {
        const used = Object.keys(s.enabled).length > 0 || !!s.seenLog;
        s.newBase = used ? (s.seenLog || '1.1.0') : ALL.reduce((m, f) => (verNum(f.added) > verNum(m) ? f.added : m), '0');
        save();
    }
    return s.newBase;
}
const isNewFeature = (f) => !!f.added && verNum(f.added) > verNum(newBase()) && !(settings().seenNew || []).includes(f.id);
// 서버 기능(srv:*)도 같은 seenNew 에 적음: FEATURES 에서만 찾으면 서버 기능의 N 이 열어 봐도 안 사라졌음
function markSeen(id) {
    const f = ALL.find(x => x.id === id);
    if (!f || !isNewFeature(f)) return;
    (settings().seenNew ??= []).push(id);
    save();
}
// 서버 플러그인 화면의 줄은 서버 기능 이름(k)으로 그려서, 그 이름을 맡은 목록 기능(srv:*)으로 N 을 보고 적음
const serverFeaturesOf = (names) => SERVER_FEATURES.filter(f => f.server.some(k => names.includes(k)));
const isNewServerName = (k) => serverFeaturesOf([k]).some(isNewFeature);
function markServerSeen(names) {
    for (const f of serverFeaturesOf(names)) markSeen(f.id);
}


// 서버 플러그인도 잠시 끄기 · 다시 켜기. 플러그인이 없거나 이 주소를 모르는 옛 버전이면 false(안내하지 않음)
async function pauseServer(on) {
    try {
        const res = await pluginPost('pause', { on });
        if (!res.ok) return false;
        const d = await res.json();
        // /pause 는 기능 상태만 돌려줌: 통째로 바꾸면 버전 정보(plugin 등)가 빠져 서버 화면이 '다시 설치해야 해요'로 보임
        setServer(d?.features ? { ...serverData, ...d } : serverData);
        return true;
    } catch { return false; }
}

// 서버 쪽 쉬기는 하나(서버 config 의 paused)를 '전부 잠시 끄기'와 서버 플러그인 화면의 '모든 서버 기능'이 같이 씀.
//   잠시 끄기 전에 이미 서버 기능을 꺼 뒀으면(serverOffBeforePause) 다시 켤 때 서버는 그대로 둠: 안 그러면 다시 켜기가 사용자가 꺼 둔 서버 기능까지 켰음
async function togglePause() {
    const s = settings();
    if (s.paused?.length) {
        const ids = s.paused, keepServerOff = !!s.serverOffBeforePause;
        delete s.paused; delete s.serverOffBeforePause; save();
        await setManyEnabled(ids, true);
        if (!keepServerOff && await pauseServer(false)) toastr.info('서버 플러그인 기능은 새로고침하면 다시 켜져요. 나머지는 바로 켜졌어요.', 'breeze');
    } else {
        const ids = FEATURES.filter(f => s.enabled[f.id]).map(f => f.id);
        if (!ids.length) { toastr.info('켜 둔 기능이 없어요.', 'breeze'); return rerenderList(); }   // 다시 그려 스위치를 꺼진 모습으로
        const serverOff = (await askServer(true))?.paused === true;
        s.paused = ids;
        if (serverOff) s.serverOffBeforePause = true;
        save();
        const reload = await setManyEnabled(ids, false);
        const server = !serverOff && await pauseServer(true);
        if (reload || server) toastr.info([server ? '서버 플러그인 기능은 새로고침해야 꺼져요.' : '', reload ? `기능 ${reload}개는 새로고침해야 완전히 꺼져요.` : '', '나머지는 바로 꺼졌어요.'].filter(Boolean).join(' '), 'breeze', { timeOut: 9000 });
    }
    renderDialog();
}


async function setEnabled(id, on) {
    markSeen(id);
    settings().enabled[id] = !!on;
    save();
    let stopped = true;
    if (on) await startFeature(id);
    else stopped = await stopFeature(id);
    renderDialog();
    refreshLauncher();
    syncWand();
    return stopped;
}
// 여러 기능을 한꺼번에 켜고 끔: 하나씩 setEnabled 하면 기능마다 창 전체를 다시 그리고(서버 화면이면 상태도 다시 물음) 앞 기능을 기다려 버벅였음.
//   값은 한 번에 바꾸고 켜기 · 끄기는 동시에(처음 열 때와 같게), 아래 화면 맞추기는 한 번만. 창 다시 그리기는 부른 쪽이 끝에 한 번.
//   돌려주는 값 = 새로고침해야 완전히 꺼지는 기능 수
async function setManyEnabled(ids, on) {
    const s = settings();
    for (const id of ids) { markSeen(id); s.enabled[id] = !!on; }
    save();
    const stopped = await Promise.all(ids.map(id => (on ? startFeature(id).then(() => true) : stopFeature(id))));
    refreshLauncher();
    syncWand();
    return stopped.filter(ok => !ok).length;
}
// 묶음 체크: 안의 것을 전부 같은 쪽으로(서버 기능은 켜고 끌 수 있을 때만)
async function setBundle(name, on, list) {
    const members = list.filter(usable);
    // 기능마다 setEnabled 를 기다리면 하나 바꿀 때마다 창 전체를 다시 그려서, 한꺼번에 바꾸고 끝에 한 번만 그림
    const needsReload = (await setManyEnabled(members.filter(m => !isServer(m) && isOn(m) !== on).map(m => m.id), on)) > 0;
    const srv = members.filter(m => isServer(m) && isOn(m) !== on);
    if (srv.length) await setServerNames(srv.flatMap(m => serverOf(m).names), on);
    if (needsReload) toastr.info(`‘${name}’에 새로고침해야 완전히 꺼지는 기능이 있어요.`, 'breeze');
    renderDialog();   // 바뀐 기능이 없었어도 줄 모양(체크 · '일부만 켜짐')을 지금 상태로
}

// 설정 창 목록 · 창 프레임 · 문제 보고 창: 처음 열 때 한 번 불러와 이 파일의 것을 넘김. 설정 창이 떠 있으면(dialog()) 이미 불러온 것이라,
// 창이 열려 있을 때만 하는 일(다시 그리기 · 줄 그리기)은 불러오지 않았으면 할 일이 없다
let dlg = null, dlgLoading = null;
function loadDialog() {
    dlgLoading ??= Promise.all([import('./panel/settings-dialog.js'), import('./panel/window-frame.js'), import('./panel/problem-report-window.js')]).then(([d, windowFrame, reportWindow]) => {
        reportWindow.connect({ dialog, settings });
        windowFrame.connect({ NARROW_W: d.NARROW_W, WIDE_W: d.WIDE_W, dialog, rememberUi, sheet: d.sheet, ui, wide: d.wide });
        d.connect({ ALL, LOGO, SERVER_TAB, addWandCheck, dialog, featureInfo, isNewFeature, isServer, makeApi, markSeen, featureNoteHtml, pillHtml, quick, rememberUi, running, save, setBundle, setEnabled, settings, shownState, stateHtml, togglePause, ui });
        dlg = d;
        return d;
    }).catch((error) => { dlgLoading = null; throw error; });   // 못 불러왔으면 다음에 열 때 다시
    return dlgLoading;
}
function dialogLoadFailed(error) {
    console.warn('[Breeze] 설정 창 불러오기', error);
    toastr.error('설정 창을 불러오지 못했어요. 새로고침한 뒤 다시 열어 주세요.', 'breeze');
    return null;
}
function openDialog() { loadDialog().then(d => d.openDialog(), dialogLoadFailed); }
function renderDialog(opts) { dlg?.renderDialog(opts); }
const rerenderList = () => dlg?.rerenderList();
const iconHtml = (name) => dlg?.iconHtml(name) ?? '';
const newBadge = (on) => dlg?.newBadge(on) ?? '';
const wide = () => dlg?.wide() ?? false;

// panel/ 파일에 이 파일의 것을 넘김: 위의 const 들이 다 정해진 뒤(모듈이 읽힐 때 한 번), 쓰이는 것은 그 뒤 화면을 열 때부터
serverPanel.connect({ ctx, dialog, iconHtml, isNewServerName, markServerSeen, newBadge, pauseServer, serverOn, settings, verNum, isNewFeature, isServer, rerenderList });
changelog.connect({ BASE, ctx, dialog, save, settings, verNum, wide });
launcher.connect({ LOGO, WAND_SELF, addWandCheck, dialog, inWand, makeApi, openDialog, quick, rememberUi, running, setEnabled, settings, toggleWand, ui });

// 다른 코드(시험 · 다른 확장)가 기능을 켜고 끄거나 세부 설정을 열 수 있게
globalThis[Symbol.for('breeze.api')] = {
    features: () => FEATURES.map(f => f.id),
    isOn: (id) => !!settings().enabled[id],
    set: (id, on) => setEnabled(id, on),
    openSettings: openDialog,
    openOptions,
};

// QR 책장이 켜져 있으면 기본 QR 바를 이 파일이 올라오는 순간 숨긴다: 기능은 설정 파일을 읽고 모듈을 받은 뒤에 시작해,
// 새로고침 직후 그 사이(약 0.5초) QR 바가 보였다. 끄고 켜는 것은 책장 본체가 다시 맞춘다
function hideQrBarEarly() {
    const ext = globalThis.SillyTavern?.getContext?.()?.extensionSettings;
    if (!ext?.breeze?.enabled?.qr_shelf || ext.qrShelf?.hideQrBar === false) return;
    if (!document.getElementById('bqs-early-hide')) document.head.append(Object.assign(document.createElement('style'), { id: 'bqs-early-hide', textContent: 'body.qrs-hide-qrbar #qr--bar, body.qrs-hide-qrbar #qr_toggle_button { display: none !important; }' }));
    document.body?.classList.add('qrs-hide-qrbar');
}
try { hideQrBarEarly(); } catch { /* 책장 기능이 시작하면서 맞춤 */ }

jQuery(async () => {
    showRestartNotice();
    autoRestartServer().catch(e => console.warn('[Breeze] 서버 저절로 다시 켜기', e));
    onThemeCss(() => requestAnimationFrame(fitBrandWeight));
    await loadStore().catch(error => console.warn('[Breeze] 설정 파일 읽기', error));
    const s = settings();
    // 같은 요청(fetch)을 감싸는 기능은 정한 순서로 켬(나중에 켠 것이 바깥 겹). 불러오기 끝난 순서에 맡기면 새로고침마다 겹 순서가 바뀜.
    // 채팅 되살리기 안, 채팅 파일 관리 바깥: 관리 쪽이 되살린 뒤 응답을 봄. 최근 채팅 바로 표시 안, 미리보기 바깥: 적어 두는 목록은 다듬기 전 글
    const onIds = FEATURES.filter(f => s.enabled[f.id]).map(f => f.id);
    const ordered = FETCH_ORDER.filter(id => onIds.includes(id));
    for (const id of ordered) import(`${BASE}features/${id}.js`).catch(() => { /* startFeature 가 다시 불러 보고 오류로 알림 */ });
    const others = Promise.all(onIds.filter(id => !FETCH_ORDER.includes(id)).map(startFeature));
    for (const id of ordered) await startFeature(id);
    await others;
    import(`${BASE}lib/chat_jump_resume.js`).then(m => m.start()).catch(e => console.warn('[Breeze] 메시지로 이동 고침', e));   // 목록에 없는 고침: /chat-jump 가 중간에 멈추지 않게
    import(`${BASE}lib/edit_bottom_buttons.js`).then(m => m.start({ ctx })).catch(e => console.warn('[Breeze] 수정 칸 아래 버튼', e));   // 목록에 없는 기본 동작: 수정 칸 아래 취소, 확인
    // 브라우저 탭 그림: 다른 확장 · 테마가 탭 아이콘을 바꿔도 고른 그림이 이기게(서버가 그 그림을 내주는 중일 때만).
    // 전부 잠시 끈 동안은 서버가 실리태번 기본 그림을 내주므로 되돌리지 않음(되돌리면 다른 확장 아이콘을 기본 그림으로 덮음)
    import(`${BASE}lib/tab-icon.js`).then(m => m.keepTabIcon(async () => {
        if (settings().paused?.length) return false;
        const d = await askServer();
        return d?.features?.tab_icon === 'on' && !d.paused && m.hasTabIcon();
    }, (stack) => import(`${BASE}lib/server-overlap.js`).then(o => o.tabIconTaken(setState, stack)))).catch(e => console.warn('[Breeze] 탭 그림 지키기', e));
    // 서버 플러그인 기능도 다른 쪽과 겹치는지(서버가 알아챈 것 + 화면에서 보는 것). 전부 잠시 끈 동안은 서버 기능이 안 돌아 보지 않음
    if (!settings().paused?.length) askServer().then(d => d && import(`${BASE}lib/server-overlap.js`).then(o => o.checkServerOverlap(d, { report: setState, serverFeatures: SERVER_FEATURES, askAgain: () => askServer(true) })))
        .catch(e => console.warn('[Breeze] 서버 기능 겹침 보기', e));
    addLauncher();
    syncWand();
    fitBrandWeight();
});

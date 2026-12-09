// 프롬프트 그룹: 프롬프트 관리자의 토글을 접고 펼치는 그룹으로 묶어 보여 준다(본체는 ../prompt_groups/app.js).
// 저장 자리는 따로 쓰던 프롬프트 그룹 확장과 같다(extension_settings.promptFolders, 프리셋 파일 extensions.promptFolders):
// 그 확장으로 만든 그룹이 그대로 보이고, 둘이 같이 돌면 같은 목록을 서로 다시 그리므로 그 확장이 켜져 있으면 이쪽이 쉰다.
// 옵션: 없음(설정은 위 저장 자리에 그 확장과 같은 이름으로 둔다)
import { catchStop } from '../lib/stopped.js';
import { fromStack, fromMarks, fromInsert } from '../lib/who.js';
import { appReady } from '../lib/util.js';
const LOG = '[Breeze] 프롬프트 토글 그룹';   // ../prompt_groups/app.js 의 로그 머리와 같게
let api = null, app = null, wanted = false, recheck = 0;
let resting = false, reached = false;

const REST_INFO = Object.freeze({
    saw: '따로 깔린 프롬프트 토글 그룹 확장이 켜져 있어 그쪽이 맡고 있어요',
    who: { kind: 'ext', name: '프롬프트 토글 그룹' },
    back: '그룹과 설정은 같은 자리를 써서 그대로예요.',
});

// 따로 깔린 확장이 이 화면에 올라와 있나: 그 확장이 문서에 듣기를 달며 세우는 표시 둘, 확장 창에 넣는 설정 칸
const standaloneOn = () => Boolean(window.__pfExclusiveHooked || window.__pfFreeDocHooked || document.getElementById('pf_settings'));

// 확장들이 다 올라온 뒤(실리태번 준비 끝)에 판단한다: breeze 가 먼저 올라오면 그 확장의 표시가 아직 없다. 이미 준비가 끝났으면 바로 넘어간다
function rest() {
    resting = true;
    api.rest('same', REST_INFO);
}

// 다른 코드가 프롬프트 목록을 맡아 버린 경우: 목록을 자기 것으로 갈아 끼웠거나, 토글 누름을 breeze보다 먼저 받아 멈춤.
// 그대로 두면 그룹이 목록에 안 붙고 택1 그룹이 다른 토글을 못 꺼서, 그룹을 걷고 물러난다
const CONTAINER = '#completion_prompt_manager';
const LIST = '#completion_prompt_manager_list';
const BACK_OFF = '그쪽에서 프롬프트 목록을 바꾸는 기능을 끄고 새로고침하면 다시 해요. 그룹과 설정은 그대로예요.';
function backOff(saw, who, whoLater) {
    if (resting) return;
    resting = true;
    clearTimeout(recheck);
    unwatch();
    try { app?.stop(); } catch (e) { console.warn(LOG, '물러나기', e); }
    api.rest('clash', whoLater ? { saw, who: { kind: 'unknown' }, whoLater, back: BACK_OFF } : { saw, who: who || { kind: 'unknown' }, back: BACK_OFF });
}
// 토글은 보이는데 우리 목록 칸이 없으면 다른 코드가 목록을 갈아 끼운 것
function listSwapped() {
    const box = document.querySelector(CONTAINER);
    const toggle = box?.querySelector('.prompt-manager-toggle-action');
    return toggle && !toggle.closest(LIST) ? toggle : null;
}
const SWAPPED = '프롬프트 목록을 다른 코드가 자기 목록으로 갈아 끼워서, breeze 그룹을 붙일 수 없어요';
// 목록 칸은 그대로 두고 그 안에서 프롬프트 줄을 자기 그룹 칸으로 감싼 경우: 줄과 목록 칸 사이에 breeze 것(etk-)이 아닌 칸이 끼어 있음
// (실리태번 자체는 줄을 목록 칸 바로 아래에 둔다) 둘이 같이 그리면 그룹 안에 그룹이 겹쳐 보인다
const WRAPPED = '프롬프트 목록 안의 줄을 다른 코드가 자기 그룹 칸으로 감싸서, breeze 그룹과 겹쳐 보여요';
const ours = (el) => [...el.classList].some(c => c.startsWith('etk-'));
function listWrapped() {
    const list = document.querySelector(LIST);
    if (!list) return null;
    // 같은 그룹 칸 안의 줄들은 위로 올라가는 길이 겹친다: 한 번 본 칸은 다시 보지 않음(목록이 바뀔 때마다 불려서)
    const seen = new Set();
    for (const row of list.querySelectorAll('li.completion_prompt_manager_prompt')) {
        for (let el = row.parentElement; el && el !== list && !seen.has(el); el = el.parentElement) {
            if (!ours(el)) return el;
            seen.add(el);
        }
    }
    return null;
}
// 목록 칸 안에 프롬프트 줄이 아닌 남의 줄(머리 줄 등)을 끼워 넣은 경우: 실리태번이 두는 줄은 프롬프트 줄(data-pm-identifier) · 머리 줄 · 구분 줄뿐.
// 줄은 그대로 두고 그룹 머리 줄만 끼우는 꼴(접으면 줄에 클래스를 달아 숨김)이라 감싼 칸이 없어 위 검사에 안 걸림. 둘이 같이 그리면 머리 줄이 두 겹
const HEADED = '프롬프트 목록 사이에 다른 코드가 자기 그룹 머리 줄을 끼워 넣어서, breeze 그룹과 겹쳐 보여요';
const ST_ROW = /(^|_)prompt_manager_(list_head|list_separator)$/;
function listHeaded() {
    const list = document.querySelector(LIST);
    if (!list) return null;
    for (const li of list.querySelectorAll('li')) {
        // breeze 그룹 칸(li.etk-pg-group) 안에 끼운 남의 줄도 잡아야 해서, 줄 자신이 breeze 것인지만 봄
        if (li.hasAttribute('data-pm-identifier') || ours(li)) continue;
        if ([...li.classList].some(c => ST_ROW.test(c))) continue;
        return li;
    }
    return null;
}
// 다른 코드는 목록을 아무 때나(프리셋을 바꾸거나 창을 열 때) 다시 그리므로 한 번만 보지 않고 목록이 바뀔 때마다 본다(한 화면 그림에 한 번).
// 목록 칸 관찰자는 ../prompt_groups/app.js 의 것 하나를 같이 쓴다(watchBox)
let unwatchBox = null, watchFrame = 0;
function checkList() {
    watchFrame = 0;
    if (resting || !wanted) return;
    if (standaloneOn()) { unwatch(); app?.stop(); rest(); return; }
    const swapped = listSwapped();
    if (swapped) { backOff(SWAPPED, fromMarks(swapped.closest('li') || swapped)); return; }
    const wrap = listWrapped();
    if (wrap) { backOff(WRAPPED, null, () => wrapperOwner(wrap)); return; }
    const head = listHeaded();
    if (head) backOff(HEADED, null, () => wrapperOwner(head));
}
// 감싼 칸을 붙인 쪽: 칸에 남은 표시로 먼저 보고, 모르면(스크립트가 지은 <style> 로만 꾸민 칸) 실리태번이 목록을 한 번 다시 그리게 해서
// 그 칸을 다시 붙이는 순간의 호출 기록으로 찾는다. 이유를 화면에 보여 줄 때 한 번만 불림(다시 그리기는 화면만, 저장 · 요청 없음)
async function wrapperOwner(wrap) {
    const byMarks = await fromMarks(wrap);
    if (byMarks.kind !== 'unknown') return byMarks;
    const classes = [...wrap.classList].filter(c => !c.startsWith('etk-'));
    if (!classes.length) return byMarks;
    const sel = classes.map(c => `.${CSS.escape(c)}`).join(', ');
    const { promptManager } = await import('../../../../openai.js');
    return fromInsert(el => el.matches(sel) || !!el.querySelector(sel), () => promptManager?.render?.(false));
}
function watchList() {
    if (unwatchBox || !app) return;
    unwatchBox = app.watchBox(() => { watchFrame ||= requestAnimationFrame(checkList); });
}
function unwatch() {
    unwatchBox?.(); unwatchBox = null;
    cancelAnimationFrame(watchFrame); watchFrame = 0;
}
function onWindowClick(e) {
    if (resting || !app) return;
    const btn = e.target?.closest?.('.prompt-manager-toggle-action');
    if (!btn?.closest(CONTAINER)) return;
    if (!btn.closest(LIST)) { backOff(SWAPPED, fromMarks(btn.closest('li') || btn)); return; }
    const stop = catchStop(e);
    reached = false;
    setTimeout(() => {
        if (!reached && stop.stack) backOff('프롬프트 토글을 눌렀는데, 다른 코드가 그것을 breeze보다 먼저 가로챘어요(택1 그룹이 다른 토글을 끄지 못해요)', fromStack(stop.stack));
    }, 0);
}
// breeze 그룹의 토글 처리 바로 뒤에 다는 표시: 여기까지 오면 그 처리도 불린 것
function onDocClick(e) { if (e.target?.closest?.('.prompt-manager-toggle-action')) reached = true; }

export async function start(a) {
    api = a;
    wanted = true;
    resting = false;
    await appReady(api.ctx());
    if (!wanted) return;
    if (standaloneOn()) { rest(); return; }
    app ||= await import('../prompt_groups/app.js');
    if (!wanted) return;
    await app.start();
    if (!wanted) return;
    window.addEventListener('click', onWindowClick, true);
    document.addEventListener('click', onDocClick, true);
    // 그 확장이 준비 끝 신호보다 늦게 올라왔거나 다른 코드가 목록을 나중에 다시 그린 경우: 목록이 바뀔 때마다 보고 이쪽이 물러난다
    watchList();
    checkList();
    // 목록 칸이 아직 없었으면(화면이 늦게 그려짐) 조금 뒤 한 번 더 달아 본다
    recheck = setTimeout(() => { if (wanted && !resting) { watchList(); checkList(); } }, 3000);
}

export function stop() {
    wanted = false;
    resting = false;
    clearTimeout(recheck);
    unwatch();
    window.removeEventListener('click', onWindowClick, true);
    document.removeEventListener('click', onDocClick, true);
    app?.stop();
}

export function options(box, a) {
    api = a;
    if (resting) { box.innerHTML = standaloneOn() ? `<small>${REST_INFO.saw}. ${REST_INFO.back}</small>` : `<small>${BACK_OFF}</small>`; return; }
    // 설정 칸은 조금 뒤에 채워진다(파일을 읽음): breeze 가 이 칸에 바로 덧붙이는 줄이 지워지지 않게 안쪽 칸에 그린다
    const slot = document.createElement('div');
    box.append(slot);
    if (app) void app.fillSettings(slot);
    else slot.innerHTML = '<small>프롬프트 토글 그룹을 불러오는 중이에요. 잠시 뒤 다시 열어 주세요.</small>';
}

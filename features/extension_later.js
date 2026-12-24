// 겹침: 없음(시간은 적기만 하고, 미루기는 고른 확장에만 함. 다른 확장이 로딩 시간을 따로 재도 서로 안 건드림)
// 확장 나중에 켜기. 시간 적기와 미루기는 서버 플러그인이 /scripts/extensions.js 에 끼운 코드가 함(client-patches.mjs extensionLater).
// 여기서는 적힌 시간을 보여 주고 어느 확장을 나중에 켤지 고름. 실리태번이 확장을 켜기 시작할 때 settings.json 의 이 설정을 바로 읽음
// 옵션: names = 나중에 켤 확장의 실리태번 안쪽 이름('third-party/폴더') 목록, before = 체크를 바꾸기 전 새로고침에 걸린 시간(ms), notice = false 면 켜는 동안 알림을 띄우지 않음
import { esc } from '../lib/util.js';

// prompt: 서버 플러그인이 옛 버전이면 보내는 글에 끼어드는 확장을 아직 막아서 보냄(체크칸 없이 까닭만). 새 버전은 막지 않고 줄에 표시도 없음:
//   어느 확장이 끼어드는지 코드로 다 가릴 수 없어서, 줄마다 표시하면 표시 없는 줄은 괜찮은 것처럼 읽힘 → 창 위 안내 한 곳으로
const FIXED = { breeze: '', core: '기본 확장', needed: '다른 확장이 써요', prompt: '보내는 글을 바꿔요' };
const sec = (ms) => `${(ms / 1000).toFixed(2)}초`;
const report = () => globalThis.__breezeExtensionTimes?.() ?? null;

export function start(api) {
    noticeOn = () => api.options().notice !== false;
    // 서버 플러그인이 없거나 이 기능이 없는 예전 버전이면 적힌 시간이 아예 없음
    if (!report()) api.rest('server', { saw: '서버 플러그인을 설치하거나 새 버전으로 업데이트해야 쓸 수 있어요', short: '서버 플러그인을 설치하거나 새 버전으로 업데이트해야 쓸 수 있어요' });
    else globalThis.__breezeExtensionTimes.onProgress = showProgress;
}
// 이미 켜진 확장은 그대로라 바로 끌 수 있음. 다음 새로고침부터 미루지 않음
export function stop() {
    if (globalThis.__breezeExtensionTimes) delete globalThis.__breezeExtensionTimes.onProgress;
    if (notice) toastr.clear(notice, { force: true });
    notice = null;
}

const DONE_MS = 3000;     // 다 켜졌다는 글을 보여 주는 시간
const FAILED_MS = 8000;   // 켜지 못한 확장 이름까지 읽을 시간
let notice = null;        // 켜는 동안 떠 있는 알림 하나
let noticeOn = () => true;
const NOTICE = { timeOut: 0, extendedTimeOut: 0, toastClass: 'toast etk-exl-toast' };   // 작은 알림(style.css). 버튼 없이 눌러서 닫음

/** 알림에 보일 글. failed: 켜지 못한 확장 이름들 */
export function progressText({ done, total, failed }) {
    if (done < total) return `확장 ${done}/${total}`;
    if (!failed.length) return `확장 ${total}개가 다 켜졌어요`;
    return `확장 ${total}개 중 ${failed.length}개를 켜지 못했어요: ${failed.join(', ')}`;
}
/** 미룬 확장이 켜질 때마다: 알림 하나의 글만 바꾸고, 다 켜지면 잠시 뒤 닫음. 켜는 중에 눌러 닫았으면 끝난 것만 새로 알림 */
function showProgress(state) {
    if (!noticeOn()) return;
    const text = progressText(state), ended = state.done === state.total;
    if (state.done === 0 || (ended && !notice?.closest('body').length)) notice = toastr.info(text, '', NOTICE);
    else notice?.find('.toast-message').text(text);
    if (!ended) return;
    const shown = notice;
    notice = null;
    setTimeout(() => toastr.clear(shown, { force: true }), state.failed.length ? FAILED_MS : DONE_MS);
}

/** 걸린 시간 요약: 새로고침 전체, 그중 화면이 뜨기 전에 확장을 켠 시간 */
export function summary({ list, marks }) {
    const first = list.filter(x => !x.later), later = list.filter(x => x.later);
    const total = (rows) => rows.reduce((sum, x) => sum + x.ms, 0);
    return { ready: marks.ready ?? null, first: first.length, firstMs: total(first), later: later.length, laterMs: total(later) };
}
/** 맨 위 새로고침 시간 글: 체크를 바꾸기 전 시간이 적혀 있으면 지금과 나란히 */
export function readyText(before, ready) {
    if (ready == null) return '새로고침 <b>재는 중</b>';
    if (!Number.isFinite(before)) return `새로고침 <b>${sec(ready)}</b>`;
    return `새로고침 체크 바꾸기 전 <b>${sec(before)}</b> → 지금 <b>${sec(ready)}</b>`;
}
export function options(box, api) {
    const data = report();
    if (!data) return;   // 위의 서버 플러그인 안내(start)가 대신 보임
    if (!data.list.length) { box.innerHTML = '<div class="etk-empty-line">아직 잰 시간이 없어요</div>'; return; }
    const opt = api.options();
    const names = () => (Array.isArray(opt.names) ? opt.names : []);
    data.list.sort((a, b) => b.ms - a.ms);
    const s = summary(data), max = Math.max(1, data.list[0].ms);
    box.innerHTML = `<div class="etk-exl-sum"><span class="etk-exl-ready">${readyText(opt.before, s.ready)}</span><span>그중 확장 ${s.first}개 <b>${sec(s.firstMs)}</b></span>${s.later ? `<span>나중에 켠 확장 ${s.later}개 <b>${sec(s.laterMs)}</b></span>` : ''}</div>
        <div class="etk-exl-note"><p>체크한 확장은 다음 새로고침부터 화면이 뜬 뒤에 켜지고, 버튼도 그만큼 늦게 나타나요.</p><p>새로고침하자마자 메시지를 보내면 아직 켜지지 않은 확장은 적용되지 않습니다. 답변에 영향을 주는 확장은 체크하지 않는 걸 추천해요.</p></div>
        <label class="checkbox_label etk-exl-notice"><input type="checkbox"${opt.notice === false ? '' : ' checked'}><span>확장이 켜지는 동안 알림 띄우기</span></label>
        <div class="etk-sub">확장별 로딩 시간 (대략)</div>
        <div class="etk-exl-list">${data.list.map(x => `<label class="etk-exl-row${x.fixed ? ' etk-exl-fixed' : ''}" style="--exl:${(x.ms / max * 100).toFixed(1)}%">${x.fixed ? '<i></i>' : `<input type="checkbox" data-name="${esc(x.name)}"${names().includes(x.name) ? ' checked' : ''}>`}<span>${esc(x.title)}</span>${x.failed ? '<small>켜지 못했어요</small>' : FIXED[x.fixed] ? `<small>${FIXED[x.fixed]}</small>` : ''}<b>${sec(x.ms)}</b></label>`).join('')}</div>`;
    box.querySelector('.etk-exl-notice input').addEventListener('change', (e) => {
        opt.notice = e.target.checked;
        api.save();
    });
    box.querySelector('.etk-exl-list').addEventListener('change', (e) => {
        const name = e.target.dataset?.name;
        if (!name) return;
        opt.names = names().filter(x => x !== name);
        if (e.target.checked) opt.names.push(name);
        // 이번 새로고침 시간을 적어 둠: 다음 새로고침 뒤에 바꾼 체크로 얼마나 달라졌는지 나란히 보임
        if (s.ready != null) {
            opt.before = s.ready;
            box.querySelector('.etk-exl-ready').innerHTML = `새로고침 <b>${sec(s.ready)}</b> (다음 새로고침 시간과 견줘 보여요)`;
        }
        api.save();
    });
}

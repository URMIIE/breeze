// 버전 알약과 업데이트 내역 창(CHANGELOG.json).
import { popupDrag } from '../lib/sheet_drag.js';
import { esc } from '../lib/util.js';

// index.js 가 가진 것(설정 · 창 · 목록): 순환 import 를 만들지 않게 index.js 가 읽힐 때 connect 로 넘겨 받음
let BASE, ctx, save, settings, verNum;
export function connect(host) { ({ BASE, ctx, save, settings, verNum } = host); }

// 이름 옆 알약 = 확장 버전(manifest.json) 그대로(1.0.0)
let version = null;
export async function showVersion(el) {
    if (!el) return;
    if (version === null) {
        try { version = String((await (await fetch(`${BASE}manifest.json`, { cache: 'no-cache' })).json()).version || ''); } catch { version = ''; }
    }
    el.textContent = version;
    el.hidden = !version;
    el.title = '업데이트 내역';
    // 새 버전의 내역을 아직 안 봤으면 NEW 표시: 한 번 열어 보면 사라짐(본 버전은 설정 seenLog 에 적음)
    el.classList.toggle('etk-new', !!version && settings().seenLog !== version);
    if (!el.dataset.log) {
        el.dataset.log = '1';
        // 알약은 접는 줄 안에 있어서, 누르면 줄이 펼쳐지지 않게 막고 내역만 띄움
        el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); showChangelog(); });
    }
}

// 업데이트 내역(CHANGELOG.json: 버전마다 날짜와 바뀐 것)
// 피드백 포럼 주소: 저장소에서 파일을 보거나 검색할 때 주소가 그대로 드러나지 않게 base64 로 적어 두고 창을 그릴 때 되돌림
const FEEDBACK_URL = atob('aHR0cHM6Ly9ra2FuZ3RvbmcueHl6L2ZvcnVtcy90aHJlYWQvMTk2MzYzYTUtYmUxMi00MzFjLThkMzEtZjJhOGNhOGRhMzVk');
export async function showChangelog() {
    let log = [];
    try { log = await (await fetch(`${BASE}CHANGELOG.json`, { cache: 'no-cache' })).json(); } catch { /* 아래에서 알림 */ }
    if (!Array.isArray(log) || !log.length) return toastr.info('업데이트 내역을 불러오지 못했어요.', 'breeze');
    // 버전마다 items(한 목록) 또는 groups(기능별로 접는 묶음: {title, items}), headline 은 날짜 옆 한 줄 요약
    // **이름** 은 굵게(옵션 이름이 눈에 띄게), [icon:bars] 는 실리태번 화면의 그 아이콘(어느 버튼인지 글보다 바로 알아보게, 이름은 Font Awesome)
    const mark = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[icon:([a-z0-9-]+)\]/g, '<i class="fa-solid fa-$1 etk-cl-icon" aria-hidden="true"></i>');
    const list = items => `<ul>${(items || []).map(t => `<li>${mark(t)}</li>`).join('')}</ul>`;
    // 묶음에 subs(소제목마다 {title, items})가 있으면 그 안을 소제목으로 나눠 그린다(버그 고침 묶음: 어느 기능의 버그였는지)
    const inside = g => Array.isArray(g.subs) ? g.subs.map(s => `<div class="etk-cl-sub">${esc(s.title)}</div>${list(s.items)}`).join('') : list(g.items);
    const body = v => Array.isArray(v.groups)
        ? v.groups.map(g => `<details class="etk-cl-group${['버그 고침', '버그 수정'].includes(g.title) ? ' etk-cl-fix' : ''}"><summary>${esc(g.title)}</summary><div class="etk-cl-body">${inside(g)}</div></details>`).join('')
        : list(v.items);
    // 창엔 마지막으로 내역을 본 버전 뒤에 나온 버전 전부(여러 버전을 건너 받은 사람은 최신 버전만 보면 그 사이 바뀐 것을 모름).
    //   그보다 지난 버전은 아래 링크(GitHub 전체 내역)로. 처음 깔았거나 이미 다 본 사람은 최신 버전만.
    //   기준은 화면을 연 뒤 처음 내역을 볼 때의 값으로 잡아 둠: 한 번 보면 seenLog 가 최신으로 바뀌어, 새로고침 전 다시 열어도 같은 버전들이 보이게
    showChangelog.base ??= settings().seenLog || '';
    const missed = showChangelog.base ? log.filter(x => verNum(x.version) > verNum(showChangelog.base)) : [];
    const shown = missed.length ? missed : [log[0]];
    // 짧은 업데이트(새 버전들 줄이 모두 6개 미만)는 바로 앞 버전도 이어서 보여 줌(6줄이 넘을 때까지, 버전은 3개까지). 앞 버전엔 '지난 버전' 표시
    //   줄은 창에 보이는 대로 센다: 묶음이 있는 버전은 묶음이 접혀 있어 묶음 하나가 한 줄(안쪽 항목까지 세면 보기엔 짧은데 앞 버전이 안 붙었음)
    const fresh = shown.length, lines = v => Array.isArray(v.groups) ? v.groups.length : (v.items || []).length;
    for (let i = log.indexOf(shown.at(-1)) + 1, n = shown.reduce((m, v) => m + lines(v), 0); n < 6 && shown.length < 3 && i > 0 && i < log.length; i++) { shown.push(log[i]); n += lines(log[i]); }
    const html = `<div class="etk-changelog"><h3>breeze 업데이트 내역</h3>${fresh > 1 ? `<div class="etk-cl-note">${esc(showChangelog.base)} 뒤에 나온 ${fresh}개 버전의 내역이에요.</div>` : ''}<div class="etk-cl-scroll">${shown.map((v, i) => `<section class="etk-cl-ver${i >= fresh ? ' etk-cl-past' : ''}"><div class="etk-cl-head"><b>${esc(v.version)}</b><small>${esc(v.date || '')}</small>${v.headline ? `<span class="etk-cl-headline">${esc(v.headline)}</span>` : ''}${i >= fresh ? '<small class="etk-cl-pasttag">지난 버전</small>' : ''}</div>${body(v)}</section>`).join('')}</div><div class="etk-cl-all">기타 문의: <a href="${FEEDBACK_URL}" target="_blank" rel="noopener">피드백 포럼</a></div><a class="etk-cl-all" href="https://github.com/URMIIE/breeze/blob/main/CHANGELOG.md" target="_blank" rel="noopener">지난 내역 전체 보기</a></div>`;
    if (version && settings().seenLog !== version) { settings().seenLog = version; save(); }
    if (!showChangelog.wired) {
        showChangelog.wired = true;
        document.addEventListener('click', foldChangelog, true);
    }
    document.querySelectorAll('.etk-launch-count.etk-new').forEach(x => x.classList.remove('etk-new'));
    // 눈 장면은 그 버전의 내역을 열 때만 받음. 못 받으면 장면 없이 엶
    const snow = shown[0].scene === 'snow' ? await import('./changelog_snow.js').catch(() => null) : null;
    ctx().callGenericPopup(html, ctx().POPUP_TYPE.TEXT, '', { wide: false, allowVerticalScrolling: true });
    const box = [...document.querySelectorAll('dialog.popup .etk-changelog')].at(-1);
    snow?.addSnow(box);
    popupDrag(box);
}

// 내역 창의 접는 묶음: 그냥 details 는 한 번에 툭 열리고 닫혀서, 높이를 부드럽게 늘이고 줄이며 열고 닫음
function foldChangelog(e) {
    const summary = e.target instanceof Element && e.target.closest('.etk-changelog summary');
    const d = summary?.parentElement, b = d?.querySelector(':scope > .etk-cl-body');
    if (!b || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    e.preventDefault();
    b.getAnimations().forEach(a => a.cancel());
    const from = d.open ? b.offsetHeight : 0;
    const closing = d.open && !d.classList.contains('etk-cl-closing');
    if (closing) {
        d.classList.add('etk-cl-closing');
        const a = b.animate([{ height: `${from}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 200, easing: 'cubic-bezier(.4,0,.2,1)' });
        a.onfinish = () => { d.open = false; d.classList.remove('etk-cl-closing'); };
    } else {
        d.classList.remove('etk-cl-closing');
        d.open = true;
        b.animate([{ height: `${from}px`, opacity: from ? 1 : 0 }, { height: `${b.scrollHeight}px`, opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
}

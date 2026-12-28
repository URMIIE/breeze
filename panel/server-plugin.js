// 서버 플러그인 화면과 상태: 상태 묻기 · 넣는 법 · 끄기 · 다시 켜기 · 업데이트 · 서버 기능 켜고 끄기, 화면을 열 때 서버를 저절로 다시 켜기.
import { BUNDLES, FEATURES, SERVER_FEATURES } from '../features.js';
import { esc } from '../lib/util.js';
import { pluginPost, pluginGet, pluginStatus } from '../lib/plugin-api.js';
import { extensionName } from '../lib/who.js';

// index.js 가 가진 것(설정 · 창 · 목록): 순환 import 를 만들지 않게 index.js 가 읽힐 때 connect 로 넘겨 받음
let ctx, dialog, iconHtml, isNewServerName, markServerSeen, newBadge, pauseServer, serverOn, settings, verNum, isNewFeature, isServer, rerenderList;
export function connect(host) { ({ ctx, dialog, iconHtml, isNewServerName, markServerSeen, newBadge, pauseServer, serverOn, settings, verNum, isNewFeature, isServer, rerenderList } = host); }

// ── 서버 플러그인 상태: 한 번 물어 두고 줄 · … 버튼 · 서버 화면이 같이 씀. undefined = 아직 모름, null = 플러그인 없음
export let serverData;
let serverAsking = null;
export function askServer(force = false) {
    if (serverAsking && !force) return serverAsking;
    serverAsking = pluginStatus()
        .then((d) => { setServer(d?.features ? d : null); return serverData; });
    return serverAsking;
}
// 다시 켜야 적용되는 게 있는지(바꿔 둔 새 버전 · 켜고 끈 서버 기능)와 새 버전이 있는지
export function serverNews(d) {
    const f = d?.features;
    if (!f) return { restart: false, newer: false };
    const flipped = Object.entries(d.wanted || {}).some(([k, want]) => k in f && (want !== false) !== serverOn(f[k]));
    return { restart: pv(d.updated || 0) > pv(d.plugin || 0) || flipped, newer: newPlugin(d) };
}
// 서버 플러그인 화면에만 줄이 있는 기능 가운데 아직 안 본 새 기능이 이 서버에 있는지(서버가 모르는 기능은 줄이 없어 뺌. group 이 있는 기능은 그 메뉴의 줄에 N)
const newServerFeature = (d) => !!d?.features && SERVER_FEATURES.some(f => !f.group && isNewFeature(f) && f.server.some(k => k in d.features));
// … 버튼 · … 목록의 '서버 플러그인' 줄에 N: 다시 켜야 할 것 · 새 버전 · 안 본 새 서버 기능. 본 것으로 적히면 바로 사라지게 매번 셈
export function serverHasNews() {
    const { restart, newer } = serverNews(serverData);
    return restart || newer || newServerFeature(serverData);
}
export function setServer(d) {
    serverData = d;
    const root = dialog();
    if (!root) return;
    // 줄에 보이는 서버 기능(켜짐 · 없음 · 다시 켜면)과 맨 아래 서버 플러그인 줄의 글을 새 상태로(서버 플러그인 화면을 보는 중이면 안 그림)
    rerenderList();
}
// 서버 기능 줄 하나의 상태: have = 이 서버에 그 기능이 있음, can = 켜고 끌 수 있는 버전, pending = 서버를 다시 켜야 바뀜
export function serverOf(f) {
    if (serverData === undefined) return { ready: false };
    const feats = serverData?.features;
    const names = feats ? f.server.filter(k => k in feats) : [];
    if (!names.length) return { ready: true, have: false };
    const wanted = serverData.wanted;
    const wants = names.map(k => (wanted ? wanted[k] !== false : serverOn(feats[k])));
    const on = wants.some(Boolean);
    return { ready: true, have: true, on, can: !!wanted, names, pending: !!wanted && names.some((k, i) => wants[i] !== serverOn(feats[k])) };
}
export const isOn = (f) => (isServer(f) ? !!serverOf(f).on : !!settings().enabled[f.id]);
export const usable = (f) => !isServer(f) || !!serverOf(f).can;
// 서버 기능 켜고 끄기: 서버 화면이 하던 그대로 기능 하나씩 POST(서버 주소는 기능 하나씩 받음). 바뀐 건 서버를 다시 켜야 적용
export async function setServerNames(names, on) {
    try {
        for (const name of names) {
            const res = await pluginPost('features', { name, on });
            if (!res.ok) throw new Error(String(res.status));
            // 봇 목록 기억은 실리태번 config.yaml 도 같이 바꿈. 못 바꿨으면 알려 줌
            const body = await res.json().catch(() => null);
            if (body?.configError) toastr.warning(`실리태번 config.yaml 을 바꾸지 못했어요: ${body.configError}`, 'breeze');
        }
    } catch (e) { console.warn('[Breeze] 서버 기능 켜고 끄기', e); toastr.error('서버 플러그인 설정을 바꾸지 못했어요.', 'breeze'); }
    await askServer(true);
}

// ───────── 서버 플러그인 화면 ─────────
// 맨 위 한 줄 = 지금 상태(작동 중 · 새 버전 · 다시 켜야 함 · 없음)와 그때 누를 버튼 하나, 그 아래 '서버 플러그인이 하는 일'(누르면 그 기능이 있는 분류로).
// 서버 기능 켜고 끄기는 목록의 줄에서(빨리 열기 묶음 안 · 꾸미기의 브라우저 탭 그림)

// 탭 아이콘 칸(브라우저 탭 그림의 세부 설정): 지금 아이콘 보여 주기 · 그림 고르기 · 원래대로
export const tabIconHtml = () => '<div class="etk-tab-icon-tools"><img class="etk-tab-icon-now" alt="지금 탭 그림"><div class="menu_button etk-tab-icon-pick"><i class="fa-solid fa-image"></i> 그림 고르기</div><div class="menu_button etk-tab-icon-reset" hidden>원래대로</div></div><small class="etk-tab-icon-note">고른 그림은 브라우저 탭과 휴대폰 홈 화면의 아이콘이 돼요. 바뀌기까지 시간이 걸릴 수 있어요.</small>';
export async function wireTabIcon(el) {
    const box = el.querySelector('.etk-tab-icon-tools');
    if (!box) return;
    const { setTabIcon, resetTabIcon, hasTabIcon } = await import('../lib/tab-icon.js');
    const { pickFile } = await import('../lib/files.js');
    const refresh = async () => {
        box.querySelector('.etk-tab-icon-now').src = `/favicon.ico?v=${Date.now()}`;
        box.querySelector('.etk-tab-icon-reset').hidden = !(await hasTabIcon());
    };
    box.querySelector('.etk-tab-icon-pick').addEventListener('click', async () => {
        const file = await pickFile('image/*');
        if (!file) return;
        try { await setTabIcon(file); toastr.success('브라우저 탭 그림을 바꿨어요.'); } catch (e) { toastr.error(String(e.message || e)); }
        refresh();
    });
    box.querySelector('.etk-tab-icon-reset').addEventListener('click', async () => { await resetTabIcon(); refresh(); });
    refresh();
}

// 서버 플러그인 설치 명령: 설치 스크립트 server-plugin/install.mjs 를 지금 이 실리태번 서버에서 받아 node 로 바로 실행(기기마다 같은 한 줄).
//   명령에 다 적으면 열 줄이 넘어 붙여 넣기 겁났음 → 한 줄. 스크립트가 실리태번 폴더를 스스로 찾아서 터미널을 어느 폴더에서 열었든 됨
const INSTALL_BASE = new URL('../server-plugin/', import.meta.url).href;   // 이 파일은 panel/ 안이라 한 칸 위
// 윈도우도 같은 한 줄(node 는 실리태번이 도는 곳이면 늘 있음): PowerShell 스크립트는 .bat 로 켠 경우만 폴더를 찾았음
const NODE_INSTALL = () => `node -e "fetch(process.argv[1]+'install.mjs').then(r=>r.ok?r.text():Promise.reject(r.status)).then(t=>import('data:text/javascript,'+encodeURIComponent(t)),e=>console.log('실리태번 주소에서 설치 파일을 못 받았어요(로그인과 주소 확인)',e))" ${INSTALL_BASE} ${Number(location.port) || 8000}`;
// 터미널 여는 법(처음 하는 사람용). 명령은 기기마다 같아서 칸을 나누지 않고 기기별 여는 법만 나란히(어느 기기도 앞세우지 않게)
const INSTALL_HOW = ['윈도우: 시작 버튼 오른쪽 클릭 › ‘터미널’ (윈도우 10은 ‘Windows PowerShell’)', '맥/리눅스: ‘터미널’ 앱', '안드로이드: Termux, 또는 실리태번을 켜 주는 앱의 명령 창', '폴더는 아무 데나. 실리태번 서버는 켜 둔 채로.'];
// 명령어를 못 쓰는 사람(터미널이 낯설거나 막힌 곳)을 위한 다른 길: 폴더를 손으로 옮기기. 자주 쓰는 길이 아니라 한 줄로 접어 두고 누르면 그 자리에서 펼침
const FOLDER_HOW = `<details class="etk-fold"><summary>다른 방법: 폴더 직접 옮기기<i class="fa-solid fa-chevron-down" aria-hidden="true"></i></summary>
    <div class="etk-step"><i>1</i><div>breeze 확장 폴더 안의 <code>server-plugin/breeze-server</code> 폴더를 실리태번 폴더의 <code>plugins</code> 폴더 안에 복사<small>같은 이름의 폴더가 이미 있으면 덮어쓰기</small></div></div>
    <div class="etk-step"><i>2</i><div>실리태번 폴더의 <code>config.yaml</code> 을 메모장으로 열어 <code>enableServerPlugins: false</code> 를 <code>true</code> 로 바꾸고 저장<small>이미 true 면 그대로</small></div></div>
    <div class="etk-step"><i>3</i><div>실리태번 서버 껐다 켜기</div></div></details>`;
const installHtml = () => `<div class="etk-sec-label">설치하는 법</div><div class="etk-install">
    <div class="etk-step"><i>1</i><div class="etk-install-how">터미널 열기${INSTALL_HOW.map(t => `<small>${esc(t)}</small>`).join('')}</div></div>
    <div class="etk-step"><i>2</i><div>아래 한 줄을 붙여 넣고 엔터<pre class="etk-install-cmd"></pre><div class="etk-sbtn etk-install-copy interactable" tabindex="0"><i class="fa-solid fa-copy"></i>복사</div></div></div>
    <div class="etk-step"><i>3</i><div>실리태번 서버 껐다 켜기</div></div>${FOLDER_HOW}</div>`;
function wireInstall(el) {
    const pre = el.querySelector('.etk-install-cmd');
    if (!pre) return;
    pre.textContent = NODE_INSTALL();
    el.querySelector('.etk-install-copy').addEventListener('click', async (e) => {
        const text = pre.textContent;
        // 보안 연결이 아닌 주소(같은 공유기의 다른 기기)에서는 복사 기능이 없어서 글 상자를 골라 복사
        try { await navigator.clipboard.writeText(text); } catch { const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
        const ic = e.currentTarget.querySelector('i'); ic.classList.replace('fa-copy', 'fa-check'); setTimeout(() => ic.classList.replace('fa-check', 'fa-copy'), 1500);
    });
}

// 버전은 breeze 와 같은 형식(1.2.0). 예전 플러그인은 숫자(3 · 4)라 '예전 버전'으로 보이고 늘 더 낮게 견줘짐
const pv = (v) => (typeof v === 'number' ? v : verNum(v));
const pvText = (v) => (typeof v === 'string' && v.includes('.') ? v : '예전 버전');
const newPlugin = (d) => !!d && (!d.plugin || pv(d.available) > Math.max(pv(d.plugin), pv(d.updated || 0)));
// 서버 플러그인 버전마다 달라진 것(… 의 N 을 보고 들어왔을 때 무엇이 새로운지 보이게: 기능 줄이 늘지 않는 버전은 목록만 봐서는 알 수 없었음)
const SERVER_NOTES = { '1.2.3': '‘전부 잠시 끄기’를 누르면 서버 플러그인 기능도 같이 쉬어요.', '1.2.4': '서버 플러그인 화면의 ‘서버 다시 켜기’ 버튼으로 실리태번 서버를 다시 켤 수 있어요.' , '1.2.5': '화면 전체를 자주 다시 계산하게 하는 CSS 규칙을 가볍게 바꿔서 버벅임이 줄었어요(CSS 규칙 가볍게 바꾸기).', '1.2.6': '캐릭터를 바꾸거나, 스와이프하거나, 수정한 뒤 새 메시지를 먼저 그려서 화면이 덜 멈춰요(메시지를 먼저 그리기).', '1.2.7': '자동 업데이트를 켜 두면, 새로고침할 때 서버 플러그인이 바뀌었으면 실리태번 서버도 같이 다시 켜요.', '1.2.8': '서버 플러그인 화면에 서버 끄기 버튼이 생겼고, 서버를 다시 켤 때 받는 중인 답과 저장이 끝나길 기다려요.', '1.2.9': '로딩 화면, 확장 창, 추론 칸이 테마나 다른 확장과 부딪히지 않고 breeze에서 고른 모양으로 보여요.', '1.2.10': '윈도우에서 실리태번 폴더 경로에 한글이나 띄어쓰기가 있어도 서버 플러그인이 켜지고, 안드로이드 앱이 띄운 서버도 서버 플러그인 화면에서 끌 수 있어요.', '1.2.11': '번역 설정의 고급 설정에서 ‘번역 이어 받기’를 켜면, 번역을 받는 중에 새로고침하거나 창을 닫아도 서버가 끝까지 받아 두었다가 다시 열 때 붙여요.', '1.2.12': '업데이트할 때 새 버전에 늘어난 파일까지 빠짐없이 받아요.', '1.2.13': '홈 화면과 채팅 목록을 열 때 채팅 파일을 다른 요청을 막지 않고 읽고, 바뀌지 않은 파일은 다시 읽지 않아요.', '1.2.14': '다른 플러그인이 같은 일을 하면 그 기능은 \'쉬는 중\'으로 보이고 그쪽에 맡겨요.', '1.2.15': '프리셋 폴더에서 프리셋 이름을 바꾸고 휴지통으로 지울 수 있어요. breeze 로딩 화면을 쓸 때 테마가 꾸민 로딩 화면이 섞여 보이던 것을 고쳤어요.', '1.2.16': ['요술봉 메뉴에 터미널 기록 창이 생겼어요. 실리태번 서버 터미널에 찍힌 글을 1만 줄까지 볼 수 있어요. 다른 기록 파일은 설정에서 더할 수 있어요.', '다른 확장이 같은 일을 하고 있을 때 뜨는 겹침 알림이 더 많은 경우를 알아채요.', '다른 확장이 메시지 모양을 저장해 두면 프리셋별 정규식이 맞지 않게 보이던 것을 고쳤어요.'], '1.2.17': ['‘테마 다시 읽지 않기’가 생겼어요. 테마를 바꾸거나 저장한 뒤 새로고침하면 테마 파일을 전부 다시 열었는데, 이제 바뀐 파일만 엽니다.', '‘캐릭터 다시 읽지 않기’도 생겼어요. 켜면 실리태번 config.yaml 의 lazyLoadCharacters 가 같이 켜지고, 캐릭터 카드 파일과 채팅 파일이 그대로면 새로고침할 때 캐릭터 목록을 다시 만들지 않아요.', '확장 창 정리에서 목록에 보이는 이름과 확장 이름이 달라도 어느 확장인지 알아볼 수 있도록 고쳤습니다.', '이름이 달라 전원 버튼과 새 버전 표시가 뜨지 않던 확장도 이제 제대로 떠요.'], '1.2.18': ['속도 기능 ‘확장 나중에 켜기’가 생겼어요. 확장별 로딩 시간을 보고, 원하는 확장을 화면이 뜬 뒤에 켜서, 새로고침할 때 기다리는 시간을 줄일 수 있습니다.'], '1.2.19': ['확장 나중에 켜기를 쓰면 일부 확장의 요술봉 메뉴와 설정 칸이 안 뜨던 문제를 고쳤어요.'], '1.2.20': ['태번 헬퍼 4.13.1 부터 \'상태창 먼저 띄우기\'가 쉬던 것을 고쳤어요.', '읽던 자리로 돌아온 채팅에서는 화면에 보이는 메시지의 상태창부터 그려요.', '확장 나중에 켜기: 체크를 바꾸기 전과 뒤의 새로고침 시간을 나란히 볼 수 있어요.', '1.20.1 에서 휴대폰 같은 다른 기기로도 접속할 수 있게 켜 둔 서버는 번역이 되지 않던 문제를 고쳤어요.', '프리셋을 지울 때도 사본이 남고, 자주 저장해도 날마다 첫 사본은 30일 동안 남아요.', '항목 제목과 키워드로도 월드인포를 찾을 수 있어요.'], '1.2.21': ['‘확장 나중에 켜기’로 고른 확장을 한꺼번에 받아서 더 빨리 켜져요.', '확장이 켜지는 동안 진행 상황을 작은 알림으로 볼 수 있어요. 알림은 설정에서 끌 수 있습니다.', '확장 창에서 새 버전을 확인하는 속도가 빨라졌어요.'], '1.2.22': ['채팅이 많아도 캐릭터 목록 창에 마지막 대화 날짜가 바로 나와요.'], '1.2.23': ['확장이 많을 때의 채팅 로딩 속도를 개선했습니다. 확장 하나가 오래 걸려도 다른 확장은 기다리지 않고 함께 준비돼요.'] };
const notesBetween = (from, to) => Object.entries(SERVER_NOTES).filter(([v]) => pv(v) > pv(from) && pv(v) <= pv(to)).flatMap(([, t]) => t);   // 글 하나 또는 여러 줄(배열)
const SERVER_NAMES = Object.fromEntries(SERVER_FEATURES.flatMap(f => f.server.map(k => [k, f.name])));
// 다시 켜면 달라지는 것: 바꿔 둔 새 버전의 바뀐 내용 + 켜고 끈 서버 기능(목록 줄 이름으로, 같은 줄은 한 번)
// 다시 켰을 때 올라갈 버전: 바꿔 둔 버전과 받아 둔 새 버전 가운데 높은 쪽(서버는 켜질 때 가장 높은 버전을 올린다). 한 단계씩만 보이면 그만큼만 오르는 것처럼 읽혔다
const nextVersion = (d) => (pv(d.available || 0) > pv(d.updated || 0) ? d.available : d.updated);
function restartChanges(d) {
    const to = nextVersion(d);
    const lines = to && pv(to) > pv(d.plugin || 0) ? notesBetween(d.plugin || 0, to) : [];
    const said = new Set();
    for (const [k, want] of Object.entries(d.wanted || {})) {
        // 서버 플러그인 화면의 안쪽 줄 이름으로(이름을 모르는 기능은 뺌)
        const name = SERVER_PART_NAMES[k] || SERVER_NAMES[k];
        if (!(k in d.features) || (want !== false) === serverOn(d.features[k]) || !name || said.has(name)) continue;
        said.add(name);
        lines.push(`${name}${josaIga(name)} ${want !== false ? '켜져요' : '꺼져요'}`);
    }
    return lines;
}
// 이름 끝 글자에 받침이 있으면 '이', 없으면 '가'
const josaIga = (word) => { const c = word.charCodeAt(word.length - 1) - 0xAC00; return c >= 0 && c <= 11171 && c % 28 ? '이' : '가'; };
const STAT_ICON = { ok: 'check', new: 'arrow-up', again: 'rotate', no: 'plug' };
const statHtml = (kind, text, note = '', button = '') => `<div class="etk-stat"><i class="etk-stat-dot etk-stat-${kind} fa-solid fa-${STAT_ICON[kind]}" aria-hidden="true"></i><span class="etk-stat-text"><b>${text}</b>${note ? `<small>${note}</small>` : ''}</span>${button}</div>`;
const sbtn = (cls, text) => `<div class="etk-sbtn ${cls} interactable" role="button" tabindex="0">${text}</div>`;
const whatHtml = (title, ver, lines) => (lines.length ? `<div class="etk-what"><b>${title}${ver ? `<small>${ver}</small>` : ''}</b>${lines.length > 1 ? `<ul>${lines.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : `<div>${esc(lines[0])}</div>`}</div>` : '');
// 앱이 직접 띄운 서버는 저절로 다시 켜지 않고 알림만 띄운다
const autoNote = (d) => (d.stopOnly ? '실리태번 서버를 켤 때' : '필요하면 서버도 다시 켜요');
const autoHtml = (d) => `<label class="checkbox_label etk-update-auto"><input type="checkbox"${d.autoUpdate ? ' checked' : ''}><span>자동 업데이트 (${autoNote(d)})</span></label>`;
// 개발 폴더(배포본엔 없는 dev-folder.txt 가 있는 작업본)에서는 바뀐 것 칸을 늘 펼치고, 설치본이 옛 버전이어도 작업본에 적은 가장 새 버전의 글을 보인다
let devFolder = false;
fetch(new URL('../dev-folder.txt', import.meta.url), { method: 'HEAD', cache: 'no-store' }).then(r => { devFolder = r.ok; }, () => {});
const newestNote = () => Object.keys(SERVER_NOTES).reduce((a, b) => (pv(b) > pv(a) ? b : a));
// 지금 버전에서 바뀐 것(업데이트한 뒤에도 볼 수 있게, 접어 둠. 개발 폴더에선 펼침)
function nowNotesHtml(d) {
    const ver = devFolder ? newestNote() : d.plugin;
    if (!SERVER_NOTES[ver]) return '';
    return `<details class="etk-what etk-what-now"${devFolder ? ' open' : ''}><summary><b>이번 버전에서 바뀐 것<small>${esc(pvText(ver))}</small></b><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></summary>${Array.isArray(SERVER_NOTES[ver]) ? `<ul>${SERVER_NOTES[ver].map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : `<div>${esc(SERVER_NOTES[ver])}</div>`}</details>`;
}
const verStep = (from, to) => `${esc(pvText(from))} → ${esc(pvText(to))}`;
// 맨 위 상태 한 줄(+ 그 아래 상자). 서버 다시 켜기 버튼은 다시 켜야 적용되는 게 있을 때만, 그 주소가 있는 버전(1.2.4)부터
function serverTopHtml(d) {
    if (!d) return statHtml('no', '서버 플러그인을 아직 설치하지 않았어요', '설치하면 실리태번과 채팅이 더 빨리 열려요') + installHtml();
    if (!d.plugin) return statHtml('new', '서버 플러그인을 한 번 다시 설치해야 해요', '지금 설치된 것은 업데이트 기능이 없는 예전 버전이에요. 한 번 다시 설치하면 다음부터는 이 화면에서 업데이트할 수 있어요') + installHtml();
    const { restart, newer } = serverNews(d);
    const off = d.canShutdown ? sbtn('etk-server-off', SHUTDOWN_TEXT.button) : '';
    if (restart) {
        const canRestart = pv(d.plugin || 0) >= pv('1.2.4');
        const to = nextVersion(d), ver = to && pv(to) > pv(d.plugin) ? verStep(d.plugin, to) : '';
        return statHtml('again', '서버를 다시 켜면 바뀐 것이 적용돼요', canRestart ? '' : '서버 창에서 서버를 껐다 켜 주세요', (canRestart ? sbtn('etk-server-restart', '서버 다시 켜기') : '') + off)
            + offNoteHtml(d) + whatHtml('적용되는 것', ver, restartChanges(d)) + autoHtml(d);
    }
    if (newer) return statHtml('new', '새 버전이 있어요', verStep(d.plugin, d.available), sbtn('etk-update-now', '업데이트') + off) + offNoteHtml(d) + whatHtml('바뀐 것', verStep(d.plugin, d.available), notesBetween(d.plugin, d.available)) + autoHtml(d);
    if (d.paused && settings().paused?.length) return statHtml('no', '잠시 꺼 뒀어요', '켜려면 ‘다시 켜기’를 눌러 주세요', off) + offNoteHtml(d) + autoHtml(d);
    if (d.paused) return statHtml('no', '꺼 뒀어요', `버전 ${esc(pvText(d.plugin))}`, off) + offNoteHtml(d) + nowNotesHtml(d) + autoHtml(d);
    return statHtml('ok', '작동 중', `버전 ${esc(pvText(d.plugin))}`, off) + offNoteHtml(d) + nowNotesHtml(d) + autoHtml(d);
}
// 서버 끄기 화면 글(버튼 · 묻는 칸 · 끄는 중 · 꺼진 뒤 · 다시 켜진 서버 안내)
const SHUTDOWN_TEXT = {
    button: '서버 끄기',
    ask: '실리태번 서버를 끌까요?',
    askNote: '답을 받거나 저장하는 중이면 끝난 뒤에 꺼져요. 다시 쓰려면 평소처럼 실리태번을 실행해 주세요.',
    confirm: '끄기',
    waiting: '답을 다 받고 저장까지 끝나면 꺼져요.',
    done: '실리태번 서버를 껐어요. 다시 쓰려면 평소처럼 실리태번을 실행한 뒤 이 화면을 새로고침해 주세요.',
    appAsk: '앱으로 켠 서버는 여기서 끄기만 할 수 있어요. 서버를 끌까요?',
    appAskNote: '답을 받거나 저장하는 중이면 끝난 뒤에 꺼져요. 꺼진 뒤에는 앱에서 서버를 다시 시작해 주세요.',
    appDone: '실리태번 서버를 껐어요. 다시 쓰려면 앱에서 서버를 다시 시작해 주세요.',
    appUpdated: '서버 플러그인의 새 버전을 받아 두었어요. 다음에 앱에서 서버를 시작하면 적용돼요.',
    detached: 'breeze에서 다시 켠 서버라 터미널에서는 꺼지지 않아요. 끌 때는 ‘서버 끄기’를 눌러 주세요.',
};
// 다시 켜기로 뜬 서버(서버가 /status 의 restartedByBreeze 로 알려 줌)일 때만 버튼 아래 한 줄
const offNoteHtml = (d) => (d.canShutdown && d.restartedByBreeze ? `<div class="etk-card-desc etk-note etk-off-note">${esc(SHUTDOWN_TEXT.detached)}</div>` : '');
// 서버 끄기: 누르면 상태 줄 아래에 묻는 칸을 펼침(다시 누르면 접힘). '끄기'를 누르면 서버에 시키고, 서버가 대답하지 않게 되면 꺼진 것으로 봄
function toggleShutdownAsk(el) {
    const open = el.querySelector('.etk-off-ask');
    if (open) { open.remove(); return; }
    el.querySelector('.etk-stat')?.insertAdjacentHTML('afterend', `<div class="etk-what etk-off-ask"><b>${esc(SHUTDOWN_TEXT.ask)}</b><div>${esc(SHUTDOWN_TEXT.askNote)}</div>
        <div class="etk-off-btns">${sbtn('etk-off-yes', SHUTDOWN_TEXT.confirm)}${sbtn('etk-off-no', '취소')}</div></div>`);
    const ask = el.querySelector('.etk-off-ask');
    ask.querySelector('.etk-off-no').addEventListener('click', () => ask.remove());
    ask.querySelector('.etk-off-yes').addEventListener('click', () => shutdownServer(el));
}
async function shutdownServer(el) {
    let busy = 0, waitLimit = 0;
    try {
        const res = await pluginPost('shutdown');
        if (!res.ok) throw new Error(String(res.status));
        ({ busy = 0, waitLimit = 0 } = await res.json());
    } catch (e) { console.warn('[Breeze] 서버 끄기', e); toastr.error('서버를 끄지 못했어요.', 'breeze'); return; }
    el.innerHTML = statHtml('again', '서버를 끄는 중이에요', busy > 0 ? SHUTDOWN_TEXT.waiting : '');
    const tries = 30 + Math.ceil(waitLimit / 1000);
    for (let i = 0; i < tries; i++) {
        await new Promise(r => setTimeout(r, 1000));
        try { await pluginGet('status'); } catch { return shutdownDone(el); }   // 대답이 없음 = 꺼짐
    }
    toastr.error('서버가 아직 꺼지지 않았어요. 서버 창을 확인해 주세요.', 'breeze', { timeOut: 0 });
}
function shutdownDone(el) {
    if (el.isConnected) el.innerHTML = statHtml('no', '서버를 껐어요', serverData?.stopOnly ? '다시 쓰려면 앱에서 서버를 다시 시작해 주세요' : '다시 쓰려면 평소처럼 실리태번을 실행해 주세요');
    toastr.clear();
    toastr.info(serverData?.stopOnly ? SHUTDOWN_TEXT.appDone : SHUTDOWN_TEXT.done, 'breeze', { timeOut: 0, extendedTimeOut: 0 });
}
// '서버 플러그인이 하는 일' 줄: 줄을 누르면 그 기능이 있는 분류로. onlyResting = 쉴 때만 보이는 줄(늘 켜진 기능).
//   flat = 평소엔 펼치지 않고 한꺼번에만 켜고 끄는 줄(하나씩은 속도 메뉴에서). 쉬는 것이 있으면 무엇이 왜 쉬는지 보이게 펼침
//   onlyTrouble = 쉬거나 꺼져 있을 때만 보이는 줄(끌 까닭이 없어 평소엔 숨기되, 예전에 꺼 둔 사람이 다시 켤 곳은 있어야 함)
// parts = 펼친 안쪽 줄(서버 기능 여럿이 한 줄). 없으면 서버 기능마다 한 줄. '빨리 열기'는 속도 메뉴의 줄과 이름, 나눔이 같음
const bundleParts = (bundle) => SERVER_FEATURES.filter(f => f.bundle === bundle).map(f => ({ name: f.name, members: f.server }));
const FAST_OPEN = bundleParts('빨리 열기'), LESS_LAG = bundleParts('버벅임 줄이기');
// 설명은 설정 창의 그 기능, 묶음에 적힌 글 그대로
const descOf = (id) => [...FEATURES, ...SERVER_FEATURES].find(f => f.id === id).desc;
const SERVER_USES = [
    { name: '빨리 열기', icon: 'forward-fast', desc: BUNDLES['빨리 열기'].desc, group: '속도', bundle: '빨리 열기', members: FAST_OPEN.flatMap(p => p.members), parts: FAST_OPEN, flat: true },
    { name: '버벅임 줄이기', icon: 'feather', desc: BUNDLES['버벅임 줄이기'].desc, group: '속도', bundle: '버벅임 줄이기', members: LESS_LAG.flatMap(p => p.members), parts: LESS_LAG, flat: true },
    { name: '브라우저 탭 그림', icon: 'icons', desc: descOf('srv:tab_icon'), group: '꾸미기', members: ['tab_icon'] },
    // 분류 목록에 없는 기능이라 설명은 분류 대신 묶음 설명
    { name: 'breeze 모양 먼저', icon: 'layer-group', desc: BUNDLES['breeze 모양 먼저'].desc, members: ['own_splash', 'own_extensions', 'own_reasoning'] },
    { name: '메시지별 정규식 유지', icon: 'thumbtack', desc: descOf('preset_look_keep'), group: '채팅', members: ['regex_hook', 'format_hooks'], onlyResting: true },
    { name: '프리셋 이름 바꾸기와 휴지통', icon: 'trash-can', desc: '프리셋 폴더에서 이름을 바꾸거나, 프리셋을 휴지통으로 옮길 수 있어요', members: ['preset_files'], onlyTrouble: true },
    { name: '로딩 화면', icon: 'hourglass-half', desc: descOf('loading_screen'), group: '꾸미기', members: ['loading_screen'], onlyResting: true },
    { name: '확장 나중에 켜기', icon: 'stopwatch', desc: descOf('extension_later'), group: '속도', bundle: '빨리 열기', members: ['extension_later'], onlyResting: true },
    { name: '겹침 확인', icon: 'magnifying-glass', desc: 'breeze와 기능이 겹치는 확장이 있는지 확인해요', members: ['claims_early'], onlyResting: true },
    { name: '채팅 정보 다시 쓰기', icon: 'comment-dots', desc: '확장이 많아도 채팅이 빨리 열리게 해요', members: ['shared_context'], onlyResting: true },
    { name: '번역 이어 받기', icon: 'language', desc: '번역을 받다가 새로고침해도 서버가 끝까지 받아 둬요. 번역 설정의 ‘고급’에서 켤 수 있어요', members: ['translate_hold'], onlyResting: true },
];
const REST_NOTE = '‘휴식’이라고 적힌 기능은 실리태번 업데이트로 맞지 않는 부분이 생겨서 멈췄어요. 실리태번과 나머지 기능은 그대로 쓸 수 있어요.';
// 묶음 안에 든 서버 기능 하나하나의 이름(펼친 안쪽 줄에 보임). parts 가 있는 줄은 그 이름, 둘 다 없는 기능은 서버가 알려 준 이름 그대로
const SERVER_PART_NAMES = { extension_later: '확장 나중에 켜기', regex_hook: '메시지별 정규식 유지', format_hooks: '저장해 둔 메시지 모양 건너뛰기', tab_icon: '브라우저 탭 그림', loading_screen: '로딩 화면', own_splash: '로딩 화면', own_extensions: '확장 창', own_reasoning: '추론 모양', preset_files: '프리셋 이름 바꾸기와 휴지통' };
const REST_WHY = '실리태번 업데이트로 맞지 않는 부분이 생겨서 멈췄어요.';
const REST_NOTE_OTHER = REST_NOTE.replace('실리태번 업데이트로', '다른 확장 업데이트로');
// 다른 확장의 파일에 끼우다 쉬는 기능은 그 확장 이름으로 까닭을 알림: 실리태번 탓이라고 하면 실리태번을 되돌려 봐도 안 풀렸음.
// 서버가 보낸 까닭 글에 든 파일 주소에서 확장 폴더를 뽑고, 표시 이름은 그 확장의 manifest 에서 받음(받기 전엔 폴더 이름)
const restNames = new Map();   // 폴더 → 표시 이름
function restOwner(why) {
    const m = String(why).match(/\/scripts\/extensions\/third-party\/([^/]+)\//);
    if (!m) return '';
    const folder = decodeURIComponent(m[1]);
    if (!restNames.has(folder)) {
        restNames.set(folder, folder);
        extensionName(folder).then((name) => {
            if (name === folder) return;
            restNames.set(folder, name);
            redrawUses();
        });
    }
    return restNames.get(folder);
}
function restState(why) {
    const owner = restOwner(why);
    return { kind: 'rest', note: owner ? REST_WHY.replace('실리태번', owner) : REST_WHY, other: !!owner };
}
const ST_TEXT = { ok: '작동 중', on: '켜짐', rest: '휴식', same: '쉬는 중', off: '꺼짐' };
// 펼쳐 둔 '하는 일' 줄(이름). 화면을 닫으면 잊음
const usesOpen = new Set();
// 서버가 설정과 상관없이 늘 켜는 기능(서버 index.mjs 의 ALWAYS_ON: 다른 기능이 쓰는 받침이라 꺼 두면 켤 길이 없음). 눌러도 안 바뀌므로 버튼으로 그리지 않음
const SERVER_ALWAYS_ON = new Set(['regex_hook', 'loading_screen', 'claims_early', 'format_hooks', 'extension_later', 'translate_hold', 'shared_context']);
// 켜 둔 값(config.json, 다음에 서버를 켤 때 쓸 값). 그 값을 안 알려 주는 옛 버전이면 지금 상태
const wantOf = (d, k) => (d.wanted ? d.wanted[k] !== false : serverOn(d.features[k]));
const canSwitch = (d, k) => !!d.wanted && !SERVER_ALWAYS_ON.has(k);
// 서버 기능 하나의 상태: ok 작동 중, on 켜 뒀지만 아직 안 돎, rest 켜 뒀지만 자리가 안 맞아 쉼, off 꺼짐. note = 그 까닭이나 서버를 다시 켜면 바뀔 것
function partState(d, k) {
    const v = d.features[k], want = wantOf(d, k);
    // 모든 서버 기능을 꺼 둔 동안은 다 쉼: 켜 둔 값을 보여야 다시 켰을 때 무엇이 돌아오는지 앎
    if (d.paused) return { kind: want ? 'on' : 'off', note: '' };
    if (want && String(v).startsWith('mismatch')) return restState(v);
    // 다른 쪽이 같은 일을 이미 해서 쉼: 까닭은 서버가 쓴 글 그대로
    if (want && String(v).startsWith('same')) return { kind: 'same', note: String(v).replace(/^same:\s*/, '') };
    // 서버를 다시 켜야 바뀌는 것은 고른 쪽을 보임: 지금 상태를 보이면 상태 글을 눌러도 글이 안 바뀌어 안 눌린 것처럼 보임
    if (want !== serverOn(v)) return { kind: want ? 'on' : 'off', note: `서버를 다시 켜면 ${want ? '켜져요' : '꺼져요'}` };
    return { kind: want ? 'ok' : 'off', note: '' };
}
// 여러 기능을 한 줄로 보일 때의 상태: 하나라도 쉬면 휴식, 하나라도 돌면 작동 중
const groupKind = (kinds) => ['rest', 'same', 'ok', 'on'].find(k => kinds.includes(k)) || 'off';
// 상태 글 = 그 기능을 켜고 끄는 버튼(줄마다 체크를 달면 어지러워서). names = 누르면 함께 바뀌는 서버 기능.
//   하나라도 켜 뒀으면 누를 때 다 끄고, 다 꺼져 있으면 다 켬. 바꿀 수 있는 기능이 없으면(늘 켜짐 · 옛 버전) 누를 수 없는 글
function stHtml(d, kind, names) {
    const can = names.filter(k => canSwitch(d, k));
    if (!can.length) return `<span class="etk-st etk-st-${kind}">${ST_TEXT[kind]}</span>`;
    const on = !can.some(k => wantOf(d, k));
    return `<span class="etk-st etk-st-${kind} etk-st-btn interactable" role="button" tabindex="0" data-srv="${esc(can.join(','))}" data-on="${on}" aria-label="${ST_TEXT[kind]}, 누르면 ${on ? '켜기' : '끄기'}">${ST_TEXT[kind]}</span>`;
}
// 펼치는 줄의 화살표. 펼칠 것이 없는 줄엔 안 둠(빈 자리로 줄마다 상태 글을 한 세로줄에 맞추면 버튼이 기둥처럼 늘어서 보였음)
const arrowHtml = (dir = '') => (dir ? `<i class="fa-solid fa-chevron-${dir} etk-use-arrow" aria-hidden="true"></i>` : '');
// 서버 기능 여럿을 한 줄로: 상태는 groupKind, 까닭은 그 상태인 것의 글. 없으면 서버를 다시 켜야 바뀌는 것의 글
function partHtml(d, { name, members }) {
    const states = members.map(k => partState(d, k)), kind = groupKind(states.map(st => st.kind));
    const note = (states.find(st => st.kind === kind && st.note) ?? states.find(st => st.note))?.note;
    return `<div class="etk-part"><div class="etk-part-text">${esc(name)}${newBadge(members.some(isNewServerName))}${note ? `<small>${esc(note)}</small>` : ''}</div>${stHtml(d, kind, members)}</div>`;
}
/** 펼친 안쪽 줄들: 이 서버에 있는 기능만 */
const partsOf = (u, d) => (u.parts ?? u.members.map(k => ({ name: SERVER_PART_NAMES[k] || k, members: [k] })))
    .map(p => ({ name: p.name, members: p.members.filter(k => k in d.features) })).filter(p => p.members.length);
/** 이 서버에 있는 그 줄의 기능과, 그 줄의 상태 */
const namesOf = (u, d) => u.members.filter(k => k in d.features);
const kindOf = (u, d) => groupKind(namesOf(u, d).map(k => partState(d, k).kind));
/** 지금 화면에 나오는 줄인지 */
function useShown(u, d) {
    if (!namesOf(u, d).length) return false;
    const kind = kindOf(u, d);
    if (u.onlyTrouble) return kind === 'rest' || kind === 'off';
    return !u.onlyResting || kind === 'rest';
}
// 접힌 줄에서 안쪽 일부만 꺼 뒀을 때 설명 아래: '꺼짐:' 한 번, 그 옆에 꺼 둔 것의 이름을 한 줄에 하나씩.
//   줄의 상태 글은 하나라도 돌면 '작동 중'이라 꺼 둔 것이 있는지 알 수 없었음. 다 꺼졌으면 상태 글이 '꺼짐'이라 뺌
function partlyOffHtml(u, d) {
    const parts = partsOf(u, d), off = parts.filter(p => p.members.every(k => !wantOf(d, k)));
    if (!off.length || off.length === parts.length) return '';
    return `<div class="etk-use-off"><span>${ST_TEXT.off}:</span><div>${off.map(p => `<div>${esc(p.name)}</div>`).join('')}</div></div>`;
}
// 하는 일 한 줄. 안에 든 기능이 여럿이면 줄을 누를 때 그 자리에서 펼쳐 안쪽 줄마다 상태를 보임(상태 글로 줄마다 켜고 끔).
//   하나뿐이면 펼칠 것이 없어 상태만 보이고 줄을 누르면 그 분류로 감. 줄의 상태 글은 안에 든 기능을 함께 켜고 끔
function useRowHtml(u, d) {
    if (!useShown(u, d)) return '';
    const names = namesOf(u, d), kind = kindOf(u, d);
    const fold = names.length > 1 && (!u.flat || kind === 'rest' || kind === 'same'), open = fold && usesOpen.has(u.name);
    const row = `<div class="etk-row etk-use${kind === 'rest' ? ' etk-use-rest' : ''}${open ? ' etk-opened' : ''}" tabindex="0" data-group="${esc(u.group || '')}" data-bundle-to="${esc(u.bundle || '')}" data-names="${esc(names.join(','))}"${fold ? ` data-fold="${esc(u.name)}" aria-expanded="${open}"` : ''}>${iconHtml(u.icon)}
        <div class="etk-row-text"><div class="etk-row-name">${esc(u.name)}${newBadge(names.some(isNewServerName))}</div><div class="etk-row-desc">${esc(u.desc)}</div></div>${open ? '' : partlyOffHtml(u, d)}${stHtml(d, kind, names)}${arrowHtml(fold ? (open ? 'up' : 'down') : '')}</div>`;
    if (!open) return row;
    return `<div class="etk-unit">${row}<div class="etk-inner etk-parts">${partsOf(u, d).map(p => partHtml(d, p)).join('')}</div></div>`;
}
// 맨 위 '모든 서버 기능' 줄: 상태 글을 누르면 서버 기능을 한꺼번에 쉬게 하거나 돌려놓음(서버의 /pause. 하나씩 켜 둔 값은 config 에 그대로라 다시 켜면 그대로 돌아옴).
//   '전부 잠시 끄기' 동안은 그쪽 다시 켜기가 서버도 같이 켜므로 여기서는 누를 수 없게: 둘이 같은 값을 엇갈려 바꾸지 않게
function allSwitchHtml(d) {
    const held = !!settings().paused?.length, kind = d.paused ? 'off' : 'ok';
    const desc = held ? 'breeze 기능을 전부 잠시 꺼 뒀어요. 켜려면 ‘다시 켜기’를 눌러 주세요'
        : d.paused ? '서버 플러그인 기능이 모두 쉬고 있어요. 다시 켜면 켜 둔 기능만 작동해요' : '끄면 서버 플러그인 기능이 모두 쉬어요. 무엇을 켜 뒀는지는 그대로 남아요';
    const st = held ? `<span class="etk-st etk-st-${kind}">${ST_TEXT[kind]}</span>`
        : `<span class="etk-st etk-st-${kind} etk-st-btn interactable" role="button" tabindex="0" data-all="${d.paused ? 'on' : 'off'}" aria-label="${ST_TEXT[kind]}, 누르면 ${d.paused ? '켜기' : '끄기'}">${ST_TEXT[kind]}</span>`;
    return `<div class="etk-row etk-use-plain etk-use-all">${iconHtml('power-off')}<div class="etk-row-text"><div class="etk-row-name">모든 서버 기능</div><div class="etk-row-desc">${esc(desc)}</div></div>${st}${arrowHtml()}</div>`;
}
// 서버는 알려 주는데 위 목록에 없는 기능: 맨 아래에 한 줄씩, 상태와 이름 · 까닭(모르는 것은 플러그인이 breeze 보다 새 버전일 때)
function extraUsesHtml(d) {
    const known = new Set(SERVER_USES.flatMap(u => u.members));
    return Object.keys(d.features).filter(k => !known.has(k)).map(k => `<div class="etk-row etk-use-plain">${iconHtml('plug')}<div class="etk-row-text"><div class="etk-row-name">${esc(k)}</div><div class="etk-row-desc">지금 쓰는 breeze 버전에는 아직 없는 기능이에요. breeze를 업데이트하면 이름이 나와요</div></div>${stHtml(d, partState(d, k).kind, [k])}${arrowHtml()}</div>`).join('');
}
function usesHtml(d) {
    const rows = SERVER_USES.map(u => useRowHtml(u, d)).join('') + extraUsesHtml(d);
    return `<div class="etk-uses"><div class="etk-sec-label">서버 플러그인이 하는 일</div>${allSwitchHtml(d)}${rows}${rows.includes('etk-use-rest') ? `<div class="etk-card-desc etk-note">${restNote(d)}</div>` : ''}</div>`;
}
/** 휴식 안내: 쉬는 기능이 모두 다른 확장 탓이면 그렇게 알림 */
function restNote(d) {
    const rests = Object.keys(d.features).map(k => partState(d, k)).filter(st => st.kind === 'rest');
    return rests.length && rests.every(st => st.other) ? REST_NOTE_OTHER : REST_NOTE;
}
/** 하는 일 목록만 다시 그림(서버에 다시 묻지 않음) */
function redrawUses() {
    const box = dialog()?.querySelector('.etk-uses');
    if (!box || !serverData) return false;
    box.outerHTML = usesHtml(serverData);
    return true;
}
// 하는 일 줄을 펼치거나 접기: 서버에 다시 묻지 않고 그 칸만 다시 그림(누른 줄에 초점을 돌려줌)
export function toggleUse(name) {
    usesOpen.has(name) ? usesOpen.delete(name) : usesOpen.add(name);
    if (!redrawUses()) return;
    [...dialog().querySelectorAll('.etk-use[data-fold]')].find(r => r.dataset.fold === name)?.focus({ preventScroll: true });
    seeServerRows(serverData);
}
// 화면에 보인 줄의 새 기능을 본 것으로 적음(N 은 이번에 그린 화면에 남고 다음부터 빠짐). 접힌 묶음 안의 기능은 펼쳐야 본 것
function seeServerRows(d) {
    const shown = SERVER_USES.filter(u => useShown(u, d)).flatMap((u) => {
        const names = namesOf(u, d);
        return names.length === 1 || usesOpen.has(u.name) ? names : [];
    });
    markServerSeen(shown);
}
// 상태 글 버튼을 누름: 한 기능 · 묶음은 config 의 켜짐을 바꾸고(서버를 다시 켜야 적용), '모든 서버 기능'은 서버 쉬기를 바꿈
export async function onServerSwitch(btn) {
    const key = btn.dataset.all ? `[data-all]` : `[data-srv="${CSS.escape(btn.dataset.srv)}"]`;
    if (btn.dataset.all) await switchAllServer(btn.dataset.all === 'on');
    else {
        const names = btn.dataset.srv.split(',');
        markServerSeen(names);
        await setServerNames(names, btn.dataset.on === 'true');
    }
    repaintServer();
    dialog()?.querySelector(`.etk-server .etk-st-btn${key}`)?.focus({ preventScroll: true });   // 다시 그려도 키보드 자리 유지
}
// 모든 서버 기능 끄기 · 켜기: 서버는 바로 원래 처리로 돌아가고, 이 화면이 이미 받아 둔 고친 파일은 새로고침해야 원본으로 바뀜
async function switchAllServer(on) {
    if (settings().paused?.length) return;
    if (!(await pauseServer(!on))) { toastr.error('서버 플러그인 설정을 바꾸지 못했어요.', 'breeze'); return; }
    toastr.info(`실리태번 화면을 새로고침하면 서버 기능이 ${on ? '다시 켜져요' : '모두 꺼져요'}.`, 'breeze');
}

// 서버 다시 켜기: 묻고 → 서버에 시킴 → 새 서버가 대답할 때까지 기다렸다가 화면을 새로고침(다시 켜진 서버는 이 화면의 로그인 표를 모름)
async function restartServer() {
    const c = ctx();
    if (serverData?.stopOnly) return stopForApp(c);
    // 처리 중인 요청을 기다렸다 끄는 서버(status 에 busy 가 있음)면 끊기지 않음
    const waits = !!serverData && 'busy' in serverData;
    const ok = await c.callGenericPopup(`실리태번 서버를 다시 켤까요?<br><small>${waits ? '답을 받거나 저장하는 중이면 끝난 뒤에 다시 켜요.' : '답을 받는 중이면 답이 끊겨요.'} 다시 켠 서버는 처음 실행한 터미널에서 Ctrl+C를 누르거나 창을 닫아도 꺼지지 않아요. 끌 때는 breeze 설정 › 서버 플러그인의 ‘서버 끄기’를 눌러 주세요. 서버가 켜지면 이 화면도 새로고침돼요.</small>`, c.POPUP_TYPE.CONFIRM, '', { okButton: '다시 켜기', cancelButton: '취소' });
    if (!ok) return;
    await restartNow('서버를 다시 켜는 중이에요. 켜지면 이 화면도 새로고침돼요.');
}
// 앱이 직접 띄운 서버(status 의 stopOnly)는 다시 켜기 대신 끄기만: 꺼지면 앱에서 시작하라고 알림(새 서버를 기다리거나 새로고침하지 않음)
async function stopForApp(c) {
    const el = dialog()?.querySelector('.etk-server');
    if (!el) return;
    const ok = await c.callGenericPopup(`${SHUTDOWN_TEXT.appAsk}<br><small>${SHUTDOWN_TEXT.appAskNote}</small>`, c.POPUP_TYPE.CONFIRM, '', { okButton: SHUTDOWN_TEXT.confirm, cancelButton: '취소' });
    if (ok) await shutdownServer(el);
}
// 다시 켜기를 기다리는 알림 글: 서버가 끝나길 기다리는 요청의 주소를 보여 줌(옛 서버는 주소를 안 알려 줘서 개수만)
function restartWaitText(note, busy, list, waitMin) {
    if (!(busy > 0)) return note;
    const names = (list || []).map(p => `${String(p.path).replace(/^\/api\//, '')}(${p.sec}초째)`);
    const what = names.length ? `${names.join(', ')} 요청이` : `처리 중인 요청 ${busy}개가`;
    return `${note} ${what} 끝나길 기다리는 중이에요(최대 ${waitMin || 5}분).`;
}
// 서버에 다시 켜기를 시키고, 새 서버가 대답하면 새로고침. 서버가 처리 중인 요청을 기다리면(waitLimit) 그만큼 더 기다림
async function restartNow(note) {
    let old = 0, busy = 0, waitLimit = 0, busyList = [];
    try {
        const res = await pluginPost('restart');
        if (!res.ok) throw new Error(String(res.status));
        ({ boot: old = 0, busy = 0, waitLimit = 0, busyList = [] } = await res.json());
    } catch (e) { toastr.error('서버를 다시 켜지 못했어요. 서버 창에서 직접 껐다 켜 주세요.', 'breeze'); return; }
    const waitMin = Math.round(waitLimit / 60000);
    const toast = toastr.info(restartWaitText(note, busy, busyList, waitMin), 'breeze', { timeOut: 0, extendedTimeOut: 0 });
    // 새 서버인지는 서버가 켜진 때(boot)가 바뀐 것으로 앎: 옛 서버가 아직 대답하는 동안 새로고침하면 곧 끊긴 화면이 됨
    const tries = 150 + Math.ceil(waitLimit / 1000);
    for (let i = 0; i < tries; i++) {
        await new Promise(r => setTimeout(r, 1000));
        try {
            const r = await pluginGet('status');
            if (r.ok) {
                const d = await r.json();
                if (d.boot && d.boot !== old) { reloadAfterRestart(); return; }
                if ('busyList' in d) toast?.find('.toast-message').text(restartWaitText(note, d.busy, d.busyList, waitMin));
            }
            else if (r.status === 401 || r.status === 403) { reloadAfterRestart(); return; }   // 새 서버가 이 화면의 로그인 표를 모름 = 새 서버
        } catch { /* 아직 안 켜짐 */ }
    }
    toastr.clear();
    toastr.error('서버가 아직 켜지지 않았어요. 서버 창을 확인해 주세요.', 'breeze', { timeOut: 0 });
}
// 다시 켠 뒤 새로고침한 화면에서 알림 한 번: 다시 켜진 서버는 켰던 창에서 Ctrl+C 로 안 꺼져서 끄는 곳을 알려 줌(이 탭에서만, 한 번 보이면 지움)
const RESTART_NOTICE_KEY = 'breeze.restartNotice';
const RESTART_NOTICE = '실리태번 서버를 다시 켰어요. 이 서버는 터미널에서 Ctrl+C를 누르거나 창을 닫아도 꺼지지 않아요. 끌 때는 breeze 설정 › 서버 플러그인의 ‘서버 끄기’를 눌러 주세요.';
function reloadAfterRestart() {
    try { sessionStorage.setItem(RESTART_NOTICE_KEY, '1'); } catch { /* 못 적음: 알림만 빠짐 */ }
    location.reload();
}
export function showRestartNotice() {
    let pending = null;
    try { pending = sessionStorage.getItem(RESTART_NOTICE_KEY); sessionStorage.removeItem(RESTART_NOTICE_KEY); } catch { return; }
    if (pending) toastr.info(RESTART_NOTICE, 'breeze', { timeOut: 0, extendedTimeOut: 0 });
}
// 화면을 열거나 새로고침할 때 서버를 저절로 다시 켜기(서버 플러그인 자동 업데이트를 켜 둔 사람만).
// 플러그인 파일을 새로 넣어도 서버를 다시 켜기 전엔 옛 코드가 돌아서, 서버 창에 가서 껐다 켜야 새 기능이 들어왔음.
//   까닭 하나: 디스크의 플러그인 index.mjs 버전 번호가 지금 도는 서버의 버전 번호와 다름(codeChanged. 서버는 버전 번호로만 견줘서 번호를 안 올린 코드 변경은 모름, 앱이 띄운 서버는 늘 false)
//   까닭 둘: 지금 도는 서버가 그걸 알려 주지 못하는 옛 버전이라, 이 확장이 아는 서버 기능 이름이 status 의 features 에 없음
// 다시 켠 뒤에도 같은 까닭이면(새 코드가 안 들어옴) 이 탭에서는 다시 시도하지 않음: 끝없이 다시 켜고 새로고침하지 않게
const AUTO_RESTART_KEY = 'breeze.autoRestart';
function autoRestartReason(d) {
    if (!d?.features || d.autoUpdate !== true) return null;
    if (d.codeChanged === true) return `code:${d.codeStamp || ''}`;
    if ('codeChanged' in d) return null;
    const missing = [...new Set(SERVER_FEATURES.flatMap(f => f.server))].filter(k => !(k in d.features));
    return missing.length ? `old:${d.plugin || ''}:${missing.join(',')}` : null;
}
// 실리태번은 답을 받는 동안 멈춤 버튼(#mes_stop)을 인라인 display 로 보임(읽어도 화면 계산이 없음)
const generatingNow = () => { const d = document.getElementById('mes_stop')?.style.display; return !!d && d !== 'none'; };
// 앱이 직접 띄운 서버는 저절로 다시 켜지 않고, 받아 둔 새 버전이 언제 적용되는지만 알림(이 탭에서 버전마다 한 번)
function showAppUpdateNotice(d) {
    if (d.autoUpdate !== true || !(pv(d.updated || 0) > pv(d.plugin || 0))) return;
    const reason = `app:${d.updated}`;
    try {
        if (sessionStorage.getItem(AUTO_RESTART_KEY) === reason) return;
        sessionStorage.setItem(AUTO_RESTART_KEY, reason);
    } catch { /* 못 적음: 새로고침마다 알림 */ }
    toastr.info(SHUTDOWN_TEXT.appUpdated, 'breeze');
}
export async function autoRestartServer() {
    let d = null;
    d = await pluginStatus();
    if (!d) return;   // 플러그인이 없거나 대답이 없음
    if (d?.stopOnly) { showAppUpdateNotice(d); return; }
    const reason = autoRestartReason(d);
    if (!reason) return;
    let tried = null;
    try { tried = sessionStorage.getItem(AUTO_RESTART_KEY); } catch { /* 못 읽음 */ }
    if (tried === reason) { console.warn('[Breeze] 서버를 다시 켜도 새 서버 플러그인 코드가 들어오지 않아 다시 시도하지 않아요.', reason); return; }
    // 옛 버전 서버는 처리 중인 요청을 세지 못해 그대로 꺼짐 → 이 탭이 답을 받는 중이면 끝날 때까지 미룸
    if (!('codeChanged' in d)) while (generatingNow()) await new Promise(r => setTimeout(r, 2000));
    try { sessionStorage.setItem(AUTO_RESTART_KEY, reason); } catch { /* 못 적음: 그래도 한 번은 시도 */ }
    await restartNow('서버 플러그인이 바뀌어서 실리태번 서버를 다시 켜는 중이에요. 켜지면 이 화면도 새로고침돼요.');
}
async function postUpdate(body) {
    const res = await pluginPost('update', body);
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
}
function wireUpdate(el) {
    el.querySelector('.etk-update-now')?.addEventListener('click', async () => {
        try { const d = await postUpdate({ apply: true }); toastr.info(d.updated ? `서버 플러그인을 새 버전(${pvText(d.updated)})으로 바꿨어요. 실리태번 서버를 다시 켜면 적용돼요.` : '업데이트할 새 버전이 없어요.', 'breeze'); }
        catch (e) { console.warn('[Breeze] 서버 플러그인 업데이트', e); toastr.error('서버 플러그인을 업데이트하지 못했어요.', 'breeze'); }
        showServerStatus();
    });
    el.querySelector('.etk-update-auto input')?.addEventListener('change', async (e) => {
        try { await postUpdate({ auto: e.target.checked }); } catch { toastr.error('자동 업데이트 설정을 바꾸지 못했어요.', 'breeze'); }
        showServerStatus();
    });
}
export async function showServerStatus() {
    const el = dialog()?.querySelector('.etk-server');
    if (!el) return;
    const d = await askServer(true);
    if (!dialog()?.contains(el)) return;
    paintServer(el, d);
}
function paintServer(el, d) {
    el.innerHTML = serverTopHtml(d) + (d?.plugin ? usesHtml(d) : '');
    wireInstall(el);
    wireUpdate(el);
    el.querySelector('.etk-server-restart')?.addEventListener('click', restartServer);
    el.querySelector('.etk-server-off')?.addEventListener('click', () => toggleShutdownAsk(el));
    if (d?.plugin) seeServerRows(d);
}
// 서버에 다시 묻지 않고 받아 둔 상태로 서버 화면만 다시 그림: 켜고 끌 때마다 화면을 새로 열면 '확인하고 있어요'가 깜빡이고 맨 위로 올라감
function repaintServer() {
    const el = dialog()?.querySelector('.etk-server');
    if (el && serverData) paintServer(el, serverData);
}

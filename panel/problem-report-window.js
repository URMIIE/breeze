// 문제 보고 창: 설정 창과 따로 떠 있는 작은 칸(#breeze_report). 기록 시작 · 끝 · 복사, 머리줄을 끌어 옮기기.
import { FEATURES } from '../features.js';
import { esc, readStore as readLocal, writeStore as writeLocal } from '../lib/util.js';

// index.js 가 가진 것(설정 · 창 · 목록): 순환 import 를 만들지 않게 index.js 가 읽힐 때 connect 로 넘겨 받음
let dialog, settings;
export function connect(host) { ({ dialog, settings } = host); }


// 문제 보고: 설정 창과 따로 떠 있는 작은 칸(#breeze_report). 설정 창을 닫아도 남고, 머리줄을 끌어 옮기며, 접으면 상태 한 줄만 보인다.
// 기록은 '기록 시작'을 누른 뒤부터만(lib/problem-report.js 가 그때 감시를 걸고 '기록 끝'에 모두 되돌림). 칸을 닫아도 기록은 이어진다.
let reportMod = null, reportTimer = 0, reportCopied = null, reportFolded = false, reportAt = null;
const REPORT_POS = 'breeze-report-pos';   // 옮긴 자리(이 기기에서만)
export const reportOn = () => !!reportMod?.recordingState().on;
function reportTime(ms) {
    return ms < 60000 ? `${Math.floor(ms / 1000)}초` : `${Math.floor(ms / 60000)}분`;
}
function reportStatus() {
    const st = reportMod.recordingState();
    if (st.on) return `기록 중 ${reportTime(st.ms)}, 신호 ${st.count}개`;
    if (reportCopied === 'done') return '복사했어요. 그대로 붙여 넣어 보내 주세요';
    if (st.has) return `기록 ${reportTime(st.ms)}, 신호 ${st.count}개. 복사해서 보내 주세요`;
    return '기록 시작을 누르고 문제가 다시 생기게 한 뒤 복사해 주세요';
}
const reportBox = () => document.getElementById('breeze_report');
function paintReport() {
    const box = reportBox();
    if (!box) return;
    const st = reportMod.recordingState();
    const failed = typeof reportCopied === 'string' && reportCopied !== 'done' ? reportCopied : null;
    box.classList.toggle('bzr-folded', reportFolded);
    box.innerHTML = `<div class="bzr-head">
            <i class="fa-solid fa-grip-vertical bzr-grip"></i>
            <b class="bzr-title">${reportFolded ? esc(reportStatus()) : '문제 보고'}</b>
            <div class="bzr-btn bzr-fold fa-solid fa-chevron-${reportFolded ? 'down' : 'up'} interactable" tabindex="0" title="${reportFolded ? '펼치기' : '접기'}"></div>
            <div class="bzr-btn bzr-close fa-solid fa-xmark interactable" tabindex="0" title="닫기"></div>
        </div>
        ${reportFolded ? '' : `<div class="bzr-body">
            <div class="bzr-status">${esc(reportStatus())}</div>
            <div class="bzr-desc">채팅 내용과 이름은 담지 않아요. 새로고침하면 기록이 사라져요</div>
            <div class="bzr-row">
                <div class="menu_button bzr-rec interactable" tabindex="0"><i class="fa-solid fa-${st.on ? 'stop' : 'circle'}"></i>${st.on ? '기록 끝' : '기록 시작'}</div>
                <div class="menu_button bzr-copy interactable" tabindex="0"${st.has ? '' : ' disabled'}><i class="fa-solid fa-copy"></i>복사</div>
            </div>
            ${failed ? '<div class="bzr-desc bzr-fail">복사가 안 됐어요. 아래 글을 길게 눌러 전체 선택한 뒤 복사해 주세요</div><textarea class="text_pole bzr-text" readonly></textarea>' : ''}
        </div>`}`;
    const area = box.querySelector('.bzr-text');
    if (area) { area.value = failed; area.focus({ preventScroll: true }); area.select(); }
    placeReport();
}
// 화면 안에 들어오게 자리를 맞춤(처음은 오른쪽 위)
function placeReport() {
    const box = reportBox();
    if (!box) return;
    let pos = null;
    pos = readLocal(REPORT_POS, null);
    const first = !pos && !reportAt;
    pos ??= reportAt;
    const w = box.offsetWidth, h = box.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    let x = Number.isFinite(pos?.x) ? pos.x : vw - w - 12;
    let y = Number.isFinite(pos?.y) ? pos.y : 60;
    // 처음 뜰 때(옮긴 적 없음) 설정 창의 머리줄(닫기 · ⋯ 버튼)을 덮지 않게: 창 왼쪽에 자리가 있으면 왼쪽, 없으면 창 머리줄 아래로
    const win = first ? document.querySelector('#etk_dialog .etk-window')?.getBoundingClientRect() : null;
    if (win && x < win.right && x + w > win.left && y < win.bottom && y + h > win.top) {
        if (win.left - w - 8 >= 4) x = win.left - w - 8;
        else y = Math.max(y, win.top + (document.querySelector('#etk_dialog .etk-top')?.offsetHeight ?? 56) + 8);
    }
    box.style.left = `${Math.max(4, Math.min(x, vw - w - 4))}px`;
    box.style.top = `${Math.max(4, Math.min(y, vh - h - 4))}px`;
    if (first) reportAt = { x, y };   // 처음 정한 자리는 다시 그려도 그대로(설정 창을 닫아도 칸이 튀지 않게)
}
function closeReport() {
    clearInterval(reportTimer);
    reportBox()?.remove();
    window.removeEventListener('resize', placeReport);
}
export async function openReport() {
    reportMod ??= await import('../lib/problem-report.js');
    reportCopied = null;
    let box = reportBox();
    if (!box) {
        box = Object.assign(document.createElement('div'), { id: 'breeze_report', className: 'bzr' });
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-label', '문제 보고');
        document.body.append(box);
        // 실리태번은 열린 패널 바깥을 누르면 패널을 닫음(html 의 mousedown · touchstart) → 이 칸 안에서 누른 건 올라가지 않게
        for (const k of ['mousedown', 'touchstart']) box.addEventListener(k, (e) => e.stopPropagation());
        box.addEventListener('click', onReportClick);
        box.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const el = e.target.closest('.bzr-btn, .menu_button');
            if (!el || e.target !== el) return;
            // 직접 처리한 키는 위로 안 올려 보냄: 실리태번(keyboard.js handleGlobalKeyDown)도 .interactable 에서 Enter 를 클릭으로 바꿔 한 번 더 눌렀음(열자마자 닫힘, 2026-12-09)
            e.preventDefault(); e.stopPropagation();
            el.click();
        });
        wireReportMove(box);
        window.addEventListener('resize', placeReport);
    }
    paintReport();
    // 기록 중엔 상태 줄(접었으면 머리줄)의 시간 · 신호 수만 1초마다 고침. 칸이 닫히면 멈춤
    clearInterval(reportTimer);
    reportTimer = setInterval(() => {
        const b = reportBox();
        if (!b) return clearInterval(reportTimer);
        if (!reportOn()) return;
        const line = b.querySelector(reportFolded ? '.bzr-title' : '.bzr-status');
        if (line) line.textContent = reportStatus();
    }, 1000);
}
// 머리줄을 끌어 옮김(버튼에서 누른 건 빼고). 조금만 움직이고 뗐으면 누름: 접혀 있으면 펼침
function wireReportMove(box) {
    let drag = null;
    box.addEventListener('pointerdown', (e) => {
        const head = e.target.closest('.bzr-head');
        if (!head || e.target.closest('.bzr-btn') || e.button > 0) return;
        drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: box.offsetLeft, y: box.offsetTop, moved: false };
        head.setPointerCapture?.(e.pointerId);
    });
    box.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
        if (!drag.moved && Math.hypot(dx, dy) < 6) return;
        drag.moved = true;
        box.classList.add('bzr-dragging');
        const w = box.offsetWidth, h = box.offsetHeight;
        box.style.left = `${Math.max(4, Math.min(drag.x + dx, window.innerWidth - w - 4))}px`;
        box.style.top = `${Math.max(4, Math.min(drag.y + dy, window.innerHeight - h - 4))}px`;
    });
    const end = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const moved = drag.moved;
        drag = null;
        box.classList.remove('bzr-dragging');
        if (moved) { writeLocal(REPORT_POS, { x: box.offsetLeft, y: box.offsetTop }); return; }
        if (e.type === 'pointerup' && reportFolded) { reportFolded = false; paintReport(); }
    };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
}
function onReportClick(e) {
    const t = e.target;
    if (t.closest('.bzr-close')) return closeReport();
    if (t.closest('.bzr-fold')) { reportFolded = !reportFolded; return paintReport(); }
    if (t.closest('.bzr-rec')) {
        reportCopied = null;
        if (reportOn()) reportMod.stopRecording();
        else reportMod.startRecording({ translator: !!settings().enabled.translator, describe: () => ({ features: FEATURES.filter(f => settings().enabled[f.id]).map(f => f.id), paused: !!settings().paused?.length }) });
        return paintReport();
    }
    const copy = t.closest('.bzr-copy');
    if (!copy || copy.hasAttribute('disabled')) return;
    // 누른 그 차례에 바로 복사(기다림이 끼면 사파리가 막음). 안 되면 칸 안에 글 상자를 띄움
    const text = reportMod.reportText();
    const fail = () => { reportCopied = text; paintReport(); };
    try {
        if (!navigator.clipboard?.writeText) return fail();
        navigator.clipboard.writeText(text).then(() => { reportCopied = 'done'; paintReport(); }, fail);
    } catch { fail(); }
}

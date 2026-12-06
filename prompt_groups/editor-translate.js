// 그룹 편집 창의 '그룹 이름 한국어로' 줄: 기계 번역, AI 고르기와 번역 실행
import { saveSettingsDebounced } from '../../../../../script.js';
import { tr, settings } from './core.js';
import { aiTargetLabel, mtName, mtEngine, bindAiPickers, needsKo, translateNames } from './ai.js';

/** 번역 줄을 이음 (ed.updateTrans: 번역할 이름이 있을 때만 줄을 보임) */
export function wireNameTranslate(ed) {
    // 한자 · 가나 그룹 이름 → 한국어 (다른 도구에서 가져온 그룹, 중국어 프리셋에서 자동으로 지은 이름 등)
    const transBox = ed.root.querySelector('.etk-pg-be-trans');
    const transNote = transBox.querySelector('.etk-pg-be-trans-note');
    const transRun = transBox.querySelector('.etk-pg-be-trans-run');
    let transWay = settings().transHow === 'ai' ? 'ai' : 'machine';
    const origName = new Map();   // 번역 전 원래 이름 — 다시 번역할 땐 늘 원래 이름에서
    const paintTrans = () => {
        transBox.querySelectorAll('.etk-pg-be-trans-how .etk-pg-ed-chip').forEach(b => b.setAttribute('aria-checked', String(b.dataset.how === transWay)));
        transNote.textContent = transWay === 'ai' ? tr`Sends only the group names to ${aiTargetLabel()}.` : tr`Sends only the group names to ${mtName(mtEngine())}.`;
        transRun.querySelector('span').textContent = origName.size ? tr`Translate again` : tr`Group names in Korean`;
        transConn.hidden = transWay !== 'ai';
        transEng.hidden = transWay === 'ai';
        transEng.querySelectorAll('.etk-pg-ed-chip').forEach(b => b.setAttribute('aria-checked', String(b.dataset.eng === mtEngine())));
    };
    // 기계 번역기 고르기 (키 · 주소가 필요한 번역기는 실리태번에 저장돼 있을 때만 보임)
    const transEng = transBox.querySelector('.etk-pg-be-trans-eng');
    transEng.querySelectorAll('.etk-pg-ed-chip').forEach(b => b.addEventListener('click', () => {
        if (b.classList.contains('etk-pg-mt-off')) return void toastr.info(b.title, tr`Prompt Folders`);   // 키가 없는 번역기(DeepL 등): 넣는 곳 안내
        settings().transEngine = b.dataset.eng; saveSettingsDebounced(); paintTrans();
    }));
    // AI 연결: 지금 채팅 연결 · 연결 프로필 · 공급자 직접 (‘AI로 묶기 연결’과 같은 설정)
    const transConn = transBox.querySelector('.etk-pg-be-trans-conn');
    bindAiPickers(transConn);
    ['click', 'change'].forEach(t => transConn.addEventListener(t, () => setTimeout(paintTrans)));
    paintTrans();
    transBox.querySelectorAll('.etk-pg-be-trans-how .etk-pg-ed-chip').forEach(b => b.addEventListener('click', () => { transWay = b.dataset.how; settings().transHow = transWay; saveSettingsDebounced(); paintTrans(); }));
    // 한 번 번역한 뒤에도 남김 (다른 방법으로 다시 번역할 수 있게)
    function updateTrans() { transBox.hidden = !origName.size && !ed.draft.some(g => needsKo(g.name)); }
    transRun.addEventListener('click', async () => {
        if (transRun.classList.contains('etk-pg-busy')) return;
        const todo = ed.draft.filter(g => origName.has(g.id) || needsKo(g.name));
        if (!todo.length) return;
        todo.forEach(g => { if (!origName.has(g.id)) origName.set(g.id, g.name); });
        transRun.classList.add('etk-pg-busy');
        try {
            const out = await translateNames(todo.map(g => origName.get(g.id)), transWay);
            let n = 0;
            todo.forEach((g, i) => { const t = String(out[i] || '').trim(); if (t && t !== g.name) { g.name = t.slice(0, 80); n++; } });
            ed.renderTree(); ed.refreshTags(); ed.refilter();
            toastr.success(tr`Translated ${n} group names.`, tr`Prompt Folders`);
        } catch (err) {
            toastr.error(`${tr`Group names in Korean`}: ${String(err?.message || err)}`, tr`Prompt Folders`);
        } finally { transRun.classList.remove('etk-pg-busy'); paintTrans(); }
    });
    ed.updateTrans = updateTrans;
}

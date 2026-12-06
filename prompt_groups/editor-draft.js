// 그룹 편집 창의 초안(draft) 도우미: 그룹 나무, 그룹 순서, 새 그룹, 이번에 바뀐 것 표시를 ed 에 붙임
import { tr, newId, makeTree, groupColor } from './core.js';

/** 초안 도우미를 ed 에 붙임. 초안, 고른 그룹 같은 바뀌는 값은 ed 에서 그때그때 읽음 */
export function attachDraftModel(ed) {
    const isOld = g => ed.data.groups.some(x => x.id === g.id);
    const movedHere = id => ed.auto && ed.mode === 'free' && (groupOf(id)?.id ?? null) !== (ed.origOf.get(id) ?? null) && !!groupOf(id);
    const addGroup = parent => { const g = { id: newId(), name: '', members: [], parent, collapsed: false }; ed.draft.push(g); ed.sel = g.id; return g; };
    const intoNote = () => { const fresh = ed.draft.filter(g => !isOld(g)).length; return tr`${ed.fitInto.size} leftover toggles go into existing groups and ${fresh} new groups are made. Changes are marked New — pick "Changed this time" to see only them. Fix anything, then create.`; };
    const ungroupedCount = () => { const g = new Set(ed.data.groups.flatMap(x => x.members)); return ed.order.filter(x => !g.has(x.id)).length; };
    const noneLeft = () => ed.auto && ed.mode === 'free' && !ungroupedCount();
    const tree = () => makeTree(ed.draft);
    const groupOf = id => ed.draft.find(g => g.members.includes(id)) || null;
    const depthOf = g => (tree().parentOf(g) ? 1 : 0);
    const firstAt = g => Math.min(1e9, ...tree().allItems(g).map(id => ed.at.get(id) ?? 1e9));
    // 그룹 순서: 처음엔 그룹 안 토글의 실제 위치 순 — 끌거나 위아래 단추로 바꾸면 그때부터 draft 배열 순서를 따름
    const bySpot = (a, b) => ed.reordered ? ed.draft.indexOf(a) - ed.draft.indexOf(b) : (firstAt(a) - firstAt(b) || ed.draft.indexOf(a) - ed.draft.indexOf(b));
    const sibsOf = g => { const t = tree(), p = t.parentOf(g); return ed.draft.filter(x => t.parentOf(x) === p).sort(bySpot); };
    // 처음 순서를 바꿀 때: 지금 보이는 차례대로 draft 를 다시 늘어놓음 (그 뒤로는 배열 순서 = 보이는 순서)
    const freeze = () => {
        if (ed.reordered) return;
        const t = tree(), out = [];
        const walk = g => { out.push(g); t.childrenOf(g).sort(bySpot).forEach(walk); };
        ed.draft.filter(g => !t.parentOf(g)).sort(bySpot).forEach(walk);
        ed.draft.forEach(g => { if (!out.includes(g)) out.push(g); });
        ed.draft = out;
        ed.reordered = true;
    };
    // g 를 같은 단계의 ref 앞(또는 뒤)으로
    const placeGroup = (g, ref, after) => {
        if (!g || !ref || g === ref) return;
        freeze();
        ed.draft = ed.draft.filter(x => x !== g);
        const i = ed.draft.indexOf(ref);
        ed.draft.splice(after ? i + 1 : i, 0, g);
        ed.renderTree();
    };
    const stepDraft = (g, dir) => {
        const sibs = sibsOf(g), i = sibs.indexOf(g), j = i + dir;
        if (j < 0 || j >= sibs.length) return void toastr.info(dir < 0 ? tr`Already at the top.` : tr`Already at the bottom.`, tr`Prompt Folders`);
        placeGroup(g, sibs[j], dir > 0);
    };
    const colorOf = g => { const t = tree(); return groupColor(g, t.indexOf(g), t); };
    Object.assign(ed, { isOld, movedHere, addGroup, intoNote, ungroupedCount, noneLeft, tree, groupOf, depthOf, firstAt, bySpot, sibsOf, freeze, placeGroup, stepDraft, colorOf });
}

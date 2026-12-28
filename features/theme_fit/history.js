// 테마 맞추기: 이전으로 · 앞으로 · 처음으로.
import { mode } from './session.js';
import { commit, paintBar, place, restore, snapshot } from './bar.js';
import { dropAvatarWork } from './area-css.js';
import { drawCard } from './card.js';
import { toggleList } from './list-panel.js';

/** 값이 창 밖에서 바뀐 뒤(되돌리기, 테마 바꾸기) 열려 있는 레이아웃 창과 조절 창을 지금 값으로 다시 그림 */
export function redrawOpen() {
    if (mode?.area) mode.redrawArea();
    if (mode?.card && mode.el) { const r = mode.card.getBoundingClientRect(); drawCard(mode.card, mode.el); place(mode.card, r.left - 14, r.top - 14); }
}
function afterRestore() {
    dropAvatarWork();
    commit(); paintBar();
    redrawOpen();
    if (mode.list) { mode.list.remove(); mode.list = null; toggleList(); }
}
export function undo() {
    if (!mode?.undo.length) return;
    mode.redo.push(snapshot()); restore(mode.undo.pop()); afterRestore();
}
export function redo() {
    if (!mode?.redo.length) return;
    mode.undo.push(snapshot()); restore(mode.redo.pop()); afterRestore();
}
// 처음으로: 이전으로를 끝까지 한 것과 같아서, 앞으로로 한 단계씩 다시 살릴 수 있음
export function toFirst() {
    if (!mode?.undo.length) return;
    while (mode.undo.length) { mode.redo.push(snapshot()); restore(mode.undo.pop()); }
    afterRestore();
}

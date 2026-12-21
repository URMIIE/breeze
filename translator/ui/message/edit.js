// 번역 수정 화면: 원문과 번역을 문단마다 같이 보며 고친다(메시지의 수정 버튼). 메시지 본문 자리에 놓인다.
// 실리태번을 직접 부르지 않는다: 글을 넘겨받아 그리고, 저장할 형식을 돌려준다(실제 저장은 넘겨받은 함수가 한다).
//
// mount(host, api) → { refresh, close, value }
//   host  이 화면을 넣을 요소(메시지 본문 자리의 빈 상자)
//   api
//     translation  저장된 번역문 전체
//     source       원문 전체(매크로를 푼 것)
//     rules?       화면용 정규식 규칙(core/shown.js 의 ScreenRule[]). 맨 앞, 맨 뒤의 안 그려지는 덩어리를 떼는 데 쓴다
//     kept?        { pairs, hash } 지금 메시지에 적힌 문단 짝 기록과 원문 해시. 저장 형식에 그대로 실어 돌려준다
//     offset?      열 때 보여 줄 자리(번역문 전체에서 몇 글자째). 읽던 문단의 시작을 주면 그 문단이 맨 위에 오게 열린다
//     onRedo?()    문단 골라 다시 번역 버튼(위 막대)
//     wholeRows?()  문단 줄(store/pairs.js wholeRows: 상태창까지 모든 문단을 원문과 번역으로 이은 것, 한쪽만 있는 줄도). null 이면 번역문 한 칸으로 보인다
//     editParagraphs?(change)  change = { drop: 지운 줄 번호들, src: { 줄 번호: 고친 원문 문단 }, tr: { 줄 번호: 고친 번역 문단 } } 를 넣은
//                   { translation 번역문 전체, source 원문 전체, count 뺀 원문 문단 수, pairs 맞춘 짝 기록 }. 못 하면 null
//     cutSource?(text)  번역문 한 칸(문단 줄을 못 쓸 때)에서 고친 번역문 전체를 주면 통째로 지운 번역 문단의 원문을 뺀 { source, count }.
//                       어느 원문이 짝인지 모르면 null. 주면 저장할 때 그 원문도 같이 지운다
//     onCancel()   취소
//     onSave(shape) 저장. shape 는 saveShape 가 만든다(원문을 고쳤으면 shape.source 에 원문 전체)
//   refresh()  다시 그린다
//   close()    화면을 떼고 듣기를 멈춘다
//   value()    번역문 한 칸의 글(그려지는 부분만)
//   dirty()    열고 나서 고치거나 지운 것이 있나(닫기 전에 물을지 정한다)
//
// 고치는 칸에는 본문에 그려지는 글만 보인다: 맨 앞, 맨 뒤의 숨김 주석과 화면에서 지워지는 덩어리(추론 글 등)는 떼어 뒀다가
// 저장할 때 원래대로 붙인다. 보이지 않는 글을 칸에 두면 지우거나 깨뜨리기 쉽다.
//
// 문단 줄(원문도 같이 고침, 원문과 나란히 보이지는 않음):
//   줄마다 원문(흐리게)과 번역이 있고 둘 다 그 자리에서 고친다. 고친 글은 저장할 때 원문, 번역문의 그 문단 자리에 들어가고 짝은 그대로다.
//   여러 문단에 걸쳐 끌어 고른 뒤 지우기 키(백스페이스, Delete, 잘라내기)를 누르면 걸친 줄을 원문과 번역에서 통째로 뺀다.
//   한 칸 안에서는 보통 글처럼 고친다. 칸을 비우면 그 줄을 지운 것으로 본다. 빈 줄(문단 나누기)은 넣지 않는다: 짝이 틀어진다.

import { splitEnds } from '../../core/shown.js';

// 짝 기록이 없는 예전 번역에서 번역문 한 칸만 고칠 때 통째로 지운 번역 문단의 원문도 지운다는 알림
const cutNote = count => `원문 ${count}문단도 같이 지워져요.`;
const NO_CUT_NOTE = '지운 문단의 원문이 어느 것인지 알 수 없어서 원문은 같이 지우지 않아요.';

/** 번역문 한 칸에서 고친 글로 원문을 얼마나 지울지 */
function cutOf(ui, api) {
    if (typeof api.cutSource !== 'function') return undefined;
    const body = ui.area.value;
    if (!body.trim()) return undefined;
    return api.cutSource(ui.ends.head + body + ui.ends.tail);
}

/** 지울 원문 알림 줄. 문단이 줄지 않았으면 숨긴다 */
function showCut(ui, api) {
    const cut = cutOf(ui, api);
    const fewer = parts(ui.area.value).paras.length < parts(ui.ends.body).paras.length;
    tell(ui, cut?.count ? cutNote(cut.count) : cut === null && fewer ? NO_CUT_NOTE : '');
}

// 버튼마다 아이콘 아래 작은 이름(휴대폰에는 마우스 올리기가 없어 title 만으로는 무엇인지 몰랐다)
const FRAME = `<div class="btr-edit-bar" role="toolbar" aria-label="번역 수정">
<button type="button" data-act="redo" aria-label="문단 골라 재번역"><i class="fa-solid fa-rotate" aria-hidden="true"></i><small>재번역</small></button>
<span class="btr-edit-gap"></span>
<button type="button" data-act="cancel" aria-label="취소"><i class="fa-solid fa-xmark" aria-hidden="true"></i><small>취소</small></button>
<button type="button" data-act="save" class="btr-edit-ok" aria-label="저장"><i class="fa-solid fa-check" aria-hidden="true"></i><small>저장</small></button>
</div>
<div class="btr-edit-scroll">
<textarea class="btr-edit-area" aria-label="번역문"></textarea>
<div class="btr-edit-list" hidden></div>
</div>
<div class="btr-edit-note btr-edit-cut" hidden></div>`;

/**
 * 글을 빈 줄에서 문단으로 나눈다. 문단 사이의 빈 줄과 앞뒤 공백은 그대로 들고 있어서 joinParts 가 원래 글을 되돌린다.
 * @returns {{ lead: string, trail: string, paras: string[], seps: string[] }}
 */
export function parts(text) {
    const whole = String(text ?? ''), lead = whole.match(/^\s*/)[0], trail = whole.slice(lead.length).match(/\s*$/)[0];
    const bits = whole.slice(lead.length, whole.length - trail.length).split(/(\n[ \t]*\n\s*)/);
    const filled = bits.length > 1 || bits[0];
    return { lead, trail, paras: filled ? bits.filter((_, i) => i % 2 === 0) : [], seps: bits.filter((_, i) => i % 2 === 1) };
}

export const joinParts = ({ lead, trail, paras, seps }) => lead + paras.map((para, i) => para + (seps[i] ?? '')).join('') + trail;

/**
 * 저장할 형식. 메시지와 지금 스와이프 사본에 같이 넣는 것(store/message.js 의 attach 가 받는 형식)에 erase, same 을 더했다.
 * @param {string} edited 고치는 칸의 글
 * @param {{ head: string, body: string, tail: string }} ends 열 때 떼어 둔 것
 * @param {{ pairs?: object | null, hash?: string }} [kept] 문단 짝 기록과 원문 해시
 * @returns {{ erase: boolean, same: boolean, text: string, pairs: object | null, hash: string | undefined }}
 *   erase 칸을 비우고 저장함(번역을 지운다), same 바뀐 것이 없음(저장하지 않아도 된다), text 붙일 번역문 전체.
 *   pairs 는 받은 그대로다: 짝 기록은 번역 문단을 지문으로 찾아서, 고친 문단은 앞뒤 문단 사이의 차례로 다시 맞는다
 */
export function saveShape(edited, ends, kept = {}, source = null) {
    const body = String(edited ?? ''), before = ends.head + ends.body + ends.tail;
    // 칸에 보일 글이 처음부터 없던 번역(전부 안 그려지는 글)은 빈 채 저장해도 지우지 않는다
    const erase = !body.trim() && !!ends.body.trim();
    const text = erase ? '' : body.trim() ? ends.head + body + ends.tail : before;
    return { erase, same: text === before && source === null, text, pairs: kept.pairs ?? null, hash: kept.hash, source };
}

/** 번역문 한 칸에서 그 글자 자리까지의 높이(줄바꿈이 접히는 것까지 세려고 같은 폭의 보이지 않는 상자에 넣어 잰다) */
function heightBefore(ui, offset) {
    const { area, scroll } = ui, style = getComputedStyle(area), probe = document.createElement('div');
    probe.className = 'btr-edit-measure';
    probe.style.width = `${area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)}px`;
    probe.textContent = `${area.value.slice(0, offset)}가`;
    scroll.append(probe);
    const height = probe.offsetHeight - parseFloat(style.lineHeight);
    probe.remove();
    return Math.max(0, height);
}

const LIST_HINT = '원문과 번역을 눌러서 바로 고칠 수 있어요. 여러 문단을 드래그해서 고른 뒤 백스페이스나 Delete를 누르면 원문과 번역이 같이 지워져요. 다 고쳤으면 저장을 눌러 주세요.';
const NO_PICK = '지울 문단을 드래그해서 고른 뒤 지워 주세요.';
const NO_SPAN = '여러 문단을 고른 채로는 글자를 입력할 수 없어요. 고칠 문단 하나만 눌러서 고쳐 주세요.';
const SIDES = { src: 'btr-list-src', tr: 'btr-list-tr' };

/** 문단 줄을 쓸 수 있나: 짝을 이을 수 있을 때(못 하면 번역문 한 칸으로) */
function canList(ui, api) {
    if (ui.dropped.size || ui.typed.src.size || ui.typed.tr.size) return true;
    if (ui.list === undefined) ui.list = typeof api.wholeRows === 'function' ? api.wholeRows() : null;
    return Array.isArray(ui.list);
}

/** 문단 줄: 줄마다 원문(흐리게)과 번역, 둘 다 고치는 칸. 화면에서 떼어 둔 앞뒤 덩어리 밖의 문단만, 지운 줄은 빼고 */
function showList(ui) {
    const inBody = (part, ends) => part.start >= ends.head.length && part.end <= ends.head.length + ends.body.length;
    const hint = Object.assign(document.createElement('p'), { className: 'btr-list-hint', textContent: LIST_HINT, contentEditable: 'false' });
    const rows = ui.list.flatMap(({ tr, src }, at) => {
        // 화면에서 떼어 둔 앞뒤 덩어리(추론 글 등)에 든 문단은 보이지 않는 글이라 줄에 넣지 않는다
        if (ui.dropped.has(at) || (tr ? !inBody(tr, ui.ends) : !inBody(src, ui.src))) return [];
        const row = Object.assign(document.createElement('div'), { className: src && tr ? 'btr-list-row' : 'btr-list-row btr-list-nopair' });
        row.dataset.at = String(at);
        for (const [side, part] of [['src', src], ['tr', tr]]) {
            if (!part) continue;
            const field = Object.assign(document.createElement('div'), { className: SIDES[side], textContent: ui.typed[side].get(at) ?? part.body });
            Object.assign(field.dataset, { side, at: String(at) });
            field.setAttribute('aria-label', side === 'src' ? '원문 문단' : '번역 문단');
            row.append(field);
        }
        return [row];
    });
    ui.listBox.replaceChildren(hint, ...rows);
}

/** 고른 범위가 걸친 칸들 */
function fieldsIn(ui, range) {
    if (!range) return [];
    const all = [...ui.listBox.querySelectorAll('[data-side]')];
    if (range.collapsed) {
        const node = range.startContainer, field = (node.nodeType === 1 ? node : node.parentElement)?.closest?.('[data-side]');
        return field && ui.listBox.contains(field) ? [field] : [];
    }
    return all.filter(field => range.intersectsNode(field));
}

/** 칸 안에서 글자 자리(칸 처음부터 몇 글자째) */
function caretIn(field, range) {
    const before = document.createRange();
    before.selectNodeContents(field);
    before.setEnd(range.startContainer, range.startOffset);
    return before.toString().length;
}

/** 고른 자리에 글을 넣는다(꾸밈 없는 글, 빈 줄은 한 줄로) */
function putText(range, text) {
    range.deleteContents();
    const node = document.createTextNode(String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]*\n\s*/g, '\n'));
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    const sel = globalThis.getSelection?.();
    sel?.removeAllRanges();
    sel?.addRange(range);
}

/** 칸에 쓴 글을 적어 둔다(처음 글과 같으면 지운다) */
function noteTyped(ui, field) {
    const { side } = field.dataset, at = Number(field.dataset.at), was = ui.list[at]?.[side]?.body ?? '';
    const now = field.innerText.replace(/\n$/, '');
    if (now === was) ui.typed[side].delete(at); else ui.typed[side].set(at, now);
}

/** 고친 수와 지운 수를 알린다 */
function tellChanges(ui, extra = '') {
    const edited = new Set([...ui.typed.src.keys(), ...ui.typed.tr.keys()]).size;
    const bits = [];
    if (edited) bits.push(`문단 ${edited}개를 고쳤어요.`);
    if (ui.dropped.size) bits.push(`문단 ${ui.dropped.size}개를 지웠어요.`);
    tell(ui, [...bits, extra].filter(Boolean).join(' '));
}

/** 고른(끌어서 칠한) 줄을 원문과 번역에서 같이 지운다 */
function dropPicked(ui, api) {
    const sel = globalThis.getSelection?.();
    const hit = sel && !sel.isCollapsed ? [...ui.listBox.querySelectorAll('.btr-list-row')].filter(row => sel.containsNode(row, true)) : [];
    if (!hit.length) { tell(ui, NO_PICK); return; }
    for (const row of hit) {
        const at = Number(row.dataset.at);
        ui.dropped.add(at);
        ui.typed.src.delete(at);
        ui.typed.tr.delete(at);
    }
    sel.removeAllRanges();
    showList(ui);
    const done = api.editParagraphs?.(changeOf(ui));
    tellChanges(ui, done?.count ? cutNote(done.count) : '');
}

/**
 * 문단 줄의 입력: 한 칸 안이면 보통 글처럼 고치고(줄바꿈, 붙여넣기는 꾸밈 없는 글로 넣는다), 여러 칸에 걸치면 지우기만 받아 걸친 줄을 뺀다.
 * 칸 처음에서 백스페이스, 칸 끝에서 Delete 는 막는다(앞뒤 칸과 합쳐지면 줄이 깨진다)
 */
function beforeTyping(ui, api, event) {
    const sel = globalThis.getSelection?.(), range = sel?.rangeCount ? sel.getRangeAt(0) : null;
    const fields = fieldsIn(ui, range), type = event.inputType;
    if (fields.length !== 1) {
        if (event.cancelable) event.preventDefault();
        if (/^delete/.test(type)) dropPicked(ui, api);
        else if (range && !range.collapsed) tell(ui, NO_SPAN);
        return;
    }
    const [field] = fields;
    if (range.collapsed && /Backward$/.test(type) && caretIn(field, range) === 0) { event.preventDefault(); return; }
    if (range.collapsed && /Forward$/.test(type) && caretIn(field, range) >= field.textContent.length) { event.preventDefault(); return; }
    if (type === 'insertParagraph' || type === 'insertLineBreak') { event.preventDefault(); putText(range, '\n'); noteTyped(ui, field); tellChanges(ui); return; }
    if (type === 'insertFromPaste' || type === 'insertFromDrop') {
        event.preventDefault();
        putText(range, event.dataTransfer?.getData('text/plain') ?? '');
        noteTyped(ui, field);
        tellChanges(ui);
    }
}

/** 입력 뒤: 고친 칸의 글을 적는다. 줄이 깨졌으면(막지 못한 입력) 적어 둔 것으로 다시 그린다 */
function afterTyping(ui) {
    const rows = [...ui.listBox.children].filter(node => node.classList?.contains('btr-list-row'));
    const broken = [...ui.listBox.childNodes].some(node => node.nodeType === 3 ? node.textContent.trim() : !node.classList?.contains('btr-list-row') && !node.classList?.contains('btr-list-hint'))
        || rows.some(row => [...row.childNodes].some(node => node.nodeType === 3 || !node.dataset?.side));
    if (broken) { showList(ui); return; }
    const sel = globalThis.getSelection?.(), node = sel?.anchorNode;
    const field = (node?.nodeType === 1 ? node : node?.parentElement)?.closest?.('[data-side]');
    if (field && ui.listBox.contains(field)) noteTyped(ui, field);
    tellChanges(ui);
}

/** 저장하는 쪽에 넘길 고친 것: 비운 칸은 그 줄을 지운 것으로 */
function changeOf(ui) {
    const drop = new Set(ui.dropped);
    for (const side of ['src', 'tr']) for (const [at, text] of ui.typed[side]) if (!text.trim()) drop.add(at);
    const pick = side => Object.fromEntries([...ui.typed[side]].filter(([at]) => !drop.has(at)));
    return { drop: [...drop], src: pick('src'), tr: pick('tr') };
}

function tell(ui, text) {
    ui.cut.textContent = text;
    ui.cut.hidden = !text;
}

/** 문단 줄을 쓸 수 있으면 줄로, 아니면 번역문 한 칸으로 */
function showBody(ui, api = {}) {
    const listed = canList(ui, api);
    ui.area.hidden = listed;
    ui.listBox.hidden = !listed;
    ui.scroll.classList.toggle('btr-edit-paired', listed);
    if (listed) showList(ui);
}

/** 읽던 문단이 맨 위에 오게 한다(칸에 글자를 넣을 자리는 잡지 않는다: 휴대폰에서 키보드가 올라와 글을 가린다) */
function seek(ui, offset) {
    const at = Math.max(0, Math.min(ui.ends.body.length, offset - ui.ends.head.length));
    if (!ui.listBox.hidden) {
        const row = [...ui.listBox.querySelectorAll('.btr-list-row')].find(el => (ui.list[Number(el.dataset.at)].tr?.end ?? -1) > offset);
        if (row) ui.scroll.scrollTop = row.offsetTop;
        return;
    }
    ui.area.scrollTop = heightBefore(ui, at);
}

function press(ui, api, button) {
    const kind = button.dataset.act;
    if (kind === 'redo') api.onRedo?.();
    else if (kind === 'cancel') api.onCancel?.();
    else if (kind === 'save' && !ui.listBox.hidden) api.onSave?.(changeShape(ui, api));
    else if (kind === 'save') {
        const cut = cutOf(ui, api);
        api.onSave?.(saveShape(ui.area.value, ui.ends, api.kept, cut?.count ? cut.source : null));
    }
}

/** 문단 줄에서 고치고 지운 것의 저장 형식. 아무것도 안 했거나 넣을 수 없게 됐으면 바뀐 것 없음으로 */
function changeShape(ui, api) {
    const unchanged = () => saveShape(ui.ends.body, ui.ends, api.kept, null);
    const change = changeOf(ui);
    if (!change.drop.length && !Object.keys(change.src).length && !Object.keys(change.tr).length) return unchanged();
    const done = api.editParagraphs?.(change);
    const { head, tail } = ui.ends, text = done?.translation;
    if (!text || !text.startsWith(head) || !text.endsWith(tail)) return unchanged();
    // 맞춘 짝 기록이 있으면 그것을 싣고 rehash 로 알린다: 저장하는 쪽이 새 원문의 해시를 붙여 번역 옮겨 붙이기를 거치지 않는다
    const kept = done.pairs ? { pairs: done.pairs, hash: api.kept?.hash } : api.kept;
    return { ...saveShape(text.slice(head.length, text.length - tail.length), ui.ends, kept, done.source !== api.source ? done.source : null), rehash: Boolean(done.pairs) };
}

export function mount(host, api) {
    const el = document.createElement('div');
    el.className = 'btr-edit';
    el.innerHTML = FRAME;
    const find = name => el.querySelector(`.btr-edit-${name}`);
    const ui = { bar: find('bar'), scroll: find('scroll'), area: find('area'), cut: find('cut'), listBox: find('list'), list: undefined, dropped: new Set(), typed: { src: new Map(), tr: new Map() } };
    ui.ends = splitEnds(api.translation, api.rules);
    ui.src = splitEnds(api.source, api.rules);
    ui.area.value = ui.ends.body;
    Object.assign(ui.listBox, { contentEditable: 'true', spellcheck: false });
    ui.listBox.setAttribute('aria-label', '원문과 번역 문단');
    const onClick = event => { const button = event.target.closest?.('[data-act]'); if (button) press(ui, api, button); };
    // 번역문 한 칸: 글을 칠 때마다 원문과 견주면 긴 답에서 느리다. 멈춘 뒤 한 번
    let wait = 0;
    const onInput = event => {
        if (event.target !== ui.area) return;
        clearTimeout(wait);
        wait = setTimeout(() => showCut(ui, api), 300);
    };
    const onBefore = event => beforeTyping(ui, api, event);
    const onListInput = () => afterTyping(ui);
    // 커서가 든 칸을 옅게 칠한다(목록 전체가 한 고치는 칸이라 :focus 로는 칸마다 알 수 없다)
    let lit = null;
    const onSelection = () => {
        const node = globalThis.getSelection?.()?.anchorNode;
        const field = (node?.nodeType === 1 ? node : node?.parentElement)?.closest?.('[data-side]');
        const now = field && ui.listBox.contains(field) ? field : null;
        if (now === lit) return;
        lit?.classList.remove('btr-on');
        now?.classList.add('btr-on');
        lit = now;
    };
    document.addEventListener('selectionchange', onSelection);
    ui.listBox.addEventListener('beforeinput', onBefore);
    ui.listBox.addEventListener('input', onListInput);
    el.addEventListener('click', onClick);
    el.addEventListener('input', onInput);
    host.append(el);
    showBody(ui, api);
    if (Number.isFinite(api.offset)) seek(ui, api.offset);
    return {
        refresh: () => showBody(ui, api),
        close() { clearTimeout(wait); document.removeEventListener('selectionchange', onSelection); ui.listBox.removeEventListener('beforeinput', onBefore); ui.listBox.removeEventListener('input', onListInput); el.removeEventListener('click', onClick); el.removeEventListener('input', onInput); el.remove(); },
        value: () => ui.area.value,
        dirty: () => (ui.listBox.hidden ? ui.area.value !== ui.ends.body : Boolean(ui.dropped.size || ui.typed.src.size || ui.typed.tr.size)),
    };
}

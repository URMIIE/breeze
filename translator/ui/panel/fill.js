// 채우기 화면(시안 t2-settings-plan.html 의 채우기 결과): 첫 화면의 '채우기' 버튼이 여는 화면.
// 버튼 하나, 요청 한 번으로 카드 · 월드인포 · 번역된 답을 재료로 사람과 용어를 같이 찾는다(job/terms-find.js).
// 버튼 위 체크 줄 둘로 찾을 것(이름 표기 · 성별 · 말투 · 용어)과 재료(캐릭터 카드 · 페르소나 · 월드인포 · 노트 · 번역된 대사 등)를 고른다.
// 고르지 않은 것은 요청에서 빠진다. 고른 것은 옛 번역 확장의 설정 칸 fill_parts · fill_sources 에 남아 다음에 열 때도 그대로다.
// 찾은 것은 저장하지 않고 줄마다 체크로 고르게 한 뒤 '고른 N개 넣기'로 넣는다: 사람은 사람 목록으로, 용어는 용어집으로.
// 요청은 사용자가 누른 때만 나간다: 화면이 다시 그려지는 것만으로는 보내지 않는다(찾는 중 · 찾은 것은 화면 밖에 들고 있는다).

import { registerScreen } from './screens.js';
import { esc } from './text.js';
import { contextOf, toast as notice, iconHtml as icon } from '../dom.js';
import { ownerOf, castOf } from '../../job/sources.js';
import { fold } from '../../core/find.js';
import { find, apply, connectionReady, partsOf, sourcesOf, sortedEntries, entriesOf, worldOffOf, PARTS, SOURCES, SOURCES_KEY, WORLD_OFF_KEY } from '../../job/terms-find.js';
import { isHidden } from '../../store/layers.js';
import { SETTINGS_KEY } from '../../store/settings.js';

// 번역된 답의 대사 짝까지 재료에 싣는 갈래. 번역된 답이 없으면 카드 · 월드인포만 실려 한 요청으로 둘을 다 한다
const MODE = 'translated';
const LEVELS = /존댓말|반말|하오체|하게체|해요체|합쇼체|해라체|하십시오체/;


// 찾는 일 하나: 화면을 다시 그리거나 다른 화면에 다녀와도 이어지게 화면 밖에 둔다
// step: 'idle' 아직 안 누름 | 'busy' 찾는 중 | 'done' 찾은 것을 고르는 중 | 'stopped' | 'error'
const job = { step: 'idle', rows: [], off: new Set(), open: new Set(), over: new Map(), stamp: '', cut: false, error: '', abort: null, chat: '', onChange: null };

function reset() {
    Object.assign(job, { step: 'idle', rows: [], off: new Set(), open: new Set(), over: new Map(), stamp: '', cut: false, error: '', abort: null, chat: '' });
}

const hasConnection = connectionReady;

const PARTS_KEY = 'fill_parts';
/** 체크 줄 둘: 찾을 것과 재료. 고른 것은 옛 번역 확장의 설정 칸에 남는다 */
const ROWS = {
    part: { label: '찾을 것', all: PARTS, key: PARTS_KEY, picked: context => partsOf(context.extensionSettings?.[SETTINGS_KEY]?.[PARTS_KEY]),
        names: { ko: '이름 표기', gender: '성별', speech: '말투', terms: '용어' } },
    source: { label: '재료', all: SOURCES, key: SOURCES_KEY, picked: sourcesOf,
        names: { card: '캐릭터 카드', example: '예시 대화', first: '그리팅', persona: '페르소나', world: '월드인포', author_note: '작가 노트', char_note: '캐릭터 노트', lines: '번역된 대사' } },
};

/** 고른 찾을 것(저장된 것이 없으면 전부) */
const pickedParts = context => ROWS.part.picked(context);

/** 체크 하나를 켜고 끈다. 줄마다 하나는 늘 남긴다(찾을 것이나 재료가 하나도 없으면 요청할 것이 없다) */
function flip(context, row, value) {
    const now = row.picked(context), next = now.includes(value) ? now.filter(v => v !== value) : row.all.filter(v => now.includes(v) || v === value);
    if (!next.length) return false;
    const es = context.extensionSettings;
    if (!es[SETTINGS_KEY] || typeof es[SETTINGS_KEY] !== 'object') es[SETTINGS_KEY] = {};
    es[SETTINGS_KEY][row.key] = next;
    context.saveSettingsDebounced?.();
    return true;
}

// ── 채울 사람 줄: 캐릭터 카드 주인, 페르소나, 저장된 사람마다 체크 하나. 고른 사람만 요청하고 결과에 남긴다 ──
// 고름은 기억하지 않는다(채팅마다 사람이 다르다): 화면 밖에 두되 채팅이 바뀌면 전부 켜진 채로 돌아간다

const pick = { chat: '', off: new Set(), fresh: false };

/** 고를 수 있는 사람: { id(저장된 사람만), key, name(보일 이름), ask(요청에 쓸 이름), keys(견줄 이름들) } */
function peopleOf(context, view) {
    const list = [], seen = new Set();
    const push = item => { if (item.keys.some(k => seen.has(k))) return; item.keys.forEach(k => seen.add(k)); list.push(item); };
    const saved = (view.people || []).filter(p => !isHidden(view, p));
    const itemOf = p => {
        const keys = [...(p.names || []), p.ko].filter(Boolean).map(fold);
        return { id: p.id, key: `id:${p.id}`, name: p.ko || p.names?.[0] || p.id, ask: p.names?.[0] || p.ko || p.id, keys };
    };
    for (const c of castOf(context)) {
        const name = String(c.name ?? '').trim();
        if (!name) continue;
        const have = saved.find(p => [...(p.names || []), p.ko].some(n => n && fold(n) === fold(name)));
        push(have ? itemOf(have) : { id: '', key: `name:${fold(name)}`, name, ask: name, keys: [fold(name)] });
    }
    saved.forEach(p => push(itemOf(p)));
    return list;
}

function syncPick(context) {
    const chat = context.getCurrentChatId?.() ?? '';
    if (pick.chat !== chat) Object.assign(pick, { chat, off: new Set(), fresh: false });
}

/** 고를 사람이 아무도 없는 채팅(캐릭터 카드 주인도 저장된 사람도 없음)은 새 사람을 찾을 수밖에 없다 */
const freshOf = items => pick.fresh || !items.length;

/** find 에 넘길 고른 사람: 켜진 사람만 요청하고, 새 사람 찾기가 꺼져 있으면 그 사람들만 답하게 한다 */
function chosenOf(context, view) {
    syncPick(context);
    const items = peopleOf(context, view), on = items.filter(item => !pick.off.has(item.key));
    return { names: on.map(item => item.ask), keys: on.flatMap(item => item.keys), ids: on.map(item => item.id).filter(Boolean), fresh: freshOf(items) };
}

function peopleRowHtml(context, view) {
    if (!pickedParts(context).some(part => part !== 'terms')) return '';
    syncPick(context);
    const items = peopleOf(context, view);
    const chip = (attr, on, label) => `<button type="button" class="fpart" ${attr} aria-pressed="${on}"><span class="chk${on ? '' : ' off'}">${on ? icon('check') : ''}</span>${esc(label)}</button>`;
    return `<div class="fparts" role="group" aria-label="채울 사람"><small class="flab">채울 사람</small>${items.map(item => chip(`data-fperson="${esc(item.key)}"`, !pick.off.has(item.key), item.name)).join('')}${chip('data-fresh="1"', freshOf(items), '새로 나온 사람도 찾기')}</div>`;
}

/** 사람 하나를 켜고 끈다. 켜진 사람이 하나도 없고 새 사람 찾기도 꺼지면 찾을 사람이 없으니 마지막 하나는 남긴다 */
function flipPerson(context, view, key) {
    const items = peopleOf(context, view), on = items.filter(item => !pick.off.has(item.key));
    if (pick.off.has(key)) { pick.off.delete(key); return true; }
    if (on.length <= 1 && !pick.fresh) return false;
    pick.off.add(key);
    return true;
}

function flipFresh(context, view) {
    const items = peopleOf(context, view), on = items.filter(item => !pick.off.has(item.key));
    if (freshOf(items) && !on.length) return false;
    pick.fresh = !pick.fresh;
    return true;
}

// ── 월드인포 항목 고르기: 재료에서 '월드인포'를 켰을 때만. 이 채팅에 켜진 월드인포의 항목을 목록별로 묶어 체크 ──

// 이 채팅의 항목들(화면을 열 때마다 다시 읽는다: 그사이 월드인포를 켜고 껐을 수 있다). list: null 이면 아직 못 읽음, open: 펼쳤는가
const world = { chat: '', list: null, open: false };

async function loadWorld(context) {
    const chat = context.getCurrentChatId?.() ?? '';
    if (!chat) return false;
    // 같은 채팅이면 읽는 동안 앞서 읽은 항목을 그대로 보인다(줄이 '읽는 중'으로 깜빡이지 않게)
    if (world.chat !== chat) Object.assign(world, { chat, list: null, open: false });
    const list = entriesOf(await sortedEntries().catch(() => []));
    if (world.chat !== chat) return false;
    world.list = list;
    return true;
}

function saveOff(context, off) {
    const es = context.extensionSettings;
    if (!es[SETTINGS_KEY] || typeof es[SETTINGS_KEY] !== 'object') es[SETTINGS_KEY] = {};
    es[SETTINGS_KEY][WORLD_OFF_KEY] = [...off];
    context.saveSettingsDebounced?.();
}

/** 항목 하나를 빼고 되살린다 */
function flipEntry(context, key) {
    const off = new Set(worldOffOf(context));
    if (!off.delete(key)) off.add(key);
    saveOff(context, off);
}

/** 한 목록의 항목을 다 켜거나 다 끈다 */
function flipBook(context, book, on) {
    const off = new Set(worldOffOf(context));
    for (const entry of (world.list ?? []).filter(e => e.world === book)) { if (on) off.delete(entry.key); else off.add(entry.key); }
    saveOff(context, off);
}

function worldRowHtml(context) {
    if (!sourcesOf(context).includes('world') || world.chat !== (context.getCurrentChatId?.() ?? '')) return '';
    const label = '<small class="flab">월드인포 항목</small>';
    if (!world.list) return `<div class="fparts">${label}<small class="fcost">읽는 중이에요</small></div>`;
    if (!world.list.length) return `<div class="fparts">${label}<small class="fcost">이 채팅에 켜진 월드인포가 없어요</small></div>`;
    const off = new Set(worldOffOf(context)), on = world.list.filter(e => !off.has(e.key)).length;
    const head = `<div class="fparts wsum">${label}<small class="fcost">${world.list.length}개 중 ${on}개</small><button type="button" class="go sm line wopen" data-wopen="1" aria-expanded="${world.open}">고르기${icon(world.open ? 'chevron-up' : 'chevron-down')}</button></div>`;
    if (!world.open) return head;
    const books = [...new Set(world.list.map(e => e.world))];
    const chip = e => { const checked = !off.has(e.key); return `<button type="button" class="fpart" data-went="${esc(e.key)}" aria-pressed="${checked}"><span class="chk${checked ? '' : ' off'}">${checked ? icon('check') : ''}</span>${esc(e.label)}</button>`; };
    const body = books.map(book => {
        const mine = world.list.filter(e => e.world === book);
        return `<div class="wbook"><div class="wbh"><b>${esc(book)}</b><button type="button" class="go sm line" data-wbook="${esc(book)}" data-on="1">전부 켜기</button><button type="button" class="go sm line" data-wbook="${esc(book)}" data-on="0">전부 끄기</button></div><div class="fparts">${mine.map(chip).join('')}</div></div>`;
    }).join('');
    return head + body;
}

async function start(api) {
    if (job.step === 'busy') return;
    const context = () => contextOf(api);
    reset();
    Object.assign(job, { step: 'busy', abort: new AbortController(), chat: context().getCurrentChatId?.() ?? '' });
    job.onChange?.();
    const mine = job.abort;
    try {
        const found = await find({ context, layers: api.layers, mode: MODE, parts: pickedParts(context()), people: chosenOf(context(), api.layers.view()), signal: mine.signal });
        if (job.abort !== mine) return;      // 멈춘 뒤에 온 답은 버린다
        Object.assign(job, { step: 'done', rows: found.rows, stamp: found.stamp, cut: found.cut, off: new Set(found.rows.filter(row => !row.on).map(row => row.id)) });
    } catch (error) {
        if (job.abort !== mine) return;
        Object.assign(job, mine.signal.aborted ? { step: 'stopped' } : { step: 'error', error: error?.message || '찾지 못했어요.' });
    }
    job.onChange?.();
}

function stop() {
    job.abort?.abort();
    Object.assign(job, { step: 'stopped', abort: null });
    job.onChange?.();
}

// ── 그리기 ──

// 요청 수는 누를 버튼 바로 옆에(글 줄 끝에 두면 버튼과 멀리 떨어져 무엇의 요청 수인지 몰랐다)
/** 체크 줄 하나(찾을 것 또는 재료): 누르면 켜고 끈다(마지막 하나는 끌 수 없다) */
function checkRowHtml(context, id) {
    const row = ROWS[id], on = row.picked(context);
    const item = value => {
        const checked = on.includes(value), last = checked && on.length === 1;
        return `<button type="button" class="fpart" data-row="${id}" data-value="${value}" aria-pressed="${checked}"${last ? ' aria-disabled="true"' : ''}><span class="chk${checked ? '' : ' off'}">${checked ? icon('check') : ''}</span>${row.names[value]}</button>`;
    };
    return `<div class="fparts" role="group" aria-label="${row.label}"><small class="flab">${row.label}</small>${row.all.map(item).join('')}</div>`;
}
const partsHtml = (context, view) => peopleRowHtml(context, view) + checkRowHtml(context, 'part') + checkRowHtml(context, 'source') + worldRowHtml(context);

const startButton = label => `<div class="btns fstart"><button type="button" class="go sm line fillb" data-act="start"><i class="fa-solid fa-list-check" aria-hidden="true"></i>${label}</button><small class="fcost">요청 1번</small></div>`;

/** 사람 줄의 말투 딱지: 찾은 말투 글에서 높임의 갈래만 */
const levelOf = style => LEVELS.exec(String(style ?? ''))?.[0] ?? '';

const GENDER_KO = { male: '남', female: '여' };

/** 줄 하나에서 '바꾸기'를 누른 칸들 */
const overOf = id => job.over.get(id) ?? new Set();

/**
 * 펼친 칸 한 줄: 이번에 넣을 값, 없으면 이미 저장된 값을 흐리게('있음').
 * 모델이 저장된 값과 다른 값을 찾았으면(alt) 그 아래에 모델 값과 '바꾸기' 버튼(누른 칸만 덮어쓴다)
 */
const detailLine = (label, fill, have, alt = '', row = null, key = '') => {
    if (!fill && !have) return '';
    const line = `<div class="cdl${fill ? '' : ' kept'}"><em>${esc(label)}</em><span>${esc(fill || have)}</span>${fill ? '' : '<small>있음</small>'}</div>`;
    if (fill || !alt || !row) return line;
    const on = overOf(row.id).has(key);
    return `${line}<div class="cdl alt${on ? ' on' : ''}"><em></em><span>${icon('arrow-right')} ${esc(alt)}</span><button type="button" class="cover" data-over="${esc(row.id)}" data-key="${esc(key)}" aria-pressed="${on}">${on ? '바꿈' : '바꾸기'}</button></div>`;
};

/** 줄 아래 펼친 칸: 모델이 찾은 것을 다 보인다(보기만, 고치지 않는다) */
function detailHtml(row, view, have) {
    // 용어는 체크가 곧 바꾸기다(넣으면 같은 원문의 번역어를 갈아 끼운다, store/layers.js addName)
    if (row.kind === 'term') {
        const swap = row.have && !row.same ? '<div class="cdl kept"><em></em><span>체크하면 새 번역어로 바꿔요</span></div>' : '';
        return `<div class="cdetail">${detailLine('새 번역어', row.dst, '')}${detailLine('지금 번역어', '', row.have)}${swap}</div>`;
    }
    const nameOf = id => { const p = view.people.find(x => x.id === id); return p ? (p.ko || p.names?.[0] || '') : String(id ?? ''); };
    const f = row.fills, a = row.alts ?? {}, g = v => GENDER_KO[v] ?? v;
    // 저장된 상대(id)에 맞는 모델 값: 상대의 어느 이름으로 왔어도 찾는다
    const altTo = id => { const p = view.people.find(x => x.id === id), keys = new Set((p ? [...(p.names ?? []), p.ko] : [id]).filter(Boolean).map(fold)); return (a.to ?? []).find(t => keys.has(fold(t.who))); };
    const lines = [
        detailLine('다른 이름', f.names.filter(n => n !== row.src).join(', '), ''),
        detailLine('이름 표기', f.ko, have?.ko, a.ko, row, 'ko'),
        detailLine('성별', g(f.gender), g(have?.gender), g(a.gender), row, 'gender'),
        detailLine('누구에게나', f.style, have?.style, a.style, row, 'style'),
        ...f.to.map(t => detailLine(`${t.who}에게`, t.style, '')),
        ...(have?.to ?? []).map(t => { const name = nameOf(t.who), alt = altTo(t.who); return detailLine(`${name}에게`, '', t.style, alt?.style, row, `to:${fold(alt?.who ?? name)}`); }),
    ].join('');
    return `<div class="cdetail">${lines || '<div class="cdl kept"><span>찾은 내용이 없어요</span></div>'}</div>`;
}

function candHtml(row, view) {
    const on = !job.off.has(row.id), person = row.kind === 'person', open = job.open.has(row.id);
    const have = person && row.have ? view.people.find(p => p.id === row.have) : null;
    const korean = person ? row.fills.ko || have?.ko || '' : row.dst;
    const level = person ? levelOf(row.fills.style || have?.style) : '';
    const exp = `<button type="button" class="cexp" data-exp="${esc(row.id)}" aria-expanded="${open}" aria-label="${open ? '접기' : '자세히'}">${icon(open ? 'chevron-up' : 'chevron-down')}</button>`;
    return `<div class="cand${on ? '' : ' offc'}" role="checkbox" tabindex="0" aria-checked="${on}" data-cand="${esc(row.id)}"><span class="chk${on ? '' : ' off'}">${on ? icon('check') : ''}</span><em>${esc(row.src)}</em><b>${esc(korean)}</b>${level ? `<span class="bdg">${level}</span>` : '<span></span>'}${exp}</div>${open ? detailHtml(row, view, have) : ''}`;
}

function groupHtml(iconName, name, rows, view) {
    if (!rows.length) return '';
    return `<div class="gh">${icon(iconName)}${name}<small>${rows.length}</small></div><div class="card">${rows.map(row => candHtml(row, view)).join('')}</div>`;
}

function doneHtml(view) {
    const people = job.rows.filter(row => row.kind === 'person'), terms = job.rows.filter(row => row.kind === 'term');
    const picked = job.rows.length - job.off.size;
    if (!job.rows.length) return '<div class="note">새로 찾은 사람이나 용어가 없어요.</div><div class="btns fend"><button type="button" class="go sm line" data-act="close">닫기</button></div>';
    return `<div class="fnote"><span>찾은 것 가운데 체크한 것만 넣어요</span><small>요청 1번</small></div>
${job.cut ? '<div class="note">답이 중간에 끊겨서 끝까지 온 것만 보여요.</div>' : ''}
${groupHtml('user-group', '사람', people, view)}${groupHtml('book', '용어', terms, view)}
<div class="btns fend"><button type="button" class="go sm line" data-act="close">닫기</button><button type="button" class="go sm fill" data-act="apply"${picked ? '' : ' disabled'}>고른 ${picked}개 넣기</button></div>`;
}

function bodyHtml(api) {
    const context = contextOf(api);
    if (!ownerOf(context) || !context.getCurrentChatId?.()) return '<div class="note">채팅을 열면 채울 수 있어요.</div>';
    if (job.step === 'busy') return `<div class="fwait"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i><span>고른 재료에서 찾는 중이에요</span><button type="button" class="go sm line" data-act="stop">멈추기</button></div>`;
    if (job.step === 'done') return doneHtml(api.layers.view());
    if (!hasConnection(context, api.layers)) return '<div class="note">연결을 먼저 골라 주세요. 채우기는 번역과 같은 연결로 한 번 요청해요.</div>';
    // 이미 넣어 둔 것이 있으면 빈 첫 모습 대신 지금 있는 수와, 새로 나온 것만 더 찾는다는 것을 보인다
    const view = api.layers.view(), have = view.people.length + view.names.length;
    // 수는 저장해 둔 것만 센다(첫 화면 '나온 사람들'은 아직 저장하지 않은 새 이름까지 보여 수가 다르다)
    const idle = have ? `지금 저장된 사람은 ${view.people.length}명, 용어는 ${view.names.length}개예요. 비어 있는 곳과 새로 나온 것만 더 찾아요.` : '고른 재료에서 사람과 용어를 한 번에 찾아요.';
    const said = { stopped: '멈췄어요. 넣은 것은 없어요.', error: job.error, idle }[job.step];
    return `<div class="fnote"><span>${esc(said)}</span></div>${partsHtml(context, view)}${startButton('채우기')}`;
}

// ── 화면 ──

function render(box, api, args = api.args) {
    const root = Object.assign(document.createElement('div'), { className: 'fillscreen' });
    box.append(root);
    const paint = () => { root.innerHTML = bodyHtml(api); };
    /** 넣거나 닫은 뒤: 휴대폰은 첫 화면(나온 사람들이 있는 목록)으로 돌아가고, PC 는 첫 화면이 왼쪽에 늘 있으니 이 화면을 첫 모습으로 둔다 */
    const leave = () => { paint(); api.toHome?.(); };

    // 다른 채팅에서 찾은 것은 보이지 않는다(넣을 때도 job/terms-find.js 가 막는다)
    if (job.step !== 'idle' && job.chat !== (contextOf(api).getCurrentChatId?.() ?? '')) { job.abort?.abort(); reset(); }
    job.onChange = paint;

    function applyPicked() {
        const rows = job.rows.filter(row => !job.off.has(row.id)).map(row => ({ ...row, over: [...overOf(row.id)] }));
        try {
            const done = apply(api.layers, () => contextOf(api), rows, { place: 'card', stamp: job.stamp });
            notice(`사람 ${done.people + done.filled}명, 용어 ${done.terms}개를 넣었어요.`);
        } catch (error) { notice(error?.message || '넣지 못했어요.', 'warning'); return; }
        reset();
        api.refresh?.();
        leave();
    }

    const ACTS = { start: () => start(api), stop, apply: applyPicked, close: () => { reset(); paint(); leave(); } };

    function onClick(event) {
        const over = event.target.closest('[data-over]');
        if (over) {
            // 바꾸기를 누르면 그 칸을 덮어쓰고, 줄이 꺼져 있었으면 켠다(꺼진 줄은 넣지 않으니)
            const id = over.dataset.over, set = overOf(id);
            if (!set.delete(over.dataset.key)) { set.add(over.dataset.key); job.off.delete(id); }
            job.over.set(id, set);
            paint();
            return;
        }
        const t = event.target, ctx = contextOf(api);
        const person = t.closest('[data-fperson]'), fresh = t.closest('[data-fresh]'), went = t.closest('[data-went]'), wbook = t.closest('[data-wbook]'), wopen = t.closest('[data-wopen]');
        if (person) { if (flipPerson(ctx, api.layers.view(), person.dataset.fperson)) paint(); return; }
        if (fresh) { if (flipFresh(ctx, api.layers.view())) paint(); return; }
        if (went) { flipEntry(ctx, went.dataset.went); paint(); return; }
        if (wbook) { flipBook(ctx, wbook.dataset.wbook, wbook.dataset.on === '1'); paint(); return; }
        if (wopen) { world.open = !world.open; paint(); return; }
        const exp = event.target.closest('[data-exp]');
        if (exp) { const id = exp.dataset.exp; if (!job.open.delete(id)) job.open.add(id); paint(); return; }
        const act = event.target.closest('[data-act]'), cand = event.target.closest('[data-cand]'), check = event.target.closest('[data-row]');
        if (act) ACTS[act.dataset.act]?.();
        else if (check) { if (flip(contextOf(api), ROWS[check.dataset.row], check.dataset.value)) paint(); }
        else if (cand) {
            const id = cand.dataset.cand;
            if (!job.off.delete(id)) job.off.add(id);
            paint();
        }
    }
    function onKey(event) {
        if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-cand]')) { event.preventDefault(); event.target.click(); }
    }

    // 켜진 월드인포 항목을 읽어 항목 줄을 채운다(읽는 동안은 '읽는 중이에요')
    loadWorld(contextOf(api)).then(read => { if (read && job.onChange === paint) paint(); });
    root.addEventListener('click', onClick);
    root.addEventListener('keydown', onKey);
    paint();
    // 첫 화면의 채우기 버튼이 연 때(args.start)만, 아직 한 번도 안 보낸 상태에서만 바로 찾기 시작한다.
    // 멈췄거나 실패한 뒤에 화면이 다시 그려져도 요청이 저절로 또 나가지 않는다(그때는 이 화면의 채우기 버튼으로)
    if (args?.start && job.step === 'idle' && hasConnection(contextOf(api), api.layers)) start(api);
    return { refresh: paint, close() { if (job.onChange === paint) job.onChange = null; root.remove(); } };
}

registerScreen('fill', { title: '채우기', icon: 'list-check', summary: () => '', render });

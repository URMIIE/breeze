// 번역 설정의 첫 화면(시안 t2-settings-plan.html 의 firstPhone 과 PC 창의 왼쪽 칸).
//   연결 / 번역 프롬프트 / 보기 / 내 규칙(값이 줄에 보임) → 나온 사람들(머리 옆 '채우기') → 용어집(줄 둘 + 용어집 열기) → 상태창 번역, 그 밖의 설정.
// 휴대폰(한 칸): 값은 줄 오른쪽에. 보기 · 내 규칙은 그 줄 아래에서 펴지고, 나머지는 판 안의 다음 화면으로 들어간다.
// PC(두 칸의 왼쪽): 값은 이름 아래 작은 글로. 줄을 누르면 오른쪽 칸이 바뀌고, 지금 오른쪽에 보이는 줄은 옅게 칠한다.
// 사람은 보이는 만큼만 그린다('더 보기'를 눌렀을 때 나머지를 그린다). 용어는 줄 둘만 보이고 나머지는 용어집 화면에 있다.
//
// mountHome(box, api) → { refresh(), close(), mark(id) }
//   api.layers                쓰는 곳 셋
//   api.notice(글, 종류)      알림
//   api.wide(): boolean       두 칸의 왼쪽에 그려지는가
//   api.open(id, args)        화면 열기
//   api.shown(): string|null  지금 오른쪽 칸에 보이는 화면 id
//   api.inside(id, box)       그 화면을 box 안에 그린다(휴대폰의 그 자리 펼침) → { refresh?, close? }
//   api.batch?()              채팅 전부 번역의 시작 전 확인을 연다
//   api.batchBusy?(): boolean 채팅 전부 번역이 도는 중인가(도는 중에는 맨 위 줄을 숨긴다: 진행 줄에 보인다)

import { screenOf } from './screens.js';
import { esc, SV, IC } from './text.js';
import { foldHtml, wire, setFold } from './motion.js';
import { homePeople, connectionOf, castFaces, langNow, hasChat } from './open-data.js';
import { promptInUse, LANGUAGES } from '../../store/prompts.js';
import { fold as foldName } from '../../core/find.js';
import { isMultiCast, setMultiCast } from '../../store/multi-cast.js';
import { wireReorder } from './reorder.js';
import { needsTranslation } from '../../job/batch.js';

const UNFOLDS = ['view', 'rules'];          // 휴대폰에서 그 줄 아래로 펴지는 화면
const PEOPLE_SHOWN = { phone: 3, pc: 2 }, TERMS_SHOWN = 2;
const FACE_ADD = '<i class="fa-solid fa-user" aria-hidden="true"></i><b class="plus"><i class="fa-solid fa-plus" aria-hidden="true"></i></b>';
const FOOT = [['status', '상태창 번역', 'table-list'], ['more', '그 밖의 설정', 'gear']];

function viewText({ main, when } = {}) {
    const self = main === 'src' ? '원문' : '번역', other = main === 'src' ? '번역' : '원문';
    if (!when || when === 'tap') return `누르면 아래에 ${other}`;
    if (when === 'bubble') return `누르면 말풍선으로 ${other}`;
    return `${self} (${when === 'every' ? '문단마다' : '대사에'} ${other} 붙임)`;
}

/** 위 네 줄의 값. 다른 화면이 summary 를 등록했으면 그 글을 쓴다 */
function values(context, layers) {
    const view = layers.view(), given = id => { try { return screenOf(id)?.summary?.(); } catch { return ''; } };
    const lang = hasChat(context) ? langNow(context) : LANGUAGES[0];
    return {
        connection: connectionOf(context, layers).label,
        prompts: promptInUse(context.extensionSettings, layers, lang).title,
        view: given('view') || viewText(view.settings.view),
        rules: given('rules') || (view.rules.length ? `${view.rules.length}개` : '없음'),
    };
}
const TOP = [['connection', '연결', 'plug'], ['prompts', '번역 프롬프트', 'pen-nib'], ['view', '보기 방식', 'book-open'], ['rules', '내 규칙', 'scroll']];

/** 맨 위 '채팅 전부 번역' 줄: 지금 채팅에 번역 안 된 답이 있을 때만(시안 mock5 T1) */
function batchHtml(context, wide, busy) {
    if (busy || !hasChat(context)) return '';
    const left = (context.chat || []).filter(needsTranslation).length;
    if (!left) return '';
    const value = `번역 안 된 답 ${left}개`;
    if (wide) return `<div class="group"><div class="line" data-batch role="button" tabindex="0">${IC('language')}<div class="k">채팅 전부 번역<small>${value}</small></div></div></div>`;
    return `<div class="group"><div class="line" data-batch role="button" tabindex="0">${IC('language')}<div class="k">채팅 전부 번역</div><span class="v">${value}</span>${SV('right')}</div></div>`;
}

function topHtml(v, wide, shown) {
    return TOP.map(([id, name, icon], i) => {
        const value = id === 'connection' && !v[id] ? '<V style="color:var(--rose)">프로필 없음</V>' : `<V>${esc(v[id])}</V>`;
        const line = i ? ' style="border-top:1px solid var(--hair)"' : '';
        if (wide) return `<div class="line${shown === id ? ' cur' : ''}" data-go="${id}" role="button" tabindex="0">${IC(icon)}<div class="k">${name}${value.replaceAll('V', 'small')}</div></div>`;
        const unfold = UNFOLDS.includes(id);
        return `<div class="line" ${unfold ? `data-t="${id}"` : `data-go="${id}"`} role="button" tabindex="0"${line}>${IC(icon)}<div class="k">${name}</div>${value.replace('<V', '<span class="v"').replace('</V>', '</span>')}${SV(unfold ? 'down' : 'right')}</div>${unfold ? foldHtml(id, false, '<div class="open" style="padding-top:10px;border-top:1px solid var(--hair)"></div>') : ''}`;
    }).join('');
}

/** 이름 뒤에 붙는 '로' / '으로': 받침이 없거나 ㄹ 받침이면 '로'. 한글로 끝나지 않으면 '(으)로' */
function toward(name) {
    const code = name.charCodeAt(name.length - 1) - 0xAC00;
    if (code < 0 || code > 11171) return '(으)로';
    return code % 28 === 0 || code % 28 === 8 ? '로' : '으로';
}

/** 이름 뒤에 붙는 '을' / '를'. 한글로 끝나지 않으면 '을(를)' */
function objectParticle(name) {
    const code = name.charCodeAt(name.length - 1) - 0xAC00;
    if (!(code >= 0 && code <= 11171)) return '을(를)';
    return code % 28 ? '을' : '를';
}

const tonesOf = person => (person.tones ?? []).map(t => (t.to ? `${t.to}에게 ${t.how}` : t.how)).filter(Boolean).join(', ');

function toneText(person, wide) {
    if (person.isNew) return wide ? '새 이름' : '새 이름 (눌러서 표기 정하기)';
    const tones = tonesOf(person);
    // 한글 표기가 빈 사람: 번역에 그 사람의 표기로 나온 이름(open-data.js joinSpelling)을 후보로 보인다. 누르면 그 이름이 든 사람 화면이 열린다.
    // 물음표로 끝내면 무엇을 묻는지 모른다: 누르면 일어나는 일(그 이름으로 표기 정하기)로 적는다. 표기가 아직 저장되지 않았다는 것만 보인다(말투까지 이어 붙이면 좁은 칸에서 잘려 '…, Sop…'처럼 끝이 보이지 않았다. 말투는 사람 화면에 있다)
    if (person.guess) return `'${person.name}'${toward(person.name)} 표기 정하기`;
    return tones || '말투 적기';
}

// 후보 표기는 아직 정한 이름이 아니라 원문 이름으로 보인다
const shownNameOf = person => (person.guess ? person.src : person.name || person.src);

function faceHtml(url) {
    return url ? `<span class="face pic" style="background-image:url(&quot;${esc(url)}&quot;);background-size:cover;background-position:center"></span>` : `<span class="face icon">${FACE_ADD}</span>`;
}

function nameHtml(person, wide) {
    const src = !wide && !person.guess && person.src && person.name ? `<em>${esc(person.src)}</em>` : '';
    return `<div class="pn"><span>${src}${esc(shownNameOf(person))}</span></div>`;
}

const hideButton = person => `<span class="btr-home-act" data-hide="${esc(person.id)}" role="button" tabindex="0" aria-label="${esc(shownNameOf(person))} 빼기" title="빼기"><i class="fa-solid fa-circle-minus" aria-hidden="true"></i></span>`;
const restoreButton = person => `<span class="btr-home-act back" data-restore="${esc(person.id)}" role="button" tabindex="0" aria-label="${esc(shownNameOf(person))} 되돌리기" title="되돌리기"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i></span>`;

function personHtml(person, wide, faces, shown) {
    const none = person.isNew || !(person.tones ?? []).length;
    return `<div class="person${shown === person.id ? ' cur' : ''}" data-person="${esc(person.id)}" role="button" tabindex="0">${faceHtml(faces(person))}<div>${nameHtml(person, wide)}<div class="tone${none ? ' none' : ''}">${esc(toneText(person, wide))}</div></div>${hideButton(person)}${wide ? '' : SV('right')}</div>`;
}

/** 방금 뺀 사람의 줄 자리 */
function goneHtml(person) {
    const name = shownNameOf(person);
    return `<div class="btr-home-gone"><span>'${esc(name)}'${objectParticle(name)} 뺐어요</span>${restoreButton(person)}</div>`;
}

function leftOutHtml(person, wide, faces) {
    const tones = person.isNew ? '' : tonesOf(person);
    return `<div class="person left-out">${faceHtml(faces(person))}<div>${nameHtml(person, wide)}${tones ? `<div class="tone">${esc(tones)}</div>` : ''}</div>${restoreButton(person)}</div>`;
}

/** 뺀 사람: 맨 아래 접힌 줄. 펼치면 뺀 사람들 */
function hiddenHtml(hidden, open, wide, faces) {
    if (!hidden.length) return '';
    const list = open ? `<div class="btr-home-people-all btr-home-people-hidden">${hidden.map(p => leftOutHtml(p, wide, faces)).join('')}</div>` : '';
    return `<div class="line more btr-home-hidden-line${open ? ' up' : ''}" data-hidden-list role="button" tabindex="0" aria-expanded="${open}"><span style="color:var(--mute)">뺀 사람 ${hidden.length}명</span><span class="v"></span>${SV('down')}</div>${list}`;
}

/** 사람 넣기: 목록 맨 아래의 한 줄. 누르면 그 자리가 이름 칸으로 바뀐다(용어집의 '용어 넣기'와 같은 모양) */
function addPersonHtml(adding) {
    if (!adding) return `<div class="line more btr-home-addline" data-add-person role="button" tabindex="0"><span class="add" style="height:auto">${SV('plus')}사람 넣기</span><span class="v"></span></div>`;
    return `<div class="btr-home-addrow"><input type="text" class="input" data-add-name placeholder="원문 이름" enterkeyhint="done" autocomplete="off" aria-label="넣을 사람의 원문 이름">
<span class="go sm solid" data-add-ok role="button" tabindex="0">넣기</span><span class="btr-home-act" data-add-cancel role="button" tabindex="0" aria-label="취소" title="취소"><i class="fa-solid fa-xmark" aria-hidden="true"></i></span></div>`;
}

function peopleHtml({ people, hidden }, state, wide, faces, shown, multi) {
    const limit = state.allPeople ? people.length : PEOPLE_SHOWN[wide ? 'pc' : 'phone'], rest = people.length - limit;
    const rows = people.slice(0, limit).map(p => (state.justHidden.has(p.id) ? goneHtml(p) : personHtml(p, wide, faces, shown))).join('');
    const shownFirst = PEOPLE_SHOWN[wide ? 'pc' : 'phone'];
    const tail = rest > 0 ? `<div class="line more" data-more="people" role="button" tabindex="0"><span style="color:var(--mute)">${rest}명 더 보기</span><span class="v"></span>${SV('down')}</div>`
        : state.allPeople && people.length > shownFirst ? `<div class="line more up" data-less="people" role="button" tabindex="0"><span style="color:var(--mute)">접기</span><span class="v"></span>${SV('down')}</div>`
        : people.every(p => !p.lines) ? '<div class="hint">번역한 답에서 말한 사람이 여기에 모여요</div>' : '';
    return `<div class="sec"><span>나온 사람들</span><span class="go sm ${people.length ? 'line' : 'fill'} fillb${shown === 'fill' ? ' cur' : ''}" data-go="fill" role="button" tabindex="0"><i class="fa-solid fa-list-check" aria-hidden="true"></i>채우기</span></div>
<div class="group" style="overflow:visible">${state.allPeople ? `<div class="btr-home-people-all">${rows}</div>` : rows}${tail}${addPersonHtml(state.adding)}${multi ? MULTI_HINT : ''}${hiddenHtml(hidden, state.hiddenOpen, wide, faces)}</div>`;
}

// 여러 인물 카드로 둔 캐릭터: 카드 이름이 목록에서 빠져 사람 화면으로 되돌릴 길이 없어 여기에 되돌리기를 둔다
// 작은 한 줄: 사람 줄만 한 높이에 버튼까지 있으면 폰에서 두 줄로 꺾여 사람보다 커 보였다(2026-12-05)
const MULTI_HINT = '<div class="btr-home-multi"><span>여러 인물 카드라서 카드 이름을 뺐어요</span><span class="btr-home-undo" data-unmulti role="button" tabindex="0">되돌리기</span></div>';

// 용어 줄을 눌러도 용어집 화면이 열린다(사람 줄을 누르면 그 사람 화면이 열리는 것과 같게)
const termRow = n => `<div class="term" data-go="terms" role="button" tabindex="0" style="cursor:pointer"><span>${esc(n.src)}</span><i class="fa-solid fa-arrow-right" aria-hidden="true"></i><span>${esc(n.dst)}</span></div>`;
/** 용어집: 줄 둘 + '용어집 열기'(용어가 없으면 '용어 넣기'). 누르면 용어집 화면이 열린다 */
function termsHtml(names, shown) {
    const label = names.length ? '<span style="color:var(--mute)">용어집 열기</span>' : `<span class="add" style="height:auto">${SV('plus')}용어 넣기</span>`;
    const more = `<div class="line more${shown === 'terms' ? ' cur' : ''}" data-go="terms" role="button" tabindex="0">${label}<span class="v"></span>${SV('right')}</div>`;
    return `<div class="sec"><span>용어집</span><small>${names.length}개</small></div>
<div class="group">${names.slice(0, TERMS_SHOWN).map(termRow).join('')}${more}</div>`;
}

const footHtml = shown => `<div class="frows lfoot">${FOOT.map(([id, name, icon]) => `<div class="line${shown === id ? ' cur' : ''}" data-go="${id}" role="button" tabindex="0">${IC(icon)}<div class="k">${name}</div>${SV('right')}</div>`).join('')}</div>`;

export function mountHome(box, api) {
    const root = document.createElement('div');
    root.className = 'btr-home inst';
    box.append(root);
    const context = () => SillyTavern.getContext();
    const state = { allPeople: false, wide: null, hiddenOpen: false, adding: false, justHidden: new Map() };   // justHidden: 방금 뺀 사람 id → 그 줄의 차례(그 자리에 되돌리기를 보인다)
    const inside = new Map();   // 휴대폰에서 그 자리에 펴 그린 화면: id → { refresh?, close? }

    function facesOf() {
        const cast = castFaces(context()), own = screenOf('person')?.face;
        return person => { try { const url = own?.(person); if (url) return url; } catch { /* 그림 없이 그린다 */ } return [person.name, person.src, ...(person.alts ?? [])].map(n => n && cast.get(foldName(n))).find(Boolean) || ''; };   // 다른 표기로 합친 사람도 캐릭터 카드의 등장인물 그림을 찾게
    }
    function closeInside() { for (const handle of inside.values()) handle?.close?.(); inside.clear(); }

    /** 그릴 사람들: 방금 뺀 사람은 그 줄 자리를 지키려고 보이는 쪽에도 남긴다 */
    function peopleNow() {
        const { shown, hidden } = homePeople(context(), api.layers.view());
        const people = [...shown], gone = [...state.justHidden].sort((a, b) => a[1] - b[1]);
        for (const [id, at] of gone) {
            const person = hidden.find(p => p.id === id);
            if (person) people.splice(at, 0, person); else state.justHidden.delete(id);
        }
        return { people, hidden };
    }
    const peopleNowHtml = (wide, shown) => peopleHtml(peopleNow(), state, wide, facesOf(), shown, isMultiCast(context()));

    /** 나온 사람들 덩이만 다시 그린다(펴 둔 화면은 그대로). 안에서 굴린 자리는 지킨다 */
    function paintPeople() {
        const part = root.querySelector('.btr-home-people');
        if (!part) return;
        const spotOf = list => (list.classList.contains('btr-home-people-hidden') ? 'hidden' : 'people');
        const tops = new Map([...part.querySelectorAll('.btr-home-people-all')].map(list => [spotOf(list), list.scrollTop]));
        part.innerHTML = peopleNowHtml(state.wide, state.wide ? api.shown() : null);
        for (const list of part.querySelectorAll('.btr-home-people-all')) list.scrollTop = tops.get(spotOf(list)) ?? 0;
    }
    /** 나온 사람들을 펴고 접을 때: 다시 그린 뒤 묶음 높이를 옛 높이에서 새 높이로 감속하며 바꾸고, 새로 나온 줄은 흐렸다가 선명하게(움직임 줄이기면 바로) */
    function smoothly(redraw) {
        const groupOf = () => root.querySelector('.btr-home-people > .group');
        const keyOf = row => row.dataset.person ?? row.querySelector('[data-restore]')?.dataset.restore;
        const rowsOf = group => [...(group?.querySelectorAll('.person, .left-out') ?? [])];
        const old = groupOf(), before = old?.getBoundingClientRect().height, had = new Set(rowsOf(old).map(keyOf));
        redraw();
        const group = groupOf();
        if (!group || !before || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const after = group.getBoundingClientRect().height;
        if (Math.abs(after - before) < 2) return;
        const ease = 'cubic-bezier(.2,.8,.2,1)';
        group.style.overflow = 'clip';   // 움직이는 동안만 넘치는 줄을 자른다(평소엔 빼기 버튼이 위아래로 넘친다)
        group.animate([{ height: `${before}px` }, { height: `${after}px` }], { duration: 260, easing: ease })
            .finished.catch(() => {}).then(() => { group.style.overflow = 'visible'; });
        for (const row of rowsOf(group)) if (!had.has(keyOf(row))) row.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 60, easing: ease, fill: 'backwards' });
    }
    /** 다시 그려 사라진 버튼 대신 그 자리의 버튼에 초점을 둔다(키보드로 이어서 누를 수 있게) */
    function focusOn(...selectors) {
        for (const selector of selectors) {
            const target = root.querySelector(`.btr-home-people ${selector}`);
            if (target) { target.focus({ preventScroll: true }); return; }
        }
    }
    function hide(id) {
        const { people } = peopleNow(), at = people.findIndex(p => p.id === id), person = people[at];
        if (!person) return;
        try { for (const mark of person.marks) api.layers.ignoreName('card', mark); } catch (error) { api.notice?.(error.message || '빼지 못했어요.', 'warning'); return; }
        state.justHidden.set(id, at);
        paintPeople();
        focusOn(`.btr-home-gone [data-restore="${CSS.escape(id)}"]`);
    }
    function restore(id) {
        const person = peopleNow().hidden.find(p => p.id === id);
        if (!person) return;
        try { api.layers.unignore(person.marks); } catch (error) { api.notice?.(error.message || '되돌리지 못했어요.', 'warning'); return; }
        state.justHidden.delete(id);
        paintPeople();
        focusOn(`[data-hide="${CSS.escape(id)}"]`, '[data-hidden-list]', '[data-more]');
    }

    /** 사람 넣기 칸을 열거나 닫는다 */
    function setAdding(on) {
        state.adding = on;
        paintPeople();
        focusOn(on ? '[data-add-name]' : '[data-add-person]');
    }
    /** 적은 이름으로 사람을 넣고 그 사람 화면을 연다. 이미 있는 이름이면 넣지 않고 그 사람을 연다 */
    function addPerson() {
        const input = root.querySelector('[data-add-name]'), name = String(input?.value ?? '').trim();
        if (!name) { api.notice?.('이름을 적어 주세요.'); input?.focus({ preventScroll: true }); return; }
        const key = foldName(name), { people, hidden } = peopleNow();
        const same = p => !p.isNew && [p.src, p.name, ...(p.alts ?? [])].some(n => n && foldName(n) === key);
        const have = people.find(same);
        if (hidden.some(same)) { api.notice?.(`'${name}'은(는) 뺀 사람에 있어요. 거기서 되돌릴 수 있어요.`); return; }
        let id = have?.id;
        if (!have) {
            try { api.layers.savePerson({ id: key, names: [name], ko: '', gender: '', style: '', to: [] }, 'card'); } catch (error) { api.notice?.(error.message || '넣지 못했어요.', 'warning'); return; }
            id = key;
        }
        state.adding = false;
        state.allPeople = true;   // 새 사람은 목록 끝에 생긴다: 접힌 채면 넣은 것이 안 보인다
        paintPeople();
        api.open('person', id);
    }
    function onKey(event) {
        if (!event.target.matches?.('[data-add-name]') || event.isComposing) return;
        if (event.key === 'Enter') { event.preventDefault(); addPerson(); }
        else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setAdding(false); }
    }

    function paint() {
        const wide = api.wide(), ctx = context(), chat = hasChat(ctx), view = api.layers.view(), shown = wide ? api.shown() : null;
        const open = wide ? [] : UNFOLDS.filter(id => inside.has(id) && root.querySelector(`.fold.on[data-f="${id}"]`));
        if (state.wide !== wide || !open.length) {
            closeInside();
            state.wide = wide;
            root.innerHTML = `<div class="btr-home-batch">${batchHtml(ctx, wide, api.batchBusy?.())}</div><div class="group" style="overflow:visible">${topHtml(values(ctx, api.layers), wide, shown)}</div>
<div class="btr-home-people">${chat ? peopleNowHtml(wide, shown) : ''}</div><div class="btr-home-terms">${termsHtml(view.names, shown)}</div>${footHtml(shown)}`;
            return;
        }
        // 펴 둔 화면이 있으면 통째로 다시 그리지 않는다(그 안에서 적던 것이 날아간다): 줄의 값과 용어집만 고치고 그 화면에 알린다
        const v = values(ctx, api.layers);
        for (const [id] of TOP) { const el = root.querySelector(`[data-t="${id}"] .v, [data-go="${id}"] .v`); if (el && v[id]) el.textContent = v[id]; }
        paintTerms();
        const batchPart = root.querySelector('.btr-home-batch');
        if (batchPart) batchPart.innerHTML = batchHtml(ctx, wide, api.batchBusy?.());
        if (chat) paintPeople();   // 사람을 고치고 돌아왔을 때 사람 줄도 새 값으로
        for (const id of open) inside.get(id)?.refresh?.();
    }
    /** 용어집 덩이만 다시 그린다 */
    function paintTerms() {
        const part = root.querySelector('.btr-home-terms');
        if (!part) return;
        part.innerHTML = termsHtml(api.layers.view().names, api.wide() ? api.shown() : null);
    }
    function onFold(id, on) {
        if (!UNFOLDS.includes(id)) return;
        if (!on) return;
        if (inside.has(id)) return;
        const host = root.querySelector(`.fold[data-f="${id}"] .open`);
        inside.set(id, api.inside(id, host));
    }
    function onClick(event) {
        // 빼기는 사람 줄 안에 있다: 먼저 보지 않으면 사람 화면이 같이 열린다
        const hiding = event.target.closest('[data-hide]'), restoring = event.target.closest('[data-restore]');
        if (hiding) { hide(hiding.dataset.hide); return; }
        if (restoring) { restore(restoring.dataset.restore); return; }
        if (event.target.closest('[data-batch]')) { api.batch?.(); return; }
        if (event.target.closest('[data-add-ok]')) { addPerson(); return; }
        if (event.target.closest('[data-add-cancel]')) { setAdding(false); return; }
        if (event.target.closest('[data-add-person]')) { setAdding(true); return; }
        if (event.target.closest('[data-add-name]')) return;
        if (event.target.closest('[data-hidden-list]')) {
            state.hiddenOpen = !state.hiddenOpen;
            smoothly(paintPeople);
            focusOn('[data-hidden-list]');
            return;
        }
        const more = event.target.closest('[data-more]'), person = event.target.closest('[data-person]'), go = event.target.closest('[data-go]');
        if (event.target.closest('[data-less]')) { state.allPeople = false; state.wide = null; smoothly(paint); return; }
        if (event.target.closest('[data-unmulti]')) { setMultiCast(context(), false); state.wide = null; paint(); return; }
        if (more) { state.allPeople = true; closeInside(); state.wide = null; smoothly(paint); }
        else if (person) api.open('person', person.dataset.person);
        else if (go) api.open(go.dataset.go);
    }
    /** 끌어서 바꾼 차례를 적는다. 접혀 보이지 않던 사람은 그 아래에 지금 차례대로. 저장하지 않은 새 이름은 적지 않는다(차례 없는 사람처럼 맨 아래) */
    function reorder(ids) {
        const keep = id => !state.justHidden.has(id) && !id.startsWith('new:');
        const rest = peopleNow().people.map(p => p.id).filter(id => !ids.includes(id) && keep(id));
        try { api.layers.setOrder([...ids.filter(keep), ...rest]); } catch (error) { api.notice?.(error.message || '순서를 바꾸지 못했어요.', 'warning'); return; }
        paintPeople();
    }
    const off = wire(root, null, onFold);
    const offReorder = wireReorder(root, reorder);
    root.addEventListener('click', onClick);
    root.addEventListener('keydown', onKey);
    paint();
    return {
        refresh() {
            // 휴대폰: 다른 화면에 갔다 돌아온 것이라 방금 뺀 줄을 치운다. PC 는 첫 화면이 계속 떠 있어 오른쪽 칸을 고칠 때마다 불리므로 그대로 둔다
            if (!api.wide() && state.justHidden.size) { state.justHidden.clear(); paintPeople(); }
            paint();
        },
        /** 오른쪽 칸에 보이는 화면이 바뀌었다: 칠한 줄만 옮긴다 */
        mark(id, args) {
            for (const el of root.querySelectorAll('.cur')) el.classList.remove('cur');
            const target = id === 'person' ? [...root.querySelectorAll('[data-person]')].find(el => el.dataset.person === args) : root.querySelector(`[data-go="${id}"]`);
            if (state.wide) target?.classList.add('cur');
        },
        close() { off(); offReorder(); root.removeEventListener('click', onClick); root.removeEventListener('keydown', onKey); closeInside(); root.remove(); },
    };
}

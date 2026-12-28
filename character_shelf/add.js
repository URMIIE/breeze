// 캐릭터 목록 창의 추가 화면(머리 줄 더하기 버튼): 파일 여러 개, 주소, 새로 만들기를 창을 닫지 않고 이어서.
// 저장하고 실리태번 목록에 넣는 일은 data.js importFile, importUrl 이 하고, 이 화면은 차례로 넘기고 결과를 줄로 쌓기만 함.
// 하나씩 차례로 넘김: 태그를 가져올지 묻는 실리태번 창이 겹치지 않고, 주소는 넣기 전후 목록을 견줘 무엇이 생겼는지 앎.
import * as data from './data.js';
import { addHtml, addRowsHtml } from './view.js';

/** rows = 추가한 줄, 새 것이 위 { name, state: 'wait' | 'busy' | 'done'(캐릭터) | 'world'(월드인포) | 'fail', key, note }. urls = 주소 입력란에 친 글 */
export const freshState = () => ({ rows: [], urls: '' });

let queue = Promise.resolve();
let left = 0;   // 아직 끝나지 않은 줄 수

/** 추가하는 중인지. 주소는 하나 끝날 때마다 실리태번이 캐릭터 목록을 새로 받고 서랍을 목록으로 바꿔서, 그동안 편집 화면을 띄우면 치던 화면이 닫힘 */
export const isBusy = () => left > 0;

export function paint(S) {
    S.body.innerHTML = addHtml(S.add, S.data.byKey);
}

/** 줄만 다시 그림: 화면을 통째로 그리면 치고 있던 주소의 입력이 끊김 */
function paintRows(S) {
    const box = S.open && S.view === 'add' && S.body.querySelector('.bcs-add-rows');
    if (box) box.innerHTML = addRowsHtml(S.add.rows, S.data.byKey);
}

const doneRow = (key) => ({ state: 'done', key, name: '', note: '' });

/** 새 캐릭터 화면에서 만든 것도 같은 줄로 */
export function pushDone(S, keys) {
    S.add.rows.unshift(...keys.map(doneRow));
}

/** jobs = [{ name, run }], run 은 { keys, note, world }(새로 생긴 캐릭터 키들, 캐릭터가 없으면 까닭, 월드인포가 생겼으면 그 이름이나 true)를 돌려줌 */
function enqueue(S, jobs) {
    const pairs = jobs.map(job => ({ job, row: { state: 'wait', key: '', name: job.name, note: '' } }));
    const state = S.add;   // 결과는 늘 이 줄들이 든 곳에 적음
    state.rows.unshift(...pairs.map(p => p.row).reverse());
    paintRows(S);
    left += pairs.length;
    for (const { job, row } of pairs) queue = queue.then(() => runOne(S, state, job, row));
    return queue;
}

async function runOne(S, state, job, row) {
    row.state = 'busy';
    paintRows(S);
    let result;
    try {
        result = await job.run();
    } catch (err) {
        console.warn('[Breeze] 캐릭터 추가', err);
        result = { keys: [], note: '가져오지 못했어요' };
    }
    left--;
    if (result.keys.length) state.rows.splice(state.rows.indexOf(row), 1, ...result.keys.map(doneRow));
    else Object.assign(row, { state: result.world ? 'world' : 'fail', note: result.note });
    if (!S.open) {
        // 창을 닫아 두면 줄을 볼 수 없고, 다시 열면 새로 시작함
        if (row.state === 'fail') toastr.warning(row.note, row.name);
        else if (result.keys.length) toastr.success('캐릭터를 추가했어요', row.name);
        return;
    }
    // 정보 화면 등으로 옮겨 가 있어도 목록에 새 캐릭터가 있게
    S.data = data.readAll();
    paintRows(S);
}

export function addFiles(S, files) {
    return enqueue(S, [...files].map(file => ({ name: file.name, run: () => data.importFile(file) })));
}

function addUrls(S) {
    const urls = S.add.urls.split('\n').map(x => x.trim()).filter(Boolean);
    const box = S.body.querySelector('[name="add-urls"]');
    if (!urls.length) return box?.focus();
    S.add.urls = '';
    if (box) box.value = '';
    return enqueue(S, urls.map(url => ({ name: url, run: () => data.importUrl(url) })));
}

export function onClick(S, act) {
    if (act === 'add-pick') S.body.querySelector('[name="add-files"]')?.click();
    else if (act === 'add-urls') return addUrls(S);
}

export function onInput(S, input) {
    if (input.name === 'add-urls') S.add.urls = input.value;
}

/** 파일을 고름. 같은 파일을 다시 골라도 이벤트가 오게 고른 값을 비움 */
export function onChange(S, input) {
    if (input.name !== 'add-files' || !input.files.length) return;
    addFiles(S, input.files);
    input.value = '';
}

/** 파일을 끌어다 놓기. 실리태번도 body 에서 놓은 파일을 받으므로 여기서 받은 것은 위로 올리지 않음 */
export function onDrag(S, e) {
    if (S.view !== 'add' || !e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    const over = e.type === 'dragover' || (e.type === 'dragleave' && S.win.contains(e.relatedTarget));
    S.body.querySelector('.bcs-add-pick')?.classList.toggle('bcs-on', over);
    if (e.type === 'drop') addFiles(S, e.dataTransfer.files);
}

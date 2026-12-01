// 프롬프트 편집 창에서 저장을 누르면 그 프롬프트 글을 지금 프리셋 파일에도 넣는다.
// 실리태번은 저장을 눌러도 설정(settings.json)에만 남기고, 프리셋 파일은 '프리셋 저장'을 따로 눌러야 바뀐다.
// 그 버튼은 탭의 연결 값(주소 · 모델 · 프록시) · 토글 켜짐 · 순서까지 통째로 파일에 쓰므로 쓰지 않는다:
// 파일에서 저장한 프롬프트 한 개만 바꿔 넣고 나머지는 파일에 있던 그대로 쓴다.
// 새로 만든 프롬프트는 파일 순서에 없으면 목록에서 사라지므로, 그때만 순서 끝에(앞 프롬프트가 파일에 있으면 그 뒤에) 한 줄 더한다.
// 바꿔 넣기는 서버 플러그인이 파일에서 한다(프리셋 파일 전체가 오가지 않게). 그 주소가 없는 옛 서버면 파일을 받아 여기서 바꿔 넣고 저장한다.
import { oai_settings, openai_settings, openai_setting_names } from '../../../../openai.js';

const SAVE_BUTTON = '#completion_prompt_manager_popup_entry_form_save';
const PROMPT_URL = '/api/plugins/breeze-server/preset-prompt';
const ctx = () => SillyTavern.getContext();
const post = (url, body) => fetch(url, { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify(body) });

// 파일 그대로: 서버 플러그인의 프리셋 하나 받기 주소, 없으면 실리태번이 들고 있는 파일 사본
async function readPresetFile(name) {
    try {
        const res = await post('/api/settings/get-preset', { name });
        if (res.ok) return await res.json();
    } catch { /* 아래 사본으로 */ }
    const index = openai_setting_names?.[name];
    return index === undefined ? null : structuredClone(openai_settings[index]);
}

// 새 프롬프트가 들어갈 자리: 지금 순서마다 그 프롬프트 바로 앞 프롬프트 id 와 그 순서 줄
function orderPlaces(id) {
    const places = [];
    for (const current of oai_settings.prompt_order ?? []) {
        const at = current.order?.findIndex(x => x.identifier === id) ?? -1;
        if (at < 0) continue;
        places.push({ character_id: current.character_id, before: current.order[at - 1]?.identifier ?? null, entry: current.order[at] });
    }
    return places;
}

// 새 프롬프트의 순서 줄: 지금 순서에서 바로 앞에 있는 프롬프트 뒤에, 없으면 끝에(서버 플러그인 preset-prompt.mjs 와 같은 규칙)
function addOrderEntries(file, id, places) {
    for (const place of places) {
        const target = file.prompt_order?.find(x => String(x.character_id) === String(place.character_id));
        if (!target?.order || target.order.some(x => x.identifier === id)) continue;
        const after = place.before ? target.order.findIndex(x => x.identifier === place.before) : -1;
        target.order.splice(after < 0 ? target.order.length : after + 1, 0, structuredClone(place.entry));
    }
}

function putPrompt(file, prompt, places) {
    file.prompts ??= [];
    const at = file.prompts.findIndex(x => x.identifier === prompt.identifier);
    if (at >= 0) { file.prompts[at] = structuredClone(prompt); return; }
    file.prompts.push(structuredClone(prompt));
    addOrderEntries(file, prompt.identifier, places);
}

// 옛 서버(프롬프트 하나만 바꾸기 주소 없음)면 파일을 받아 여기서 바꿔 넣고 통째로 저장. 파일도 사본도 없으면 null(알림 없이 끝)
async function saveWholeFile(name, prompt, places) {
    const file = await readPresetFile(name);
    if (!file) return null;
    putPrompt(file, prompt, places);
    const res = await post('/api/presets/save', { apiId: 'openai', name, preset: file });
    if (!res.ok) return false;
    const index = openai_setting_names?.[name];
    if (index !== undefined) openai_settings[index] = file;   // 프리셋을 바꿨다 돌아올 때 고친 글로
    return true;
}

async function savePrompt(id) {
    const name = oai_settings.preset_settings_openai;
    const prompt = oai_settings.prompts?.find(x => x.identifier === id);
    if (!name || !prompt) return;
    const places = orderPlaces(id);
    const res = await post(PROMPT_URL, { name, prompt, places }).catch(() => null);
    if (!res?.ok) {
        if (await saveWholeFile(name, prompt, places) === false) toastr.error(`프리셋 '${name}' 파일에 저장하지 못했어요`);
        return;
    }
    // 실리태번이 들고 있는 파일 사본도 같은 바꿔 넣기로(프리셋을 바꿨다 돌아올 때 고친 글로). 사본은 고를 때 복제해 쓰므로 그대로 고쳐도 됨
    const copy = openai_settings[openai_setting_names?.[name]];
    if (copy) putPrompt(copy, prompt, places);
}

// 실리태번 저장 처리(버튼에 직접 붙음)가 끝난 뒤: 그 처리가 편집 칸을 비우므로 프롬프트 id 는 누르는 순간 읽어 둔다
function onClick(e) {
    const button = e.target?.closest?.(SAVE_BUTTON);
    const id = button?.dataset.pmPrompt;
    if (!id) return;
    setTimeout(() => savePrompt(id).catch(err => console.warn('[breeze] 프롬프트를 프리셋 파일에 저장하지 못함', err)), 0);
}

export function start() {
    document.addEventListener('click', onClick, true);
}

export function stop() {
    document.removeEventListener('click', onClick, true);
}

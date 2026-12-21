// 프리셋 스탬프: 답(스와이프)마다 어떤 모델 · 프리셋으로 만들었는지 그 메시지에 도장처럼 적어 두고, AI 메시지의 캐릭터 이름을 누르면 알림으로 보여 줌.
// 하는 일은 ../lib/preset-stamp-core.js 에 있고, 여기는 설정 칸과 켜고 끄기만 맡는다.
// 알림에 보일 것은 extension_settings.presetStamp.show(따로 깔아 쓰던 같은 확장과 같은 칸 · 같은 도장 기록이라 쓰던 설정 · 기록이 그대로 이어짐).
// 같은 일을 하는 확장이 이름 누름에 알림을 띄우면(누른 뒤 붙는 알림의 주인으로 알아봄) 두 번 뜨지 않게 쉰다.
// 옵션: separate(확장 칸에 따로 보이기, 켜면 확장 칸에 ‘프리셋 스탬프’ 줄, 끄면 설정은 breeze 세부 설정에만), chip(이름 줄 '토글 +n −n', 처음엔 켜짐)
// 채팅 표시(이름 줄 표시, 메시지 버튼, 프리셋 스탬프 패널)는 ../preset_stamp/ 에. 따로 깔아 쓰는 확장에는 없는 breeze 쪽 화면이라 속 파일에 넣지 않음

import { getGeneratingModel, getGeneratingApi, main_api, saveChatDebounced, is_send_press } from '../../../../../script.js';
import { promptManager } from '../../../../openai.js';
import { extension_settings } from '../../../../extensions.js';
import { power_user } from '../../../../power-user.js';
import { createPresetStamp, SHOW_ROWS } from '../lib/preset-stamp-core.js';
import { readToggles } from '../lib/preset-stamp-info.js';
import { fromInsert, fromStarter, isOther } from '../lib/who.js';
import { twice } from '../lib/stopped.js';
import { shareStyle, unshareStyle } from '../lib/util.js';
import * as marks from '../preset_stamp/marks.js';

const STYLE_ID = 'etk-preset-stamp-style';
const STYLE_URL = new URL('../preset_stamp/style.css', import.meta.url).href;

let api = null;
const ctx = () => api.ctx();
const core = createPresetStamp({
    getGeneratingModel, getGeneratingApi, mainApi: () => main_api, saveChatDebounced,
    extensionSettings: extension_settings, powerUser: power_user, getPromptManager: () => promptManager,
    warn: (err) => console.warn('[Breeze] 프리셋 스탬프', err),
});

// ---------------- 설정 칸 · 켜기 · 끄기 ----------------

// ---------------- 패널의 '같은 토글로': 지금 토글 읽기와 그 답 때 값으로 맞추기 ----------------
// 채팅 완성일 때만. 실리태번이 켜고 끌 수 없게 둔 프롬프트는 읽을 때부터 빼서 맞출 목록에 들지 않음
function togglesNow() {
    const pm = promptManager;
    if (main_api !== 'openai' || !pm?.activeCharacter) return null;
    const allowed = (id) => { const prompt = pm.getPromptById(id); return prompt && pm.isPromptToggleAllowed(prompt) ? prompt : undefined; };
    return readToggles(pm.getPromptOrderForCharacter(pm.activeCharacter), allowed);
}
function presetNow() {
    try { return ctx().getPresetManager()?.getSelectedPresetName() || null; } catch { return null; }
}
/** list = [[identifier, 이름, 1 | 0], …] 대로 켜고 끔 → 바꾼 수. 프롬프트 목록을 다시 그리고 프리셋 설정에 저장 */
function applyToggles(list) {
    const pm = promptManager;
    if (!pm?.activeCharacter) return 0;
    const want = new Map(list.map(([id, , enabled]) => [id, !!enabled]));
    let changed = 0;
    for (const entry of pm.getPromptOrderForCharacter(pm.activeCharacter) || []) {
        if (!want.has(entry.identifier) || !!entry.enabled === want.get(entry.identifier)) continue;
        entry.enabled = want.get(entry.identifier);
        changed++;
    }
    if (!changed) return 0;
    if (typeof pm.renderDebounced === 'function') pm.renderDebounced();
    else pm.render();
    Promise.resolve(pm.saveServiceSettings()).catch(err => console.warn('[Breeze] 프리셋 스탬프', err));
    return changed;
}
// 패널의 '같은 설정으로': 연결 프로필과 프리셋을 읽고 바꾸기. 이름으로 찾고, 목록에 없는 이름이면 바꾸지 않음
const profiles = () => ctx().extensionSettings?.connectionManager || {};
const profileNow = () => { const cm = profiles(); return cm.profiles?.find(p => p.id === cm.selectedProfile)?.name || null; };
const hasProfile = (name) => !!name && !!profiles().profiles?.some(p => p.name === name);
async function useProfile(name) {
    if (!hasProfile(name)) return false;
    await ctx().executeSlashCommandsWithOptions(`/profile await=true ${JSON.stringify(name)}`);
    return profileNow() === name;
}
const presetValue = (name) => { try { return ctx().getPresetManager()?.findPreset(name); } catch { return undefined; } };
const hasPreset = (name) => !!name && presetValue(name) !== undefined;
async function usePreset(name) {
    const value = presetValue(name);
    if (value === undefined) return false;
    await ctx().getPresetManager().selectPreset(value);
    return presetNow() === name;
}
const toggleHost = { now: togglesNow, preset: presetNow, apply: applyToggles, profile: profileNow, hasProfile, useProfile, hasPreset, usePreset, busy: () => is_send_press };

const DRAWER_ID = 'etk_preset_stamp_drawer';
// 줄마다 알림(이름을 누르면 뜨는 것)과 패널(도장 아이콘으로 여는 것)을 따로 켬. 값은 settings().show 와 .panel
const PARTS = [['show', '알림'], ['panel', '패널']];
function showBoxes(box) {
    const cells = (k, t) => PARTS.map(([part, name]) => `<input type="checkbox" data-part="${part}" data-k="${k}" aria-label="${t}, ${name}">`).join('');
    box.insertAdjacentHTML('beforeend', `<div class="etk-sub">메시지에 보일 것</div>
<small class="etk-ps-hint">알림은 캐릭터 이름을 누르면 뜨고, 패널은 메시지 버튼의 도장 아이콘이나 이름 줄의 ‘토글 1개 바뀜’ 을 누르면 열려요.</small>
<div class="etk-ps-grid"><span></span>${PARTS.map(([, name]) => `<span class="etk-ps-col">${name}</span>`).join('')}
${SHOW_ROWS.map(([k, t]) => `<span class="etk-ps-name">${t}</span>${cells(k, t)}`).join('')}</div>`);
    const s = core.settings();
    for (const input of box.querySelectorAll('input[data-part]')) {
        const { part, k } = input.dataset;
        input.checked = !!s[part][k];
        input.addEventListener('change', () => {
            core.settings()[part][k] = input.checked;
            ctx().saveSettingsDebounced();
            // 같은 칸이 다른 곳(확장 칸, breeze 세부 설정)에도 떠 있으면 같이 맞춤
            document.querySelectorAll(`input[data-part="${part}"][data-k="${k}"]`).forEach(other => { if (other !== input && other.closest(`#${DRAWER_ID}, .etk-ps-box`)) other.checked = input.checked; });
            if (part === 'panel' && on) marks.repaint();
        });
    }
}
// 확장 칸에 따로 보이기
function placeDrawer() {
    document.getElementById(DRAWER_ID)?.remove();
    if (!api?.options().separate) return;
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host) return;
    host.insertAdjacentHTML('beforeend', `<div id="${DRAWER_ID}"><div class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header"><b><i class="fa-solid fa-tag" style="margin-right: 4px;"></i>프리셋 스탬프</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div><div class="inline-drawer-content"></div></div></div>`);
    showBoxes(document.querySelector(`#${DRAWER_ID} .inline-drawer-content`));
}

let on = false;

export function start(a) {
    api = a;
    api.rest(null);
    core.attach();
    shareStyle(STYLE_ID, STYLE_URL, 'pst');
    marks.start(core, api, toggleHost);
    window.addEventListener('click', watchOther, true);   // 가장 앞 단계: 다른 쪽 누름 처리보다 먼저 지켜보기 시작
    on = true;
    placeDrawer();
}

// 같은 일을 하는 다른 쪽 감지(남의 이름이나 칸 id 를 적지 않음): AI 이름을 누른 뒤 잠깐 동안
// 다른 확장 파일이 알림(.toast)을 붙이는 일이 두 번 이어지면 그쪽도 이름 누름에 답 정보를 띄우는 것 → 두 번 뜨지 않게 쉼
// (한 번은 그때 마침 뜬 저장, 번역 알림일 수 있음)
let watching = false;
const toasts = twice();
function watchOther(e) {
    const name = e.target.closest?.('#chat .mes .name_text');
    if (!on || watching || !name || name.closest('.mes')?.getAttribute('is_user') === 'true') return;
    watching = true;
    fromInsert((n) => n.matches?.('.toast'), async () => { }, 800, fromStarter)   // 알림을 처음 띄운 쪽(사이에 낀 알림 감싸개는 건너뜀)
        .then((who) => {
            if (!isOther(who)) { toasts.clear(); return; }
            if (!on || !toasts.hit(who)) return;
            stop();
            api.rest('same', { saw: '캐릭터 이름을 누르면 알림이 하나 더 떠요.', who, back: '{who}을 끄고 새로고침하면 다시 작동해요.' });
        })
        .catch(() => { })
        .finally(() => { watching = false; });
}
export function stop() {
    window.removeEventListener('click', watchOther, true);
    marks.stop();
    unshareStyle(STYLE_ID, 'pst');
    core.detach();
    on = false;
    document.getElementById(DRAWER_ID)?.remove();
}
export function options(box, a) {
    api = a;
    const o = a.options();
    box.innerHTML = `<label class="checkbox_label"><input type="checkbox" data-k="separate"><span>확장 창에도 보이기</span></label>
<small>확장 창에 ‘프리셋 스탬프’ 줄이 생겨요.</small>
<label class="checkbox_label"><input type="checkbox" data-k="chip"><span>이름 줄에 토글 바뀜 표시</span></label>
<small>이전 답보다 토글을 켜거나 끄면 이름 줄에 ‘토글 1개 바뀜’ 이 보여요. 누르면 프리셋 스탬프 패널이 열려요.</small><div class="etk-ps-box"></div>`;
    const sep = box.querySelector('[data-k="separate"]');
    sep.checked = !!o.separate;
    sep.addEventListener('change', () => { o.separate = sep.checked; a.save(); if (on) placeDrawer(); });
    const chip = box.querySelector('[data-k="chip"]');
    chip.checked = o.chip !== false;
    chip.addEventListener('change', () => { o.chip = chip.checked; a.save(); if (on) marks.repaint(); });
    showBoxes(box.querySelector('.etk-ps-box'));
}

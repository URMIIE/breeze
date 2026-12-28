// 브라우저로 보내는 본체 파일에 끼우는 조각들. 디스크의 파일은 고치지 않고, 보낼 때 메모리에서만 끼운다.
// 끼울 자리(find)가 하나라도 없으면(다른 실리태번 버전) 그 파일은 원본 그대로 보낸다.
import fs from 'node:fs';
import { PAINT_FIRST_PATCH } from './paint-first.mjs';
import { SHARED_CONTEXT_PATCH } from './shared-context.mjs';
import { THIRD_PARTY_PATCHES } from './third-party-patches.mjs';

// 같은 폴더의 파일 글(못 읽으면 null → 그 기능만 쉼)
const ownFile = (name) => { try { return fs.readFileSync(new URL(name, import.meta.url), 'utf8'); } catch { return null; } };

// light-has.js 를 첫 스크립트 맨 앞에 붙이는 조각. job: 이 기능이 켜는 일(has · reasoning · extensions · splash)
const EARLY_CODE_MARK = '(function lightHas(root)';
function earlyStylesPatch(feature, job) {
    return {
        feature,
        url: '/lib/polyfill.js',
        steps: [
            {
                apply(text) {
                    const flag = `(globalThis.__breezeEarlyStyles ??= {}).${job} = true;\n`;
                    if (text.includes(EARLY_CODE_MARK)) return flag + text;
                    const early = ownFile('light-has.js');
                    return early == null ? null : `${flag}${early}\n${text}`;
                },
            },
        ],
    };
}

// claims-early.js 를 첫 스크립트 맨 앞에 붙이는 조각: 자리 장부의 받침(칸에 붙는 브라우저 이벤트, breeze 를 거치지 않은 fetch 를 적음)
const CLAIMS_EARLY_MARK = '/* breeze claims-early */';
const CLAIMS_EARLY_PATCH = {
    feature: 'claims_early',
    url: '/lib/polyfill.js',
    steps: [
        {
            apply(text) {
                if (text.includes(CLAIMS_EARLY_MARK)) return text;
                const code = ownFile('claims-early.js');
                return code == null ? null : `${code}\n${text}`;
            },
        },
    ],
};

// 확장 나중에 켜기: /scripts/extensions.js 안에 들어가 확장마다 켜는 데 걸린 시간을 적고, 고른 확장은 화면이 뜬 뒤에 켬.
// 글로 바꿔 끼우므로(toString) 이 함수는 넘겨받은 host 와 브라우저 것만 씀. 시간 적기는 늘, 미루기는 breeze 설정에서 고른 것만
export function extensionLater(host) {
    const rows = [], marks = {}, waiting = [], held = new Set();
    const now = () => performance.now();
    const settings = () => host.settings().breeze;
    // breeze 가 꺼졌거나 없으면 고를 화면도 없으므로 미루지 않음(폴더 이름은 바뀔 수 있어 manifest 의 함수 이름으로 찾음)
    const isBreeze = (manifest) => manifest?.generate_interceptor === 'breezeGenerateInterceptor';
    const enabledEntries = () => Object.entries(host.manifests()).filter(([name]) => !host.settings().disabledExtensions?.includes(name));
    const breezeOn = () => enabledEntries().some(([, manifest]) => isBreeze(manifest));
    /** 미룰 수 없는 까닭: 'breeze' 이 확장 | 'core' 기본 확장 | 'needed' 다른 확장이 필요로 함 | null 미룰 수 있음.
     *  보내는 글을 바꾸는 확장(generate_interceptor)은 막지 않음: 같은 일을 이벤트로 하는 확장은
     *  manifest 로 알 수 없어 그쪽만 고를 수 있었음. 켜지기 전에 보낸 답에 그 확장 몫이 빠질 뿐 오류는 없음(실리태번은 없는 함수를 건너뜀) */
    function fixed(name) {
        const manifest = host.manifests()[name];
        if (isBreeze(manifest)) return 'breeze';
        if (!name.startsWith('third-party/')) return 'core';
        return enabledEntries().some(([, other]) => Array.isArray(other.dependencies) && other.dependencies.includes(name)) ? 'needed' : null;
    }
    // 끝은 그다음 타이머 차례에 적음: 확장 대부분의 초기화(jQuery(() => …))가 파일을 읽은 바로 뒤 타이머로 돌아 다음 확장 몫으로 찍히지 않게
    function begin(name, later = false) {
        const row = { name, later, start: now(), loaded: null, end: null };
        rows.push(row);
        return row;
    }
    function end(row) {
        row.loaded = now();
        setTimeout(() => { row.end ??= now(); });
    }

    // 나중에 켠 확장은 그사이 열린 채팅의 '채팅 열림'을 못 받음 → 새로 건 처리기에만 한 번 알림
    const { eventSource, event_types } = host;
    const listeners = () => eventSource.events[event_types.CHAT_CHANGED] || [];
    let known = new Set(), chat = null;
    const onChat = (id) => { chat = id; known = new Set(listeners()); };
    async function tellChat() {
        for (const listener of [...listeners()]) {
            if (known.has(listener)) continue;
            known.add(listener);
            if (!chat || host.chatId() !== chat) continue;
            try { await listener.call(eventSource, chat); } catch (error) { console.error('[Breeze] 나중에 켠 확장에 열린 채팅 알리기', error); }
        }
    }
    // 파일은 한꺼번에 받고(host.loadFiles), 켜는 것은 실리태번이 켜는 차례 그대로 이어서 함.
    // 하나를 다 켠 뒤 다음 것을 받으면 확장마다 받는 시간이 쌓이고, 버튼이 하나씩 띄엄띄엄 나타남
    async function run() {
        known = new Set(listeners());
        const jobs = waiting.splice(0).map(job => ({ ...job, row: begin(job.name, true) }));
        const tell = (done) => {
            try { report.onProgress?.({ done, total: jobs.length, failed: jobs.filter(job => job.row.failed).map(job => titleOf(job.name)) }); } catch (error) { console.error('[Breeze] 미룬 확장 켜는 중 알리기', error); }
        };
        tell(0);
        // 옮긴 글(언어 파일)은 확장 코드가 돌자마자 쓰므로 먼저 다 받음
        await Promise.all(jobs.map(({ name, manifest }) => host.locale(name, manifest).catch(() => {})));
        for (const job of jobs) {
            job.loaded = host.loadFiles(job.name, job.manifest, job.style);
            job.loaded.catch(() => {});   // 실패는 제 차례에 아래에서 다룸
        }
        for (const [i, { name, manifest, row, loaded }] of jobs.entries()) {
            try {
                await loaded;
                await host.activate(name);
            } catch (error) {
                row.failed = true;
                host.failed(name, manifest, error);
            }
            end(row);
            await new Promise(done => setTimeout(done));
            await tellChat();
            if (i === jobs.length - 1) marks.laterDone = now();
            tell(i + 1);
        }
        for (const ms of [1000, 3000]) setTimeout(tellChat, ms);   // 파일을 더 읽은 뒤 처리기를 거는 확장
    }
    // 준비 알림(APP_READY)이 다 돈 뒤에 켜기 시작함. 실리태번은 처리기를 하나씩 기다리며 부르고, 뒤늦게 건 처리기에 바로 알리는 값은 다 부른 뒤에야 적음.
    // 알림이 도는 중에 켠 확장은 준비 알림을 끝내 못 받아 요술봉 메뉴 줄과 설정 칸을 만들지 않았음.
    // 1분이 지나도 안 끝나면(어느 처리기가 멈춤) 그 값을 실리태번이 적을 것과 똑같이 먼저 적고 켬: 그 뒤에 건 처리기는 실리태번이 바로 불러 줌
    const READY_WAIT_MS = host.readyWaitMs ?? 60000;
    const readyTold = () => !(eventSource.autoFireLastArgs instanceof Map) || eventSource.autoFireLastArgs.has(event_types.APP_READY);
    function runAfterReady() {
        if (readyTold()) {
            run();
            return;
        }
        if (now() - marks.ready > READY_WAIT_MS) {
            eventSource.autoFireLastArgs.set(event_types.APP_READY, []);
            run();
            return;
        }
        setTimeout(runAfterReady, 50);
    }
    /** 미룰 확장이면 CSS 만 제자리에 넣고 true. 실리태번이 확장을 다시 훑을 때(Extras 연결)도 두 번 켜지지 않게 계속 true */
    function hold(name, manifest) {
        if (held.has(name)) return true;
        if (marks.ready != null) return false;
        const s = settings();
        if (!s?.enabled?.extension_later || !s.options?.extension_later?.names?.includes(name) || fixed(name) || !breezeOn()) return false;
        held.add(name);
        const style = host.style(name, manifest);
        style.catch(() => {});   // 실패는 켤 때(load) 다룸
        waiting.push({ name, manifest, style });
        return true;
    }
    function loop(phase) {
        if (marks.ready != null) return;
        marks[phase] ??= now();
        if (phase !== 'done') return;
        // 마지막 확장 뒤에는 실리태번이 남은 준비를 곧바로 이어서 하므로 그 몫을 빼고 적음
        const last = rows.at(-1);
        if (last) last.end ??= last.loaded;
    }
    eventSource.on(event_types.CHAT_CHANGED, onChat);
    const onReady = () => {
        if (marks.ready != null) return;
        marks.ready = now();
        if (waiting.length) setTimeout(runAfterReady);
        else eventSource.removeListener(event_types.CHAT_CHANGED, onChat);
    };
    eventSource.on(event_types.APP_READY, onReady);

    const titleOf = (name) => host.manifests()[name]?.display_name || name.replace('third-party/', '');
    // report.onProgress: 미룬 확장을 켜는 동안 몇 개째인지 받는 쪽(features/extension_later.js)이 넣어 둠
    const report = () => {
        let before = 0;
        const list = rows.map((row) => {
            const until = row.end ?? now(), ms = Math.max(0, until - Math.max(row.start, before));
            before = Math.max(before, until);
            return { name: row.name, title: titleOf(row.name), ms, later: row.later, failed: !!row.failed, fixed: fixed(row.name) };
        });
        return { list, marks: { ...marks }, waiting: waiting.length };
    };
    globalThis.__breezeExtensionTimes = report;
    return { hold, begin, end, loop };
}
const EXTENSION_LATER_PATCH = {
    feature: 'extension_later',
    url: '/scripts/extensions.js',
    steps: [
        {
            find: 'async function activateExtensions() {\n    extensionLoadErrors.clear();\n',
            replace: `${extensionLater.toString()}
let breezeLater = null;
const getBreezeLater = () => (breezeLater ??= extensionLater({
    eventSource, event_types,
    settings: () => extension_settings,
    manifests: () => manifests,
    chatId: () => getContext().chatId,
    style: addExtensionStyle,
    // addExtensionScript 는 async 라 받는 대로 돎. async 를 끄면 한꺼번에 받으면서도 넣은 차례대로 돎
    async loadFiles(name, manifest, style) {
        const script = new Promise((resolve, reject) => {
            if (!manifest.js) return resolve();
            const el = document.createElement('script');
            Object.assign(el, { id: sanitizeSelector(\`\${name}-js\`), type: 'module', async: false, src: \`/scripts/extensions/\${name}/\${manifest.js}\`, onload: resolve, onerror: reject });
            document.body.appendChild(el);
        });
        await Promise.all([script, style]);
    },
    locale: addExtensionLocale,
    async activate(name) {
        activeExtensions.add(name);
        await callExtensionHook(name, 'activate');
    },
    failed(name, manifest, err) {
        console.log('Could not activate extension', name, err);
        extensionLoadErrors.add(t\`Extension "\${manifest.display_name || name}" failed to load: \${err}\`);
        $('#extensions_details').addClass('warning');
    },
}));

async function activateExtensions() {
    extensionLoadErrors.clear();
    getBreezeLater().loop('start');
`,
        },
        {
            find: "            try {\n                console.debug('Activating extension', name);\n",
            replace: "            if (breezeLater.hold(name, manifest)) continue;\n            const breezeRow = breezeLater.begin(name);\n            try {\n                console.debug('Activating extension', name);\n",
        },
        {
            find: '                promises.push(promise);\n            } catch (error) {\n                console.error(\'Could not activate extension\', name, error);\n            }\n',
            replace: '                promises.push(promise);\n            } catch (error) {\n                console.error(\'Could not activate extension\', name, error);\n            }\n            breezeLater.end(breezeRow);\n',
        },
        {
            find: '    await Promise.allSettled(promises);\n    $(\'#extensions_details\').toggleClass(\'warning\', extensionLoadErrors.size > 0);\n',
            replace: '    breezeLater.loop(\'done\');\n    await Promise.allSettled(promises);\n    $(\'#extensions_details\').toggleClass(\'warning\', extensionLoadErrors.size > 0);\n',
        },
    ],
};

export const CLIENT_PATCHES = [
    CLAIMS_EARLY_PATCH,
    EXTENSION_LATER_PATCH,
    SHARED_CONTEXT_PATCH,
    // 메시지 꾸미기 훅(MessageFormatter)의 목록을 읽고, 메시지 하나를 그릴 때 훅을 건너뛸 자리. 실리태번은 훅 목록을 밖에서 못 보게 막아 둠.
    // 메시지별 정규식 유지가 씀: 글만 보고 저장해 둔 모양을 내주는 훅이 다른 프리셋으로 그릴 메시지에 옛 모양을 내주면 그 메시지에서만 건너뜀
    {
        feature: 'format_hooks',
        url: '/scripts/message-formatter.js',
        steps: [
            {
                find: '        this.#hooks.get(stage).push({ fn, order });\n    }\n',
                replace: `        this.#hooks.get(stage).push({ fn, order });
    }

    /** breeze: registered hooks, as [{ stage, fn, order }] (a copy) */
    breezeHooks() {
        return [...this.#hooks].flatMap(([stage, list]) => list.map(h => ({ stage, fn: h.fn, order: h.order })));
    }
`,
            },
            {
                find: '        const sorted = bucket.slice().sort((a, b) => a.order - b.order);\n        for (const { fn } of sorted) {\n            try {\n',
                replace: `        const sorted = bucket.slice().sort((a, b) => a.order - b.order);
        const breezeSkip = globalThis[Symbol.for('breeze.formatHookSkip')];
        for (const { fn } of sorted) {
            try {
                if (typeof breezeSkip === 'function' && breezeSkip(fn, stage, ctx)) continue;
            } catch (e) {
                console.error('[MessageFormatter] breeze hook skip failed', e);
            }
            try {
`,
            },
        ],
    },
    // body:has(X) 형식 규칙은 그 규칙이 처음 따져질 때 body 에 표시가 붙어 새로고침까지 화면 전체를 자주 다시 계산하게 함.
    // 확장 스타일이 붙기 전에 돌아야 해서 페이지의 첫 스크립트 맨 앞에 붙임(코드는 light-has.js)
    // breeze 모양 먼저(추론 칸 · 확장 창 · 로딩 화면)도 같은 코드가 같은 훑기에서 함: 여러 기능이 켜져도 코드는 한 번만 넣고, 맨 앞에 켜진 일 표시만 더함
    earlyStylesPatch('light_has', 'has'),
    earlyStylesPatch('own_reasoning', 'reasoning'),
    earlyStylesPatch('own_extensions', 'extensions'),
    earlyStylesPatch('own_splash', 'splash'),
    PAINT_FIRST_PATCH,
    {
        feature: 'lazy_load',
        url: '/script.js',
        steps: [
            {
                find: "        headers: getRequestHeaders(),\n        body: JSON.stringify({}),\n        cache: 'no-cache',",
                replace: "        headers: getRequestHeaders(),\n        // 테마 · 프리셋은 지금 것만 내용째 받고 나머지는 쓸 때 받음\n        body: JSON.stringify({ lazyThemes: true, lazyPresets: true }),\n        cache: 'no-cache',",
            },
        ],
    },
    {
        feature: 'lazy_load',
        url: '/scripts/openai.js',
        steps: [
            {
                find: '    openai_settings = data.openai_settings;\n    openai_settings.forEach(function (item, i) {\n',
                replace: `    openai_settings = data.openai_settings;
    // 서버가 표시만 내려 준 프리셋은 누가 처음 읽을 때 받아 그 자리에 채움.
    // 읽는 쪽(본체 · 확장)은 예전처럼 openai_settings[번호] 를 바로 쓰면 됨 — 기다리는 코드로 바꿀 수 없는 곳이 많아 받기는 동기 요청
    const lazyPresetNames = [...openai_setting_names];
    openai_settings.forEach(function (item, i) {
`,
            },
            {
                find: '    openai_settings.forEach(function (item, i) {\n        openai_settings[i] = JSON.parse(item);\n    });\n',
                replace: `    openai_settings.forEach(function (item, i) {
        const parsed = JSON.parse(item);
        if (!parsed?.__lazyPreset) { openai_settings[i] = parsed; return; }
        const fill = (value) => Object.defineProperty(openai_settings, i, { value, writable: true, configurable: true, enumerable: true });
        Object.defineProperty(openai_settings, i, {
            configurable: true,
            enumerable: true,
            get() {
                // 받기 전에 이름을 바꾼 프리셋은 지금 이름으로 물음(처음 이름으로는 파일이 없음)
                const name = Object.keys(openai_setting_names).find(key => openai_setting_names[key] === i) ?? lazyPresetNames[i];
                const xhr = new XMLHttpRequest();
                xhr.open('POST', '/api/settings/get-preset', false);
                for (const [k, v] of Object.entries(getRequestHeaders())) xhr.setRequestHeader(k, v);
                xhr.send(JSON.stringify({ name }));
                if (xhr.status !== 200) throw new Error(\`Could not load preset "\${name}" (\${xhr.status})\`);
                const value = JSON.parse(xhr.responseText);
                fill(value);
                return value;
            },
            set: fill,
        });
    });
`,
            },
        ],
    },
    {
        feature: 'lazy_load',
        url: '/scripts/power-user.js',
        steps: [
            {
                find: '\nfunction applyTheme(name) {\n',
                replace: `
// 켤 때 이름만 받은 테마는 고를 때 파일을 받아 채운 뒤 적용
const lazyThemeLoads = new Map();
function loadLazyTheme(theme) {
    if (!lazyThemeLoads.has(theme.name)) {
        lazyThemeLoads.set(theme.name, fetch('/api/themes/get', { method: 'POST', headers: getRequestHeaders(), body: JSON.stringify({ file: theme.__lazyFile }) })
            .then(r => { if (!r.ok) throw new Error(\`theme \${r.status}\`); return r.json(); })
            .then(full => { delete theme.__lazyFile; Object.assign(theme, full); return theme; })
            .catch(err => { lazyThemeLoads.delete(theme.name); console.error('Theme load failed', theme.name, err); toastr.error(\`테마를 불러오지 못했어요: \${theme.name}\`); return null; }));
    }
    return lazyThemeLoads.get(theme.name);
}

function applyTheme(name) {
`,
            },
            {
                find: '    if (!theme) {\n        return;\n',
                replace: `    if (!theme) {
        return;
    }

    if (theme.__lazyFile) {
        loadLazyTheme(theme).then(full => { if (full && power_user.theme === name) { applyTheme(name); saveSettingsDebounced(); } });
        return;
`,
            },
        ],
    },
    {
        feature: 'regex_hook',
        url: '/scripts/extensions/regex/engine.js',
        steps: [
            {
                find: '        this.#cache.clear();\n    }\n}\n\n',
                replace: `        this.#cache.clear();
    }
}

/** @type {((scripts: RegexScript[], rawString: string, placement: number, options: object) => RegexScript[]|null|undefined)|null} */
let regexScriptsProvider = null;

/**
 * Lets an extension replace the script list used by getRegexedString.
 * @param {typeof regexScriptsProvider} fn Provider, or null to remove
 */
export function setRegexScriptsProvider(fn) {
    regexScriptsProvider = typeof fn === 'function' ? fn : null;
}

/** @type {((script: RegexScript, before: string, after: string, placement: number) => void)|null} */
let regexResultObserver = null;
const REGEX_RESULT_WIRED = false;

/**
 * Lets an extension see each script run on text that is saved (not display-only, not prompt-only).
 * @param {typeof regexResultObserver} fn Observer, or null to remove
 * @returns {boolean} Whether the call site was wired in this SillyTavern version
 */
export function setRegexResultObserver(fn) {
    regexResultObserver = typeof fn === 'function' ? fn : null;
    return REGEX_RESULT_WIRED;
}

`,
            },
            {
                find: '\n    const allRegex = getRegexScripts({ allowedOnly: true });\n    allRegex.forEach((script) => {\n',
                replace: `
    let allRegex = getRegexScripts({ allowedOnly: true });
    // An extension may swap the list per message
    if (regexScriptsProvider) {
        try {
            allRegex = regexScriptsProvider(allRegex, rawString, placement, { isMarkdown, isPrompt, isEdit, depth }) ?? allRegex;
        } catch (error) {
            console.error('getRegexedString: regex scripts provider failed', error);
        }
    }
    allRegex.forEach((script) => {
`,
            },
            // 저장되는 글에 정규식이 돈 결과를 알려 주는 자리. 정규식 엔진 함수를 감싸지 않아도 되게 해서, 그 함수를 감싸는 다른 확장과 겹치지 않음.
            // 이 자리만 못 찾으면(다른 실리태번 버전) 이 조각만 건너뛰고 앞 조각은 그대로: 브라우저 쪽은 설정 함수가 false 를 돌려줘서 안다
            {
                apply(text) {
                    const call = '                finalString = runRegexScript(script, finalString, { characterOverride });\n';
                    const wired = 'const REGEX_RESULT_WIRED = false;';
                    if (!text.includes(call) || !text.includes(wired)) return text;
                    return text.replace(wired, () => 'const REGEX_RESULT_WIRED = true;').replace(call, () => `                const before = finalString;
${call}                if (regexResultObserver && !isMarkdown && !isPrompt) {
                    try {
                        regexResultObserver(script, before, finalString, placement);
                    } catch (error) {
                        console.error('getRegexedString: regex result observer failed', error);
                    }
                }
`);
                },
            },
        ],
    },
    // 채팅을 열 때마다 오른쪽 캐릭터 칸을 다시 고르며 칸 바꾸는 움직임을 돌리는데, 칸이 닫혀 있어도 돌아
    // 그때마다 화면 전체 배치를 다시 계산했음. 칸이 닫혀 있으면 움직임(시작할 때 배치를 강제로 다시 계산함)은 건너뛰고 투명도만 맞춤
    {
        feature: 'light_chat_open',
        url: '/script.js',
        steps: [
            {
                find: "    $('#result_info').toggle(selectedMenuId === 'rm_ch_create_block');\n    document.querySelectorAll('#right-nav-panel .right_menu').forEach((menu) => {",
                replace: "    $('#result_info').css('display', selectedMenuId === 'rm_ch_create_block' ? '' : 'none');\n    const rightShown = !!document.getElementById('right-nav-panel')?.matches('.openDrawer, .pinnedOpen');\n    document.querySelectorAll('#right-nav-panel .right_menu').forEach((menu) => {",
            },
            {
                find: "            $(menu).css('display', mode);\n            $(menu).css('opacity', 0.0);\n",
                replace: "            $(menu).css('display', mode);\n            if (!rightShown) { menu.style.opacity = '1'; return; }\n            $(menu).css('opacity', 0.0);\n",
            },
        ],
    },
    // 남의 확장 파일에 끼우는 조각은 따로 둔 파일. 같은 자리에 그대로 펼침(같은 파일 조각끼리 차례가 뜻을 가짐)
    ...THIRD_PARTY_PATCHES,
    // 실리태번은 켤 때 설정 묶음(프리셋 · 테마 · 빠른 답장 세트 등)을 한 번 받는데, 기본 확장인 빠른 답장이 자기 세트를 얻으려고 같은 묶음을 통째로 한 번 더 받음.
    // 프리셋이 많으면 그 한 번이 수십 MB 라 켜질 때 2초쯤 더 걸림(쓸 때만 불러오기를 켜도 이 요청은 전부 내용째 받음).
    // → 처음 받은 묶음의 빠른 답장 세트를 잠깐 맡아 두었다가 빠른 답장이 한 번 가져가게 함. 두 파일 중 한쪽만 끼워져도 안 깨지게 import 대신 전역 칸으로 넘김.
    // 이미 같은 고침이 파일에 들어 있으면(표시 글자) 건드리지 않음
    {
        feature: 'settings_once',
        url: '/script.js',
        steps: [
            {
                apply(text) {
                    if (text.includes('takeStartupQuickReplyPresets')) return text;
                    const find = "    const data = await response.json();\n    if (data.result != 'file not find' && data.settings) {";
                    if (!text.includes(find)) return null;
                    return text.replace(find, () => "    const data = await response.json();\n    globalThis.__startupQuickReplyPresets = Array.isArray(data.quickReplyPresets) ? data.quickReplyPresets : null;\n    if (data.result != 'file not find' && data.settings) {");
                },
            },
        ],
    },
    {
        feature: 'settings_once',
        url: '/scripts/extensions/quick-reply/index.js',
        steps: [
            {
                apply(text) {
                    if (text.includes('takeStartupQuickReplyPresets')) return text;
                    const find = "const loadSets = async () => {\n    const response = await fetch('/api/settings/get', {";
                    if (!text.includes(find)) return null;
                    return text.replace(find, () => "const loadSets = async () => {\n    const startupSets = globalThis.__startupQuickReplyPresets;\n    globalThis.__startupQuickReplyPresets = null;\n    const response = Array.isArray(startupSets) ? { ok: true, json: async () => ({ quickReplyPresets: startupSets }) } : await fetch('/api/settings/get', {");
                },
            },
        ],
    },
];

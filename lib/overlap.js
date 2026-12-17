// 겹침 판정 모음: 기능마다 따로 짜던 '언제 볼지'와 '미리 띄운 표시 지우기'를 한곳에서 맡음.
// 기능은 무엇을 볼지만 적는다. 이 도구가 맡는 것:
//   - 확장이 다 켜진 뒤('확장 나중에 켜기'로 미룬 확장까지, lib/util.js whenExtensionsOn) 한 번 보기
//   - CSS 규칙만으로 창을 열기 전에 미리 보기, 테마 CSS 가 바뀌면 다시 보기
//   - 미리 짐작해 띄운 '쉬는 중'을, 짐작이 빗나가면 지우고 실제 판정이 나오면 그 판정에 넘기기
//   - 새로고침 없이 못 끄는 기능이, 미룬 확장 중에 같은 일을 하는 것이 있으면 그것이 켜질 때까지 기다리기
//   - 기능을 끌 때 기다리던 것을 모두 떼기
// 따로 짜던 때 생긴 버그: 받침으로 빌려 켠 기능의 표시가 빌린 쪽 줄을 덮어씀, 주인 찾기보다 판정이 먼저 돎, 정해 둔 10초 뒤나 3초 뒤 한 번만 봐서 미룬 확장을 놓침
import { onThemeCss } from './theme-css.js';
import { whenExtensionsOn, laterPending } from './util.js';
import { styledRule, isCoreOrBuiltIn } from './who.js';

/** place 부터 html 까지 껍데기(태그와 속성만)를 본뜬 떼어 낸 나무 끝에 make() 가 만든 칸을 단다. [data-probe] 표시 칸이 시험 칸.
 *  화면에는 아무것도 붙이지 않아 다른 확장의 감시가 움직이지 않음 */
export function shellProbe(place, make) {
    const chain = [];
    for (let n = place; n; n = n.parentElement) chain.unshift(n.cloneNode(false));
    if (!chain.length) return null;
    for (let i = 1; i < chain.length; i++) chain[i - 1].append(chain[i]);
    const made = make();
    chain.at(-1).append(made);
    return made.querySelector?.('[data-probe]') || made;
}

/** 안으로 이어지는 칸들(class 하나에 div 하나)을 만듦. tag 를 주면 맨 안쪽에 그 태그 칸(class 없음)을 하나 더 달아 그것이 시험 칸, 아니면 맨 안쪽 div 가 시험 칸 */
export function nested(classes, tag = null) {
    const els = [].concat(classes).map((c) => { const el = document.createElement('div'); if (c) el.className = c; return el; });
    if (tag) els.push(document.createElement(tag));
    for (let i = 1; i < els.length; i++) els[i - 1].append(els[i]);
    els.at(-1).dataset.probe = '1';
    return els[0];
}

const AGAIN_MS = [3000, 15000];   // 다시 보기(again): 앱 준비 뒤 늦게 자리를 잡는 확장 몫

/** 미룬 확장 중에 아직 안 켜진 것들의 manifest(못 읽은 것은 뺌) */
async function laterManifests() {
    if (!laterPending()) return [];
    const names = (globalThis.__breezeExtensionTimes?.().list || []).filter(x => x.later).map(x => x.name);
    const got = await Promise.all(names.map(n => fetch(`/scripts/extensions/${n}/manifest.json`).then(r => (r.ok ? r.json() : null)).catch(() => null)));
    return got.filter(Boolean);
}

/**
 * 한 기능의 겹침 판정. api: 그 기능 api(ctx 를 씀), rest: 표시를 보낼 곳(기본은 api.rest. 받침으로 빌려 켠 기능은 자기 줄로만 보내게 바꿈)
 * 돌려주는 것:
 *   css(spec, info): 확장이 다 켜진 뒤와 테마 CSS 가 바뀔 때, spec.place 밑에 spec.make() 칸이 생기면 남의 CSS 규칙이 spec.prop 을
 *       spec.test 에 맞게 거는지 봄. 걸면 rest('same', info(who)), 빠지면 미리 띄운 것만 지움. spec.when() 이 거짓이면(칸이 이미 있음) 안 봄
 *   settled(): 실제 칸으로 판정했음(그 뒤 표시는 기능이 띄운 것이라 미리 보기가 지우지 않음)
 *   dropGuess(): 실제로 보니 겹치지 않음. 미리 띄운 표시가 있으면 지움
 *   later(fn): 확장이 다 켜진 뒤 fn 한 번
 *   again(fn): 처음 몇 초 사이(AGAIN_MS)와 확장이 다 켜진 뒤 한 번씩, 테마 CSS 가 바뀔 때마다(부르면 바로 한 번도) fn. 늦게 켜진 확장이나 테마가 칸을 바꿨는지 다시 볼 때(lib/claims.js)
 *   waitFor(test): 미룬 확장 중에 manifest 가 test 에 맞는 것이 있으면 다 켜질 때까지 기다림(없으면 바로)
 *   stop(): 기다리던 것을 모두 떼고 짐작도 잊음
 */
export function overlapFor(api, rest = (kind, info) => api?.rest?.(kind, info)) {
    const offs = [];
    let guessed = false;
    const dropGuess = () => { if (guessed) { guessed = false; rest(null); } };
    // ctx 가 없는 api(시험의 가짜 등)면 확장이 다 켜지길 기다리지 않음
    const later = (fn) => { const ctx = api?.ctx?.(); if (ctx) offs.push(whenExtensionsOn(ctx, fn)); };
    return {
        css(spec, info) {
            let off = false, run = 0;
            const look = async () => {
                const my = ++run;
                const place = document.querySelector(spec.place);
                if (!place || (spec.when && !spec.when())) { if (!off) dropGuess(); return; }
                const el = shellProbe(place, spec.make);
                const who = el ? await styledRule(el, spec.prop, spec.test).catch(() => null) : null;
                if (off || my !== run) return;
                if (who && !isCoreOrBuiltIn(who)) { guessed = true; rest('same', info(who)); } else dropGuess();
            };
            let offCss = null;
            later(() => { if (!off) offCss = onThemeCss(() => setTimeout(look, 0)); });
            offs.push(() => { off = true; offCss?.(); });
        },
        again(fn) {
            const timers = AGAIN_MS.map(ms => setTimeout(fn, ms));
            offs.push(() => timers.forEach(clearTimeout));
            later(fn);
            offs.push(onThemeCss(() => setTimeout(fn, 0)));
        },
        settled() { guessed = false; },
        dropGuess,
        later,
        async waitFor(test) {
            if ((await laterManifests()).some(test)) await new Promise(done => later(done));
        },
        stop() { offs.splice(0).forEach(f => f()); guessed = false; },
    };
}

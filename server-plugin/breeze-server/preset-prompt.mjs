// 프리셋 파일의 프롬프트 하나만 바꾸기: 화면이 프리셋 파일 전체를 받았다가 다시 올리면 오가는 양이 파일 크기의 두 배라,
// 화면은 프롬프트 하나와 새 프롬프트의 순서 자리만 보내고 서버가 파일을 읽어 그 한 개만 바꿔 넣는다.
// 연결 값(주소 · 모델 · 프록시) · 토글 켜짐 · 순서는 파일에 있던 그대로. 새 프롬프트는 파일 순서에 없으면 목록에서 사라지므로
// 그때만 화면 순서에서 바로 앞에 있던 프롬프트 뒤에(없으면 끝에) 한 줄 더한다.
// 쓰기는 본체 프리셋 라우터(presets.js)에 저장 요청으로 넘긴다: 같은 사용자 폴더 · 같은 글 꼴(4칸 들여쓰기)로 쓰이고,
// 그 라우터 앞에 끼운 처리(프리셋 사본)도 화면에서 저장할 때와 똑같이 거친다.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

let presetsRouter = null, sanitize = null;

// 새 프롬프트의 순서 줄. places = 화면 순서마다 { character_id, before: 바로 앞 프롬프트 id, entry: 그 순서 줄 }
export function addOrderEntries(file, id, places) {
    for (const place of places ?? []) {
        const target = file.prompt_order?.find(x => String(x.character_id) === String(place?.character_id));
        if (!place?.entry || !target?.order || target.order.some(x => x.identifier === id)) continue;
        const after = place.before ? target.order.findIndex(x => x.identifier === place.before) : -1;
        target.order.splice(after < 0 ? target.order.length : after + 1, 0, structuredClone(place.entry));
    }
}

export function putPrompt(file, prompt, places) {
    file.prompts ??= [];
    const at = file.prompts.findIndex(x => x.identifier === prompt.identifier);
    if (at >= 0) { file.prompts[at] = structuredClone(prompt); return; }
    file.prompts.push(structuredClone(prompt));
    addOrderEntries(file, prompt.identifier, places);
}

// 본체 프리셋 라우터에 저장 요청을 그대로 넘김. 돌려받는 것은 응답 상태 번호
function saveThroughCore(user, name, preset) {
    return new Promise((resolve, reject) => {
        const req = { method: 'POST', url: '/save', originalUrl: '/api/presets/save', headers: {}, body: { apiId: 'openai', name, preset }, user };
        const res = {
            statusCode: 200,
            status(code) { this.statusCode = code; return this; },
            sendStatus(code) { this.statusCode = code; resolve(code); return this; },
            send() { resolve(this.statusCode); return this; },
        };
        presetsRouter.handle(req, res, (err) => (err ? reject(err) : resolve(404)));
    });
}

async function promptRoute(request, response) {
    const { name, prompt, places } = request.body || {};
    if (typeof name !== 'string' || !name || sanitize(name) !== name || !prompt?.identifier) return response.sendStatus(400);
    const dir = request.user?.directories?.openAI_Settings;
    if (!dir) return response.sendStatus(400);
    let file;
    try { file = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8')); } catch { return response.sendStatus(404); }
    putPrompt(file, prompt, places);
    const status = await saveThroughCore(request.user, name, file);
    if (status !== 200) return response.sendStatus(status);
    response.send({ ok: true });
}

// 본체 프리셋 라우터를 못 찾으면 주소를 두지 않음: 화면은 받기 + 저장 길로 돌아감
export async function presetPromptRoutes(router, { load, root }) {
    sanitize = createRequire(path.join(root, 'package.json'))('sanitize-filename');
    presetsRouter = (await load('src/endpoints/presets.js')).router;
    if (typeof presetsRouter?.handle !== 'function') throw new Error('프리셋 라우터를 못 찾음');
    router.post('/preset-prompt', (request, response) => {
        promptRoute(request, response).catch(e => response.status(500).send({ error: e.message }));
    });
}

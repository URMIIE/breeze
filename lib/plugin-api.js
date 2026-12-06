// breeze 서버 플러그인(breeze-server)을 부르는 한 곳. 기능마다 따로 짜던 POST 감싸기와 /status 묻기를 모았다.

export const PLUGIN_BASE = '/api/plugins/breeze-server';

const headers = () => SillyTavern.getContext().getRequestHeaders();

/** 플러그인 주소에 JSON 을 POST 한다. 응답(Response)을 그대로 돌려준다(오류 판단은 부르는 쪽이 res.ok 로) */
export function pluginPost(path, body = {}, init = {}) {
    return fetch(`${PLUGIN_BASE}/${path}`, { method: 'POST', headers: headers(), body: JSON.stringify(body), ...init });
}

/** 플러그인 주소를 GET 한다 */
export function pluginGet(path, init = {}) {
    return fetch(`${PLUGIN_BASE}/${path}`, { headers: headers(), cache: 'no-store', ...init });
}

/** /status 를 묻는다. 플러그인이 없거나 못 받으면 null */
export async function pluginStatus() {
    try {
        const res = await pluginGet('status');
        return res.ok ? await res.json() : null;
    } catch { return null; }
}

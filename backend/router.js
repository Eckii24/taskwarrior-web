// Minimal Express-like router on top of the Fetch API (used by Bun.serve).
// Unmatched requests are passed to `fallback(pathname)` (static files).
function createRouter(fallback) {
    const routes = [];
    const add = (method, pattern, handler) => routes.push({ method, pattern, handler });
    async function fetch(request) {
        const url = new URL(request.url);
        const route = routes.find((candidate) => {
            if (candidate.method !== request.method) return false;
            const expected = candidate.pattern.split('/').filter(Boolean);
            const actual = url.pathname.split('/').filter(Boolean);
            return expected.length === actual.length && expected.every((part, index) => part.startsWith(':') || part === actual[index]);
        });
        if (!route) return fallback(url.pathname);
        const expected = route.pattern.split('/').filter(Boolean);
        const actual = url.pathname.split('/').filter(Boolean);
        const params = {};
        try {
            expected.forEach((part, index) => { if (part.startsWith(':')) params[part.slice(1)] = decodeURIComponent(actual[index]); });
        } catch {
            return Response.json({ success: false, error: 'Invalid URL encoding' }, { status: 400 });
        }
        const contentType = request.headers.get('content-type') || '';
        let body = null;
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            const text = await request.text();
            const maxBytes = url.pathname === '/api/taskrc' ? 256 * 1024 : 100 * 1024;
            if (Buffer.byteLength(text) > maxBytes) return new Response('Request body too large', { status: 413 });
            if (contentType.includes('application/json')) {
                try {
                    body = text ? JSON.parse(text) : {};
                } catch {
                    return Response.json({ success: false, error: 'Invalid JSON request body' }, { status: 400 });
                }
            } else body = text;
        }
        const req = { body, params, query: Object.fromEntries(url.searchParams) };
        const res = createResponse();
        try { await route.handler(req, res); return res.response || new Response(null, { status: 204 }); }
        catch (error) { return Response.json({ success: false, error: error.message }, { status: 500 }); }
    }
    return { get: (pattern, handler) => add('GET', pattern, handler), post: (pattern, handler) => add('POST', pattern, handler), put: (pattern, handler) => add('PUT', pattern, handler), delete: (pattern, handler) => add('DELETE', pattern, handler), fetch };
}

function createResponse() {
    const state = { status: 200, headers: new Headers(), response: null };
    const result = {
        status(code) { state.status = code; return result; },
        set(name, value) { state.headers.set(name, value); return result; },
        type(value) { state.headers.set('Content-Type', value.includes('/') ? value + '; charset=utf-8' : value); return result; },
        json(value) { state.headers.set('Content-Type', 'application/json; charset=utf-8'); state.response = new Response(JSON.stringify(value), state); return result; },
        send(value) { state.response = new Response(value, state); return result; },
        get response() { return state.response; },
    };
    return result;
}

module.exports = {
    createRouter,
};

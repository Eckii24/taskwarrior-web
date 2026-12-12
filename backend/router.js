// Minimal Express-like router on top of the Fetch API (used by Bun.serve).
// Unmatched requests are passed to `fallback(pathname)` (static files).
//
// Handlers receive (req, res) with req = { body, params, query }. An error thrown by a
// handler becomes `500 { success: false, error }` (Taskwarrior's stderr when present),
// so routes only need try/catch when they answer failures differently.

const DEFAULT_MAX_BODY_BYTES = 100 * 1024;

function splitPath(pathname) {
    return pathname.split('/').filter(Boolean);
}

// Returns the route params when `segments` match the compiled pattern, else null.
function matchSegments(patternSegments, segments) {
    if (patternSegments.length !== segments.length) return null;
    const params = {};
    for (let index = 0; index < patternSegments.length; index++) {
        const part = patternSegments[index];
        if (part.startsWith(':')) params[part.slice(1)] = segments[index];
        else if (part !== segments[index]) return null;
    }
    return params;
}

function errorMessage(error) {
    return String(error?.stderr || '').trim() || error?.message || 'Internal error';
}

async function readBody(request, maxBodyBytes) {
    const text = await request.text();
    if (Buffer.byteLength(text) > maxBodyBytes) return { response: new Response('Request body too large', { status: 413 }) };
    if (!(request.headers.get('content-type') || '').includes('application/json')) return { body: text };
    try {
        return { body: text ? JSON.parse(text) : {} };
    } catch {
        return { response: Response.json({ success: false, error: 'Invalid JSON request body' }, { status: 400 }) };
    }
}

function createRouter(fallback) {
    const routes = [];
    // options: { maxBodyBytes } (default 100 KiB).
    const add = (method, pattern, handler, options = {}) => routes.push({
        method,
        segments: splitPath(pattern),
        handler,
        maxBodyBytes: options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES,
    });

    async function fetch(request) {
        const url = new URL(request.url);
        const segments = splitPath(url.pathname);
        let route = null;
        let rawParams = null;
        for (const candidate of routes) {
            if (candidate.method !== request.method) continue;
            rawParams = matchSegments(candidate.segments, segments);
            if (rawParams) { route = candidate; break; }
        }
        if (!route) return fallback(url.pathname);

        const params = {};
        try {
            for (const [key, value] of Object.entries(rawParams)) params[key] = decodeURIComponent(value);
        } catch {
            return Response.json({ success: false, error: 'Invalid URL encoding' }, { status: 400 });
        }

        let body = null;
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            const parsed = await readBody(request, route.maxBodyBytes);
            if (parsed.response) return parsed.response;
            body = parsed.body;
        }

        const req = { body, params, query: Object.fromEntries(url.searchParams) };
        const res = createResponse();
        try {
            await route.handler(req, res);
            return res.response || new Response(null, { status: 204 });
        } catch (error) {
            return Response.json({ success: false, error: errorMessage(error) }, { status: 500 });
        }
    }

    return {
        get: (pattern, handler, options) => add('GET', pattern, handler, options),
        post: (pattern, handler, options) => add('POST', pattern, handler, options),
        put: (pattern, handler, options) => add('PUT', pattern, handler, options),
        delete: (pattern, handler, options) => add('DELETE', pattern, handler, options),
        fetch,
    };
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

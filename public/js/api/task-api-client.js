// Transport layer: wraps the backend REST API.
// Every method resolves (never rejects): to the backend's JSON response, or to
// `{ success: false, error }` when the request fails (network, non-JSON answer).

const JSON_HEADERS = { 'Content-Type': 'application/json' };

function defaultFetch() {
    if (typeof fetch !== 'function') return null;
    return fetch.bind(globalThis);
}

export class TaskApiClient {
    constructor(baseUrl = '/api', fetchImpl) {
        this.baseUrl = baseUrl;
        this.fetchImpl = fetchImpl || defaultFetch();
    }

    // Returns the fetch promise (throws when fetch is unavailable).
    send(path, init) {
        if (typeof this.fetchImpl !== 'function') throw new Error('fetch is not available (cannot call backend)');
        return this.fetchImpl(`${this.baseUrl}${path}`, init);
    }

    // JSON request; `fallback` is merged into the failure result (e.g. empty lists).
    async request(path, init, fallback = {}) {
        try {
            const response = await this.send(path, init);
            return await response.json();
        } catch (error) {
            return { ...fallback, success: false, error: error.message };
        }
    }

    jsonBody(method, payload) {
        return { method, headers: JSON_HEADERS, body: JSON.stringify(payload) };
    }

    // Plain-text request: { success, text, error }.
    async requestText(path, init) {
        try {
            const response = await this.send(path, init);
            const text = await response.text();
            return response.ok ? { success: true, text } : { success: false, error: text || `HTTP ${response.status}` };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    execute(args, annotation) {
        const body = annotation === undefined ? { args } : { args, annotation };
        return this.request('/task', this.jsonBody('POST', body));
    }

    complete(token, limit = 20) {
        const query = new URLSearchParams({ token, limit: String(limit) });
        return this.request(`/complete?${query}`, { headers: { Accept: 'application/json' } }, { suggestions: [] });
    }

    getSyncStatus() { return this.request('/sync', { cache: 'no-store' }); }
    runSync() { return this.request('/sync', { method: 'POST' }); }

    getFilters() { return this.request('/filters'); }
    createFilter(payload) { return this.request('/filters', this.jsonBody('POST', payload)); }
    updateFilter(id, payload) { return this.request(`/filters/${encodeURIComponent(String(id))}`, this.jsonBody('PUT', payload)); }
    deleteFilter(id) { return this.request(`/filters/${encodeURIComponent(String(id))}`, { method: 'DELETE' }); }
    reorderFilters(ids) { return this.request('/filters/reorder', this.jsonBody('PUT', { ids })); }

    getBuiltinFilters() { return this.request('/builtin-filters'); }
    updateBuiltinFilter(key, payload) { return this.request(`/builtin-filters/${encodeURIComponent(String(key))}`, this.jsonBody('PUT', payload)); }

    getReports() { return this.request('/reports'); }
    getSettings() { return this.request('/settings'); }
    updateSettings(payload) { return this.request('/settings', this.jsonBody('PUT', payload)); }
    getProjects() { return this.request('/projects'); }

    getTaskrc() { return this.requestText('/taskrc', { cache: 'no-store' }); }
    saveTaskrc(text) {
        return this.requestText('/taskrc', { method: 'PUT', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: text });
    }
}

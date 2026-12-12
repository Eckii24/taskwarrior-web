// Transport layer: wraps the backend REST API and converts failures to `{ success: false }`.

export class TaskApiClient {
    constructor(baseUrl = '/api', fetchImpl) {
        this.baseUrl = baseUrl;

        const defaultFetch = (() => {
            if (typeof fetch !== 'function') return null;

            try {
                return fetch.bind(typeof globalThis !== 'undefined' ? globalThis : null);
            } catch {
                return fetch;
            }
        })();

        this.fetchImpl = fetchImpl || defaultFetch;
    }

    requireFetch() {
        if (typeof this.fetchImpl !== 'function') {
            throw new Error('fetch is not available (cannot call backend)');
        }
    }

    async execute(args, annotation) {
        try {
            this.requireFetch();

            const body = { args };
            if (annotation !== undefined) {
                body.annotation = annotation;
            }

            const response = await this.fetchImpl(`${this.baseUrl}/task`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            return await response.json();
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async getSyncStatus() {
        try {
            this.requireFetch();
            const response = await this.fetchImpl(`${this.baseUrl}/sync`, { cache: 'no-store' });
            return await response.json();
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async runSync() {
        try {
            this.requireFetch();
            const response = await this.fetchImpl(`${this.baseUrl}/sync`, { method: 'POST' });
            return await response.json();
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async complete(token, limit = 20) {
        try {
            this.requireFetch();

            const origin = (typeof window !== 'undefined' && window.location && window.location.origin)
                ? window.location.origin
                : 'http://localhost';

            const url = new URL(`${this.baseUrl}/complete`, origin);
            url.searchParams.set('token', token);
            url.searchParams.set('limit', String(limit));

            const response = await this.fetchImpl(url.toString(), {
                method: 'GET',
                headers: { 'Accept': 'application/json' },
            });

            return await response.json();
        } catch (error) {
            return { success: false, error: error.message, suggestions: [] };
        }
    }

    async getFilters() {
        this.requireFetch();
        const response = await this.fetchImpl(`${this.baseUrl}/filters`);
        return await response.json();
    }

    async createFilter(payload) {
        this.requireFetch();
        const response = await this.fetchImpl(`${this.baseUrl}/filters`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        return await response.json();
    }

    async updateFilter(id, payload) {
        this.requireFetch();
        const response = await this.fetchImpl(`${this.baseUrl}/filters/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        return await response.json();
    }

    async deleteFilter(id) {
        this.requireFetch();
        const response = await this.fetchImpl(`${this.baseUrl}/filters/${id}`, { method: 'DELETE' });
        return await response.json();
    }

    async reorderFilters(ids) {
        this.requireFetch();
        const response = await this.fetchImpl(`${this.baseUrl}/filters/reorder`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids }),
        });
        return await response.json();
    }

    async getBuiltinFilters() {
        this.requireFetch();
        const response = await this.fetchImpl(`${this.baseUrl}/builtin-filters`);
        return await response.json();
    }

    async getReports() {
        this.requireFetch();
        const response = await this.fetchImpl(`${this.baseUrl}/reports`);
        return await response.json();
    }

    async updateBuiltinFilter(key, payload) {
        this.requireFetch();
        const response = await this.fetchImpl(`${this.baseUrl}/builtin-filters/${encodeURIComponent(String(key))}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        return await response.json();
    }

    async getSettings() {
        this.requireFetch();
        const response = await this.fetchImpl(`${this.baseUrl}/settings`);
        return await response.json();
    }

    async updateSettings(payload) {
        this.requireFetch();
        const response = await this.fetchImpl(`${this.baseUrl}/settings`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        return await response.json();
    }

    async getProjects() {
        try {
            this.requireFetch();
            const response = await this.fetchImpl(`${this.baseUrl}/projects`);
            return await response.json();
        } catch (error) {
            return { success: false, error: error.message };
        }
    }
}

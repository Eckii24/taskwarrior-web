const { describe, expect, test } = require('bun:test');
const { TaskApiClient } = require('../../public/js/api/task-api-client.js');

const jsonResponse = (value, status = 200) => ({ ok: status < 400, status, json: async () => value, text: async () => JSON.stringify(value) });

describe('TaskApiClient', () => {
    test('sends JSON requests below the base URL', async () => {
        const calls = [];
        const client = new TaskApiClient('/base', async (url, init) => { calls.push({ url, init }); return jsonResponse({ success: true }); });

        expect(await client.updateBuiltinFilter('a b', { visible: false })).toEqual({ success: true });
        expect(calls[0].url).toBe('/base/builtin-filters/a%20b');
        expect(calls[0].init.method).toBe('PUT');
        expect(JSON.parse(calls[0].init.body)).toEqual({ visible: false });

        await client.complete('pro:', 5);
        expect(calls[1].url).toBe('/base/complete?token=pro%3A&limit=5');
    });

    test('resolves failures to { success: false } instead of rejecting', async () => {
        const offline = new TaskApiClient('/api', async () => { throw new Error('offline'); });
        expect(await offline.getFilters()).toEqual({ success: false, error: 'offline' });
        expect(await offline.complete('x')).toEqual({ success: false, error: 'offline', suggestions: [] });
        expect(await offline.getTaskrc()).toEqual({ success: false, error: 'offline' });

        const noFetch = new TaskApiClient('/api', null);
        noFetch.fetchImpl = null;
        expect((await noFetch.execute(['list'])).success).toBe(false);
    });

    test('reads the taskrc as text and reports HTTP errors', async () => {
        const ok = new TaskApiClient('/api', async () => ({ ok: true, status: 200, text: async () => 'a=b\n' }));
        expect(await ok.getTaskrc()).toEqual({ success: true, text: 'a=b\n' });

        const failing = new TaskApiClient('/api', async () => ({ ok: false, status: 500, text: async () => 'disk full' }));
        expect(await failing.saveTaskrc('x')).toEqual({ success: false, error: 'disk full' });
    });
});

const { describe, expect, test } = require('bun:test');
const { createMockBackend } = require('./mockBackend.js');
const { mountWithBackend, settle, setupUiTest, waitFor } = require('./helpers.js');

describe('UI test helpers', () => {
    setupUiTest();

    test('settle waits for chained requests and returns while a request is held open', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1 });
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        expect(vm.tasks).toHaveLength(1);
        expect(backend.state.inflight).toBe(0);

        // A refresh runs several task queries (list and planning hint): hold them all.
        const held = [];
        const release = () => held.splice(0).forEach((resolve) => resolve());
        backend.state.beforeFetch = async ({ pathname }) => {
            if (pathname === '/api/task') await new Promise((resolve) => { held.push(resolve); });
            return null;
        };
        const loading = vm.refreshCurrentPanel();
        await settle(vm);
        expect(backend.state.inflight).toBeGreaterThan(0);
        backend.state.beforeFetch = null;
        release();
        await loading;
        await settle(vm);
        expect(backend.state.inflight).toBe(0);
    });

    test('waitFor returns the truthy value or fails with the message', async () => {
        const { vm } = mountWithBackend(createMockBackend());
        expect(await waitFor(vm, () => vm.emptyMessage === 'No tasks found.' && 'loaded')).toBe('loaded');
        await expect(waitFor(vm, () => false, 'never true')).rejects.toThrow('waitFor: never true');
    });
});

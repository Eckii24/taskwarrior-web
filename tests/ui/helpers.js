// Shared helpers for the UI tests (jsdom via tests/setup.js, fetch via mockBackend.js).
const { afterAll, afterEach, beforeAll, beforeEach, jest } = require('bun:test');
const fs = require('fs');
const path = require('path');

const INDEX_HTML = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');

// Consecutive idle rounds before the app counts as settled: an answered request is
// followed by a few awaits (json(), follow-up logic) before the next request starts.
const IDLE_ROUNDS = 8;
const MAX_ROUNDS = 2000;

const mounted = [];

function loadIndexHtml() {
    return INDEX_HTML;
}

function taskArgsText(body) {
    return Array.isArray(body?.args) ? body.args.join(' ') : String(body?.args || '');
}

async function tick(vm) {
    await Promise.resolve();
    if (vm && typeof vm.$nextTick === 'function') await vm.$nextTick();
    await Promise.resolve();
}

// Runs exactly `ticks` microtask/render rounds. Only for asserting an intermediate
// state (e.g. an optimistic update before the request answers); prefer settle().
async function flushPromises(vm, ticks = 1) {
    const count = Math.max(1, Number(ticks) || 1);
    for (let i = 0; i < count; i++) await tick(vm);
}

// Waits until the app has no mock request in flight and nothing more starts, then
// renders. Requests a test deliberately holds open (deferred beforeFetch) never
// finish: settle() then returns after MAX_ROUNDS without failing.
async function settle(vm) {
    const backend = vm?.__testBackend;
    let idle = 0;
    for (let round = 0; round < MAX_ROUNDS && idle < IDLE_ROUNDS; round++) {
        await tick(vm);
        idle = backend && backend.state.inflight > 0 ? 0 : idle + 1;
    }
}

// Waits (in microtask/render rounds, independent of fake timers) until
// `condition()` is truthy and returns its value; fails with `message` otherwise.
async function waitFor(vm, condition, message = 'condition was not met') {
    for (let round = 0; round < MAX_ROUNDS; round++) {
        const value = condition();
        if (value) return value;
        await tick(vm);
    }
    throw new Error(`waitFor: ${message}`);
}

function mountWithBackend(backend) {
    const TaskwarriorWeb = require('../../public/js/index.js');
    const result = TaskwarriorWeb.mountTaskwarriorApp({ element: '#app', fetchImpl: backend.fetchImpl });
    result.vm.__testBackend = backend;
    mounted.push(result.app);
    return { vm: result.vm, app: result.app, TaskwarriorWeb };
}

function dispatchKey(el, key, opts = {}) {
    return {
        key,
        target: el,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
        ...opts,
    };
}

// Registers the common lifecycle for a UI test file: Berlin timezone (so Zulu
// timestamps are checked against local rendering), fresh DOM and URL, fake
// timers, and unmounting every app mounted by the test.
function setupUiTest() {
    const originalTz = process.env.TZ;

    beforeAll(() => {
        process.env.TZ = 'Europe/Berlin';
    });

    afterAll(() => {
        process.env.TZ = originalTz;
    });

    beforeEach(() => {
        jest.useFakeTimers();
        document.documentElement.innerHTML = loadIndexHtml();
        window.history.replaceState({}, '', 'http://localhost/');
        jest.restoreAllMocks();
    });

    afterEach(() => {
        while (mounted.length > 0) {
            try { mounted.pop().unmount(); } catch { /* already unmounted */ }
        }
        jest.runOnlyPendingTimers();
        jest.clearAllTimers();
        jest.useRealTimers();
    });
}

module.exports = {
    dispatchKey,
    flushPromises,
    loadIndexHtml,
    mountWithBackend,
    settle,
    setupUiTest,
    taskArgsText,
    waitFor,
};

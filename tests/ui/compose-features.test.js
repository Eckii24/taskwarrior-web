const { describe, expect, test } = require('bun:test');
const { composeFeatures } = require('../../public/js/lib/compose-features.js');

describe('composeFeatures', () => {
    test('merges data, computed, watch and methods of all features', () => {
        const merged = composeFeatures([
            { data: () => ({ a: 1 }), methods: { one() {} }, watch: { a() {} } },
            { data: () => ({ b: 2 }), computed: { c() {} }, methods: { two() {} } },
        ]);

        expect(merged.data()).toEqual({ a: 1, b: 2 });
        expect(Object.keys(merged.methods)).toEqual(['one', 'two']);
        expect(Object.keys(merged.computed)).toEqual(['c']);
        expect(Object.keys(merged.watch)).toEqual(['a']);
    });

    test('rejects duplicate keys across features', () => {
        expect(() => composeFeatures([{ methods: { x() {} } }, { methods: { x() {} } }])).toThrow('Duplicate methods key: x');

        const merged = composeFeatures([{ data: () => ({ x: 1 }) }, { data: () => ({ x: 2 }) }]);
        expect(() => merged.data()).toThrow('Duplicate data key: x');
    });

    test('rejects names shared by data, computed and methods', () => {
        expect(() => composeFeatures([{ computed: { x() {} } }, { methods: { x() {} } }])).toThrow('methods key x clashes with computed');
        expect(() => composeFeatures([{ methods: { x() {} } }, { computed: { x() {} } }])).toThrow('computed key x clashes with methods');

        const merged = composeFeatures([{ methods: { x() {} } }, { data: () => ({ x: 1 }) }]);
        expect(() => merged.data()).toThrow('data key x clashes with methods');
    });

    test('runs lifecycle hooks of all features in order with the instance as this', () => {
        const calls = [];
        const merged = composeFeatures([
            { mounted() { calls.push(['a', this.id]); }, beforeUnmount() { calls.push(['a-off', this.id]); } },
            { methods: { noop() {} } },
            { mounted() { calls.push(['b', this.id]); } },
        ]);

        merged.mounted.call({ id: 1 });
        merged.beforeUnmount.call({ id: 1 });
        expect(calls).toEqual([['a', 1], ['b', 1], ['a-off', 1]]);
        expect(composeFeatures([{ methods: {} }]).mounted).toBeUndefined();
    });
});

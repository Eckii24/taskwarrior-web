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
});

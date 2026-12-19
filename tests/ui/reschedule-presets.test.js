const { describe, expect, test } = require('bun:test');
const { copyPresets, presetModifications, resolvePresetValue } = require('../../public/js/lib/reschedule-presets.js');

describe('reschedule presets', () => {
    test('resolvePresetValue replaces {field} with the given base, today when empty', () => {
        expect(resolvePresetValue('{field}+1d', 'due')).toBe('due+1d');
        expect(resolvePresetValue('{field}+1d', '')).toBe('today+1d');
        expect(resolvePresetValue(' {field}+1w ', 'tomorrow')).toBe('tomorrow+1w');
        expect(resolvePresetValue('sonw', 'due')).toBe('sonw');
    });

    test('presetModifications follows each field of the task', () => {
        const task = { due: '20261224T230000Z', scheduled: '' };
        expect(presetModifications('{field}+1d', ['due', 'scheduled'], task)).toEqual(['due:due+1d', 'scheduled:today+1d']);
        expect(presetModifications('tomorrow', ['due'], undefined)).toEqual(['due:tomorrow']);
    });

    test('copyPresets returns fresh objects and falls back to the defaults', () => {
        const presets = [{ label: 'A', value: 'a' }, { label: 'B', value: 'b' }, { label: 'C', value: 'c' }];
        const copy = copyPresets(presets);
        expect(copy).toEqual(presets);
        expect(copy[0]).not.toBe(presets[0]);
        expect(copyPresets(null).map((preset) => preset.value)).toEqual(['today', 'tomorrow', 'sonw']);
        expect(copyPresets([{ label: 'A', value: 'a' }]).length).toBe(3);
    });
});

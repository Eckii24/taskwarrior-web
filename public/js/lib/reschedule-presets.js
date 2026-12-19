// Quick-pick buttons of the date toolbar, configured in the settings.
// A preset value is a Taskwarrior date expression; `{field}` stands for the
// field's current value, so `{field}+1d` moves a date one day later.

export const DEFAULT_RESCHEDULE_PRESETS = Object.freeze([
    Object.freeze({ label: 'Today', value: 'today' }),
    Object.freeze({ label: 'Tomorrow', value: 'tomorrow' }),
    Object.freeze({ label: 'Next week', value: 'sonw' }),
]);

export function copyPresets(presets) {
    const list = Array.isArray(presets) && presets.length === DEFAULT_RESCHEDULE_PRESETS.length
        ? presets
        : DEFAULT_RESCHEDULE_PRESETS;
    return list.map((preset) => ({ label: String(preset?.label ?? ''), value: String(preset?.value ?? '') }));
}

// `base` is what `{field}` refers to: a field name (Taskwarrior resolves `due+1d`
// against the stored value), a date expression, or empty for a task without that
// date, which counts from today (Taskwarrior would count from now, time included).
export function resolvePresetValue(value, base) {
    const text = String(value ?? '').trim();
    const reference = String(base ?? '').trim() || 'today';
    return text.replaceAll('{field}', reference);
}

// One modification per field, each relative to that field of `task`.
export function presetModifications(value, fields, task) {
    return fields.map((field) => `${field}:${resolvePresetValue(value, String(task?.[field] || '').trim() ? field : '')}`);
}

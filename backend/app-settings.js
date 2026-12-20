// App settings schema: defaults, validation and (de)serialization for the
// key/value rows in the `app_settings` table. Add new settings here only.

const DATE_FIELDS = ['due', 'scheduled', 'wait', 'until'];

const normalizeDateField = (value) => {
    const text = String(value ?? '').trim();
    return text === 'schedule' ? 'scheduled' : text;
};

// Each parse() returns { value } or { error }. `stored` values are strings.
const dateFieldList = {
    default: () => 'due',
    parse(raw) {
        if (typeof raw !== 'string') return { error: 'must be a comma separated string' };
        const fields = Array.from(new Set(raw.split(',').map(normalizeDateField).filter(Boolean)));
        if (fields.length === 0) return { error: 'must include at least one value' };
        if (fields.some((field) => !DATE_FIELDS.includes(field))) return { error: 'contains invalid values' };
        return { value: fields.join(',') };
    },
    serialize: (value) => value,
};

const choice = (allowed, fallback) => ({
    default: () => fallback,
    parse(raw) {
        const value = typeof fallback === 'number' ? Number(raw) : normalizeDateField(raw);
        return allowed.includes(value) ? { value } : { error: `must be one of ${allowed.join(', ')}` };
    },
    serialize: (value) => String(value),
});

// A set of choices stored comma separated ('scheduled,due'); may be empty.
const choiceList = (allowed, fallback) => ({
    default: () => fallback,
    parse(raw) {
        if (typeof raw !== 'string') return { error: 'must be a comma separated string' };
        const values = Array.from(new Set(raw.split(',').map((value) => value.trim()).filter(Boolean)));
        if (values.some((value) => !allowed.includes(value))) return { error: `may only contain ${allowed.join(', ')}` };
        return { value: allowed.filter((value) => values.includes(value)).join(',') };
    },
    serialize: (value) => value,
});

// An order of all allowed keys, stored comma separated. Unknown keys are refused;
// missing ones keep their default place at the end.
const orderList = (allowed) => ({
    default: () => allowed.join(','),
    parse(raw) {
        if (typeof raw !== 'string') return { error: 'must be a comma separated string' };
        const values = Array.from(new Set(raw.split(',').map((value) => value.trim()).filter(Boolean)));
        if (values.some((value) => !allowed.includes(value))) return { error: `may only contain ${allowed.join(', ')}` };
        return { value: [...values, ...allowed.filter((value) => !values.includes(value))].join(',') };
    },
    serialize: (value) => value,
});

// The three quick-pick buttons of the date toolbar: { label, value } where value is a
// Taskwarrior date expression and `{field}` stands for the field being changed.
const DEFAULT_RESCHEDULE_PRESETS = [
    { label: 'Today', value: 'today' },
    { label: 'Tomorrow', value: 'tomorrow' },
    { label: 'Next week', value: 'sonw' },
];

const presetList = {
    default: () => DEFAULT_RESCHEDULE_PRESETS.map((preset) => ({ ...preset })),
    parse(raw) {
        let list = raw;
        if (typeof raw === 'string') {
            try {
                list = JSON.parse(raw);
            } catch {
                return { error: 'must be a JSON list' };
            }
        }
        if (!Array.isArray(list) || list.length !== DEFAULT_RESCHEDULE_PRESETS.length) {
            return { error: `must be a list of ${DEFAULT_RESCHEDULE_PRESETS.length} presets` };
        }
        const presets = [];
        for (const entry of list) {
            if (typeof entry?.label !== 'string' || typeof entry?.value !== 'string') return { error: 'needs a label and a value per preset' };
            const label = entry.label.trim();
            const value = entry.value.trim();
            if (!label || label.length > 20) return { error: 'label must have 1 to 20 characters' };
            // One Taskwarrior argument: a date expression has no spaces.
            if (!/^\S{1,40}$/.test(value)) return { error: 'value must have 1 to 40 characters and no spaces' };
            presets.push({ label, value });
        }
        return { value: presets };
    },
    serialize: (value) => JSON.stringify(value),
};

// Local time 'HH:MM'.
const clockTime = (fallback) => ({
    default: () => fallback,
    parse(raw) {
        const value = String(raw ?? '').trim();
        return /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? { value } : { error: 'must be a time like 17:00' };
    },
    serialize: (value) => value,
});

// ISO week key ('2026-W52') or empty.
const isoWeek = {
    default: () => '',
    parse(raw) {
        const value = String(raw ?? '').trim();
        return /^(\d{4}-W\d{2})?$/.test(value) ? { value } : { error: 'must be an ISO week like 2026-W52' };
    },
    serialize: (value) => value,
};

const flag = (fallback) => ({
    default: () => fallback,
    parse(raw) {
        if (typeof raw === 'boolean') return { value: raw };
        if (raw === '1' || raw === 1) return { value: true };
        if (raw === '0' || raw === 0) return { value: false };
        return { error: 'must be a boolean' };
    },
    serialize: (value) => (value ? '1' : '0'),
});

const APP_SETTINGS = {
    reschedule_field: dateFieldList,
    reschedule_presets: presetList,
    // Planning means "when will I do it" (scheduled); due stays the deadline.
    planner_date_field: choice(DATE_FIELDS, 'scheduled'),
    planner_days: choice([5, 7], 5),
    // Week view starting on Monday, or a rolling range starting today.
    planner_start: choice(['monday', 'today'], 'monday'),
    // Tasks per day before a planner day counts as overloaded (0 = off).
    planner_capacity: choice([0, 3, 4, 5, 6, 8, 10], 0),
    completed_days: choice([7, 30, 90], 30),
    // Planning flows (docs/planning-flows.md): "close the day" hint from this time,
    // "plan the week" hint from this weekday until the week is planned.
    plan_evening_time: clockTime('17:00'),
    plan_week_day: choice(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'], 'sunday'),
    // State, not a preference: the ISO week the weekly planning last finished for.
    plan_week_done: isoWeek,
    // Month calendar: the date types it shows and the dates a drag sets.
    calendar_show: choiceList(['scheduled', 'due', 'wait', 'recurring', 'completed'], 'scheduled,due,wait'),
    calendar_move: choiceList(['scheduled', 'due', 'wait'], 'scheduled'),
    nav_search: flag(true),
    // Also hides the month (the planner's Month mode).
    nav_planner: flag(true),
    nav_completed: flag(true),
    nav_filters: flag(true),
    nav_projects: flag(true),
    // Sidebar entries below Add, top to bottom (views, built-in filters, sections).
    nav_order: orderList(['search', 'planner', 'inbox', 'today', 'next', 'all', 'completed', 'filters', 'projects']),
};

// Normalized settings from stored rows; invalid stored values fall back to defaults.
function normalizeStoredSettings(stored) {
    const settings = {};
    for (const [key, spec] of Object.entries(APP_SETTINGS)) {
        const parsed = stored[key] === undefined ? null : spec.parse(stored[key]);
        settings[key] = parsed && !parsed.error ? parsed.value : spec.default(settings);
    }
    return settings;
}

// Validates a partial update. Unknown keys are ignored.
function parseSettingsUpdate(body) {
    const values = {};
    for (const [key, spec] of Object.entries(APP_SETTINGS)) {
        if (body?.[key] === undefined) continue;
        const parsed = spec.parse(body[key]);
        if (parsed.error) return { error: `${key} ${parsed.error}` };
        values[key] = parsed.value;
    }
    return { values };
}

function readAppSettings(db) {
    const rows = db.prepare('SELECT key, value FROM app_settings').all();
    const stored = Object.fromEntries(rows.filter((row) => row?.key).map((row) => [String(row.key), row.value]));
    const settings = normalizeStoredSettings(stored);

    // Persist normalized values (e.g. legacy "schedule" -> "scheduled", missing defaults).
    const upsert = db.prepare('INSERT INTO app_settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const [key, spec] of Object.entries(APP_SETTINGS)) {
        const serialized = spec.serialize(settings[key]);
        if (stored[key] !== serialized) upsert.run(key, serialized);
    }
    return settings;
}

function writeAppSettings(db, values) {
    const upsert = db.prepare('INSERT INTO app_settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const [key, value] of Object.entries(values)) upsert.run(key, APP_SETTINGS[key].serialize(value));
}

module.exports = {
    APP_SETTINGS,
    parseSettingsUpdate,
    readAppSettings,
    writeAppSettings,
};

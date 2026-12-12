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
    // Planning means "when will I do it" (scheduled); due stays the deadline.
    planner_date_field: choice(DATE_FIELDS, 'scheduled'),
    planner_days: choice([5, 7], 5),
    // Week view starting on Monday, or a rolling range starting today.
    planner_start: choice(['monday', 'today'], 'monday'),
    // Tasks per day before a planner day counts as overloaded (0 = off).
    planner_capacity: choice([0, 3, 4, 5, 6, 8, 10], 0),
    completed_days: choice([7, 30, 90], 30),
    nav_planner: flag(true),
    nav_completed: flag(true),
    nav_projects: flag(true),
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

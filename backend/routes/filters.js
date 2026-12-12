// Settings: custom filters and built-in filters (Next/All/Today/Inbox), stored in the settings DB.
// Unexpected errors are answered by the router (500).

const MAX_ICON_LENGTH = 16;
const FILTER_COLUMNS = 'id, name, filter, icon, "order" AS "order", group_by';
const BUILTIN_COLUMNS = 'key, name, filter, visible, group_by';

function parsePositiveIntParam(rawValue) {
    const raw = String(rawValue || '');
    if (!/^\d+$/.test(raw)) return null;
    const numberValue = Number(raw);
    if (!Number.isSafeInteger(numberValue)) return null;
    return numberValue;
}

// Optional trimmed string field: { present: false } when absent or not a string.
function optionalText(body, key) {
    return typeof body?.[key] === 'string' ? { present: true, value: body[key].trim() } : { present: false };
}

// icon: absent -> { present: false }; null/blank -> null; else a short string.
function parseIcon(body) {
    if (body?.icon === undefined) return { present: false };
    if (body.icon === null) return { present: true, value: null };
    if (typeof body.icon !== 'string') return { error: 'icon must be a string' };
    const icon = body.icon.trim() || null;
    if (icon && icon.length > MAX_ICON_LENGTH) return { error: 'icon is too long' };
    return { present: true, value: icon };
}

// group_by: a string sets it ('' clears it); anything else leaves it unchanged.
function parseGroupBy(body) {
    const text = optionalText(body, 'group_by');
    return text.present ? { present: true, value: text.value || null } : { present: false };
}

function parseVisible(body) {
    if (body?.visible === undefined) return { present: false };
    const raw = body.visible;
    if (typeof raw !== 'boolean' && raw !== 0 && raw !== 1) return { error: 'visible must be a boolean' };
    return { present: true, value: raw === true || raw === 1 ? 1 : 0 };
}

const badRequest = (res, error) => res.status(400).json({ success: false, error });

function registerFilterRoutes(app, { ensureSettingsDb }) {
    app.get('/api/filters', async (_req, res) => {
        const db = await ensureSettingsDb();
        const filters = db.prepare(`SELECT ${FILTER_COLUMNS} FROM filters ORDER BY "order" ASC, id ASC`).all();
        res.json({ success: true, filters });
    });

    app.get('/api/builtin-filters', async (_req, res) => {
        const db = await ensureSettingsDb();
        const filters = db.prepare(`SELECT ${BUILTIN_COLUMNS} FROM builtin_filters ORDER BY key ASC`).all();
        res.json({ success: true, filters });
    });

    // Partial update. An empty filter is allowed (e.g. All).
    app.put('/api/builtin-filters/:key', async (req, res) => {
        const db = await ensureSettingsDb();
        const key = String(req.params.key || '').trim();
        if (!key) return badRequest(res, 'key is required');

        const existing = db.prepare(`SELECT ${BUILTIN_COLUMNS} FROM builtin_filters WHERE key = ?`).get(key);
        if (!existing) return res.status(404).json({ success: false, error: 'builtin filter not found' });

        const name = optionalText(req.body, 'name');
        const filter = optionalText(req.body, 'filter');
        const groupBy = parseGroupBy(req.body);
        const visible = parseVisible(req.body);
        if (visible.error) return badRequest(res, visible.error);
        if (name.present && !name.value) return badRequest(res, 'name must not be empty');

        const next = {
            key,
            name: name.present ? name.value : existing.name,
            filter: filter.present ? filter.value : existing.filter,
            visible: visible.present ? visible.value : existing.visible,
            group_by: groupBy.present ? groupBy.value : existing.group_by,
        };
        db.prepare('UPDATE builtin_filters SET name = ?, filter = ?, visible = ?, group_by = ?, updated_at = ? WHERE key = ?')
            .run(next.name, next.filter, next.visible, next.group_by, new Date().toISOString(), key);

        res.json({ success: true, filter: next });
    });

    app.post('/api/filters', async (req, res) => {
        const db = await ensureSettingsDb();
        const name = optionalText(req.body, 'name').value || '';
        const filter = optionalText(req.body, 'filter').value || '';
        const icon = parseIcon(req.body);
        if (icon.error) return badRequest(res, icon.error);
        if (!name) return badRequest(res, 'name is required');
        if (!filter) return badRequest(res, 'filter is required');

        const groupBy = parseGroupBy(req.body).value ?? null;
        const iconValue = icon.value ?? null;
        const maxOrderRow = db.prepare('SELECT COALESCE(MAX("order"), -1) AS maxOrder FROM filters').get();
        const order = Number(maxOrderRow?.maxOrder ?? -1) + 1;

        const info = db.prepare('INSERT INTO filters (name, filter, icon, "order", group_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
            .run(name, filter, iconValue, order, groupBy, new Date().toISOString());

        res.json({ success: true, filter: { id: info.lastInsertRowid, name, filter, icon: iconValue, order, group_by: groupBy } });
    });

    app.put('/api/filters/reorder', async (req, res) => {
        const db = await ensureSettingsDb();
        const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
        const parsedIds = ids.map((val) => Number(val)).filter((val) => Number.isFinite(val));
        if (parsedIds.length !== ids.length || parsedIds.length === 0) {
            return badRequest(res, 'ids must be a non-empty array of numbers');
        }
        if (new Set(parsedIds).size !== parsedIds.length) return badRequest(res, 'ids must be unique');

        const existingIds = new Set(db.prepare('SELECT id FROM filters').all().map((row) => row.id));
        const missing = parsedIds.find((id) => !existingIds.has(id));
        if (missing !== undefined) return res.status(404).json({ success: false, error: `filter not found: ${missing}` });

        const stmt = db.prepare('UPDATE filters SET "order" = ? WHERE id = ?');
        db.transaction(() => parsedIds.forEach((id, index) => stmt.run(index, id)))();
        res.json({ success: true });
    });

    // Partial update: only the given fields change.
    app.put('/api/filters/:id', async (req, res) => {
        const db = await ensureSettingsDb();
        const id = parsePositiveIntParam(req.params.id);
        if (id === null) return badRequest(res, 'invalid id');

        const name = optionalText(req.body, 'name');
        const filter = optionalText(req.body, 'filter');
        const hasOrder = req.body?.order !== undefined;
        const order = hasOrder ? Number(req.body.order) : null;
        if (name.present && !name.value) return badRequest(res, 'name must not be empty');
        if (filter.present && !filter.value) return badRequest(res, 'filter must not be empty');
        if (hasOrder && !Number.isFinite(order)) return badRequest(res, 'order must be a number');

        const existing = db.prepare(`SELECT ${FILTER_COLUMNS} FROM filters WHERE id = ?`).get(id);
        if (!existing) return res.status(404).json({ success: false, error: 'filter not found' });

        const icon = parseIcon(req.body);
        if (icon.error) return badRequest(res, icon.error);
        const groupBy = parseGroupBy(req.body);

        const next = {
            id,
            name: name.present ? name.value : existing.name,
            filter: filter.present ? filter.value : existing.filter,
            icon: icon.present ? icon.value : existing.icon,
            order: hasOrder ? order : existing.order,
            group_by: groupBy.present ? groupBy.value : existing.group_by,
        };
        db.prepare('UPDATE filters SET name = ?, filter = ?, icon = ?, "order" = ?, group_by = ? WHERE id = ?')
            .run(next.name, next.filter, next.icon, next.order, next.group_by, id);

        res.json({ success: true, filter: next });
    });

    app.delete('/api/filters/:id', async (req, res) => {
        const db = await ensureSettingsDb();
        const id = parsePositiveIntParam(req.params.id);
        if (id === null) return badRequest(res, 'invalid id');

        const info = db.prepare('DELETE FROM filters WHERE id = ?').run(id);
        if (info.changes === 0) return res.status(404).json({ success: false, error: 'filter not found' });
        res.json({ success: true });
    });
}

module.exports = {
    registerFilterRoutes,
};

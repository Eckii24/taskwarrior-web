function parsePositiveIntParam(rawValue) {
    const raw = String(rawValue || '');
    if (!/^\d+$/.test(raw)) return null;
    const numberValue = Number(raw);
    if (!Number.isSafeInteger(numberValue)) return null;
    return numberValue;
}

// Settings: custom filters and built-in filters (Next/All/Today), stored in settings DB.
function registerFilterRoutes(app, { ensureSettingsDb }) {
    app.get('/api/filters', async (_req, res) => {
        try {
            const db = await ensureSettingsDb();
            const filters = db.prepare('SELECT id, name, filter, icon, "order" AS "order", group_by FROM filters ORDER BY "order" ASC, id ASC').all();
            res.json({ success: true, filters });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    // Settings: built-in filters (Next/All/Today)
    app.get('/api/builtin-filters', async (_req, res) => {
        try {
            const db = await ensureSettingsDb();
            const filters = db.prepare('SELECT key, name, filter, visible, group_by FROM builtin_filters ORDER BY key ASC').all();
            res.json({ success: true, filters });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    app.put('/api/builtin-filters/:key', async (req, res) => {
        try {
            const db = await ensureSettingsDb();
            const key = String(req.params.key || '').trim();
            if (!key) {
                return res.status(400).json({ success: false, error: 'key is required' });
            }

            const existing = db.prepare('SELECT key, name, filter, visible, group_by FROM builtin_filters WHERE key = ?').get(key);
            if (!existing) {
                return res.status(404).json({ success: false, error: 'builtin filter not found' });
            }

            const hasName = typeof req.body?.name === 'string';
            const hasFilter = typeof req.body?.filter === 'string';
            const hasVisible = req.body?.visible !== undefined;
            const hasGroupBy = typeof req.body?.group_by === 'string';

            const name = hasName ? String(req.body.name).trim() : existing.name;
            const filter = hasFilter ? String(req.body.filter).trim() : existing.filter;
            const groupBy = hasGroupBy ? (String(req.body.group_by).trim() || null) : existing.group_by;

            let visible = existing.visible;
            if (hasVisible) {
                const rawVisible = req.body.visible;
                if (typeof rawVisible !== 'boolean' && rawVisible !== 0 && rawVisible !== 1) {
                    return res.status(400).json({ success: false, error: 'visible must be a boolean' });
                }
                visible = rawVisible === true || rawVisible === 1 ? 1 : 0;
            }

            if (hasName && !name) {
                return res.status(400).json({ success: false, error: 'name must not be empty' });
            }
            if (hasFilter && filter === '') {
                // Allow empty string filters (e.g. All)
            }

            const updatedAt = new Date().toISOString();
            db.prepare('UPDATE builtin_filters SET name = ?, filter = ?, visible = ?, group_by = ?, updated_at = ? WHERE key = ?')
                .run(name, filter, visible, groupBy, updatedAt, key);

            res.json({ success: true, filter: { key, name, filter, visible, group_by: groupBy } });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    app.post('/api/filters', async (req, res) => {
        try {
            const db = await ensureSettingsDb();
            const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
            const filter = typeof req.body?.filter === 'string' ? req.body.filter.trim() : '';

            let icon = null;
            if (req.body?.icon !== undefined && req.body?.icon !== null) {
                if (typeof req.body.icon !== 'string') {
                    return res.status(400).json({ success: false, error: 'icon must be a string' });
                }
                icon = req.body.icon.trim();
                if (!icon) icon = null;
                if (icon && icon.length > 16) {
                    return res.status(400).json({ success: false, error: 'icon is too long' });
                }
            }

            const groupBy = typeof req.body?.group_by === 'string' ? (req.body.group_by.trim() || null) : null;

            if (!name) {
                return res.status(400).json({ success: false, error: 'name is required' });
            }
            if (!filter) {
                return res.status(400).json({ success: false, error: 'filter is required' });
            }

            const maxOrderRow = db.prepare('SELECT COALESCE(MAX("order"), -1) AS maxOrder FROM filters').get();
            const nextOrder = Number(maxOrderRow?.maxOrder ?? -1) + 1;

            const createdAt = new Date().toISOString();
            const stmt = db.prepare('INSERT INTO filters (name, filter, icon, "order", group_by, created_at) VALUES (?, ?, ?, ?, ?, ?)');
            const info = stmt.run(name, filter, icon, nextOrder, groupBy, createdAt);

            res.json({ success: true, filter: { id: info.lastInsertRowid, name, filter, icon, order: nextOrder, group_by: groupBy } });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    app.put('/api/filters/reorder', async (req, res) => {
        try {
            const db = await ensureSettingsDb();
            const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
            const parsedIds = ids.map((val) => Number(val)).filter((val) => Number.isFinite(val));

            if (parsedIds.length !== ids.length || parsedIds.length === 0) {
                return res.status(400).json({ success: false, error: 'ids must be a non-empty array of numbers' });
            }

            const unique = new Set(parsedIds);
            if (unique.size !== parsedIds.length) {
                return res.status(400).json({ success: false, error: 'ids must be unique' });
            }

            const existingIds = db.prepare('SELECT id FROM filters').all().map((row) => row.id);
            const existingSet = new Set(existingIds);
            for (const id of parsedIds) {
                if (!existingSet.has(id)) {
                    return res.status(404).json({ success: false, error: `filter not found: ${id}` });
                }
            }

            const run = db.transaction(() => {
                const stmt = db.prepare('UPDATE filters SET "order" = ? WHERE id = ?');
                parsedIds.forEach((id, index) => {
                    stmt.run(index, id);
                });
            });

            run();
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    app.put('/api/filters/:id', async (req, res) => {
        try {
            const db = await ensureSettingsDb();
            const id = parsePositiveIntParam(req.params.id);
            if (id === null) {
                return res.status(400).json({ success: false, error: 'invalid id' });
            }

            const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
            const filter = typeof req.body?.filter === 'string' ? req.body.filter.trim() : '';
            const orderValue = req.body?.order;
            const hasOrder = orderValue !== undefined;
            const parsedOrder = hasOrder ? Number(orderValue) : null;

            if (name !== undefined && typeof req.body?.name === 'string' && name.length === 0) {
                return res.status(400).json({ success: false, error: 'name must not be empty' });
            }
            if (filter !== undefined && typeof req.body?.filter === 'string' && filter.length === 0) {
                return res.status(400).json({ success: false, error: 'filter must not be empty' });
            }
            if (hasOrder && !Number.isFinite(parsedOrder)) {
                return res.status(400).json({ success: false, error: 'order must be a number' });
            }

            const existing = db.prepare('SELECT id, name, filter, icon, "order" AS "order", group_by FROM filters WHERE id = ?').get(id);
            if (!existing) {
                return res.status(404).json({ success: false, error: 'filter not found' });
            }

            const hasIcon = req.body?.icon !== undefined;
            let icon = existing.icon;
            if (hasIcon) {
                if (req.body.icon === null) {
                    icon = null;
                } else if (typeof req.body.icon !== 'string') {
                    return res.status(400).json({ success: false, error: 'icon must be a string' });
                } else {
                    const trimmed = req.body.icon.trim();
                    icon = trimmed ? trimmed : null;
                    if (icon && icon.length > 16) {
                        return res.status(400).json({ success: false, error: 'icon is too long' });
                    }
                }
            }

            const hasGroupBy = typeof req.body?.group_by === 'string';
            const groupBy = hasGroupBy ? (req.body.group_by.trim() || null) : existing.group_by;

            const nextName = name || existing.name;
            const nextFilter = filter || existing.filter;
            const nextOrder = hasOrder ? parsedOrder : existing.order;

            db.prepare('UPDATE filters SET name = ?, filter = ?, icon = ?, "order" = ?, group_by = ? WHERE id = ?').run(nextName, nextFilter, icon, nextOrder, groupBy, id);

            res.json({ success: true, filter: { id, name: nextName, filter: nextFilter, icon, order: nextOrder, group_by: groupBy } });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    app.delete('/api/filters/:id', async (req, res) => {
        try {
            const db = await ensureSettingsDb();
            const id = parsePositiveIntParam(req.params.id);
            if (id === null) {
                return res.status(400).json({ success: false, error: 'invalid id' });
            }

            const info = db.prepare('DELETE FROM filters WHERE id = ?').run(id);
            if (info.changes === 0) {
                return res.status(404).json({ success: false, error: 'filter not found' });
            }

            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });
}

module.exports = {
    registerFilterRoutes,
};

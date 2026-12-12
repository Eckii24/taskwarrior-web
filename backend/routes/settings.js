// Settings: app-level preferences (stored in settings DB, schema in app-settings.js).
const { parseSettingsUpdate, readAppSettings, writeAppSettings } = require('../app-settings.js');

function registerSettingsRoutes(app, { ensureSettingsDb }) {
    app.get('/api/settings', async (_req, res) => {
        try {
            const db = await ensureSettingsDb();
            res.json({ success: true, settings: readAppSettings(db) });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    // Partial update: only the given keys change.
    app.put('/api/settings', async (req, res) => {
        try {
            if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
                return res.status(400).json({ success: false, error: 'settings must be an object' });
            }
            const { values, error } = parseSettingsUpdate(req.body);
            if (error) return res.status(400).json({ success: false, error });

            const db = await ensureSettingsDb();
            writeAppSettings(db, values);
            res.json({ success: true, settings: readAppSettings(db) });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });
}

module.exports = {
    registerSettingsRoutes,
};

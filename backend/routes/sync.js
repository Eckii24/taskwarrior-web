function registerSyncRoutes(app, { sync }) {
    app.get('/api/sync', async (_req, res) => {
        res.json({
            success: true,
            configured: await sync.isConfigured(),
            lastSync: sync.getLastSync(),
        });
    });

    // Manual sync. Runs even when no sync.* setting is detected; Taskwarrior reports the problem.
    app.post('/api/sync', async (_req, res) => {
        const result = await sync.runSync('manual');
        res.json({
            ...result,
            configured: await sync.isConfigured(),
            lastSync: sync.getLastSync(),
        });
    });
}

module.exports = {
    registerSyncRoutes,
};

const { completionValuesFromSuggestions, parseReportNamesFromConfigLines } = require('../completion.js');

// Unexpected errors are answered by the router (500 with Taskwarrior's stderr).
function registerCompletionRoutes(app, { cachedCompletionLines, getCompletionSuggestions }) {
    // Lightweight completion endpoint.
    // Accepts the current token under cursor (e.g. "proj:", "project:ho", "+ur", "rc.co").
    app.get('/api/complete', async (req, res) => {
        const token = typeof req.query.token === 'string' ? req.query.token : '';
        const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 20));
        const suggestions = (await getCompletionSuggestions(token)).slice(0, limit);

        res.json({
            success: true,
            token,
            suggestions,
            values: completionValuesFromSuggestions(suggestions),
        });
    });

    app.get('/api/reports', async (_req, res) => {
        const lines = await cachedCompletionLines('reports', ['rc.hooks=0', '_config'], 15000);
        res.json({ success: true, reports: parseReportNamesFromConfigLines(lines) });
    });
}

module.exports = {
    registerCompletionRoutes,
};

const { completionValuesFromSuggestions, parseReportNamesFromConfigLines } = require('../completion.js');

function registerCompletionRoutes(app, { cachedCompletionLines, getCompletionSuggestions }) {
    // Lightweight completion endpoint.
    // Accepts the current token under cursor (e.g. "proj:", "project:ho", "+ur", "rc.co").
    app.get('/api/complete', async (req, res) => {
        try {
            const token = typeof req.query.token === 'string' ? req.query.token : '';
            const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 20));

            let suggestions = await getCompletionSuggestions(token);
            suggestions = suggestions.slice(0, limit);

            res.json({
                success: true,
                token,
                suggestions,
                values: completionValuesFromSuggestions(suggestions),
            });
        } catch (error) {
            res.status(500).json({
                success: false,
                error: error.stderr || error.message,
            });
        }
    });

    app.get('/api/reports', async (_req, res) => {
        try {
            const lines = await cachedCompletionLines('reports', ['rc.hooks=0', '_config'], 15000);
            const reports = parseReportNamesFromConfigLines(lines);
            res.json({ success: true, reports });
        } catch (error) {
            res.status(500).json({
                success: false,
                error: error.stderr || error.message,
            });
        }
    });
}

module.exports = {
    registerCompletionRoutes,
};

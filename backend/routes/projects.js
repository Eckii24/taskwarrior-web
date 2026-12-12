// Projects with their number of pending tasks (for the sidebar project tree).
function countPendingByProject(tasks) {
    const counts = new Map();
    let unassigned = 0;
    for (const task of Array.isArray(tasks) ? tasks : []) {
        const project = String(task?.project || '').trim();
        if (!project) {
            unassigned += 1;
            continue;
        }
        counts.set(project, (counts.get(project) || 0) + 1);
    }
    const projects = Array.from(counts, ([name, count]) => ({ name, count }))
        .sort((a, b) => a.name.localeCompare(b.name));
    return { projects, unassigned };
}

function registerProjectRoutes(app, { execTask }) {
    app.get('/api/projects', async (_req, res) => {
        try {
            const { stdout } = await execTask(['status:pending', 'export']);
            const text = String(stdout || '').trim();
            const tasks = text ? JSON.parse(text) : [];
            res.json({ success: true, ...countPendingByProject(tasks) });
        } catch (error) {
            res.status(500).json({ success: false, error: error.stderr || error.message });
        }
    });
}

module.exports = {
    countPendingByProject,
    registerProjectRoutes,
};

const { randomUUID } = require('crypto');
const fs = require('fs/promises');
const path = require('path');

const { ensureTaskrcExists } = require('../taskwarrior.js');

const MAX_TASKRC_BYTES = 256 * 1024;

function registerTaskrcRoutes(app, { taskrcPath, taskdataPath, onTaskrcSaved = () => {} }) {
    // Retrieve the full taskrc as plain text
    app.get('/api/taskrc', async (_req, res) => {
        try {
            await ensureTaskrcExists(taskrcPath, taskdataPath);
            const content = await fs.readFile(taskrcPath, { encoding: 'utf8' });
            res.set('Cache-Control', 'no-store');
            res.type('text/plain').send(content);
        } catch (error) {
            res.status(500).type('text/plain').send(error.message);
        }
    });

    // Overwrite the full taskrc (plain text)
    app.put('/api/taskrc', async (req, res) => {
        try {
            const content = typeof req.body === 'string' ? req.body : '';

            await fs.mkdir(path.dirname(taskrcPath), { recursive: true });

            const tmpPath = `${taskrcPath}.${process.pid}.${randomUUID()}.tmp`;
            try {
                await fs.writeFile(tmpPath, content, { encoding: 'utf8' });
                await fs.rename(tmpPath, taskrcPath);
            } finally {
                await fs.rm(tmpPath, { force: true }).catch(() => {});
            }

            onTaskrcSaved();
            res.type('text/plain').send('OK');
        } catch (error) {
            res.status(500).type('text/plain').send(error.message);
        }
    }, { maxBodyBytes: MAX_TASKRC_BYTES });
}

module.exports = {
    registerTaskrcRoutes,
};

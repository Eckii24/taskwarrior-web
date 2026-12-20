const { tokenizeShellArgs } = require('../taskwarrior.js');

function registerTaskRoutes(app, { execTask, afterTaskCommand = () => {} }) {
    // Single endpoint to execute taskwarrior commands
    app.post('/api/task', async (req, res) => {
        try {
            const body = req.body && typeof req.body === 'object' ? req.body : {};
            const { args, annotation } = body;

            if (!Array.isArray(args) && typeof args !== 'string') {
                return res.status(400).json({
                    success: false,
                    error: 'args parameter is required (array or string)',
                });
            }

            if (Array.isArray(args) && args.some((arg) => typeof arg !== 'string')) {
                return res.status(400).json({
                    success: false,
                    error: 'args array must contain only strings',
                });
            }

            const argsArray = Array.isArray(args) ? args.slice() : tokenizeShellArgs(args);
            if (argsArray.length === 0 || !argsArray.some((arg) => arg.trim().length > 0)) {
                return res.status(400).json({
                    success: false,
                    error: 'args must not be empty',
                });
            }

            if (annotation !== undefined && typeof annotation !== 'string') {
                return res.status(400).json({
                    success: false,
                    error: 'annotation must be a string',
                });
            }

            // Execute Taskwarrior using execFile for security.
            const { stdout, stderr } = await execTask(argsArray);
            afterTaskCommand(argsArray);

            const firstNonRcArg = argsArray.find((arg) => !String(arg).startsWith('rc.'));
            const isAddCommand = firstNonRcArg === 'add';
            // The new task's uuid lets the UI link to it ("Created task <id>." or
            // "Created task <id> (recurrence template).").
            let createdUuid;
            if (isAddCommand) {
                const created = stdout.match(/Created task (\d+)\b/);
                if (created) {
                    try {
                        const { stdout: uuidOut } = await execTask(['_get', `${created[1]}.uuid`]);
                        createdUuid = /^[0-9a-f-]{36}$/i.test(uuidOut.trim()) ? uuidOut.trim() : undefined;
                    } catch {
                        // The task exists; only the link is missing.
                    }
                }
            }

            // If annotation is provided and this is an 'add' command, annotate the new task.
            if (typeof annotation === 'string' && annotation.trim()) {
                const annotationText = annotation.trim();

                if (isAddCommand) {
                    // Taskwarrior outputs "Created task <id>." after a successful add.
                    const match = stdout.match(/Created task (\d+)\./);
                    if (match) {
                        const taskId = match[1];

                        // execFile receives raw arguments. Quotes would become annotation text.
                        const annotateArgs = [taskId, 'annotate', annotationText];

                        try {
                            await execTask(annotateArgs);
                        } catch (annotateError) {
                            // Task creation succeeded. Preserve that result and expose the warning.
                            const warningMsg = `Task created but annotation failed: ${annotateError.message}`;
                            return res.json({
                                success: true,
                                output: stdout,
                                error: stderr ? `${stderr}\n${warningMsg}` : warningMsg,
                                uuid: createdUuid,
                            });
                        }
                    }
                }
            }

            res.json({
                success: true,
                output: stdout,
                error: stderr,
                uuid: createdUuid,
            });
        } catch (error) {
            res.json({
                success: false,
                output: error.stdout || '',
                error: error.stderr || error.message,
            });
        }
    });
}

module.exports = {
    registerTaskRoutes,
};

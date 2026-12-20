const { execFile } = require('child_process');
const fs = require('fs/promises');
const path = require('path');

// Taskwarrior may prompt (e.g. "This is a recurring task. Modify all pending
// recurrences?"). Close stdin so prompts read EOF and answer "no" instead of
// blocking until the exec timeout.
function execFileAsync(file, args, options) {
    return new Promise((resolve, reject) => {
        const child = execFile(file, args, options, (error, stdout, stderr) => {
            if (error) {
                error.stdout = stdout;
                error.stderr = stderr;
                reject(error);
                return;
            }
            resolve({ stdout, stderr });
        });
        child.stdin?.end();
    });
}

function tokenizeShellArgs(text) {
    const src = String(text || '');
    const tokens = [];

    let current = '';
    let quote = null;
    let escaping = false;

    for (let i = 0; i < src.length; i++) {
        const ch = src[i];

        if (escaping) {
            current += ch;
            escaping = false;
            continue;
        }

        if (ch === '\\') {
            escaping = true;
            continue;
        }

        if (quote) {
            if (ch === quote) {
                quote = null;
            } else {
                current += ch;
            }
            continue;
        }

        if (ch === '"' || ch === "'") {
            // Treat apostrophes inside words as text (e.g. Bob's). Quotes at
            // token boundaries still group whitespace as expected.
            const previous = current[current.length - 1] || '';
            if (ch === "'" && /[a-zA-Z0-9]/.test(previous)) {
                current += ch;
                continue;
            }

            quote = ch;
            continue;
        }

        if (/\s/.test(ch)) {
            if (current.length > 0) {
                tokens.push(current);
                current = '';
            }
            continue;
        }

        current += ch;
    }

    if (escaping) {
        current += '\\';
    }

    if (current.length > 0) {
        tokens.push(current);
    }

    return tokens;
}

function getDefaultTaskrc(taskdataPath) {
    return [
        '# Taskwarrior configuration',
        '# This file is managed by taskwarrior-web.',
        `data.location=${taskdataPath}`,
        '',
        '# Default reports used by taskwarrior-web',
        'report.next.description=Next (pending, page limited)',
        'report.next.filter=+PENDING limit:page',
        '',
        'report.inbox.description=Inbox (pending tasks without project)',
        'report.inbox.filter=+PENDING project:',
        '',
        'report.today.description=Today (pending, due today)',
        'report.today.filter=due:today +PENDING',
        '',
        'report.all.description=All tasks',
        'report.all.filter=',
        '',
        '# TaskChampion sync settings (set these to enable sync)',
        '# sync.server.url=http://taskchampion-sync:8080',
        '# sync.server.client_id=your-client-id',
        '# sync.encryption_secret=your-encryption-secret',
        '',
    ].join('\n');
}

async function ensureTaskrcExists(taskrcPath, taskdataPath) {
    await fs.mkdir(path.dirname(taskrcPath), { recursive: true });

    try {
        await fs.access(taskrcPath);
    } catch {
        await fs.writeFile(taskrcPath, getDefaultTaskrc(taskdataPath), { encoding: 'utf8' });
    }
}

// Returns execTask(argsArray) -> { stdout, stderr } bound to one taskrc/data location.
function createTaskExecutor({ taskrcPath, taskdataPath, timeoutMs, execTaskOverride }) {
    return async function execTask(argsArray) {
        await ensureTaskrcExists(taskrcPath, taskdataPath);

        const safeArgs = Array.isArray(argsArray) ? argsArray.slice() : [];

        // confirmation=off does not cover the bulk prompt: without a TTY, a command
        // touching more than `bulk` (default 3) tasks would be declined.
        if (!safeArgs.some((arg) => String(arg).startsWith('rc.bulk='))) {
            safeArgs.unshift('rc.bulk=0');
        }

        if (!safeArgs.some((arg) => String(arg).startsWith('rc.confirmation='))) {
            safeArgs.unshift('rc.confirmation=off');
        }

        if (typeof execTaskOverride === 'function') {
            return await execTaskOverride(safeArgs);
        }

        const { stdout, stderr } = await execFileAsync('task', safeArgs, {
            timeout: timeoutMs,
            env: {
                ...process.env,
                TASKRC: taskrcPath,
                TASKDATA: taskdataPath,
            },
        });

        return { stdout, stderr };
    };
}

module.exports = {
    tokenizeShellArgs,
    ensureTaskrcExists,
    createTaskExecutor,
};

const STATIC_STATUSES = ['pending', 'completed', 'deleted', 'waiting', 'iterative'];
const DATE_KEYWORDS = ['today', 'tomorrow', 'eom', 'eoy', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const DATE_VALUE_ATTRS = ['due', 'wait', 'until', 'scheduled', 'start', 'end'];

function splitLines(text) {
    return String(text || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
}

function parseReportNamesFromConfigLines(lines) {
    const list = Array.isArray(lines) ? lines : [];
    const names = new Set();

    for (const rawLine of list) {
        const line = String(rawLine || '').trim();
        if (!line.startsWith('report.')) continue;

        // Taskwarrior's `_config` output differs across versions:
        // - some print `report.<name>.<field>=...`
        // - others print `report.<name>.<field>`
        // We accept both so report discovery works reliably.
        const match = line.match(/^report\.([^.]+)\.[^=]+(?:=|$)/);
        if (!match) continue;

        const name = String(match[1] || '').trim();
        if (!name) continue;
        names.add(name);
    }

    return Array.from(names).sort((a, b) => a.localeCompare(b));
}

function createAttrAbbrevChecker(abbrevMin) {
    return (typedRaw, fullRaw) => {
        const typed = String(typedRaw || '').toLowerCase();
        const full = String(fullRaw || '').toLowerCase();
        if (!typed) return false;
        if (typed === full) return true;
        return typed.length >= abbrevMin && full.startsWith(typed);
    };
}

function completionValuesFromSuggestions(suggestions) {
    return suggestions.map((suggestion) => {
        const statusValue = suggestion.match(/^status:(.+)$/);
        if (statusValue) return statusValue[1];

        const priorityValue = suggestion.match(/^priority:(.+)$/);
        if (priorityValue) return priorityValue[1];

        const projectValue = suggestion.match(/^project:(.+)$/);
        if (projectValue) return projectValue[1];

        return suggestion;
    });
}

// Completion helpers bound to one execTask with a per-instance TTL cache.
function createCompletion(execTask) {
    const completionCache = new Map();

    async function cachedCompletionLines(cacheKey, argsArray, ttlMs = 3000) {
        const now = Date.now();
        const existing = completionCache.get(cacheKey);
        if (existing && existing.expiresAt > now) {
            return existing.value;
        }

        const { stdout } = await execTask(argsArray);
        const value = splitLines(stdout);

        completionCache.set(cacheKey, { value, expiresAt: now + ttlMs });
        return value;
    }

    async function getAbbreviationMinimum() {
        const abbrevLines = await cachedCompletionLines('abbreviation.minimum', ['rc.hooks=0', '_get', 'rc.abbreviation.minimum'], 15000);
        const abbrevMinParsed = Number(abbrevLines[0]);
        if (Number.isFinite(abbrevMinParsed) && abbrevMinParsed >= 1) return abbrevMinParsed;
        return 2;
    }

    async function getCompletionSuggestions(token) {
        const abbrevMin = await getAbbreviationMinimum();
        const isAttrAbbrev = createAttrAbbrevChecker(abbrevMin);

        let suggestions = [];

        const projectMatch = token.match(/^(pro|proj|proje|projec|project):(.*)$/);
        if (projectMatch) {
            const enteredValue = projectMatch[2] || '';
            const typedAttr = projectMatch[1];

            if (typedAttr.length < abbrevMin && typedAttr !== 'project') {
                suggestions = [];
            } else {
                const projects = await cachedCompletionLines('projects', ['rc.hooks=0', '_projects']);
                suggestions = projects
                    .filter((value) => value.startsWith(enteredValue))
                    .map((value) => `project:${value}`);
            }
        }

        const statusMatch = token.match(/^status:(.*)$/);
        if (suggestions.length === 0 && statusMatch) {
            const enteredValue = statusMatch[1] || '';
            suggestions = STATIC_STATUSES
                .filter((value) => value.startsWith(enteredValue))
                .map((value) => `status:${value}`);
        }

        const priorityMatch = token.match(/^(pri|prior|priori|priorit|priority):(.*)$/);
        if (suggestions.length === 0 && priorityMatch) {
            const enteredValue = priorityMatch[2] || '';
            const typedAttr = priorityMatch[1];

            if (typedAttr.length >= abbrevMin || typedAttr === 'priority') {
                const priorities = ['H', 'M', 'L'];
                suggestions = priorities
                    .filter((value) => value.startsWith(enteredValue.toUpperCase()))
                    .map((value) => `priority:${value}`);
            }
        }

        const attrValueMatch = token.match(/^([a-zA-Z_.]+):(.*)$/);
        if (suggestions.length === 0 && attrValueMatch) {
            const typedAttr = attrValueMatch[1];
            const enteredValueRaw = attrValueMatch[2] || '';
            const enteredValue = enteredValueRaw.toLowerCase();

            const resolvedAttr = DATE_VALUE_ATTRS.find((attr) => isAttrAbbrev(typedAttr, attr));
            if (resolvedAttr) {
                suggestions = DATE_KEYWORDS
                    .filter((value) => value.startsWith(enteredValue))
                    .map((value) => `${resolvedAttr}:${value}`);
            }
        }

        const tagMatch = token.match(/^([+-])(.*)$/);
        if (suggestions.length === 0 && tagMatch) {
            const sign = tagMatch[1];
            const enteredValue = tagMatch[2] || '';
            const tags = await cachedCompletionLines('tags', ['rc.hooks=0', '_tags']);
            suggestions = tags
                .filter((value) => value.toLowerCase().startsWith(enteredValue.toLowerCase()))
                .map((value) => `${sign}${value}`);
        }

        const rcToken = token.startsWith('rc.') ? token : '';
        const rcColonToken = token === 'rc:' ? token : '';
        if (suggestions.length === 0 && (rcToken || rcColonToken)) {
            const enteredValue = rcToken ? rcToken.slice('rc.'.length) : '';
            const configKeys = await cachedCompletionLines('config', ['rc.hooks=0', '_config'], 15000);
            suggestions = configKeys
                .filter((value) => value.startsWith(enteredValue))
                .map((value) => `rc.${value}:`);
        }

        if (suggestions.length === 0) {
            const cols = await cachedCompletionLines('columns', ['rc.hooks=0', '_columns'], 15000);
            const normalized = token.replace(/[^a-zA-Z_.]/g, '');
            const prefix = normalized.length > 0 ? normalized : '';

            const candidates = cols
                .filter((value) => value.startsWith(prefix))
                .map((value) => `${value}:`);

            if ('rc'.startsWith(prefix)) {
                candidates.unshift('rc.');
            }

            suggestions = candidates;
        }

        if (suggestions.length === 0) {
            const commands = await cachedCompletionLines('commands', ['rc.hooks=0', '_commands'], 15000);
            const aliases = await cachedCompletionLines('aliases', ['rc.hooks=0', '_aliases'], 15000);

            const prefix = token.trim();
            suggestions = [...commands, ...aliases]
                .filter((value) => value.startsWith(prefix));
        }

        if (suggestions.length === 0 && /^\d+$/.test(token.trim())) {
            suggestions = await cachedCompletionLines('ids', ['rc.hooks=0', '_ids'], 2000);
        }

        return suggestions;
    }

    return {
        cachedCompletionLines,
        getCompletionSuggestions,
    };
}

module.exports = {
    parseReportNamesFromConfigLines,
    completionValuesFromSuggestions,
    createCompletion,
};

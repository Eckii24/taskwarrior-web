// TaskWarrior Color Parser
// Converts TaskWarrior color rules to CSS color and style values

// Basic color mapping
const BASIC_COLORS = {
    'black': '#000000',
    'red': '#ff0000',
    'green': '#00ff00',
    'yellow': '#ffff00',
    'blue': '#0000ff',
    'magenta': '#ff00ff',
    'cyan': '#00ffff',
    'white': '#ffffff',
};

// RGB cube colors (rgb000 - rgb555)
// Red/Green/Blue values from 0-5 each
function parseRgbCube(colorStr) {
    const match = colorStr.match(/^rgb([0-5])([0-5])([0-5])$/);
    if (!match) return null;

    const r = parseInt(match[1], 10);
    const g = parseInt(match[2], 10);
    const b = parseInt(match[3], 10);

    // Match xterm's 6×6×6 color cube used by Taskwarrior terminals.
    const toHex = (val) => {
        const scaled = val === 0 ? 0 : 55 + val * 40;
        return scaled.toString(16).padStart(2, '0');
    };

    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// Grayscale colors (gray0 - gray23)
function parseGrayscale(colorStr) {
    const match = colorStr.match(/^gray(\d+)$/);
    if (!match) return null;

    const level = parseInt(match[1], 10);
    if (level < 0 || level > 23) return null;

    // Convert 0-23 range to 0-255
    const value = Math.round((level / 23) * 255);
    const hex = value.toString(16).padStart(2, '0');
    return `#${hex}${hex}${hex}`;
}

// Color codes (color0 - color255) - ANSI 256 color palette
function parseColorCode(colorStr) {
    const match = colorStr.match(/^color(\d+)$/);
    if (!match) return null;

    const code = parseInt(match[1], 10);
    if (code < 0 || code > 255) return null;

    // ANSI 256 color palette approximation
    if (code < 16) {
        // Standard colors
        const standardColors = [
            '#000000', '#800000', '#008000', '#808000',
            '#000080', '#800080', '#008080', '#c0c0c0',
            '#808080', '#ff0000', '#00ff00', '#ffff00',
            '#0000ff', '#ff00ff', '#00ffff', '#ffffff',
        ];
        return standardColors[code] || '#ffffff';
    }

    if (code >= 16 && code <= 231) {
        // 216 color cube (6x6x6)
        const idx = code - 16;
        const r = Math.floor(idx / 36);
        const g = Math.floor((idx % 36) / 6);
        const b = idx % 6;

        const toHex = (val) => {
            const scaled = val === 0 ? 0 : 55 + val * 40;
            return scaled.toString(16).padStart(2, '0');
        };

        return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
    }

    // Grayscale ramp (232-255)
    const grayLevel = code - 232;
    const value = 8 + grayLevel * 10;
    const hex = value.toString(16).padStart(2, '0');
    return `#${hex}${hex}${hex}`;
}

/**
 * Parse a single TaskWarrior color token
 * @param {string} token - Color token (e.g., 'red', 'rgb500', 'gray12', 'color42')
 * @returns {string|null} - CSS color value or null if invalid
 */
function parseColorToken(token) {
    const normalized = String(token || '').trim().toLowerCase();
    if (!normalized) return null;

    // Check basic colors
    if (BASIC_COLORS[normalized]) {
        return BASIC_COLORS[normalized];
    }

    // Check RGB cube
    const rgb = parseRgbCube(normalized);
    if (rgb) return rgb;

    // Check grayscale
    const gray = parseGrayscale(normalized);
    if (gray) return gray;

    // Check color codes
    const colorCode = parseColorCode(normalized);
    if (colorCode) return colorCode;

    return null;
}

/**
 * Parse a TaskWarrior color rule (e.g., "rgb500 on rgb005", "bold red", "underline on blue")
 * @param {string} rule - TaskWarrior color rule
 * @returns {Object} - { color, backgroundColor, bold, underline, inverse }
 */
function parseColorRule(rule) {
    const normalized = String(rule || '').trim().toLowerCase();
    if (!normalized) return {};

    const result = {
        color: null,
        backgroundColor: null,
        bold: false,
        underline: false,
        inverse: false,
    };

    // Split by 'on' keyword to separate foreground and background
    // ('on red' alone is a background-only rule).
    const parts = normalized.split(/(?:^|\s+)on\s+/);
    const foregroundPart = parts[0] || '';
    const backgroundPart = parts[1] || '';

    // Parse foreground (can include effects like bold, underline)
    const fgTokens = foregroundPart.split(/\s+/).filter(Boolean);
    for (const token of fgTokens) {
        if (token === 'bold') {
            result.bold = true;
        } else if (token === 'underline') {
            result.underline = true;
        } else if (token === 'inverse') {
            result.inverse = true;
        } else {
            const color = parseColorToken(token);
            if (color) {
                result.color = color;
            }
        }
    }

    // Parse background
    if (backgroundPart) {
        const bgTokens = backgroundPart.split(/\s+/).filter(Boolean);
        for (const token of bgTokens) {
            if (token === 'bold') {
                result.bold = true;
            } else if (token === 'underline') {
                result.underline = true;
            } else if (token === 'inverse') {
                result.inverse = true;
            } else {
                const color = parseColorToken(token);
                if (color) {
                    result.backgroundColor = color;
                }
            }
        }
    }

    return result;
}

/**
 * Convert parsed color rule to CSS style object
 * @param {Object} colorRule - Parsed color rule from parseColorRule
 * @returns {Object} - CSS style object
 */
function colorRuleToCss(colorRule) {
    if (!colorRule) return {};

    const styles = {};

    if (colorRule.inverse) {
        // Swap foreground and background
        if (colorRule.color) {
            styles.backgroundColor = colorRule.color;
        }
        if (colorRule.backgroundColor) {
            styles.color = colorRule.backgroundColor;
        }
    } else {
        if (colorRule.color) {
            styles.color = colorRule.color;
        }
        if (colorRule.backgroundColor) {
            styles.backgroundColor = colorRule.backgroundColor;
        }
    }

    if (colorRule.bold) {
        styles.fontWeight = 'bold';
    }

    if (colorRule.underline) {
        styles.textDecoration = 'underline';
    }

    return styles;
}

/**
 * Parse taskrc content and extract color rules
 * @param {string} taskrcContent - Content of taskrc file
 * @returns {Object} - Map of rule names to parsed color rules
 */
function parseTaskrcColors(taskrcContent) {
    const content = String(taskrcContent || '');
    const lines = content.split(/\r?\n/);
    const colorRules = {};

    for (const line of lines) {
        const trimmed = line.trim();

        // Skip comments and empty lines
        if (!trimmed || trimmed.startsWith('#')) continue;

        // Match color.* rules
        const match = trimmed.match(/^color\.([^\s=]+)\s*=\s*(.+)$/);
        if (match) {
            const ruleName = match[1].trim();
            const ruleValue = match[2].trim();

            colorRules[ruleName] = parseColorRule(ruleValue);
        }
    }

    return colorRules;
}

function parseTaskwarriorDateForComparison(value) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) return null;

    const toLocalMidnight = (year, month, day) => {
        const localMidnight = new Date(year, month - 1, day, 0, 0, 0, 0);
        return Number.isNaN(localMidnight.getTime()) ? null : localMidnight;
    };

    // Taskwarrior often represents "date-only" values as UTC timestamps at 00:00:00Z
    // (and sometimes 23:59:59Z). When comparing dates, treat these placeholders as
    // local dates to avoid timezone shifts.
    const zuluMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?Z$/);
    if (zuluMatch) {
        const year = Number(zuluMatch[1]);
        const month = Number(zuluMatch[2]);
        const day = Number(zuluMatch[3]);
        const hour = Number(zuluMatch[4]);
        const minute = Number(zuluMatch[5]);
        const second = Number(zuluMatch[6]);

        const isZuluPlaceholder =
            (hour === 0 && minute === 0 && second === 0)
            || (hour === 23 && minute === 59 && second >= 0);

        if (isZuluPlaceholder) {
            return toLocalMidnight(year, month, day);
        }
    }

    // Taskwarrior exports timestamps in basic ISO format: YYYYMMDDTHHMMSSZ
    // Example: 20251229T000000Z
    const basicZuluMatch = text.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
    if (basicZuluMatch) {
        const year = Number(basicZuluMatch[1]);
        const month = Number(basicZuluMatch[2]);
        const day = Number(basicZuluMatch[3]);
        const hour = Number(basicZuluMatch[4]);
        const minute = Number(basicZuluMatch[5]);
        const second = Number(basicZuluMatch[6]);

        const isZuluPlaceholder =
            (hour === 0 && minute === 0 && second === 0)
            || (hour === 23 && minute === 59 && second >= 0);

        if (isZuluPlaceholder) {
            return toLocalMidnight(year, month, day);
        }

        const utc = new Date(Date.UTC(year, month - 1, day, hour, minute, second, 0));
        return Number.isNaN(utc.getTime()) ? null : utc;
    }

    const dateOnlyMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnlyMatch) {
        const year = Number(dateOnlyMatch[1]);
        const month = Number(dateOnlyMatch[2]);
        const day = Number(dateOnlyMatch[3]);
        return toLocalMidnight(year, month, day);
    }

    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
}

function isDateLike(value) {
    return Boolean(value
        && typeof value.getTime === 'function'
        && typeof value.getFullYear === 'function'
        && typeof value.getMonth === 'function'
        && typeof value.getDate === 'function');
}

function localDateKey(value) {
    if (!value) return '';
    const date = isDateLike(value) ? value : parseTaskwarriorDateForComparison(value);
    if (!date) return '';

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function startOfLocalDay(value) {
    const dt = isDateLike(value) ? value : new Date(value);
    if (!dt || Number.isNaN(dt.getTime())) return null;
    return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), 0, 0, 0, 0);
}

// Taskwarrior 3.6 default of rule.precedence.color; earlier entries win.
const DEFAULT_COLOR_PRECEDENCE = 'deleted,completed,active,keyword.,tag.,project.,overdue,scheduled,due.today,due,blocked,blocking,recurring,tagged,uda.';

function parseColorPrecedence(value) {
    const entries = String(value || '').split(',').map((entry) => entry.trim()).filter(Boolean);
    return entries.length > 0 ? entries : DEFAULT_COLOR_PRECEDENCE.split(',');
}

// `rest` of color.uda.<rest>: '<name>' (attribute set), '<name>.<value>' or '<name>.none'.
function matchesUdaRule(task, rest) {
    const dot = rest.indexOf('.');
    const name = dot === -1 ? rest : rest.slice(0, dot);
    const value = Object.hasOwn(task, name) ? task[name] : undefined;
    const hasValue = value !== undefined && value !== null && value !== '';
    if (dot === -1) return hasValue;

    const expected = rest.slice(dot + 1);
    return expected === 'none' ? !hasValue : hasValue && String(value) === expected;
}

/**
 * Get color style for a task based on its attributes and taskrc color rules
 * @param {Object} task - Task object
 * @param {Object} colorRules - Parsed color rules from parseTaskrcColors
 * @param {Object} options - { now, dueDays (rc.due), precedence (rc.rule.precedence.color) }
 * @returns {Object} - CSS style object
 */
function getTaskColorStyle(task, colorRules, options = {}) {
    if (!task || !colorRules || Object.keys(colorRules).length === 0) {
        return {};
    }

    const status = String(task?.status || 'pending').toLowerCase();
    const priority = String(task?.priority || '').toUpperCase();
    const project = String(task?.project || '');
    const tags = Array.isArray(task?.tags) ? task.tags : [];
    const isOpen = status !== 'completed' && status !== 'deleted';

    const now = isDateLike(options?.now) ? options.now : new Date();
    const todayStart = startOfLocalDay(now);

    const matchSpecificDateRule = (prefix, dateValue) => {
        if (!prefix) return null;
        if (!dateValue) return null;

        const date = parseTaskwarriorDateForComparison(dateValue);
        if (!date) return null;

        const key = localDateKey(date);
        if (!key) return null;

        // Support Taskwarrior patterns like:
        // - color.due.today
        // - color.due.2025-12-29
        // (We only implement exact YYYY-MM-DD, plus a couple of common keywords.)
        const exactRule = colorRules[`${prefix}.${key}`];
        if (exactRule) return exactRule;

        if (todayStart) {
            const dateStart = startOfLocalDay(date);
            if (dateStart && dateStart.getTime() === todayStart.getTime()) {
                const todayRule = colorRules[`${prefix}.today`];
                if (todayRule) return todayRule;
            }
        }

        return null;
    };

    // Wildcard entries (tag., uda.) try their rules in name order, like Taskwarrior.
    const ruleNames = Object.keys(colorRules).sort();
    const firstRuleWithPrefix = (prefix, matches) => {
        const name = ruleNames.find((ruleName) => ruleName.startsWith(prefix) && matches(ruleName.slice(prefix.length)));
        return name ? colorRules[name] : null;
    };

    // One matcher per rule.precedence.color entry; keyword. and blocking are not supported.
    const matchers = {
        deleted: () => status === 'deleted' && colorRules['deleted'],
        completed: () => status === 'completed' && colorRules['completed'],

        // color.active - task is active (has start date, not completed/deleted/waiting)
        active: () => task?.start && isOpen && status !== 'waiting' && colorRules['active'],

        'tag.': () => firstRuleWithPrefix('tag.', (tag) => tags.includes(tag)),

        'project.': () => project && colorRules[`project.${project}`],

        // color.overdue - due date before today (date-based), task not completed/deleted
        overdue: () => {
            if (!task?.due || !colorRules['overdue'] || !isOpen) return null;
            const dueStart = startOfLocalDay(parseTaskwarriorDateForComparison(task.due));
            return dueStart && todayStart && dueStart < todayStart ? colorRules['overdue'] : null;
        },

        // color.scheduled.<when> / color.scheduled once the scheduled date is reached
        scheduled: () => {
            if (!task?.scheduled) return null;
            const specific = matchSpecificDateRule('scheduled', task.scheduled);
            if (specific) return specific;
            if (!colorRules['scheduled'] || !isOpen) return null;
            const scheduledDate = parseTaskwarriorDateForComparison(task.scheduled);
            return scheduledDate && scheduledDate <= now ? colorRules['scheduled'] : null;
        },

        // color.due.today (and color.due.<YYYY-MM-DD>)
        'due.today': () => task?.due && matchSpecificDateRule('due', task.due),

        // Like Taskwarrior, color.due only covers tasks due from today up to rc.due days ahead
        // (default 7, 0 = any future date); overdue tasks use color.overdue.
        due: () => {
            if (!task?.due || !colorRules['due'] || !isOpen) return null;
            const dueStart = startOfLocalDay(parseTaskwarriorDateForComparison(task.due));
            const dueDays = Number.isFinite(Number(options?.dueDays)) ? Number(options.dueDays) : 7;
            const windowEnd = todayStart
                ? new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() + dueDays)
                : null;
            const inWindow = dueStart && todayStart && dueStart >= todayStart && (dueDays <= 0 || dueStart < windowEnd);
            return inWindow ? colorRules['due'] : null;
        },

        // color.blocked - task has dependencies
        blocked: () => Array.isArray(task?.depends) && task.depends.length > 0 && colorRules['blocked'],

        recurring: () => (task?.recur || task?.iter) && colorRules['recurring'],

        tagged: () => tags.length > 0 && colorRules['tagged'],

        // Not in Taskwarrior's default precedence; applies only when listed.
        until: () => task?.until && colorRules['until'],

        // color.uda.<name>[.<value>], then the legacy color.priority.<value>.
        'uda.': () => firstRuleWithPrefix('uda.', (rest) => matchesUdaRule(task, rest))
            || (priority && colorRules[`priority.${priority}`]),
    };

    for (const entry of parseColorPrecedence(options?.precedence)) {
        const rule = Object.hasOwn(matchers, entry) ? matchers[entry]() : null;
        if (rule) return colorRuleToCss(rule);
    }

    // Not a Taskwarrior rule: color.<status> (e.g. color.pending) as the lowest-priority fallback.
    return colorRules[status] ? colorRuleToCss(colorRules[status]) : {};
}

export {
    DEFAULT_COLOR_PRECEDENCE,
    parseColorToken,
    parseColorRule,
    colorRuleToCss,
    parseTaskrcColors,
    getTaskColorStyle,
};

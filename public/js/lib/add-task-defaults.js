// Derives add-task form defaults from the active filter query.

import { EDIT_DATE_FIELDS } from './attributes.js';

export function getAddTaskDefaultsFromQuery(query) {
    const defaults = {
        project: '',
        tags: '',
        priority: '',
        ...Object.fromEntries(EDIT_DATE_FIELDS.map((field) => [field, ''])),
    };
    const tags = [];
    const tokens = String(query || '').trim().split(/\s+/).filter(Boolean);

    // Alternatives make any single default ambiguous.
    if (tokens.some((token) => /^x?or$/i.test(token))) return defaults;

    let negateNext = false;
    for (const token of tokens) {
        if (/^(not|!)$/i.test(token)) {
            negateNext = true;
            continue;
        }
        const negated = negateNext;
        negateNext = false;
        // Skip negated terms and grouped/quoted expressions.
        if (negated || /[()'"]/.test(token)) continue;

        if (token.startsWith('+') && token.length > 1) {
            const tag = token.slice(1);
            // All-uppercase tags are virtual tags (+OVERDUE, +TODAY, ...).
            if (!/^[A-Z]+$/.test(tag)) tags.push(tag);
            continue;
        }

        const separator = token.indexOf(':');
        if (separator <= 0) continue;

        // Exact attribute names only; modifiers like due.before: are not values.
        const attribute = token.slice(0, separator).toLowerCase();
        const value = token.slice(separator + 1).trim();
        if (!value) continue;

        if (attribute === 'project') defaults.project = value;
        if (attribute === 'priority') defaults.priority = value;
        if (EDIT_DATE_FIELDS.includes(attribute)) defaults[attribute] = value;
    }

    defaults.tags = tags.join(', ');
    return defaults;
}

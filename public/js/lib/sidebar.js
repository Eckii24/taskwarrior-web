// Sidebar entries below Add and Search: views, built-in filters and the two
// sections, in the order of the `nav_order` app setting (backend/app-settings.js).

// Built-in filters have fixed names; only their query and visibility change.
export const BUILTIN_LABELS = { inbox: 'Inbox', today: 'Today', next: 'Next', all: 'All' };

// `kind`: view (opens a main view), builtin (built-in filter), section (list in the sidebar).
export const NAV_ENTRIES = [
    { key: 'planner', kind: 'view', label: 'Planner', hint: 'Plan tasks on the days ahead' },
    { key: 'calendar', kind: 'view', label: 'Calendar', hint: 'Month calendar with tasks per day' },
    { key: 'inbox', kind: 'builtin', label: BUILTIN_LABELS.inbox, hint: 'Built-in filter' },
    { key: 'today', kind: 'builtin', label: BUILTIN_LABELS.today, hint: 'Built-in filter' },
    { key: 'next', kind: 'builtin', label: BUILTIN_LABELS.next, hint: 'Built-in filter' },
    { key: 'all', kind: 'builtin', label: BUILTIN_LABELS.all, hint: 'Built-in filter' },
    { key: 'completed', kind: 'view', label: 'Completed', hint: 'Recently completed tasks and counts' },
    { key: 'filters', kind: 'section', label: 'Filters', hint: 'Your saved filters' },
    { key: 'projects', kind: 'section', label: 'Projects', hint: 'Project tree with open task counts' },
];

const ENTRY_BY_KEY = Object.fromEntries(NAV_ENTRIES.map((entry) => [entry.key, entry]));

// 24×24 SVG paths, one per view and built-in filter.
export const NAV_ICONS = {
    planner: 'M3 4h18v2H3V4zm0 4h5v12H3V8zm7 0h4v12h-4V8zm6 0h5v12h-5V8z',
    calendar: 'M7 2v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2H7zm-2 8h14v10H5V10zm2 2v2h2v-2H7zm4 0v2h2v-2h-2zm4 0v2h2v-2h-2zm-8 4v2h2v-2H7zm4 0v2h2v-2h-2z',
    inbox: 'M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z',
    today: 'M7 11h2v2H7v-2zm14-7v16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h1V0h2v2h8V0h2v2h1a2 2 0 0 1 2 2zm-2 6H5v10h14V10z',
    next: 'M12 2a10 10 0 1 0 10 10A10.02 10.02 0 0 0 12 2zm1 14.59L9.41 13 8 14.41 13 19.41l8-8L19.59 10z',
    all: 'M4 6h16v2H4V6zm0 5h16v2H4v-2zm0 5h10v2H4v-2z',
    completed: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z',
    filter: 'M10 18h4v-2h-4v2zm-7-14v2h18V4H3zm3 7h12V9H6v2z',
};

// Every entry once, in the stored order; unknown keys are dropped, missing ones appended.
export function orderedNavEntries(order) {
    const keys = String(order || '').split(',').map((key) => key.trim()).filter((key) => ENTRY_BY_KEY[key]);
    const unique = Array.from(new Set(keys));
    return [...unique, ...NAV_ENTRIES.map((entry) => entry.key).filter((key) => !unique.includes(key))].map((key) => ENTRY_BY_KEY[key]);
}

// The order with `key` moved by `delta` places (clamped), as a comma separated string.
export function moveNavEntry(order, key, delta) {
    const keys = orderedNavEntries(order).map((entry) => entry.key);
    const from = keys.indexOf(key);
    const to = Math.max(0, Math.min(keys.length - 1, from + delta));
    if (from === -1 || from === to) return keys.join(',');
    keys.splice(to, 0, ...keys.splice(from, 1));
    return keys.join(',');
}

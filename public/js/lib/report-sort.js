// Applies a Taskwarrior `report.<name>.sort` spec to exported tasks.

export function getTaskSortValue(task, field, valueOrder) {
    const key = String(field || '').trim();
    if (!key) return null;

    const raw = task ? task[key] : undefined;

    // uda.<name>.values lists values from highest to lowest; blank/unknown is lowest.
    if (Array.isArray(valueOrder)) {
        const idx = valueOrder.indexOf(String(raw ?? ''));
        return -(idx >= 0 ? idx : valueOrder.length);
    }

    if (raw === undefined || raw === null) return null;

    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;

    const asNumber = Number(raw);
    if (typeof raw !== 'boolean' && String(raw).trim() !== '' && Number.isFinite(asNumber)) {
        return asNumber;
    }

    return String(raw);
}

export function compareTaskSortValues(aValue, bValue) {
    if (aValue === null && bValue === null) return 0;
    if (aValue === null) return 1;
    if (bValue === null) return -1;

    if (typeof aValue === 'number' && typeof bValue === 'number') {
        return aValue - bValue;
    }

    return String(aValue).localeCompare(String(bValue));
}

// Parses Taskwarrior report.X.sort, e.g. 'urgency-,due+,project+/'
// (+ ascending, - descending, optional '/' break marker). The legacy
// 'field ascending|descending' word form is still accepted.
export function parseReportSortCriteria(sortConfig) {
    return String(sortConfig || '').split(',').map((part) => {
        const text = String(part || '').trim();
        const words = text.match(/^(\S+)\s+(\S+)$/);
        if (words) {
            const dir = words[2].toLowerCase();
            return { field: words[1], descending: dir === 'descending' || dir === 'desc' || dir === 'down' };
        }

        const match = text.match(/^([^\s+\-/]+)([+-])?\/?$/);
        if (!match) return null;
        return { field: match[1], descending: match[2] === '-' };
    }).filter(Boolean);
}

export function sortTasksByReportSort(tasks, sortConfig, valueOrders = {}) {
    const criteria = parseReportSortCriteria(sortConfig);
    if (criteria.length === 0) return tasks;

    return tasks.slice().sort((a, b) => {
        for (const { field, descending } of criteria) {
            const order = valueOrders?.[field];
            const cmp = compareTaskSortValues(getTaskSortValue(a, field, order), getTaskSortValue(b, field, order));
            if (cmp !== 0) {
                return descending ? -cmp : cmp;
            }
        }

        return 0;
    });
}

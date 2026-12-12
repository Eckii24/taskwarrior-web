// Display helpers exposed to templates: dates, urgency, Markdown.

import { formatDate, formatDateTime, isFutureDate, localDateKey, normalizeTaskDate, pad2, parseNormalizedDateParts, relativeDate, toDateInputValue } from '../lib/dates.js';
import { renderMarkdown } from '../lib/markdown.js';

export function createFormattingFeature() {
    return {
        methods: {
            normalizeTaskDate,
            isFutureDate,
            parseNormalizedDateParts,
            pad2,
            formatDate,
            formatDateTime,
            localDateKey,
            relativeDate,
            toDateInputValue,
            renderMarkdown,

            formatUrgency(value) {
                const num = typeof value === 'number' ? value : Number(value);
                if (!Number.isFinite(num)) return '';
                return num.toFixed(2);
            },

            getTaskUrgency(task) {
                const status = String(task?.status || '').toLowerCase();
                if (status === 'completed' || status === 'deleted') return 0;

                const num = typeof task?.urgency === 'number' ? task.urgency : Number(task?.urgency);
                return Number.isFinite(num) ? num : 0;
            },
        },
    };
}

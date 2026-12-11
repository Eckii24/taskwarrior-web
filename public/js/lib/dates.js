// Taskwarrior date normalization and deterministic formatting.

export function normalizeTaskDate(dateStr) {
    const raw = String(dateStr || '').trim();
    if (!raw) return '';

    let normalized = raw;

    const zuluMatch = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
    if (zuluMatch) {
        const [, year, month, day, hour, minute, second] = zuluMatch;
        normalized = `${year}-${month}-${day}T${hour}:${minute}:${second}Z`;
    }

    const localMatch = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/);
    if (localMatch) {
        const [, year, month, day, hour, minute, second] = localMatch;
        normalized = `${year}-${month}-${day}T${hour}:${minute}:${second}`;
    }

    const dateOnlyMatch = raw.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (dateOnlyMatch) {
        const [, year, month, day] = dateOnlyMatch;
        normalized = `${year}-${month}-${day}`;
    }

    return normalized;
}

// Taskwarrior keeps `wait` after it expires; only a future wait is meaningful.
export function isFutureDate(dateStr) {
    const time = Date.parse(normalizeTaskDate(dateStr));
    return Number.isFinite(time) && time > Date.now();
}

export function parseNormalizedDateParts(normalized) {
    const value = String(normalized || '').trim();
    if (!value) return null;

    // `normalized` is either YYYY-MM-DD or YYYY-MM-DDTHH:MM:SS[Z]
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?(Z)?)?$/);
    if (!match) return null;

    const [, yearText, monthText, dayText, hourText, minuteText, secondText, zuluMarker] = match;
    const hasTime = hourText !== undefined && minuteText !== undefined;
    const isZulu = Boolean(zuluMarker);

    // Treat date-only values and local timestamps as local wall-clock times.
    // Only convert when Taskwarrior exported a UTC timestamp (with trailing 'Z').
    if (!hasTime || !isZulu) {
        return {
            year: Number(yearText),
            month: Number(monthText),
            day: Number(dayText),
            hour: hasTime ? Number(hourText) : null,
            minute: hasTime ? Number(minuteText) : null,
            hasTime,
        };
    }

    const rawHour = Number(hourText);
    const rawMinute = Number(minuteText);
    const rawSecond = secondText !== undefined ? Number(secondText) : 0;

    // Taskwarrior often represents "date-only" values as UTC timestamps at 00:00:00Z
    // (and sometimes 23:59:59Z). If we convert those to local time, the UI can show
    // spurious times like "01:00" (and even a different calendar day) depending on TZ.
    // For these placeholders, keep the literal date and hide the time.
    const isZuluPlaceholder =
        (rawHour === 0 && rawMinute === 0 && rawSecond === 0)
        || (rawHour === 23 && rawMinute === 59 && rawSecond >= 0);

    if (isZuluPlaceholder) {
        return {
            year: Number(yearText),
            month: Number(monthText),
            day: Number(dayText),
            hour: null,
            minute: null,
            hasTime: false,
        };
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;

    return {
        year: date.getFullYear(),
        month: date.getMonth() + 1,
        day: date.getDate(),
        hour: date.getHours(),
        minute: date.getMinutes(),
        hasTime,
    };
}

export function pad2(value) {
    return String(value).padStart(2, '0');
}

export function formatDate(dateStr) {
    const normalized = normalizeTaskDate(dateStr);
    const parts = parseNormalizedDateParts(normalized);
    if (!parts) return '';

    const dateText = `${pad2(parts.day)}.${pad2(parts.month)}.${parts.year}`;

    if (!parts.hasTime) return dateText;

    const hour = parts.hour ?? 0;
    const minute = parts.minute ?? 0;

    // Hide time when it is a placeholder (00:00 or 23:59), but only if time exists.
    if ((hour === 0 && minute === 0) || (hour === 23 && minute === 59)) {
        return dateText;
    }

    return `${dateText} ${pad2(hour)}:${pad2(minute)}`;
}

// Keep for compatibility with templates that expect a date+time formatter.
// With deterministic formatting, it's the same as `formatDate`.
export function formatDateTime(dateStr) {
    return formatDate(dateStr);
}

export function localDateKey(value) {
    // Same date semantics as formatDate (UTC 00:00:00Z/23:59:59Z are date-only placeholders).
    const parts = parseNormalizedDateParts(normalizeTaskDate(value));
    if (!parts) return '';
    return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

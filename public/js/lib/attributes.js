// Taskwarrior attribute name resolution (abbreviations such as `sch` -> `scheduled`).

export const DEFAULT_ATTR_ABBREV_MIN = 2;

export const EDIT_DATE_FIELDS = ['due', 'scheduled', 'wait', 'until'];
export const DATE_VALUE_ATTRS = [...EDIT_DATE_FIELDS, 'start', 'end'];

export function resolveAbbreviatedAttr(typedAttr, candidates = DATE_VALUE_ATTRS, minLen = DEFAULT_ATTR_ABBREV_MIN) {
    const typed = String(typedAttr || '').trim();
    if (!typed) return null;

    const normalized = typed.toLowerCase();

    const direct = candidates.find((value) => value === normalized);
    if (direct) return direct;

    if (normalized.length < minLen) return null;

    const matches = candidates.filter((value) => value.startsWith(normalized));
    if (matches.length === 1) return matches[0];

    return null;
}

export function resolveTaskFieldName(obj, typedField) {
    if (!obj) return null;

    const raw = String(typedField || '').trim();
    if (!raw) return null;

    if (Object.prototype.hasOwnProperty.call(obj, raw)) return raw;

    const canonical = resolveAbbreviatedAttr(raw);
    if (canonical && Object.prototype.hasOwnProperty.call(obj, canonical)) return canonical;

    const matches = Object.keys(obj).filter((key) => key.startsWith(raw));
    if (matches.length === 1) return matches[0];

    return null;
}

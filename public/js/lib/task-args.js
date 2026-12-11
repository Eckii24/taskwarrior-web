// Taskwarrior command-line argument helpers (tokenizing, cursor tokens, quoting).

export function getTokenAtCursor(text, cursorIndex) {
    const safeText = String(text || '');
    const idx = Math.max(0, Math.min(cursorIndex ?? safeText.length, safeText.length));

    const before = safeText.slice(0, idx);
    const after = safeText.slice(idx);

    // No completion inside an open quote. Track quote types separately and treat
    // apostrophes inside words (Bob's) as text, like the backend tokenizer.
    let openQuote = null;
    for (let i = 0; i < before.length; i++) {
        const ch = before[i];
        if (openQuote) {
            if (ch === openQuote) openQuote = null;
        } else if (ch === '"' || (ch === "'" && !/[a-zA-Z0-9]/.test(before[i - 1] || ''))) {
            openQuote = ch;
        }
    }
    if (openQuote) {
        return { token: '', start: idx, end: idx };
    }

    const beforeMatch = before.match(/(?:^|\s)(\S*)$/);
    const beforeToken = beforeMatch ? beforeMatch[1] : '';

    const afterMatch = after.match(/^(\S*)/);
    const afterToken = afterMatch ? afterMatch[1] : '';

    const token = `${beforeToken}${afterToken}`;
    const start = idx - beforeToken.length;
    const end = idx + afterToken.length;

    return { token, start, end };
}

// Split CLI-style task input into arguments: whitespace separates, quotes group,
// apostrophes inside words and backslashes stay literal. With an unbalanced quote
// the quote characters are kept literally instead of swallowing later text.
export function splitTaskArgs(text) {
    const src = String(text || '');
    const tokens = [];
    let current = '';
    let quote = null;

    for (let i = 0; i < src.length; i++) {
        const ch = src[i];
        if (quote) {
            if (ch === quote) quote = null;
            else current += ch;
            continue;
        }
        if (ch === '"' || (ch === "'" && !/[a-zA-Z0-9]/.test(current[current.length - 1] || ''))) {
            quote = ch;
            continue;
        }
        if (/\s/.test(ch)) {
            if (current) tokens.push(current);
            current = '';
            continue;
        }
        current += ch;
    }

    if (quote) return src.split(/\s+/).filter(Boolean);
    if (current) tokens.push(current);
    return tokens;
}

export function replaceRange(text, start, end, replacement) {
    const safeText = String(text || '');
    const s = Math.max(0, Math.min(start, safeText.length));
    const e = Math.max(s, Math.min(end, safeText.length));
    return safeText.slice(0, s) + replacement + safeText.slice(e);
}

export function escapeRegExp(text) {
    return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sanitizeTaskCommandArg(value) {
    const text = String(value ?? '').replace(/[\r\n\t]/g, ' ').trim();
    if (!text) return "''";

    // Prefer single quotes; escape backslashes, then embedded single quotes, in a
    // shell-like way. The backend tokenizer treats backslash as an escape character.
    return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export function stripOuterQuotes(text) {
    const raw = String(text || '');
    if (raw.length >= 2) {
        const first = raw[0];
        const last = raw[raw.length - 1];
        if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
            return raw.slice(1, -1);
        }
    }
    return raw;
}

// Tiny, safe Markdown subset renderer for annotations and descriptions.

export function renderMarkdown(text) {
    const input = String(text || '');

    // Tiny safe subset: paragraphs, line breaks, inline code, emphasis, links.
    const escapeHtml = (value) => String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');

    const fragments = [];
    let markerPrefix = '\uE000TW';
    while (input.includes(markerPrefix)) markerPrefix += 'X';
    const stash = (html) => {
        const marker = `${markerPrefix}${fragments.length}\uE001`;
        fragments.push(html);
        return marker;
    };

    // Protect generated markup from later regex passes. Without placeholders,
    // auto-linking rewrites URLs inside already generated <a href> attributes.
    let source = input.replace(/`([^`\n]+)`/g, (_match, code) => {
        return stash(`<code>${escapeHtml(code)}</code>`);
    });

    source = source.replace(/\[([^\]\n]+)]\((https?:\/\/[^\s)]+)\)/g, (_match, label, url) => {
        const safeUrl = escapeHtml(url);
        return stash(`<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`);
    });

    let output = escapeHtml(source);
    output = output.replace(/https?:\/\/[^\s<]+/g, (candidate) => {
        const trailingMatch = candidate.match(/[.,!?;:)\]}*]+$/);
        const trailing = trailingMatch ? trailingMatch[0] : '';
        const url = trailing ? candidate.slice(0, -trailing.length) : candidate;
        if (!url) return candidate;
        return `${stash(`<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`)}${trailing}`;
    });

    output = output.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    output = output.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    output = output.replace(/\r\n?|\n/g, '<br>');

    fragments.forEach((fragment, index) => {
        output = output.replace(`${markerPrefix}${index}\uE001`, fragment);
    });

    return `<p>${output}</p>`;
}

const DESCRIPTION_PREFIX = 'novel-description:v1\n';
const LEGACY_EMPHASIS = /(?<!\*)(\*{1,3})(?!\*)([^\s*](?:[^*\n]*[^\s*])?)\1(?!\*)/g;
const LEGACY_DIVIDER = /^([-_–—])\1{2,}$/;

export function descriptionTermId(value) {
    const id = typeof value === 'number' || typeof value === 'string' ? String(value) : '';
    return /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n ? id : '';
}

function glossaryReference(value) {
    return descriptionTermId(value) || (typeof value === 'string' &&
        /^(?:novel|request):[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value) ? value : '');
}

// Quill and the chapter editor both use a single, stable string for an inline format.
export function phraseReference(reference, note) {
    const ref = glossaryReference(reference);
    const text = String(note || '').trim();
    if (!text) return ref;
    if (text.length > 540) throw new RangeError('В пояснении можно использовать до 540 знаков.');
    const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(text)))
        .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    return 'note:' + encoded + ':' + ref;
}

export function readPhraseReference(value) {
    const ref = glossaryReference(value);
    if (ref) return { ref, note: '' };
    const parts = typeof value === 'string' && /^note:([\w-]{1,2160}):(.*)$/.exec(value);
    if (!parts || (parts[2] && !glossaryReference(parts[2]))) return null;
    try {
        const bytes = atob(parts[1].replaceAll('-', '+').replaceAll('_', '/'));
        const note = new TextDecoder('utf8', { fatal: true }).decode(Uint8Array.from(bytes, c => c.charCodeAt(0)));
        if (note.trim() && note.length <= 540) return { ref: parts[2], note };
    } catch { /* Ignore malformed annotations, preserving the surrounding prose. */ }
    return null;
}

export function descriptionTermReference(value) {
    return readPhraseReference(value) ? String(value) : '';
}

export function renderPhraseMark(value, html, editing = false) {
    const data = readPhraseReference(value);
    if (!data) return html;
    const attrs = 'class="novel-description-term" data-glossary-term="' + value + '"';
    if (editing) return '<span ' + attrs + '>' + html + '</span>';
    const pending = data.ref.startsWith('request:') ? ' disabled data-request-id="' + data.ref.slice(8) + '"' : '';
    return '<button type="button" ' + attrs + pending + ' aria-haspopup="dialog" aria-expanded="false">' + html + '</button>';
}

function normalizeDescriptionOps(ops) {
    if (!Array.isArray(ops)) return [];
    const normalized = [];
    for (const op of ops) {
        if (typeof op?.insert === 'string' && op.insert.length) {
            const attributes = {};
            if (op.attributes?.bold === true) attributes.bold = true;
            if (op.attributes?.italic === true) attributes.italic = true;
            const termId = descriptionTermReference(op.attributes?.descriptionTerm);
            if (termId) attributes.descriptionTerm = termId;
            normalized.push({ insert: op.insert, ...(Object.keys(attributes).length && { attributes }) });
        } else if (op?.insert?.descriptionDivider === true) {
            normalized.push({ insert: { descriptionDivider: true } });
        }
    }
    return normalized;
}

export function readNovelDescription(value) {
    const text = String(value ?? '');
    if (text.startsWith(DESCRIPTION_PREFIX)) {
        try {
            return normalizeDescriptionOps(JSON.parse(text.slice(DESCRIPTION_PREFIX.length)));
        } catch {
            // A damaged marker is still editable as raw text.
        }
    }

    const ops = [];
    for (const line of text.split(/\r?\n/)) {
        if (LEGACY_DIVIDER.test(line.trim())) {
            ops.push({ insert: { descriptionDivider: true } });
            continue;
        }
        let offset = 0;
        for (const match of line.matchAll(LEGACY_EMPHASIS)) {
            if (offset < match.index) ops.push({ insert: line.slice(offset, match.index) });
            ops.push({
                insert: match[2],
                attributes: { ...(match[1] !== '*' && { bold: true }), ...(match[1] !== '**' && { italic: true }) }
            });
            offset = match.index + match[0].length;
        }
        ops.push({ insert: `${line.slice(offset)}\n` });
    }
    return ops;
}

export function writeNovelDescription(ops) {
    const normalized = normalizeDescriptionOps(ops);
    if (!normalized.some(({ insert }) => typeof insert === 'string' ? insert.trim() : insert.descriptionDivider)) return '';
    return DESCRIPTION_PREFIX + JSON.stringify(normalized);
}

export function novelDescriptionText(value) {
    return readNovelDescription(value)
        .map(({ insert }) => typeof insert === 'string' ? insert : '———\n')
        .join('').trimEnd();
}

const escapeDescriptionText = text => text.replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[char]));

export function renderNovelDescription(value, limit = Infinity) {
    let html = '';
    let paragraph = '';
    let paragraphHasText = false;
    let glossaryTerm = '';
    let glossaryText = '';
    let remaining = limit;
    const closeGlossaryTerm = () => {
        if (!glossaryTerm) return;
        paragraph += renderPhraseMark(glossaryTerm, glossaryText);
        glossaryTerm = '';
        glossaryText = '';
    };
    const closeParagraph = () => {
        closeGlossaryTerm();
        if (paragraphHasText) html += `<p>${paragraph}</p>`;
        paragraph = '';
        paragraphHasText = false;
    };

    for (const { insert, attributes } of readNovelDescription(value)) {
        if (remaining <= 0) break;
        if (typeof insert !== 'string') {
            closeParagraph();
            html += '<hr class="novel-description-divider">';
            remaining -= 4;
            continue;
        }
        const parts = insert.split('\n');
        for (let index = 0; index < parts.length && remaining > 0; index++) {
            if (index > 0) {
                closeParagraph();
                remaining--;
            }
            const part = parts[index].slice(0, Math.max(0, remaining));
            if (!part) continue;
            remaining -= part.length;
            paragraphHasText ||= Boolean(part.trim());
            let rendered = escapeDescriptionText(part);
            if (attributes?.italic) rendered = `<em>${rendered}</em>`;
            if (attributes?.bold) rendered = `<strong>${rendered}</strong>`;
            const term = attributes?.descriptionTerm || '';
            if (term !== glossaryTerm) closeGlossaryTerm();
            if (term && (part.trim() || glossaryTerm)) {
                glossaryTerm = term;
                glossaryText += rendered;
            } else paragraph += rendered;
        }
    }
    if (Number.isFinite(limit)) {
        closeGlossaryTerm();
        paragraph += '…';
        paragraphHasText = true;
    }
    closeParagraph();
    return html;
}

// Палитра привязана к значениям полей, а не к порядку сортировки в фильтрах.
const coverEras = new Map([
    ['современность', 218], ['будущее', 166],
    ['альтернативная история', 12], ['другое', 290]
]);
const coverPerspectives = new Map([
    ['главный герой', 30], ['главная героиня', 42],
    ['гг-шоу', 36], ['гг-гун', 24], ['неизвестно', 48]
]);
const coverRelationships = new Map([
    ['без cp', [-6, 23]], ['лили', [18, 35]],
    ['чистая любовь', [-18, 39]], ['романтика', [6, 46]]
]);

function novelBindingColor(novel) {
    const key = value => String(value ?? '').trim().toLowerCase().replaceAll('–', '-').replaceAll('‑', '-');
    const hue = coverEras.get(key(novel.era));
    const lightness = coverPerspectives.get(key(novel.perspective)) ?? 33;
    const orientation = key(novel.orientation).replace('без ср', 'без cp');
    const [shift, saturation] = coverRelationships.get(orientation) ?? [0, 27];
    return `hsl(${((hue ?? 216) + shift + 360) % 360} ${hue == null ? 11 : saturation}% ${lightness}%)`;
}

// Ширина букв Binding Ink в сотых долях кегля, от А до я.
const bindingAdvances = [
    91,78,84,67,93,71,121,71,98,98,90,90,114,94,90,92,81,82,99,88,105,91,101,85,120,124,94,103,73,81,116,78,
    52,51,48,43,53,45,77,45,54,54,50,53,71,54,49,52,53,46,79,51,76,52,59,49,76,84,62,66,47,47,73,49
];

function novelBindingTitle(title) {
    const chars = Array.from(String(title || '').trim().replace(/\s+/gu, ' '));
    const value = chars.length > 160 ? chars.slice(0, 158).join('') + '…' : chars.join('');
    const words = value.replaceAll('ё', 'е').replaceAll('Ё', 'Е').split(' ').map(word =>
        Array.from(word).reduce((width, ch) => width + (bindingAdvances[ch.charCodeAt(0) - 1040]
            ?? (/[.,:;!']/u.test(ch) ? 34 : ch.charCodeAt(0) < 128 ? 67 : 105)), 0) / 100);
    // Сначала стараемся вместить каждое слово целиком. Для сплошного
    // текста без пробелов оставляем возможность переноса внутри слова.
    const longest = Math.max(...words);
    const total = words.reduce((sum, w) => sum + w + .33, 0);
    let size = Math.min(14, Math.sqrt(2200 / total), Math.max(6, 59 / longest));
    // Равные по длине заголовки занимают разное число строк из-за пробелов.
    while (size > 3) {
        const capacity = 60 / size;
        let lines = 1, used = 0;
        for (const word of words) {
            if (used && used + .33 + word > capacity) {
                lines++;
                used = 0;
            }
            used += (used ? .33 : 0) + word;
            while (used > capacity) {
                used -= capacity;
                lines++;
            }
        }
        if (lines * size * 1.58 <= 76) break;
        size *= .94;
    }
    return { value, size: size.toFixed(2) };
}

function renderNovelCoverPlaceholder(novel, hidden = false) {
    const { value, size } = novelBindingTitle(novel.title);
    return `<span class="novel-cover-placeholder" aria-hidden="true"${hidden ? ' hidden' : ''}
        style="--binding-color:${novelBindingColor(novel)};--binding-size:${size}cqi">
        <span class="binding-label"><span class="binding-title" dir="auto">${escapeHtml(value)}</span>
            <span class="binding-seal"></span></span>
    </span>`;
}

function renderNovelCover(novel, url = novel.cover_url) {
    const src = String(url || '').trim();
    if (!src || src === 'null') return renderNovelCoverPlaceholder(novel);
    return `<img src="${catalogAttribute(src)}" alt="" loading="lazy" onerror="handleCoverError(this)" onload="handleCoverLoad(this)">${renderNovelCoverPlaceholder(novel, true)}`;
}

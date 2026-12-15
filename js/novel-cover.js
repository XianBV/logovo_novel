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

// Размер букв задаётся в долях ширины самой обложки. Учитываем широкие
// иероглифы и длинные слова, а переносы и баланс строк оставляем браузеру.
function novelBindingTitle(title) {
    const chars = Array.from(String(title || '').trim().replace(/\s+/gu, ' '));
    const value = chars.length > 160 ? chars.slice(0, 158).join('') + '…' : chars.join('');
    const units = Array.from(value).reduce((sum, ch) => sum + (
        /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(ch) ? 1 :
        /[\s.,:;!']/u.test(ch) ? .29 : /[ШЩЮЖМW]/u.test(ch) ? .93 : .56
    ), 0);
    const size = Math.min(15, Math.sqrt(3000 / Math.max(1, units))).toFixed(2);
    return { value, size };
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

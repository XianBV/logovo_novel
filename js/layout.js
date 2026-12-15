/* Единый комфортный диапазон всех книжных сеток; на узких экранах остаются две колонки. */
const NOVEL_GRID_MIN_CARD_WIDTH = 150;

function getNovelGridColumnCount(width, gap = 16, cardWidth = NOVEL_GRID_MIN_CARD_WIDTH) {
    return Math.max(2, Math.floor((width + gap) / (cardWidth + gap)));
}

function setupNovelGridSizing() {
    if (typeof ResizeObserver !== 'function') return;
    const selector = '.novels-grid, .home-shelf:not(.home-continue-results)';
    const observed = new Set();
    let frame = 0;
    const update = grid => {
        if (grid.classList.contains('list-view')) return;
        const style = getComputedStyle(grid);
        const width = grid.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
        if (width <= 0) return;
        const gap = parseFloat(style.columnGap) || 0;
        const columns = String(getNovelGridColumnCount(width, gap));
        if (grid.style.getPropertyValue('--novel-grid-columns') !== columns) {
            grid.style.setProperty('--novel-grid-columns', columns);
        }
    };
    const resizeObserver = new ResizeObserver(entries => entries.forEach(entry => update(entry.target)));
    const refresh = () => {
        frame = 0;
        observed.forEach(grid => {
            if (!grid.isConnected) { resizeObserver.unobserve(grid); observed.delete(grid); }
        });
        document.querySelectorAll(selector).forEach(grid => {
            if (!observed.has(grid)) { observed.add(grid); resizeObserver.observe(grid); }
            update(grid);
        });
    };
    const schedule = () => {
        if (!frame) frame = requestAnimationFrame(refresh);
    };
    new MutationObserver(records => {
        if (records.some(record => record.type === 'childList' ||
            record.target.matches?.(selector))) schedule();
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    refresh();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupNovelGridSizing, { once: true });
else setupNovelGridSizing();

function setupPageScrollbar() {
    const root = document.documentElement;
    let idleTimer;
    function showThumb() {
        root.classList.add('page-scrolling');
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => root.classList.remove('page-scrolling'), 800);
    }
    document.addEventListener('scroll', showThumb, { passive: true });
    document.body.addEventListener('scroll', showThumb, { passive: true });
}


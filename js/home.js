const HOME_SHELF_LIMIT = 9;
const HOME_RESUME_LIMIT = 5;
const HOME_HIDDEN_SHELVES = new Set(['completed', 'favorite', 'dropped']);
const HOME_COLLECTIONS = [
    ['het', 'Гет'], ['bl', 'BL'], ['gl', 'GL'], ['no-cp', 'Без CP'],
    ['historical', 'Историческое'], ['xianxia', 'Сянься'], ['modern', 'Современность'],
    ['future', 'Будущее'], ['omegaverse', 'Омегаверс']
];

function homeDailyScore(key) {
    let hash = 2166136261;
    for (const character of key) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
    hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
    return (hash >>> 0) / 4294967296;
}

function pickHomeDailyNovels(novels, shelves, userId, editorial) {
    const byId = new Map(novels.map(novel => [String(novel.novel_id), novel]));
    const excluded = new Set(shelves.filter(row => HOME_HIDDEN_SHELVES.has(row.list_type))
        .map(row => String(row.novel_id)));
    const plan = (editorial.recommendations || []).map(String).filter(id => byId.has(id));
    const visible = plan.filter(id => !excluded.has(id));
    if (!editorial.personal || userId == null) return visible.map(id => byId.get(id));

    // Сохраняем места редакторских замен. Остальные позиции зависят от полок читателя.
    const fixed = new Set(editorial.fixed || []);
    const weights = new Map();
    for (const row of shelves) {
        if (!['favorite', 'completed'].includes(row.list_type)) continue;
        for (const tag of byId.get(String(row.novel_id))?.tags || []) {
            if (tag.id != null) weights.set(tag.id, (weights.get(tag.id) || 0) + (row.list_type === 'favorite' ? 3 : 1));
        }
    }
    const ranked = [];
    for (const [id, novel] of byId) {
        if (fixed.has(id) || excluded.has(id)) continue;
        const affinity = (novel.tags || []).reduce((sum, tag) => sum + (weights.get(tag.id) || 0), 0);
        const pos = plan.indexOf(id);
        const bonus = pos === -1 ? 0 : 1.15 - pos * .08;
        ranked.push({ novel, score: bonus + Math.log1p(affinity) + homeDailyScore([editorial.day,userId,id].join(':')) });
    }
    ranked.sort((a,b) => b.score - a.score);
    let next = 0;
    return plan.map(id => fixed.has(id) && !excluded.has(id) ? byId.get(id) : ranked[next++]?.novel).filter(Boolean);
}

function homeNovelReference(novel) {
    return encodeURIComponent(novel.access_type === 'public' ? novel.novel_id : novel.slug || novel.novel_id);
}

function homeNovelUrl(novel) {
    return `?page=novel-details&amp;id=${homeNovelReference(novel)}`;
}

function renderHomeShelf(novels) {
    return novels.map(novel => `<li class="home-pick">
        <a href="${homeNovelUrl(novel)}" aria-label="${catalogAttribute(novel.title)}" onclick="handleLinkClick(event)" draggable="false">
            <span class="home-pick-cover novel-cover">${renderNovelCover(novel)}</span>
            <span class="home-pick-name">${escapeHtml(novel.title)}</span>
        </a>
    </li>`).join('');
}

function layoutHomePickNames(labels) {
    const visible = labels.filter(label => label.isConnected && label.clientWidth);
    for (const label of visible) label.textContent = label.parentElement.getAttribute('aria-label');
    const range = document.createRange();
    const breaks = visible.map(label => {
        const node = label.firstChild;
        if (!node) return 0;
        range.selectNodeContents(node);
        if (range.getClientRects().length <= 1) return 0;
        let low = 0, high = node.length;
        while (high - low > 1) {
            const middle = Math.floor((low + high) / 2);
            range.setEnd(node, middle);
            if (range.getClientRects().length > 1) high = middle;
            else low = middle;
        }
        return low;
    });
    visible.forEach((label, index) => {
        if (!breaks[index]) return;
        const rest = label.firstChild.splitText(breaks[index]);
        const line = document.createElement('span');
        line.className = 'home-pick-last-line';
        rest.replaceWith(line);
        line.append(rest);
    });
    for (const label of visible) {
        const line = label.lastElementChild;
        if (!line) continue;
        const text = line.firstChild;
        range.selectNodeContents(text);
        const width = line.getBoundingClientRect().width;
        if (range.getBoundingClientRect().width <= width) continue;
        const dots = line.appendChild(document.createTextNode('…'));
        range.selectNodeContents(dots);
        const available = width - range.getBoundingClientRect().width;
        range.setStart(text, 0);
        let low = 0, high = text.length;
        while (high - low > 1) {
            const middle = Math.floor((low + high) / 2);
            range.setEnd(text, middle);
            if (range.getBoundingClientRect().width <= available) low = middle;
            else high = middle;
        }
        if (Intl.Segmenter) low = new Intl.Segmenter('ru').segment(text.data).containing(low).index;
        text.data = text.data.slice(0, low).trimEnd();
    }
}

function setupHomeShelf(shelf) {
    let drag;
    let dragged = false;
    shelf.addEventListener('pointerdown', event => {
        dragged = false;
        if (event.pointerType !== 'mouse' || event.button !== 0 || shelf.scrollWidth <= shelf.clientWidth) return;
        drag = { id: event.pointerId, x: event.clientX, left: shelf.scrollLeft };
    });
    shelf.addEventListener('pointermove', event => {
        if (!drag || drag.id !== event.pointerId) return;
        if (!(event.buttons & 1)) {
            drag = null;
            return;
        }
        const distance = event.clientX - drag.x;
        if (!dragged && Math.abs(distance) < 6) return;
        if (!dragged) shelf.setPointerCapture(event.pointerId);
        dragged = true;
        shelf.scrollLeft = drag.left - distance;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        shelf.addEventListener(type, () => { drag = null; });
    }
    shelf.addEventListener('dragstart', event => event.preventDefault());
    shelf.addEventListener('click', event => {
        if (!dragged || event.detail === 0) return;
        event.preventDefault();
        event.stopPropagation();
        dragged = false;
    }, true);
}

function renderHomeShelfSkeleton(count) {
    return Array.from({ length: count }, () => `<li class="home-pick" aria-hidden="true">
        <div class="home-pick-skeleton">
            <span class="home-pick-cover skeleton"></span>
            <span class="home-pick-name home-pick-name-skeleton">
                <span class="skeleton"></span><span class="skeleton"></span>
            </span>
        </div>
    </li>`).join('');
}

function showHomeSkeleton(container) {
    const showContinue = STATE.currentUser?.user_id != null ||
        (!STATE.initialDataScope && localStorage.getItem('session_token'));
    container.innerHTML = `<div class="page-content home-page">
        <div class="home-tools">
            <a class="home-catalog" href="?page=catalog" onclick="handleLinkClick(event)">
                ${renderUiIcon('catalog')}Каталог
            </a>
            <form class="home-search" action="/" method="get" role="search">
                <input type="hidden" name="page" value="catalog">
                <label class="home-search-field">
                    ${renderUiIcon('search')}
                    <span class="home-search-control">
                        <input type="search" name="q" aria-label="Поиск по каталогу" placeholder=" " maxlength="200" autocomplete="off">
                        <span class="home-search-hint" aria-hidden="true">Поиск<span> по каталогу</span></span>
                    </span>
                </label>
            </form>
        </div>
        <p class="home-notice" hidden></p>
        <div class="home-notice home-load-failure" role="alert" hidden><strong>Главная загрузилась не полностью.</strong> <button class="btn btn-ghost btn-sm" type="button">Повторить</button></div>
        <section class="home-daily" aria-busy="true" aria-label="Рекомендации">
            <ul class="home-shelf" tabindex="0" aria-label="Рекомендации" inert>
                ${renderHomeShelfSkeleton(HOME_SHELF_LIMIT)}
            </ul>
            <p class="home-empty" role="status" hidden></p>
        </section>
        <section class="home-continue" aria-labelledby="home-continue-title" aria-busy="true"${showContinue ? '' : ' hidden'}>
            <h2 id="home-continue-title">Продолжить чтение</h2>
            <ul class="home-shelf home-continue-results" tabindex="0" aria-labelledby="home-continue-title" inert>
                ${Array.from({ length: HOME_RESUME_LIMIT }, () => `<li class="home-resume" aria-hidden="true">
                    <span class="home-resume-cover skeleton"></span>
                    <div class="home-resume-text">
                        <span class="home-resume-title skeleton"></span>
                        <span class="home-resume-chapter skeleton"></span>
                    </div>
                </li>`).join('')}
            </ul>
        </section>
        <div class="home-collections" aria-busy="true">
            ${Array.from({ length: 2 }, () => `<section class="home-collection" aria-hidden="true">
                <h2><span class="home-collection-title skeleton"></span></h2>
                <ul class="home-shelf">${renderHomeShelfSkeleton(4)}</ul>
            </section>`).join('')}
        </div>
    </div>`;
    return container.firstElementChild;
}

function renderHomePage() {
    const container = document.getElementById('page-content-container');
    if (!container) return;
    const page = container.querySelector('.home-page') || showHomeSkeleton(container);
    const novels = STATE.novels.filter(novel => !novel.deleted_at && !novel.is_deleted);
    const publicNovels = novels.filter(novel => novel.access_type === 'public');
    const byId = new Map(novels.map(novel => [String(novel.novel_id), novel]));
    const publicById = new Map(publicNovels.map(novel => [String(novel.novel_id), novel]));
    const userId = STATE.currentUser?.user_id;
    const daily = page.querySelector('.home-daily');
    const shelf = daily.querySelector('.home-shelf');
    const continueSection = page.querySelector('.home-continue');
    const continueShelf = continueSection.querySelector('.home-continue-results');
    const collections = page.querySelector('.home-collections');
    continueSection.hidden = userId == null;
    setupHomeShelf(shelf);
    setupHomeShelf(continueShelf);
    page.querySelector('.home-search').addEventListener('submit', event => {
        event.preventDefault();
        const query = event.currentTarget.elements.q.value.trim();
        navigateTo('catalog', query ? { q: query } : {});
    });

    const observer = new ResizeObserver(entries => layoutHomePickNames(entries.map(entry => entry.target)));
    const render = ({ shelves = [], recent = [], editorial = {} }, available = true) => {
        if (!page.isConnected || STATE.currentUser?.user_id !== userId) return;
        const notice = page.querySelector('.home-notice');
        notice.textContent = editorial.announcement || '';
        notice.hidden = !notice.textContent.trim();
        const recommendations = available ? pickHomeDailyNovels(publicNovels, shelves, userId, editorial) : [];
        daily.hidden = Boolean(available && editorial.day && !editorial.recommendations.length);
        shelf.innerHTML = renderHomeShelf(recommendations);
        shelf.hidden = !recommendations.length;
        shelf.inert = false;
        daily.setAttribute('aria-busy', 'false');
        const empty = daily.querySelector('.home-empty');
        empty.hidden = recommendations.length > 0;
        empty.textContent = available ? 'Подходящих рекомендаций пока нет.' : 'Не удалось загрузить рекомендации.';

        const finished = new Set(shelves.filter(row => ['completed', 'dropped'].includes(row.list_type))
            .map(row => String(row.novel_id)));
        const resume = recent.filter(row => byId.has(String(row.novel_id)) && !finished.has(String(row.novel_id))).slice(0, HOME_RESUME_LIMIT);
        continueShelf.innerHTML = resume.map(row => {
            const novel = byId.get(String(row.novel_id));
            const chapterUrl = `?page=chapter-read&amp;novel=${homeNovelReference(novel)}&amp;chapter=${encodeURIComponent(row.chapter_number)}`;
            return `<li class="home-resume">
                <span class="home-resume-cover novel-cover">${renderNovelCover(novel)}</span>
                <div class="home-resume-text">
                    <a class="home-resume-title" href="${homeNovelUrl(novel)}" onclick="handleLinkClick(event)">${escapeHtml(novel.title)}</a>
                    <a class="home-resume-chapter" href="${chapterUrl}" onclick="handleLinkClick(event)">Глава ${escapeHtml(String(row.chapter_number))}</a>
                </div>
            </li>`;
        }).join('');
        continueSection.hidden = !resume.length;
        continueShelf.inert = false;
        continueSection.setAttribute('aria-busy', 'false');

        collections.innerHTML = HOME_COLLECTIONS.map(([key, label]) => {
            const picks = (editorial.collections?.[key] || []).map(id => publicById.get(String(id))).filter(Boolean);
            return picks.length ? `<section class="home-collection" aria-labelledby="home-collection-${key}">
                <h2 id="home-collection-${key}">${escapeHtml(label)}</h2>
                <ul class="home-shelf" tabindex="0" aria-label="${catalogAttribute(label)}">${renderHomeShelf(picks)}</ul>
            </section>` : '';
        }).join('');
        collections.setAttribute('aria-busy', 'false');
        collections.querySelectorAll('.home-shelf').forEach(setupHomeShelf);
        const labels = [...page.querySelectorAll('.home-pick-name')];
        observer.disconnect();
        labels.forEach(label => observer.observe(label));
        document.fonts.ready.then(() => layoutHomePickNames(labels));
    };

    let timer;
    let busy = false;
    const failure = page.querySelector('.home-load-failure');
    const retryDelays = [5000, 15000, 45000];
    failure.querySelector('button').addEventListener('click', () => {
        failure.hidden = true;
        void refresh(!daily.hasAttribute("data-home-loaded"));
    });
    const lifetime = new ResizeObserver(() => {
        if (page.isConnected) return;
        clearTimeout(timer);
        lifetime.disconnect();
        observer.disconnect();
    });
    lifetime.observe(page);
    async function refresh(initial, attempt = 0) {
        const active = () => page.isConnected && STATE.currentUser?.user_id === userId;
        if (busy || !active()) return;
        clearTimeout(timer);
        busy = true;
        try {
            const response = await apiRequest('getHomeReading', {}, true);
            if (!response.success) throw Error();
            if (!active()) return;
            render(response);
            daily.setAttribute("data-home-loaded", "");
            failure.hidden = true;
        } catch {
            if (!active()) return;
            if (attempt < retryDelays.length) {
                timer = setTimeout(() => refresh(initial, attempt + 1), retryDelays[attempt]);
            } else {
                if (initial) render({}, false);
                failure.hidden = false;
                if (typeof reportBrowserIncident === 'function') reportBrowserIncident('HOME_REFRESH_FAILED', 'home');
            }
            return;
        } finally { busy = false; }
        const untilMidnight = 86400000 - ((Date.now() + 5 * 3600000) % 86400000);
        if (active()) timer = setTimeout(() => refresh(false), untilMidnight + 1000);
    }
    void refresh(true);
}

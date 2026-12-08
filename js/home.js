const HOME_SHELF_LIMIT = 9;
const HOME_RESUME_LIMIT = 5;
const HOME_HIDDEN_SHELVES = new Set(['completed', 'favorite', 'dropped']);
const HOME_COLLECTIONS = [
    ['het', 'Гет', novel => /^(романтика|гет|het)$/i.test(novel.orientation)],
    ['bl', 'BL', novel => /^(чистая любовь|bl|яой)$/i.test(novel.orientation)],
    ['gl', 'GL', novel => /^(лили|gl|юри)$/i.test(novel.orientation)],
    ['no-cp', 'Без CP', novel => /^без (cp|ср|пары)$/i.test(novel.orientation)],
    ['historical', 'Историческое', novel => !homeIsXianxia(novel) && (
        /истор|древн|средневек/i.test(novel.era) ||
        homeHasTag(novel, /^(историческое|исторический|история|древний китай)$/i)
    )],
    ['xianxia', 'Сянься', homeIsXianxia],
    ['modern', 'Современность', novel => novel.era === 'Современность'],
    ['future', 'Будущее', novel => novel.era === 'Будущее'],
    ['omegaverse', 'Омегаверс', novel => homeHasTag(novel, /^(омегаверс|a[ /-]?b[ /-]?o|або)$/i)]
];

function homeHasTag(novel, pattern) {
    return (novel.tags || []).some(tag => pattern.test(tag.name));
}

function homeIsXianxia(novel) {
    return homeHasTag(novel, /^(сянься|xianxia)$/i);
}

function homeDayKey(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Qyzylorda', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(now);
}

function homeDailyScore(key) {
    let hash = 2166136261;
    for (const character of key) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
    hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
    return (hash >>> 0) / 4294967296;
}

function pickHomeDailyNovels(novels, shelves, userId, manualIds = []) {
    const byId = new Map(novels.map(novel => [String(novel.novel_id), novel]));
    const excluded = new Set(shelves.filter(row => HOME_HIDDEN_SHELVES.has(row.list_type))
        .map(row => String(row.novel_id)));
    const eligible = id => byId.has(String(id)) && !excluded.has(String(id));

    const manual = manualIds.map(String).filter(eligible);
    if (manual.length) return manual.slice(0, HOME_SHELF_LIMIT).map(id => byId.get(id));

    const day = homeDayKey();
    const key = `novelLair.homeDaily.${userId}`;
    try {
        const cached = JSON.parse(localStorage.getItem(key));
        if (cached?.day === day && Array.isArray(cached.ids)) {
            const selected = cached.ids.map(String).filter(eligible).slice(0, HOME_SHELF_LIMIT);
            if (selected.length) return selected.map(id => byId.get(id));
        }
    } catch {}

    const weights = new Map();
    for (const row of shelves) {
        if (!['favorite', 'completed'].includes(row.list_type)) continue;
        const novel = byId.get(String(row.novel_id));
        for (const tag of novel?.tags || []) {
            if (tag.id == null) continue;
            weights.set(tag.id, (weights.get(tag.id) || 0) + (row.list_type === 'favorite' ? 3 : 1));
        }
    }

    const picks = novels.filter(novel => eligible(novel.novel_id)).map(novel => {
        const affinity = (novel.tags || []).reduce((sum, tag) => sum + (weights.get(tag.id) || 0), 0);
        return { novel, score: Math.log1p(affinity) + homeDailyScore(`${day}:${userId}:${novel.novel_id}`) };
    }).sort((left, right) => right.score - left.score).slice(0, HOME_SHELF_LIMIT).map(row => row.novel);

    try {
        localStorage.setItem(key, JSON.stringify({ day, ids: picks.map(novel => String(novel.novel_id)) }));
    } catch {}
    return picks;
}

function homeCover(novel, compact = false) {
    const fallback = compact
        ? `<span class="novel-cover-placeholder" aria-hidden="true"${novel.cover_url ? ' hidden' : ''}>${renderUiIcon('book')}</span>`
        : renderNovelCoverPlaceholder({ hidden: Boolean(novel.cover_url) });
    if (!novel.cover_url) return fallback;
    return `<img src="${catalogAttribute(novel.cover_url)}" alt="" loading="lazy" onerror="handleCoverError(this)" onload="handleCoverLoad(this)">${fallback}`;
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
            <span class="home-pick-cover novel-cover">${homeCover(novel)}</span>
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
    const novels = STATE.novels.filter(novel => !novel.is_deleted);
    const publicNovels = novels.filter(novel => novel.access_type === 'public');
    const byId = new Map(novels.map(novel => [String(novel.novel_id), novel]));
    const publicById = new Map(publicNovels.map(novel => [String(novel.novel_id), novel]));
    const byUpdate = [...publicNovels].sort((left, right) =>
        String(right.updated_at || right.created_at || '').localeCompare(String(left.updated_at || left.created_at || '')) ||
        Number(right.novel_id) - Number(left.novel_id));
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

    const render = ({ shelves = [], recent = [], editorial = {} }, available = true) => {
        if (!page.isConnected || STATE.currentUser?.user_id !== userId) return;
        const recommendations = available || userId == null
            ? pickHomeDailyNovels(publicNovels, shelves, userId ?? 'guest', editorial.recommendations)
            : [];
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
                <span class="home-resume-cover novel-cover">${homeCover(novel, true)}</span>
                <div class="home-resume-text">
                    <a class="home-resume-title" href="${homeNovelUrl(novel)}" onclick="handleLinkClick(event)">${escapeHtml(novel.title)}</a>
                    <a class="home-resume-chapter" href="${chapterUrl}" onclick="handleLinkClick(event)">Глава ${escapeHtml(String(row.chapter_number))}</a>
                </div>
            </li>`;
        }).join('');
        continueSection.hidden = !resume.length;
        continueShelf.inert = false;
        continueSection.setAttribute('aria-busy', 'false');

        collections.innerHTML = HOME_COLLECTIONS.map(([key, label, matches]) => {
            const candidates = (editorial.collections?.[key] || []).map(id => publicById.get(id)).filter(Boolean);
            const manual = key === 'historical' ? candidates.filter(novel => !homeIsXianxia(novel)) : candidates;
            const picks = (manual.length ? manual : byUpdate.filter(matches)).slice(0, HOME_SHELF_LIMIT);
            return picks.length ? `<section class="home-collection" aria-labelledby="home-collection-${key}">
                <h2 id="home-collection-${key}">${escapeHtml(label)}</h2>
                <ul class="home-shelf" tabindex="0" aria-label="${catalogAttribute(label)}">${renderHomeShelf(picks)}</ul>
            </section>` : '';
        }).join('');
        collections.setAttribute('aria-busy', 'false');
        collections.querySelectorAll('.home-shelf').forEach(setupHomeShelf);
        const labels = [...page.querySelectorAll('.home-pick-name')];
        const observer = new ResizeObserver(entries => layoutHomePickNames(entries.map(entry => entry.target)));
        labels.forEach(label => observer.observe(label));
        document.fonts.ready.then(() => layoutHomePickNames(labels));
    };

    apiRequest('getHomeReading', {}, true).then(response => {
        render(response.success ? response : {}, response.success);
    }).catch(() => render({}, false));
}

function openHomeEditor(container, novels, editorial) {
    const groups = [['recommendations', 'Рекомендации'], ...HOME_COLLECTIONS];
    const selected = new Map(groups.map(([key]) => [
        key, [...(key === 'recommendations' ? editorial.recommendations || [] : editorial.collections?.[key] || [])]
    ]));
    const byId = new Map(novels.map(novel => [String(novel.novel_id), novel]));
    for (const [key, ids] of selected) {
        selected.set(key, ids.filter(id => byId.has(id) && (key !== 'historical' || !homeIsXianxia(byId.get(id)))));
    }

    const dialog = document.createElement('dialog');
    dialog.className = 'home-editor';
    dialog.setAttribute('aria-labelledby', 'home-editor-title');
    dialog.innerHTML = `<form>
        <div class="home-editor-header">
            <h2 id="home-editor-title">Настройки главной</h2>
            <button class="home-editor-icon" type="button" data-close aria-label="Закрыть">${renderUiIcon('close')}</button>
        </div>
        <div class="home-editor-body">
            <label>Объявление
                <textarea class="form-input" name="announcement" rows="3" maxlength="600" autocomplete="off"></textarea>
            </label>
            <label>Подборка
                <select class="form-input" name="group">${groups.map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}</select>
            </label>
            <div class="home-editor-selection">
                <span class="home-editor-mode"></span>
                <button class="home-editor-link" type="button" data-reset>Автоматический выбор</button>
            </div>
            <ol class="home-editor-selected"></ol>
            <label>Добавить новеллу
                <input class="form-input" name="search" type="search" placeholder="Название или автор" autocomplete="off">
            </label>
            <ul class="home-editor-results" aria-label="Результаты поиска"></ul>
            <p class="home-editor-error" role="alert"></p>
        </div>
        <div class="home-editor-footer">
            <button class="home-editor-save" type="submit">Сохранить</button>
        </div>
    </form>`;
    container.append(dialog);
    const form = dialog.querySelector('form');
    const { announcement, group, search } = form.elements;
    announcement.value = editorial.announcement || '';
    const list = dialog.querySelector('.home-editor-selected');
    const results = dialog.querySelector('.home-editor-results');
    const mode = dialog.querySelector('.home-editor-mode');
    const reset = dialog.querySelector('[data-reset]');
    const submit = dialog.querySelector('[type="submit"]');
    const error = dialog.querySelector('.home-editor-error');

    const renderResults = () => {
        const ids = selected.get(group.value);
        const query = search.value.trim().toLocaleLowerCase('ru');
        results.replaceChildren();
        if (!query || ids.length >= HOME_SHELF_LIMIT) return;
        const matches = novels.filter(novel => !ids.includes(String(novel.novel_id)) &&
            (group.value !== 'historical' || !homeIsXianxia(novel)) &&
            getCatalogSearchMatch(novel, query)).slice(0, 7);
        results.innerHTML = matches.length ? matches.map(novel => `<li>
            <button type="button" data-add="${catalogAttribute(String(novel.novel_id))}">
                <span>${escapeHtml(novel.title)}</span>${renderUiIcon('plus')}
            </button>
        </li>`).join('') : '<li class="home-editor-hint">Ничего не найдено.</li>';
    };
    const renderSelection = () => {
        const ids = selected.get(group.value);
        mode.textContent = ids.length ? `Выбрано ${ids.length} из ${HOME_SHELF_LIMIT}` : 'Автоматический выбор';
        reset.hidden = !ids.length;
        search.disabled = ids.length >= HOME_SHELF_LIMIT;
        list.innerHTML = ids.map(id => `<li>
            <span>${escapeHtml(byId.get(id).title)}</span>
            <button class="home-editor-icon" type="button" data-remove="${catalogAttribute(id)}"
                aria-label="${catalogAttribute('Убрать ' + byId.get(id).title)}">${renderUiIcon('close')}</button>
        </li>`).join('');
        renderResults();
    };
    group.addEventListener('change', () => {
        search.value = '';
        renderSelection();
    });
    search.addEventListener('input', renderResults);
    search.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            results.querySelector('button')?.click();
        }
    });
    results.addEventListener('click', event => {
        const id = event.target.closest('[data-add]')?.dataset.add;
        if (!id) return;
        selected.get(group.value).push(id);
        renderSelection();
        (search.disabled ? group : search).focus();
    });
    list.addEventListener('click', event => {
        const id = event.target.closest('[data-remove]')?.dataset.remove;
        if (!id) return;
        selected.set(group.value, selected.get(group.value).filter(value => value !== id));
        renderSelection();
        search.focus();
    });
    reset.addEventListener('click', () => {
        selected.set(group.value, []);
        renderSelection();
        search.focus();
    });
    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', closeDialogOnBackdrop);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (submit.disabled) return;
        submit.disabled = true;
        error.textContent = '';
        const { recommendations, ...collections } = Object.fromEntries(selected);
        try {
            const response = await apiPostRequest('saveHomeEditorial', { editorial: {
                recommendations,
                collections,
                announcement: announcement.value
            } });
            if (!response.success) throw new Error(response.error || 'Не удалось сохранить изменения.');
            showToast('Настройки главной сохранены.', 'success');
            if (dialog.open) dialog.close();
        } catch (failure) {
            error.textContent = failure.message || 'Не удалось сохранить изменения.';
        } finally {
            submit.disabled = false;
        }
    });
    renderSelection();
    dialog.showModal();
}

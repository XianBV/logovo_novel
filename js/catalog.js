/* ==========================================
   ЛОГОВО НОВЕЛЛ — КАТАЛОГ
   Карточки, поиск, фильтры, сортировка и пагинация
   ========================================== */

console.log('📦 catalog.js загружен');

const CATALOG_BATCH_SIZE = 24;
let catalogVisibleBatches = 1;
let catalogLoadObserver = null;
let catalogServerTotal = null;
let catalogFilterFacets = null;
let catalogPageRevision = 0;
let catalogPendingInitialization = null;
let catalogMorePending = false;

function fetchCatalogPage(offset, limit, mode, anchor = '', withMetadata = false) {
    return apiRequest('getCatalogPage', {
        q: STATE.catalogSearchQuery, filters: JSON.stringify(STATE.currentFilters),
        sort: STATE.sortBy || 'year', order: STATE.sortOrder || 'desc', offset, limit, anchor, mode, ...(withMetadata && { meta: '1' })
    }, true).then(response => {
        if (!response.success) throw new Error(response.error || 'Каталог недоступен');
        return response;
    });
}

async function renderServerCatalog(page, snapshot, initializeFilters = catalogPendingInitialization) {
    const revision = ++catalogPageRevision;
    const identity = localStorage.getItem('session_token');
    const mode = getCatalogLoadingMode();
    const limit = mode === 'infinite' ? CATALOG_BATCH_SIZE : STATE.itemsPerPage;
    const stillCurrent = () => revision === catalogPageRevision && identity === localStorage.getItem('session_token') &&
        isCatalogRoute(readPageRoute(new URLSearchParams(location.search)).page);
    stopCatalogAutoLoad();
    document.getElementById('novels-grid')?.setAttribute('aria-busy', 'true');
    try {
        const response = await fetchCatalogPage(mode === 'infinite' ? 0 : (Math.max(1, Math.floor(page) || 1)-1)*limit, limit, mode, snapshot?.anchorId, Boolean(initializeFilters));
        if (!stillCurrent()) return;
        if (initializeFilters) {
            catalogPendingInitialization = null;
            if (initializeFilters(response)) return renderServerCatalog(page, snapshot);
        }
        const novels = [...response.novels];
        let batches = 1;
        // Refetch only the chunks needed to restore an earlier scrolling position.
        if (mode === 'infinite' && snapshot) {
            const target = Math.max(snapshot.batches || 1, Math.floor(response.anchorIndex/limit)+1);
            for (; batches < target && batches*limit < response.total; batches++) {
                const chunk = await fetchCatalogPage(batches*limit, limit, mode);
                if (!stillCurrent()) return;
                if (chunk.offset !== batches*limit || !chunk.novels.length) break;
                novels.push(...chunk.novels);
            }
        }
        catalogServerTotal = response.total;
        STATE.filteredNovels = novels;
        STATE.currentPage = mode === 'pages' ? Math.floor(response.offset/limit)+1 : 1;
        catalogVisibleBatches = batches;
        updateCatalogPageUrl(snapshot);
        renderNovelsGrid(novels);
        renderPagination();
        updateFilterInfo();
    } catch {
        if (!stillCurrent()) return;
        const grid = document.getElementById('novels-grid');
        if (grid) {
            grid.removeAttribute('aria-busy');
            grid.innerHTML = '<div class="no-results" role="status"><p>Не удалось загрузить каталог.</p><button type="button" class="btn btn-secondary">Повторить</button></div>';
            grid.querySelector('button').addEventListener('click', () => renderServerCatalog(page, snapshot, initializeFilters));
        }
    }
}


function getCatalogLoadingMode() {
    try {
        if (localStorage.getItem('catalog-loading-mode') === 'pages') return 'pages';
    } catch { /* Без хранилища работает режим по умолчанию. */ }
    return 'infinite';
}

function setCatalogLoadingMode(mode) {
    if (mode !== 'pages' && mode !== 'infinite') return;
    try {
        localStorage.setItem('catalog-loading-mode', mode);
        globalThis.personalDisplay?.remember('catalog_loading', mode);
    } catch {
        document.getElementById('catalog-loading-mode').value = getCatalogLoadingMode();
        showToast('Не удалось сохранить режим загрузки', 'error');
    }
}

function getCatalogCards() {
    return Array.from(document.querySelectorAll('#novels-grid :is(.novel-card-link, .novel-row-link)'));
}

function saveCatalogHistoryPosition(novelId) {
    const cards = getCatalogCards();
    const isVisible = card => {
        const rect = card.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < window.innerHeight;
    };
    const selected = novelId && cards.find(card => card.dataset.novelId === novelId);
    const anchor = selected && isVisible(selected) ? selected : cards.find(isVisible);
    const scrollInBody = !window.scrollY && document.body.scrollTop > 0;
    const catalogState = {
        scrollTop: scrollInBody ? document.body.scrollTop : window.scrollY,
        scrollInBody,
        anchorId: anchor?.dataset.novelId,
        anchorTop: anchor?.getBoundingClientRect().top,
        batches: catalogVisibleBatches,
        page: STATE.currentPage,
        input: document.getElementById('search-input')?.value || '',
        query: STATE.catalogSearchQuery,
        filters: STATE.currentFilters
    };
    const route = readPageRoute(new URLSearchParams(window.location.search));
    window.history.scrollRestoration = 'manual';
    window.history.replaceState({ ...window.history.state, ...route, catalogState }, '');
}

function restoreCatalogPosition(snapshot) {
    if (!snapshot) return;
    const anchor = snapshot.anchorId && getCatalogCards().find(card => card.dataset.novelId === snapshot.anchorId);
    const currentTop = snapshot.scrollInBody ? document.body.scrollTop : window.scrollY;
    const top = anchor ? currentTop + anchor.getBoundingClientRect().top - snapshot.anchorTop : snapshot.scrollTop;
    if (snapshot.scrollInBody) document.body.scrollTop = top;
    else window.scrollTo({ top, behavior: 'instant' });
}

async function renderCatalogPage(isSkeleton = false, params = {}, snapshot = null) {
    showSection('search-section');
    showSection('novels-container');
    
    const grid = document.getElementById('novels-grid');
    if (!grid) return;

    if (isSkeleton) {
        stopCatalogAutoLoad();
        showSkeletonCards();
        return;
    }

    const linkedFacet = getLinkedCatalogFacet(params);
    const linkedQuery = typeof params.q === 'string' ? params.q.trim().slice(0, 200) : '';
    const requestedPage = snapshot?.page ?? Number(params.p);
    if (typeof apiRequest === 'function') {
        readCatalogFilterControls();
        if (snapshot) {
            STATE.currentFilters = { ...snapshot.filters };
            setCatalogSearch(snapshot.input, snapshot.query);
        } else if (linkedFacet || params.tag || Object.hasOwn(params, 'q')) {
            resetFilterControlsAndState();
            setCatalogSearch(linkedQuery, linkedQuery.toLocaleLowerCase('ru'));
            if (linkedFacet) STATE.currentFilters[linkedFacet.key] = linkedFacet.value;
            if (params.tag) STATE.currentFilters.includeTags = [params.tag];
        }
        catalogPendingInitialization = metadata => {
            catalogFilterFacets = metadata.facets;
            STATE.config = metadata.config || STATE.config;
            STATE.tags = metadata.tags || [];
            const sent = JSON.stringify(STATE.currentFilters);
            setupAdvancedFilters(linkedFacet);
            for (const [key, [id]] of Object.entries(CATALOG_FILTER_FIELDS)) {
                const field = document.getElementById(id);
                if (field) field.value = STATE.currentFilters[key] ?? '';
            }
            if (!snapshot && params.tag && !STATE.tags.some(tag => tag.name === params.tag)) {
                STATE.currentFilters.includeTags = [];
            }
            updateTagMapSelectionFromState();
            readCatalogFilterControls();
            // Retry only if metadata invalidated a previously selected filter.
            return sent !== JSON.stringify(STATE.currentFilters);
        };
        await renderServerCatalog(requestedPage, snapshot);
        restoreCatalogPosition(snapshot);
        return;
    }
    if (snapshot) STATE.currentFilters = { ...snapshot.filters };
    setupAdvancedFilters(linkedFacet);
    if (snapshot) {
        for (const [key, [id]] of Object.entries(CATALOG_FILTER_FIELDS)) {
            const field = document.getElementById(id);
            if (field) field.value = snapshot.filters[key] ?? '';
        }
        updateTagMapSelectionFromState();
        setCatalogSearch(snapshot.input, snapshot.query);
    } else if (linkedFacet || params.tag || Object.hasOwn(params, 'q')) {
        resetFilterControlsAndState();
        setCatalogSearch(linkedQuery, linkedQuery.toLocaleLowerCase('ru'));
        if (linkedFacet) document.getElementById(CATALOG_FACETS[linkedFacet.key][0]).value = linkedFacet.value;
        if (STATE.tags.some(tag => tag.name === params.tag)) {
            STATE.currentFilters.includeTags = [params.tag];
            updateTagMapSelectionFromState();
        }
    }
    await applyFiltersAndSort(snapshot?.page ?? Number(params.p), snapshot);
    restoreCatalogPosition(snapshot);
}

function setCatalogSearch(input, query) {
    STATE.catalogSearchQuery = query;
    document.getElementById('search-input').value = input;
    document.getElementById('catalog-search-clear').hidden = !input;
}

function renderSkeletonCard() {
    if (STATE.viewMode === 'list') return renderNovelListSkeleton();
    const card = `
        <div class="novel-card skeleton-card grid-view-card" aria-hidden="true">
            <div class="novel-cover skeleton"></div>
            <div class="novel-info">
                <div class="novel-title">
                    <span class="skeleton catalog-skeleton-line"></span>
                    <span class="skeleton catalog-skeleton-line"></span>
                </div>
            </div>
        </div>`;
    return `<div class="novel-card-link">${card}</div>`;
}

function showSkeletonCards(count = 12) {
    const grid = document.getElementById('novels-grid');
    if (!grid) return;
    
    grid.classList.toggle('list-view', STATE.viewMode === 'list');
    grid.setAttribute('aria-busy', 'true');
    
    // Генерируем skeleton карточки
    const skeletons = Array(count).fill(null).map(() => renderSkeletonCard()).join('');
    grid.innerHTML = skeletons;
}

function renderNovelsGrid(novels) {
    const grid = document.getElementById('novels-grid');
    const statsBar = document.getElementById('stats-bar');
    const novelsCount = document.getElementById('novels-count');
    
    if (!grid) return;
    grid.removeAttribute('aria-busy');
    
    // Обновляем статистику
    const total = catalogServerTotal ?? novels.length;
    const filterResult = document.getElementById('catalog-filter-result');
    for (const count of [novelsCount, filterResult].filter(Boolean)) {
        count.textContent = `${total} ${getNounEnding(total, 'новелла', 'новеллы', 'новелл')}`;
        count.classList.remove('skeleton-loader');
    }

    if (statsBar) statsBar.style.display = 'flex';
    grid.classList.toggle('list-view', STATE.viewMode === 'list');
    STATE.totalPages = Math.ceil(total / STATE.itemsPerPage);
    
    if (novels.length === 0) {
        const hasFilters = getCatalogActiveFilters().length > 0;
        grid.innerHTML = `
            <div class="no-results">
                <h3>Новеллы не найдены</h3>
                <p>${hasFilters ? 'Попробуйте изменить условия или сбросить фильтры.' : 'Попробуйте изменить поисковый запрос.'}</p>
                ${hasFilters ? '<button type="button" class="btn btn-secondary btn-sm" onclick="clearFilters(event)">Сбросить фильтры</button>' : ''}
            </div>
        `;
        return;
    }
    
    // Пагинация
    const infinite = getCatalogLoadingMode() === 'infinite';
    const startIdx = infinite ? 0 : (STATE.currentPage - 1) * STATE.itemsPerPage;
    const endIdx = infinite ? catalogVisibleBatches * CATALOG_BATCH_SIZE : startIdx + STATE.itemsPerPage;
    const pageNovels = catalogServerTotal === null ? novels.slice(startIdx, endIdx) : novels;
    
    grid.innerHTML = renderNovelCards(pageNovels);
}

function getNovelGridClassName(extraClass = '', viewMode = STATE.viewMode) {
    return ['novels-grid', extraClass, viewMode === 'list' ? 'list-view' : ''].filter(Boolean).join(' ');
}

function renderNovelCards(novels) {
    return novels.map(novel => renderNovelCard(novel)).join('');
}

function renderNovelCollection(novels, extraClass = '') {
    return `<div class="${getNovelGridClassName(extraClass)}">${renderNovelCards(novels)}</div>`;
}

function catalogAttribute(value) {
    return escapeHtml(String(value ?? '')).replaceAll('"', '&quot;');
}

function inlineStringArgument(value) {
    return catalogAttribute(JSON.stringify(String(value ?? '')));
}

const NOVEL_LANGUAGE_CODES = new Map([
    ['Китайский', 'ZH'],
    ['Корейский', 'KO'],
    ['Японский', 'JA'],
    ['Английский', 'EN'],
    ['Русский', 'RU']
]);

function getNovelListCount(value, allowZero = true) {
    if (value === null || value === undefined || value === '') return null;
    const count = Number(value);
    return Number.isSafeInteger(count) && count >= (allowZero ? 0 : 1) ? count : null;
}

function renderNovelListMetadata(novel) {
    const meta = [novel.era, novel.orientation, novel.perspective].filter(Boolean).join(' · ');
    const published = getNovelListCount(novel.published_count);
    const total = getNovelListCount(novel.original_chapter_count, false);
    const progress = getNovelListCount(novel.list_reading_percent, false);
    const canCompare = published !== null && total !== null && published <= total;
    const formatCount = value => value.toLocaleString('ru-RU');
    const count = published !== null
        ? (canCompare ? `<strong>${formatCount(published)} из ${formatCount(total)}</strong> глав`
            : `Опубликовано <strong>${formatCount(published)}</strong> ${getNounEnding(published, 'глава', 'главы', 'глав')}`)
        : (total === null ? '' : `<strong>${formatCount(total)}</strong> ${getNounEnding(total, 'глава', 'главы', 'глав')} в оригинале`);
    const authors = novel.authors?.length ? novel.authors : (novel.author && novel.author !== 'Автор не указан' ? [{ name: novel.author }] : []);
    const tags = (Array.isArray(novel.tags) ? novel.tags : []).filter(tag => tag && tag.is_active !== false)
        .map(tag => typeof tag === 'string' ? tag : tag.name).filter(Boolean);
    const tagIcon = renderUiIcon('tag-mark');
    return `
        <h3 class="novel-title">${escapeHtml(novel.title)}${novel.adult_content === true ? ' <small class="novel-adult-mark">18+</small>' : ''}</h3>
        ${authors.length ? `<p class="novel-author">${authors.map(author => `<a href="${getAuthorHref(author)}" class="author-link-inline" onclick="handleLinkClick(event)">${escapeHtml(author.name)}</a>`).join(', ')}</p>` : ''}
        ${progress !== null && progress <= 100 ? `<span class="novel-row-progress" aria-label="Прочитано ${progress}% опубликованных глав">${progress}%</span>` : ''}
        ${meta ? `<p class="novel-row-classification">${escapeHtml(meta)}</p>` : ''}
        ${count || novel.translation_status ? `<p class="novel-row-chapters">${count ? `<span>${count}</span>` : ''}${novel.translation_status ? `<span class="novel-row-status">${escapeHtml(novel.translation_status)}</span>` : ''}</p>` : ''}
        ${tags.length ? `<p class="novel-row-tags">${tagIcon}<span>${escapeHtml(tags.join(', '))}</span></p>` : ''}`;
}

function renderNovelListSkeleton(extraClass = '') {
    return `<div class="novel-card skeleton-card list-view-card ${extraClass}" aria-hidden="true">
        <div class="novel-cover skeleton"></div>
        <div class="novel-title"><span class="skeleton catalog-skeleton-line"></span></div>
        <div class="novel-author"><span class="skeleton catalog-skeleton-line"></span></div>
        <div class="novel-row-classification"><span class="skeleton catalog-skeleton-line"></span></div>
        <div class="novel-row-chapters"><span class="skeleton catalog-skeleton-line"></span></div>
        <div class="novel-row-tags"><span class="skeleton catalog-skeleton-line"></span></div>
    </div>`;
}

function renderNovelCard(novel, view = STATE.viewMode, extraClass = '') {
    const isListView = view === 'list';
    const useSlug = ['link_only', 'private'].includes(novel.access_type) && novel.slug;
    const identifier = useSlug ? novel.slug : novel.novel_id;
    const title = escapeHtml(novel.title);
    const attribute = catalogAttribute;
    let href = `?page=novel-details&amp;id=${encodeURIComponent(identifier)}`;
    let action = 'handleLinkClick(event)';
    let state = '';
    let overlay = '';
    if (novel.deleted_at || novel.is_deleted) {
        state = 'deleted';
        href = '#';
        action = 'event.preventDefault(); handleRestoreNovel(this.dataset.novelId, event)';
        overlay = '<span class="restore-icon">↩️</span><span>Восстановить</span>';
    } else if (novel.original_status === 'processing') {
        state = 'processing';
        href = '#';
        action = 'event.preventDefault()';
        overlay = '<div class="spinner"></div><span>Создаётся...</span>';
    } else if (novel.original_status === 'error') {
        state = 'error';
        href = '#';
        action = 'event.preventDefault(); handleErrorNovelClick(this.dataset.novelId)';
        overlay = '<span>⚠️</span><span>Ошибка</span>';
    }
    const cardClass = ['novel-card', isListView ? 'list-view-card' : 'grid-view-card', state, extraClass].filter(Boolean).join(' ');
    const linkClass = isListView ? 'novel-row-link' : 'novel-card-link';
    const linkAttributes = `href="${href}" class="${linkClass}" data-novel-id="${attribute(novel.novel_id)}" onclick="${action}"${state === 'processing' ? ' aria-disabled="true" tabindex="-1"' : ''}`;
    const language = novel.language;
    const languageCode = NOVEL_LANGUAGE_CODES.get(language);
    const languageBadge = languageCode
        ? `<span aria-hidden="true">${languageCode}</span><span class="visually-hidden">${escapeHtml(language)}</span>`
        : escapeHtml(language);
    const statusBadge = novel.translation_status
        ? `<span class="novel-status ${getStatusClass(novel.translation_status)}">${escapeHtml(novel.translation_status)}</span>` : '';
    const cover = `
        ${overlay ? `<div class="novel-card-overlay">${overlay}</div>` : ''}
        ${isListView ? '' : statusBadge}
        <div class="novel-cover">
            ${renderNovelCover(novel)}
            ${language ? `<span class="novel-language" title="${catalogAttribute(language)}">${languageBadge}</span>` : ''}
        </div>`;
    if (!isListView) {
        return `<a ${linkAttributes}><div class="${cardClass}">
            ${cover}<div class="novel-info"><h3 class="novel-title">${title}${novel.adult_content === true ? ' <small class="novel-adult-mark">18+</small>' : ''}</h3></div>
        </div></a>`;
    }
    return `<article class="${cardClass}">
        <a ${linkAttributes} aria-label="${attribute(novel.title)}${novel.adult_content === true ? ', 18+' : ''}"></a>
        ${cover}
        ${renderNovelListMetadata(novel)}
    </article>`;
}

function getStatusClass(status) {
    const _status = (status || '').toString().toLowerCase();
    if (_status.includes('продолжается') || _status.includes('ongoing') || _status.includes('в процессе')) return 'status-ongoing';
    if (_status.includes('заморожен') || _status.includes('заброшен') || _status.includes('hiatus') || _status.includes('перерыв')) return 'status-hiatus';
    if (_status.includes('завершен') || _status.includes('completed')) return 'status-completed';
    return 'status-unknown';
}

function handleRestoreNovel(novelId, event) {
    event?.stopPropagation();
    
    showConfirmModal('Восстановить новеллу?', 'Вы уверены, что хотите восстановить эту новеллу из корзины?',
        async () => {
            showLoading(true, { title: 'Восстановление...' });
            try {
                const response = await apiPostRequest('restoreNovel', { novelId: novelId });
                if (response.success) {
                    showToast(response.message, 'success');
                    clearCache();
                    // Обновляем вкладку "Созданные", если мы на странице профиля
                    if (document.querySelector('.profile-page')) {
                        await renderProfileCreatedNovels();
                    }
                } else {
                    throw new Error(response.error);
                }
            } catch (error) {
                showToast('Ошибка: ' + error.message, 'error');
            } finally {
                showLoading(false);
            }
        }
    );
}

function renderPagination() {
    const paginationContainer = document.getElementById('pagination');
    if (!paginationContainer) return;
    stopCatalogAutoLoad();
    const infinite = getCatalogLoadingMode() === 'infinite';
    if (infinite || STATE.totalPages <= 1) {
        paginationContainer.style.display = 'none';
        paginationContainer.innerHTML = '';
        if (infinite) startCatalogAutoLoad();
        return;
    }
    
    // ✨ Теперь мы управляем всем контейнером, а не его частью
    paginationContainer.style.display = 'flex';
    
    const maxButtons = 7;
    const current = STATE.currentPage;
    const total = STATE.totalPages;
    
    // Собираем HTML только для кнопок
    let buttonsHtml = `
        <button class="pagination-btn" ${current === 1 ? 'disabled' : ''} 
                onclick="goToPage(1)" title="Первая страница">«</button>
        <button class="pagination-btn" ${current === 1 ? 'disabled' : ''} 
                onclick="goToPage(${current - 1})" title="Предыдущая">‹</button>
    `;
    
    let startPage = Math.max(1, current - Math.floor(maxButtons / 2));
    let endPage = Math.min(total, startPage + maxButtons - 1);
    
    if (endPage - startPage < maxButtons - 1) {
        startPage = Math.max(1, endPage - maxButtons + 1);
    }
    
    if (startPage > 1) {
        buttonsHtml += `<button class="pagination-btn page-number" onclick="goToPage(1)">1</button>`;
        if (startPage > 2) buttonsHtml += `<span class="pagination-ellipsis">...</span>`;
    }
    
    for (let i = startPage; i <= endPage; i++) {
        buttonsHtml += `
            <button class="pagination-btn page-number ${i === current ? 'active' : ''}" ${i === current ? 'aria-current="page"' : ''}
                    onclick="goToPage(${i})">${i}</button>
        `;
    }
    
    if (endPage < total) {
        if (endPage < total - 1) buttonsHtml += `<span class="pagination-ellipsis">...</span>`;
        buttonsHtml += `<button class="pagination-btn page-number" onclick="goToPage(${total})">${total}</button>`;
    }
    
    buttonsHtml += `
        <button class="pagination-btn" ${current === total ? 'disabled' : ''} 
                onclick="goToPage(${current + 1})" title="Следующая">›</button>
        <button class="pagination-btn" ${current === total ? 'disabled' : ''} 
                onclick="goToPage(${total})" title="Последняя">»</button>
    `;
    
    // ✨ Полностью заменяем содержимое контейнера только кнопками
    paginationContainer.innerHTML = `<div class="pagination-wrapper">${buttonsHtml}</div>`;
}

function stopCatalogAutoLoad() {
    catalogLoadObserver?.disconnect();
    catalogLoadObserver = null;
    const control = document.getElementById('catalog-load-more');
    if (control) control.hidden = true;
}

function startCatalogAutoLoad() {
    if (catalogVisibleBatches * CATALOG_BATCH_SIZE >= (catalogServerTotal ?? STATE.filteredNovels.length)) return;
    const control = document.getElementById('catalog-load-more');
    if (!control) return;
    control.hidden = false;
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
        if (catalogLoadObserver === observer && entries.some(entry => entry.isIntersecting)) loadMoreCatalogNovels();
    }, { rootMargin: '0px 0px 240px' });
    catalogLoadObserver = observer;
    observer.observe(control);
}

async function loadMoreCatalogNovels() {
    const control = document.getElementById('catalog-load-more');
    const grid = document.getElementById('novels-grid');
    if (!grid || !control || control.hidden) return;
    const start = catalogVisibleBatches * CATALOG_BATCH_SIZE;
    if (catalogServerTotal !== null) {
        if (catalogMorePending) return;
        catalogMorePending = true;
        const revision = catalogPageRevision;
        const identity = localStorage.getItem('session_token');
        control.disabled = true;
        try {
            const response = await fetchCatalogPage(start, CATALOG_BATCH_SIZE, 'infinite');
            if (revision !== catalogPageRevision || identity !== localStorage.getItem('session_token') || !isCatalogRoute(readPageRoute(new URLSearchParams(location.search)).page)) return;
            catalogServerTotal = response.total;
            if (response.offset === start && response.novels.length) {
                const ids = new Set(STATE.filteredNovels.map(novel => String(novel.novel_id)));
                const unique = response.novels.filter(novel => !ids.has(String(novel.novel_id)));
                STATE.filteredNovels.push(...unique);
                catalogVisibleBatches++;
                grid.insertAdjacentHTML('beforeend', renderNovelCards(unique));
            }
            catalogMorePending = false;
            renderPagination();
        } catch {
            if (revision === catalogPageRevision) {
                catalogLoadObserver?.disconnect();
                catalogLoadObserver = null;
                showToast('Не удалось загрузить ещё новеллы. Попробуйте снова.', 'error');
            }
        } finally {
            control.disabled = false;
            catalogMorePending = false;
        }
        return;
    }
    const novels = STATE.filteredNovels.slice(start, start + CATALOG_BATCH_SIZE);
    catalogVisibleBatches++;
    grid.insertAdjacentHTML('beforeend', renderNovelCards(novels));
    renderPagination();
}

function goToPage(page) {
    if (page < 1 || page > STATE.totalPages || page === STATE.currentPage) return;
    saveCatalogHistoryPosition();
    const url = new URL(window.location);
    if (page > 1) url.searchParams.set('p', page);
    else url.searchParams.delete('p');
    window.history.pushState(readPageRoute(url.searchParams), '', url);

    if (typeof apiRequest === 'function') {
        void applyFiltersAndSort(page);
        window.scrollTo({ top: 0, behavior: 'instant' });
        document.body.scrollTop = 0;
        return;
    }
    STATE.currentPage = page;
    const novelsToShow = STATE.filteredNovels;
    renderNovelsGrid(novelsToShow);
    renderPagination();
    
    // Прокрутка вверх
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.body.scrollTop = 0;
}

function getNovelAlternateTitles(value) {
    const titles = Array.isArray(value) ? value : String(value ?? '').split('|');
    return titles.map(title => String(title ?? '').trim()).filter(Boolean);
}

const catalogTitleSearchIndex = new WeakMap();

function catalogTitleSearchKey(value) {
    return String(value ?? '').normalize('NFC').trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
}

function getCatalogSearchMatch(novel, query) {
    const { title, alt_titles } = novel;
    let entry = catalogTitleSearchIndex.get(novel);
    if (!entry || entry.title !== title || entry.alt !== alt_titles) {
        const variants = [
            { field: 'title', value: title },
            ...getNovelAlternateTitles(alt_titles).map(value => ({ field: 'alternate', value }))
        ].map(item => ({ ...item, key: catalogTitleSearchKey(item.value) }));
        entry = { title, alt: alt_titles, variants };
        catalogTitleSearchIndex.set(novel, entry);
    }
    return query ? entry.variants.find(item => item.key.includes(query)) || null : null;
}

function setupCatalogLiveSearch() {
    const form = document.getElementById('catalog-search-form');
    const input = document.getElementById('search-input');
    const clear = document.getElementById('catalog-search-clear');
    if (!form || !input || !clear || form.dataset.liveBound) return;
    form.dataset.liveBound = 'true';

    let timer;
    const apply = () => {
        clearTimeout(timer);
        if (isCatalogRoute(readPageRoute(new URLSearchParams(location.search)).page)) performSearch();
    };
    const onInput = event => {
        clear.hidden = !input.value;
        clearTimeout(timer);
        if (!event?.isComposing) timer = setTimeout(apply, 280);
    };
    input.addEventListener('input', onInput);
    input.addEventListener('compositionstart', () => clearTimeout(timer));
    input.addEventListener('compositionend', onInput);
    form.addEventListener('submit', event => {
        event.preventDefault();
        apply();
    });
    clear.addEventListener('click', () => {
        input.value = '';
        clear.hidden = true;
        apply();
        input.focus();
    });
}

function highlightMatch(text, query) {
    const value = String(text ?? '');
    const index = value.toLocaleLowerCase('ru').indexOf(query);
    if (index === -1) return escapeHtml(value);
    const end = index + query.length;
    return `${escapeHtml(value.slice(0, index))}<mark>${escapeHtml(value.slice(index, end))}</mark>${escapeHtml(value.slice(end))}`;
}

function closeDialogOnBackdrop(event) {
    const panel = event.currentTarget;
    if (event.target !== panel) return;
    const bounds = panel.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX >= bounds.right ||
        event.clientY < bounds.top || event.clientY >= bounds.bottom) panel.close();
}

function toggleFilters() {
    const panel = document.getElementById('filters-panel');
    if (!panel) return;
    if (panel.open) return panel.close();

    const scrollPositions = [document.documentElement, document.body].map(element => ({
        element, top: element.scrollTop, left: element.scrollLeft
    }));
    const toggle = document.getElementById('filter-toggle');
    panel.addEventListener('close', () => {
        const tooltip = document.getElementById('custom-tooltip');
        if (tooltip && panel.contains(tooltip)) {
            tooltip.classList.remove('show');
            document.body.appendChild(tooltip);
        }
        toggle?.setAttribute('aria-expanded', 'false');
        toggle?.focus({ preventScroll: true });
        scrollPositions.forEach(({ element, top, left }) => {
            element.scrollTop = top;
            element.scrollLeft = left;
        });
    }, { once: true });
    panel.showModal();
    toggle?.setAttribute('aria-expanded', 'true');
}

function applyFilters() {
    applyFiltersAndSort();
    document.getElementById('filters-panel')?.close();
}

function showCatalogFilterPage(index) {
    const gallery = document.getElementById('catalog-filter-gallery');
    gallery.dataset.requestedPage = String(index);
    selectCatalogFilterTab(gallery, index);
    gallery.scrollTo({ left: gallery.clientWidth * index });
    syncCatalogFilterGallery(gallery);
}

function selectCatalogFilterTab(gallery, index) {
    gallery.parentElement.querySelectorAll('.catalog-filter-nav button').forEach((button, position) => {
        button.setAttribute('aria-current', String(position === index));
    });
}

function syncCatalogFilterGallery(gallery, settled = false) {
    const width = gallery.clientWidth;
    if (!width) return;
    const index = Math.round(gallery.scrollLeft / width);
    // Новая секция получает фокус только у точки остановки прокрутки.
    if (Math.abs(gallery.scrollLeft - index * width) > 2) return;
    const requestedPage = gallery.dataset.requestedPage;
    if (!settled && requestedPage !== undefined && requestedPage !== String(index)) return;
    delete gallery.dataset.requestedPage;
    selectCatalogFilterTab(gallery, index);
    Array.from(gallery.children).forEach((page, position) => {
        page.inert = position !== index;
    });
}

function resetFilterControlsAndState() {
    Object.values(CATALOG_FILTER_FIELDS).forEach(([id]) => {
        const element = document.getElementById(id);
        if (element) {
            element.value = '';
        }
    });

    const tagMapContainer = document.getElementById('filter-tags-map');
    if (tagMapContainer) {
        tagMapContainer.querySelectorAll('.filter-tag-item').forEach(item => {
            item.classList.remove('include-active', 'exclude-active');
            syncCatalogTagButtons(item);
        });
    }
    const tagSearch = document.getElementById('catalog-tag-search');
    if (tagSearch) tagSearch.value = '';
    filterCatalogTags('');

    updateSelectedTagsDisplay('selected-include-tags', [], 'include');
    updateSelectedTagsDisplay('selected-exclude-tags', [], 'exclude');

    document
        .querySelectorAll('input[name="include-tag-mode"][value="any"]')
        .forEach(radio => { radio.checked = true; });

    document
        .querySelectorAll('input[name="exclude-tag-mode"][value="any"]')
        .forEach(radio => { radio.checked = true; });

    STATE.currentFilters = {
        language: '',
        year: '',
        era: '',
        perspective: '',
        orientation: '',
        originalStatus: '',
        translationStatus: '',
        chaptersMin: null,
        chaptersMax: null,
        wordsMin: null,
        wordsMax: null,
        includeTags: [],
        includeTagMode: 'any',
        excludeTags: [],
        excludeTagMode: 'any'
    };
}

function clearFilters(event) {
    const fromResults = event?.currentTarget?.closest('.no-results');
    resetFilterControlsAndState();
    applyFiltersAndSort();
    if (fromResults) document.getElementById('filter-toggle')?.focus({ preventScroll: true });
    showToast('Фильтры сброшены', 'info');
}


const CATALOG_SORT_KEY = 'novel-sort-preference-v2';
const CATALOG_SORT_FIELDS = Object.freeze({
    year: { label: 'Год', short: 'Год', aria: 'Год оригинала', order: 'desc' },
    chapters: { label: 'Обновление', short: 'Главы', aria: 'Обновление по новым главам', order: 'desc' },
    added: { label: 'Добавление', short: 'Добавл.', aria: 'Дата добавления', order: 'desc' },
    title: { label: 'Название', short: 'Назв.', aria: 'Название', order: 'asc' }
});

function readCatalogSortChoice(value) {
    const [field, order, extra] = String(value ?? '').split('_');
    return extra === undefined && Object.hasOwn(CATALOG_SORT_FIELDS, field) && ['asc', 'desc'].includes(order)
        ? { field, order } : { field: 'year', order: 'desc' };
}

function catalogSortDirection(field, order) {
    if (field === 'title') return order === 'asc' ? 'А → Я' : 'Я → А';
    return order === 'desc' ? 'Сначала новые' : 'Сначала старые';
}

function closeCatalogSortPopup(restoreFocus = false) {
    const popup = document.getElementById('sort-popup');
    const trigger = document.getElementById('sort-btn');
    if (!popup || popup.hidden || !trigger) return;
    popup.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus({ preventScroll: true });
}

function positionCatalogSortPopup() {
    const popup = document.getElementById('sort-popup');
    const trigger = document.getElementById('sort-btn');
    if (!popup || popup.hidden || !trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewport = document.documentElement;
    if (!rect.width || rect.bottom < 0 || rect.top > viewport.clientHeight) {
        closeCatalogSortPopup();
        return;
    }
    const gap = 8;
    popup.style.maxHeight = '';
    const naturalHeight = popup.scrollHeight + (popup.offsetHeight - popup.clientHeight);
    const below = viewport.clientHeight - rect.bottom - 2 * gap;
    const above = rect.top - 2 * gap;
    const placeAbove = below < naturalHeight && above > below;
    popup.style.maxHeight = Math.max(0, placeAbove ? above : below) + 'px';
    popup.style.top = (placeAbove ? rect.top - popup.offsetHeight - gap : rect.bottom + gap) + 'px';
    popup.style.left = Math.max(gap, Math.min(rect.left, viewport.clientWidth - popup.offsetWidth - gap)) + 'px';
}

function toggleSortPopup() {
    const popup = document.getElementById('sort-popup');
    const trigger = document.getElementById('sort-btn');
    if (!popup || !trigger) return;
    if (!popup.hidden) return closeCatalogSortPopup();
    updateActiveSortOption();
    popup.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    positionCatalogSortPopup();
    if (!popup.hidden) (popup.querySelector('.sort-option.active') || popup.querySelector('.sort-option'))?.focus({ preventScroll: true });
}

function setupCatalogSortControls() {
    const popup = document.getElementById('sort-popup');
    const trigger = document.getElementById('sort-btn');
    if (!popup || !trigger || trigger.dataset.sortBound) return;
    trigger.dataset.sortBound = 'true';
    trigger.addEventListener('click', toggleSortPopup);
    popup.addEventListener('click', event => {
        const option = event.target.closest('[data-sort-field]');
        if (option) handleSortOptionClick(option.dataset.sortField);
    });
    const outside = event => {
        if (!popup.hidden && !popup.contains(event.target) && !trigger.contains(event.target)) closeCatalogSortPopup();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    trigger.closest('.sort-controls').addEventListener('keydown', event => {
        if (event.key === 'Escape' && !popup.hidden) {
            event.preventDefault();
            event.stopPropagation();
            closeCatalogSortPopup(true);
            return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        if (popup.hidden) {
            if (event.target === trigger && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
                event.preventDefault();
                toggleSortPopup();
            }
            return;
        }
        event.preventDefault();
        const rows = [...popup.querySelectorAll('.sort-option')];
        const i = rows.indexOf(document.activeElement);
        const target = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
            : i < 0 ? (event.key === 'ArrowUp' ? rows.length - 1 : 0)
                : (i + (event.key === 'ArrowUp' ? -1 : 1) + rows.length) % rows.length;
        rows[target]?.focus({ preventScroll: true });
    });
    window.addEventListener('resize', positionCatalogSortPopup, { passive: true });
    window.addEventListener('scroll', positionCatalogSortPopup, { passive: true });
    document.body.addEventListener('scroll', positionCatalogSortPopup, { passive: true });
}

function updateActiveSortOption() {
    document.querySelectorAll('#sort-popup [data-sort-field]').forEach(option => {
        const active = option.dataset.sortField === STATE.sortBy;
        option.classList.toggle('active', active);
        option.setAttribute('aria-pressed', String(active));
        option.querySelector('.sort-option-direction').textContent =
            active ? catalogSortDirection(STATE.sortBy, STATE.sortOrder) : '';
    });
}

function handleSortOptionClick(field) {
    if (!Object.hasOwn(CATALOG_SORT_FIELDS, field)) return;
    const order = STATE.sortBy === field
        ? (STATE.sortOrder === 'asc' ? 'desc' : 'asc')
        : CATALOG_SORT_FIELDS[field].order;
    STATE.sortBy = field;
    STATE.sortOrder = order;
    try {
        localStorage.setItem(CATALOG_SORT_KEY, field + '_' + order);
        globalThis.personalDisplay?.remember('catalog_sort', field + '_' + order);
    } catch { /* Сортировка работает и без хранилища. */ }
    updateSortButtonText(true);
    closeCatalogSortPopup(true);
    applyFiltersAndSort();
}

let catalogSortLabelAnimation;
function updateSortButtonText(animate = false) {
    const button = document.getElementById('sort-btn');
    const label = button?.querySelector('.sort-label');
    const compact = button?.querySelector('.sort-label-compact');
    if (!label || !compact) return;
    const config = CATALOG_SORT_FIELDS[STATE.sortBy] || CATALOG_SORT_FIELDS.year;
    const changed = label.textContent !== config.label;
    button.dataset.direction = STATE.sortOrder;
    button.setAttribute('aria-label', 'Сортировка: ' + config.aria + '. ' + catalogSortDirection(STATE.sortBy, STATE.sortOrder));
    if (!changed) return;
    catalogSortLabelAnimation?.cancel();
    label.textContent = config.label;
    compact.textContent = config.short;
    const visibleLabel = label.getClientRects().length ? label : compact;
    if (animate && typeof visibleLabel.animate === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        catalogSortLabelAnimation = visibleLabel.animate(
            [{ opacity: .1, transform: 'translateY(.52em)' }, { opacity: 1, transform: 'translateY(0)' }],
            { duration: 210, easing: 'cubic-bezier(.19,.85,.31,1)' }
        );
    }
}

function getCatalogSortDatum(novel, field) {
    if (field === 'title') return String(novel.title ?? '').trim() || null;
    if (field === 'year') {
        const year = String(novel.year ?? '').trim();
        return /^[1-9]\d{0,3}$/.test(year) ? Number(year) : null;
    }
    const value = Date.parse(field === 'chapters' ? novel.last_published_at : novel.created_at);
    return Number.isFinite(value) ? value : null;
}

function sortNovelsByCurrentPreference(novels) {
    const field = Object.hasOwn(CATALOG_SORT_FIELDS, STATE.sortBy) ? STATE.sortBy : 'year';
    const multiplier = STATE.sortOrder === 'asc' ? 1 : -1;
    return novels.map(novel => ({ novel, value: getCatalogSortDatum(novel, field) })).sort((a, b) => {
        if ((a.value == null) !== (b.value == null)) return a.value == null ? 1 : -1;
        const comparison = a.value == null ? 0 : field === 'title'
            ? a.value.localeCompare(b.value, 'ru', { sensitivity: 'base' })
            : a.value - b.value;
        return comparison * multiplier || (Number(b.novel.novel_id) || 0) - (Number(a.novel.novel_id) || 0);
    }).map(entry => entry.novel);
}

function readCatalogFilterControls() {
    // --- ШАГ 0: СЧИТЫВАНИЕ ЗНАЧЕНИЙ ФИЛЬТРОВ ИЗ ФОРМЫ ---
    for (const [key, [id]] of Object.entries(CATALOG_FACETS)) {
        STATE.currentFilters[key] = document.getElementById(id)?.value || '';
    }

    STATE.currentFilters.chaptersMin = parseInt(document.getElementById('chapters-min')?.value) || null;
    STATE.currentFilters.chaptersMax = parseInt(document.getElementById('chapters-max')?.value) || null;
    STATE.currentFilters.wordsMin = parseInt(document.getElementById('words-min')?.value) || null;
    STATE.currentFilters.wordsMax = parseInt(document.getElementById('words-max')?.value) || null;

    // --- ИЗМЕНЕНО: Считываем теги и режимы из нового UI ---
    // Теги уже обновлены в STATE.currentFilters функцией updateFiltersFromTagMap()
    // Считываем режимы из радио-кнопок
    STATE.currentFilters.includeTagMode = document.querySelector('input[name="include-tag-mode"]:checked')?.value || 'any';
    STATE.currentFilters.excludeTagMode = document.querySelector('input[name="exclude-tag-mode"]:checked')?.value || 'any';
    // --- Конец изменений ---

}

function applyFiltersAndSort(page = 1, snapshot = null) {
    readCatalogFilterControls();
    if (typeof apiRequest === 'function') return renderServerCatalog(page, snapshot);
    console.log("Applying filters:", STATE.currentFilters); // Лог для отладки

    const query = catalogTitleSearchKey(STATE.catalogSearchQuery);
    let novelsToProcess = STATE.novels.filter(novel => !query || getCatalogSearchMatch(novel, query));

    // --- ШАГ 1: ФИЛЬТРАЦИЯ ---
    novelsToProcess = novelsToProcess.filter(novel => {
        // Простые селекты
        for (const [key, [, field]] of Object.entries(CATALOG_FACETS)) {
            const value = STATE.currentFilters[key];
            if (value && String(novel[field] ?? '').trim() !== value) return false;
        }

        // Диапазоны глав
        const chapterCount = novel.original_chapter_count || 0;
        if (STATE.currentFilters.chaptersMin !== null && chapterCount < STATE.currentFilters.chaptersMin) return false;
        if (STATE.currentFilters.chaptersMax !== null && chapterCount > STATE.currentFilters.chaptersMax) return false;

        // Диапазоны слов (translation_word_count)
        const wordCount = novel.translation_word_count || 0;
        if (STATE.currentFilters.wordsMin !== null && wordCount < STATE.currentFilters.wordsMin) return false;
        if (STATE.currentFilters.wordsMax !== null && wordCount > STATE.currentFilters.wordsMax) return false;


        // Фильтры по тегам (сложная логика)
        const novelTags = novel.tags ? novel.tags.map(t => String(t.name || '').trim()) : []; // Добавим trim на всякий случай

        // Проверка включения
        if (!checkTaxonomyFilter(novelTags, STATE.currentFilters.includeTags, STATE.currentFilters.includeTagMode)) {
            console.log(`   ❌ Провалила проверку ВКЛЮЧЕНИЯ (Include tags: [${STATE.currentFilters.includeTags.join(', ')}])`);
            return false;
        } 

        // Проверка исключения
        if (!checkTaxonomyFilter(novelTags, STATE.currentFilters.excludeTags, STATE.currentFilters.excludeTagMode, true)) {
            console.log(`   ❌ Провалила проверку ИСКЛЮЧЕНИЯ (Exclude tags: [${STATE.currentFilters.excludeTags.join(', ')}])`);
            return false;
        }

        return true; // Прошла все фильтры
    });

    // --- ШАГ 2: СОРТИРОВКА ---
    novelsToProcess =
        sortNovelsByCurrentPreference(novelsToProcess);
    
    // --- ШАГ 3: ОБНОВЛЕНИЕ СОСТОЯНИЯ И РЕНДЕРИНГ ---
    STATE.filteredNovels = novelsToProcess; // Сохраняем отфильтрованный и отсортированный результат
    const mode = getCatalogLoadingMode();
    const totalPages = Math.ceil(novelsToProcess.length / STATE.itemsPerPage);
    const savedPage = Math.max(1, Math.min(Math.floor(page) || 1, totalPages));
    const anchorIndex = snapshot?.anchorId ? novelsToProcess.findIndex(novel => String(novel.novel_id) === snapshot.anchorId) : -1;
    const index = anchorIndex >= 0 ? anchorIndex : (savedPage - 1) * STATE.itemsPerPage;
    STATE.currentPage = mode === 'pages' ? Math.floor(index / STATE.itemsPerPage) + 1 : 1;
    catalogVisibleBatches = mode === 'infinite'
        ? Math.max(Math.floor(index / CATALOG_BATCH_SIZE) + 1, Math.min(snapshot?.batches || 1, Math.ceil(novelsToProcess.length / CATALOG_BATCH_SIZE)))
        : 1;
    updateCatalogPageUrl(snapshot);
    renderNovelsGrid(STATE.filteredNovels); // Обновляем сетку
    renderPagination(); // Обновляем пагинацию
    updateFilterInfo(); // Обновляем инфо о фильтрах/сортировке (если есть)

}

// Поле формы, поле массива новелл, подпись на плашке и имена в конфигурации.
const CATALOG_FACETS = {
    language: ['language-filter', 'language', '', 'languages', 'LANGUAGES'],
    year: ['year-filter', 'year', 'Год: '],
    era: ['era-filter', 'era', '', 'eras', 'ERAS'],
    perspective: ['perspective-filter', 'perspective', '', 'perspectives', 'PERSPECTIVES'],
    orientation: ['orientation-filter', 'orientation', '', 'orientations', 'ORIENTATIONS'],
    originalStatus: ['original-status-filter', 'original_status', 'Оригинал: ', 'statusOptions', 'STATUS_OPTIONS'],
    translationStatus: ['translation-status-filter', 'translation_status', 'Перевод: ', 'statusOptions', 'STATUS_OPTIONS']
};

const CATALOG_FILTER_FIELDS = {
    ...Object.fromEntries(Object.entries(CATALOG_FACETS).map(([key, [id, , prefix]]) => [key, [id, prefix]])),
    chaptersMin: ['chapters-min', 'Глав от '], chaptersMax: ['chapters-max', 'Глав до '],
    wordsMin: ['words-min', 'Слов от '], wordsMax: ['words-max', 'Слов до ']
};

function getLinkedCatalogFacet({ facet, value }) {
    if (!Object.hasOwn(CATALOG_FACETS, facet) || typeof value !== 'string' || !value.trim()) return null;
    return { key: facet, value: value.trim() };
}

function updateCatalogPageUrl(snapshot) {
    const url = new URL(window.location.href);
    const { page, params } = readPageRoute(url.searchParams);
    if (page !== 'home' && page !== 'catalog') return;
    const linkedFacet = getLinkedCatalogFacet(params);
    if (linkedFacet) {
        const value = STATE.currentFilters[linkedFacet.key];
        if (value) url.searchParams.set('value', value);
        else {
            url.searchParams.delete('facet');
            url.searchParams.delete('value');
        }
    }
    if (params.tag && !STATE.currentFilters.includeTags.includes(params.tag)) url.searchParams.delete('tag');
    const typedQuery = document.getElementById('search-input')?.value.trim().slice(0, 200);
    if (typedQuery && STATE.catalogSearchQuery) url.searchParams.set('q', typedQuery);
    else url.searchParams.delete('q');
    if (STATE.currentPage > 1) url.searchParams.set('p', STATE.currentPage);
    else url.searchParams.delete('p');
    if (url.href !== window.location.href || (window.history.state?.catalogState && !snapshot)) {
        const historyState = { ...window.history.state, ...readPageRoute(url.searchParams) };
        if (!snapshot) delete historyState.catalogState;
        window.history.replaceState(historyState, '', url);
    }
}

function getCatalogActiveFilters() {
    const filters = STATE.currentFilters || {};
    const chips = Object.entries(CATALOG_FILTER_FIELDS).flatMap(([key, [, prefix]]) => {
        const value = filters[key];
        return value !== '' && value != null ? [{ key, value, label: prefix + value }] : [];
    });
    for (const [key, prefix] of [['includeTags', '+ '], ['excludeTags', '− ']]) {
        for (const value of filters[key] || []) chips.push({ key, value, label: prefix + value });
    }
    return chips;
}

function removeCatalogActiveFilter(button) {
    const { key, value } = button.dataset;
    if (key === 'includeTags' || key === 'excludeTags') {
        STATE.currentFilters[key] = STATE.currentFilters[key].filter(tag => tag !== value);
        updateTagMapSelectionFromState();
    } else {
        if (!Object.hasOwn(CATALOG_FILTER_FIELDS, key)) return;
        const control = document.getElementById(CATALOG_FILTER_FIELDS[key][0]);
        if (!control) return;
        control.value = '';
    }
    applyFiltersAndSort();
    (document.querySelector('#catalog-active-filters button') || document.getElementById('filter-toggle'))?.focus({ preventScroll: true });
}

function updateFilterInfo() {
    const toggle = document.getElementById('filter-toggle');
    if (!toggle) return;
    const chips = getCatalogActiveFilters();
    const count = chips.length;
    toggle.querySelector('[data-filter-caption]').textContent = count ? `Фильтры · ${count}` : 'Фильтры';
    toggle.classList.toggle('has-filters', count > 0);
    const summary = document.getElementById('catalog-active-filters');
    if (!summary) return;
    summary.hidden = count === 0;
    summary.innerHTML = chips.slice(0, 2).map(({ key, value, label }) => `<button type="button" class="catalog-filter-chip" data-key="${key}" data-value="${catalogAttribute(value)}" onclick="removeCatalogActiveFilter(this)" aria-label="Убрать фильтр: ${catalogAttribute(label)}"><span>${escapeHtml(label)}</span>${renderUiIcon('close')}</button>`).join('')
        + (count > 2 ? `<button type="button" class="catalog-filter-chip" onclick="toggleFilters()" aria-label="Показать остальные выбранные фильтры">+ ещё ${count - 2}</button>` : '');
}

function getSelectedTags(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return [];
    return Array.from(container.querySelectorAll('.filter-tag.active')).map(tag => tag.dataset.value);
}

function checkTaxonomyFilter(itemTaxonomies, selectedTaxonomies, mode, isExclude = false) {
    if (!Array.isArray(itemTaxonomies)) itemTaxonomies = [];
    if (selectedTaxonomies.length === 0) {
        return true;
    }

    const lowerItemTaxonomies = itemTaxonomies.map(t => String(t || '').toLowerCase());
    let result = true; // Результат по умолчанию

    if (isExclude) {
        const matches = tax => lowerItemTaxonomies.includes(String(tax || '').toLowerCase());
        const hasExcluded = mode === 'all'
            ? selectedTaxonomies.every(matches)
            : selectedTaxonomies.some(matches);
        result = !hasExcluded;
        // --- ЛОГ РЕЗУЛЬТАТА ---
        console.log(`   🔍 checkTaxonomyFilter (EXCLUDE): itemTags=[${lowerItemTaxonomies.join(', ')}], selected=[${selectedTaxonomies.join(', ')}], hasExcluded=${hasExcluded}, result=${result}`);
        // ---------------------
    } else {
        if (mode === 'any') {
            const hasIncluded = selectedTaxonomies.some(tax =>
                lowerItemTaxonomies.includes(String(tax || '').toLowerCase())
            );
            result = hasIncluded;
             // --- ЛОГ РЕЗУЛЬТАТА ---
             console.log(`   🔍 checkTaxonomyFilter (INCLUDE any): itemTags=[${lowerItemTaxonomies.join(', ')}], selected=[${selectedTaxonomies.join(', ')}], hasIncluded=${hasIncluded}, result=${result}`);
             // ---------------------
        }
        else if (mode === 'all') {
            const hasAllIncluded = selectedTaxonomies.every(tax =>
                lowerItemTaxonomies.includes(String(tax || '').toLowerCase())
            );
            result = hasAllIncluded;
             // --- ЛОГ РЕЗУЛЬТАТА ---
             console.log(`   🔍 checkTaxonomyFilter (INCLUDE all): itemTags=[${lowerItemTaxonomies.join(', ')}], selected=[${selectedTaxonomies.join(', ')}], hasAllIncluded=${hasAllIncluded}, result=${result}`);
             // ---------------------
        }
    }
    return result; // Возвращаем вычисленный результат
}

function setupAdvancedFilters(linkedFacet) {
    for (const [key, [id, field, , configKey, legacyKey]] of Object.entries(CATALOG_FACETS)) {
        const configured = configKey ? STATE.config[configKey] || STATE.config[legacyKey] || [] : [];
        const values = [...new Set([...configured, ...(catalogFilterFacets?.[key] ?? STATE.novels.map(novel => String(novel[field] ?? '').trim()))].filter(Boolean))];
        if (linkedFacet?.key === key && !values.includes(linkedFacet.value)) values.push(linkedFacet.value);
        if (key === 'year') values.sort((a, b) => Number(b) - Number(a));
        populateSelect(id, values);
    }

    // Рендерим карту тегов
    renderFilterTagMap();

    initTooltips()
}

function populateSelect(selectId, optionsArray) {
    const select = document.getElementById(selectId);
    if (select) {
        const currentValue = select.value;
        // --- НАЧАЛО ИЗМЕНЕНИЙ ---
        // Сохраняем первую опцию ("Выберите...")
        const firstOption = select.options[0];
        // Очищаем все остальные опции
        select.innerHTML = '';
        // Возвращаем первую опцию, если она была
        if (firstOption && firstOption.value === '') {
             select.appendChild(firstOption);
        }
        // --- КОНЕЦ ИЗМЕНЕНИЙ ---

        // Добавляем новые опции (как и раньше)
        select.innerHTML += optionsArray.map(opt =>
            `<option value="${catalogAttribute(opt)}">${escapeHtml(opt)}</option>`
        ).join('');
        select.value = optionsArray.includes(currentValue) ? currentValue : '';
    }
}

function renderFilterTagMap() {
    const container = document.getElementById('filter-tags-map');
    if (!container || !Array.isArray(STATE.tags)) {
        if (container) container.innerHTML = '<p class="text-danger">Не удалось загрузить теги.</p>';
        return;
    }

    if (STATE.tags.length === 0) {
        container.innerHTML = '<p class="text-muted">Нет доступных тегов.</p>';
        return;
    }

    container.innerHTML = STATE.tags.map(tag => `
        <div class="filter-tag-item"
             data-value="${catalogAttribute(tag.name)}"
             data-description="${catalogAttribute(tag.description)}">
            <button type="button" class="filter-tag-name" aria-pressed="false"
                    onclick="handleTagFilterClick(this, this.closest('.exclude-active') ? 'exclude' : 'include')">${escapeHtml(tag.name)}</button>
            <button type="button" class="tag-filter-btn include-btn" title="Включить" aria-label="Включить тег: ${catalogAttribute(tag.name)}" aria-pressed="false" onclick="handleTagFilterClick(this, 'include')">+</button>
            <button type="button" class="tag-filter-btn exclude-btn" title="Исключить" aria-label="Исключить тег: ${catalogAttribute(tag.name)}" aria-pressed="false" onclick="handleTagFilterClick(this, 'exclude')">−</button>
        </div>
    `).join('');

    // Восстанавливаем состояние из STATE.currentFilters, если оно есть
    updateTagMapSelectionFromState();
    filterCatalogTags(document.getElementById('catalog-tag-search')?.value || '');
}

function filterCatalogTags(value) {
    const query = value.trim().toLocaleLowerCase('ru');
    const items = document.querySelectorAll('#filter-tags-map .filter-tag-item');
    let visible = 0;
    items.forEach(item => {
        item.hidden = !item.dataset.value.toLocaleLowerCase('ru').includes(query);
        if (!item.hidden) visible += 1;
    });
    const empty = document.getElementById('catalog-tags-empty');
    if (empty) empty.hidden = !items.length || visible > 0;
}

function syncCatalogTagButtons(item) {
    const included = item.classList.contains('include-active');
    const excluded = item.classList.contains('exclude-active');
    item.querySelector('.filter-tag-name')?.setAttribute('aria-pressed', String(included || excluded));
    item.querySelector('.include-btn')?.setAttribute('aria-pressed', String(included));
    item.querySelector('.exclude-btn')?.setAttribute('aria-pressed', String(excluded));
    const includeButton = item.querySelector('.include-btn');
    if (includeButton) includeButton.textContent = included ? '✓' : '+';
    item.querySelector('.filter-tag-name')?.setAttribute('aria-label',
        `${included ? 'Включён' : excluded ? 'Исключён' : 'Включить'}: ${item.dataset.value}${included || excluded ? '. Нажмите, чтобы снять выбор' : ''}`);
}

function handleTagFilterClick(buttonElement, mode) { // mode: 'include' or 'exclude'
    const tagItem = buttonElement.closest('.filter-tag-item');
    if (!tagItem) return;
    document.getElementById('custom-tooltip')?.classList.remove('show');

    const tagName = tagItem.dataset.value;
    const isIncludeActive = tagItem.classList.contains('include-active');
    const isExcludeActive = tagItem.classList.contains('exclude-active');

    // Логика переключения состояния
    if (mode === 'include') {
        if (isIncludeActive) { // Кликнули + на уже включенном -> выключить
            tagItem.classList.remove('include-active');
        } else { // Кликнули + на выключенном или исключенном
            tagItem.classList.remove('exclude-active'); // Снимаем исключение, если было
            tagItem.classList.add('include-active');    // Включаем
        }
    } else if (mode === 'exclude') {
        if (isExcludeActive) { // Кликнули - на уже исключенном -> выключить
            tagItem.classList.remove('exclude-active');
        } else { // Кликнули - на выключенном или включенном
            tagItem.classList.remove('include-active'); // Снимаем включение, если было
            tagItem.classList.add('exclude-active');    // Исключаем
        }
    }

    // Обновляем состояние в STATE и списки выбранных тегов
    syncCatalogTagButtons(tagItem);
    updateFiltersFromTagMap();

    // Применяем фильтры
    applyFiltersAndSort();
}

function updateFiltersFromTagMap() {
    const tagMapContainer = document.getElementById('filter-tags-map');
    if (!tagMapContainer) return;

    STATE.currentFilters.includeTags = [];
    STATE.currentFilters.excludeTags = [];

    tagMapContainer.querySelectorAll('.filter-tag-item').forEach(item => {
        const tagName = item.dataset.value;
        if (item.classList.contains('include-active')) {
            STATE.currentFilters.includeTags.push(tagName);
        } else if (item.classList.contains('exclude-active')) {
            STATE.currentFilters.excludeTags.push(tagName);
        }
    });

    updateSelectedTagsDisplay('selected-include-tags', STATE.currentFilters.includeTags, 'include');
    updateSelectedTagsDisplay('selected-exclude-tags', STATE.currentFilters.excludeTags, 'exclude');
}

function updateTagMapSelectionFromState() {
    const tagMapContainer = document.getElementById('filter-tags-map');
    if (!tagMapContainer) return;

    tagMapContainer.querySelectorAll('.filter-tag-item').forEach(item => {
        const tagName = item.dataset.value;
        item.classList.remove('include-active', 'exclude-active'); // Сначала сбрасываем

        if (STATE.currentFilters.includeTags.includes(tagName)) {
            item.classList.add('include-active');
        } else if (STATE.currentFilters.excludeTags.includes(tagName)) {
            item.classList.add('exclude-active');
        }
        syncCatalogTagButtons(item);
    });

    // Также обновляем списки выбранных
    updateSelectedTagsDisplay('selected-include-tags', STATE.currentFilters.includeTags, 'include');
    updateSelectedTagsDisplay('selected-exclude-tags', STATE.currentFilters.excludeTags, 'exclude');

    // Восстанавливаем состояние радио-кнопок
    const includeMode = STATE.currentFilters.includeTagMode || 'any';
    const excludeMode = STATE.currentFilters.excludeTagMode || 'any';
    document.querySelector(`input[name="include-tag-mode"][value="${includeMode}"]`).checked = true;
    document.querySelector(`input[name="exclude-tag-mode"][value="${excludeMode}"]`).checked = true;
}

function updateSelectedTagsDisplay(containerId, tagNames, type) { // type: 'include' or 'exclude'
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = tagNames.map(name => {
        const description = STATE.tags?.find(tag => tag.name === name)?.description;
        return `<button type="button" class="selected-tag ${type}" data-value="${catalogAttribute(name)}" data-description="${catalogAttribute(description)}" onclick="removeCatalogTag(this, '${type}')" aria-label="Убрать тег: ${catalogAttribute(name)}">${escapeHtml(name)}<span aria-hidden="true"> ×</span></button>`;
    }).join('');
}

function removeCatalogTag(button, type) {
    const field = type === 'include' ? 'includeTags' : 'excludeTags';
    STATE.currentFilters[field] = STATE.currentFilters[field].filter(name => name !== button.dataset.value);
    updateTagMapSelectionFromState();
    applyFiltersAndSort();
    document.getElementById('catalog-tag-search')?.focus({ preventScroll: true });
}

function filterByTag(tagName) {
    navigateTo('catalog', { tag: tagName });
}


const novelHintSelector = '.novel-page-actions [data-novel-hint], .chapter-item-v2 [data-tooltip]';
const tooltipTargetSelector = '[data-description], ' + novelHintSelector;
const delayedTooltipSelector = '.novel-editor-tag-item, .chapter-item-v2 [data-tooltip], .cm-tile, .chapter-form-page [data-description]';
const deliberateHoverDelay = 900;
let activeDescriptionHint = null;

function initTooltips() {
    hideDescriptionTooltip();
    if (document.getElementById('custom-tooltip')) return;
    const tooltip = document.createElement('div');
    tooltip.id = 'custom-tooltip';
    tooltip.className = 'custom-tooltip';
    tooltip.role = 'tooltip';
    document.body.appendChild(tooltip);

    // Делегирование работает и после сортировки глав или добавления тега.
    document.body.addEventListener('mouseover', handleTooltipMouseOver);
    document.body.addEventListener('mouseout', handleTooltipMouseOut);
    document.body.addEventListener('mousemove', handleTooltipMouseMove);
    document.body.addEventListener('focusin', handleTooltipFocus);
    document.body.addEventListener('focusout', handleTooltipMouseOut);
    document.body.addEventListener('pointerup', handleTooltipTap);
    document.addEventListener('scroll', hideDescriptionTooltip, true);
    document.addEventListener('pointerdown', hideDescriptionTooltip);
    document.addEventListener('keydown', handleTooltipKey);
    window.addEventListener('blur', hideDescriptionTooltip);
}

function hideDescriptionTooltip() {
    if (!activeDescriptionHint) return;
    clearTimeout(activeDescriptionHint.timer);
    activeDescriptionHint.tooltip.classList.remove('show');
    activeDescriptionHint = null;
}

function handleTooltipKey(event) {
    if (event.key === 'Escape' || event.key === 'Tab') hideDescriptionTooltip();
}

function startDescriptionTooltip(target, point, delay) {
    hideDescriptionTooltip();
    const anchored = target.matches(novelHintSelector);
    const description = target.dataset.description || target.dataset.tooltip ||
        (anchored ? target.getAttribute('aria-label') : '');
    const tooltip = document.getElementById('custom-tooltip');
    if (!description?.trim() || !tooltip) return;
    const hint = { target, tooltip, point, anchored, touch: point.pointerType === 'touch' };
    activeDescriptionHint = hint;
    function show() {
        if (!target.isConnected || !target.getClientRects().length) return hideDescriptionTooltip();
        const host = target.closest('dialog') || document.body;
        if (tooltip.parentElement !== host) host.appendChild(tooltip);
        tooltip.classList.toggle('deliberate-hover', anchored || target.matches(delayedTooltipSelector));
        tooltip.classList.toggle('novel-page-hint', target.matches('[data-novel-hint]'));
        tooltip.textContent = description;
        if (anchored) {
            if (!placeNovelTooltip(target, tooltip)) return hideDescriptionTooltip();
        } else if (!updateTooltipPosition(hint.point, tooltip)) return hideDescriptionTooltip();
        tooltip.classList.add('show');
    }
    if (delay) hint.timer = setTimeout(show, delay);
    else show();
}

function handleTooltipMouseOver(event) {
    const target = event.target.closest(tooltipTargetSelector);
    if (!target || target.contains(event.relatedTarget)) return;
    const anchored = target.matches(novelHintSelector);
    const glossary = target.hasAttribute('data-glossary-hint');
    const delayed = anchored || glossary || target.matches(delayedTooltipSelector);
    if (delayed && (event.sourceCapabilities?.firesTouchEvents ||
        (activeDescriptionHint?.touch && activeDescriptionHint.target === target))) return;
    const delay = target.closest('.chapter-form-page') ? 1500 :
        anchored || glossary ? 1000 : delayed ? deliberateHoverDelay : 0;
    startDescriptionTooltip(target, event, delay);
}

function handleTooltipTap(event) {
    if (event.pointerType !== 'touch') return;
    const target = event.target.closest(delayedTooltipSelector);
    if (target) startDescriptionTooltip(target, event, 0);
}

function handleTooltipFocus(event) {
    const target = event.target.closest(novelHintSelector + ', ' + delayedTooltipSelector +
        ', .chapter-manager-page [data-description], .rd-controls [data-description]');
    if (!target || !event.target.matches(':focus-visible')) return;
    const rect = target.getBoundingClientRect();
    startDescriptionTooltip(target, { clientX: rect.left + rect.width / 2, clientY: rect.top, bottom: rect.bottom }, 0);
}

function handleTooltipMouseOut(event) {
    // После тапа браузер может сгенерировать mouseout и перенести фокус на чекбокс.
    if (activeDescriptionHint?.touch) return;
    const target = activeDescriptionHint?.target;
    if (target?.contains(event.target) && !target.contains(event.relatedTarget)) hideDescriptionTooltip();
}

function handleTooltipMouseMove(event) {
    const hint = activeDescriptionHint;
    if (!hint || hint.touch || hint.anchored || !hint.target.contains(event.target)) return;
    hint.point = event;
    if (hint.tooltip.classList.contains('show') && !updateTooltipPosition(event, hint.tooltip)) hideDescriptionTooltip();
}

// Tooltips share the same vertical rule; choose the other side only to fit.
function siteTooltipPosition(rect, size, gap = 8) {
    const margin = 8;
    const header = document.getElementById('main-header');
    const headerRect = header?.getBoundingClientRect();
    const headerVisible = headerRect?.bottom > 0 && headerRect.top <= margin &&
        getComputedStyle(header).visibility === 'visible';
    const minY = headerVisible ? headerRect.bottom + margin : margin;
    const maxY = innerHeight - size.height - margin;
    if (rect.bottom < minY || rect.top >= innerHeight || maxY < minY) return null;

    const center = (rect.left + rect.right) / 2;
    const aboveTop = rect.top - size.height - gap;
    const belowTop = rect.bottom + gap;
    const fitsAbove = aboveTop >= minY;
    const fitsBelow = belowTop <= maxY;
    let above = (rect.top + rect.bottom) / 2 >= innerHeight / 3;
    if (above && !fitsAbove && fitsBelow) above = false;
    else if (!above && !fitsBelow && fitsAbove) above = true;
    const left = Math.max(margin, Math.min(center - size.width / 2, innerWidth - size.width - margin));
    const top = Math.max(minY, Math.min(above ? aboveTop : belowTop, maxY));
    return {left, top, above, center};
}

function placeNovelTooltip(target, tooltip) {
    const pos = siteTooltipPosition(target.getBoundingClientRect(), tooltip.getBoundingClientRect());
    if (!pos) return false;
    tooltip.style.left = pos.left + 'px';
    tooltip.style.top = pos.top + 'px';
    return true;
}

function updateTooltipPosition(point, tooltip) {
    const pos = siteTooltipPosition({
        left: point.clientX, right: point.clientX,
        top: point.clientY, bottom: point.bottom ?? point.clientY
    }, tooltip.getBoundingClientRect(), 14);
    if (!pos) return false;
    tooltip.style.left = pos.left + 'px';
    tooltip.style.top = pos.top + 'px';
    return true;
}

function toggleViewMode(mode) {
    if (!['grid', 'list'].includes(mode) || STATE.viewMode === mode) return; // Проверка

    STATE.viewMode = mode;
    localStorage.setItem('novel-view-mode', mode);
    globalThis.personalDisplay?.remember('catalog_view', mode);

    const gridBtn = document.getElementById('grid-view');
    const listBtn = document.getElementById('list-view');

    // ✨ Убедись, что обе кнопки обновляются ✨
    if (gridBtn && listBtn) {
        gridBtn.classList.toggle('active', mode === 'grid');
        listBtn.classList.toggle('active', mode === 'list');
        gridBtn.setAttribute('aria-pressed', String(mode === 'grid'));
        listBtn.setAttribute('aria-pressed', String(mode === 'list'));
    }

    // Перерисовываем сетку с учетом пагинации
    renderNovelsGrid(STATE.filteredNovels);
    renderPagination();
}

function performSearch() {
    const input = document.getElementById('search-input');
    if (!input) return;
    const query = input.value.trim().toLocaleLowerCase('ru');
    if (query === STATE.catalogSearchQuery) return;
    STATE.catalogSearchQuery = query;
    applyFiltersAndSort();
}

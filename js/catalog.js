/* ==========================================
   ЛОГОВО НОВЕЛЛ — КАТАЛОГ
   Карточки, поиск, фильтры, сортировка и пагинация
   ========================================== */

console.log('📦 catalog.js загружен');

const CATALOG_BATCH_SIZE = 24;
let catalogVisibleBatches = 1;
let catalogLoadObserver = null;

function getCatalogLoadingMode() {
    try {
        if (localStorage.getItem('catalog-loading-mode') === 'infinite') return 'infinite';
    } catch { /* Обычная пагинация доступна и без хранилища. */ }
    return 'pages';
}

function setCatalogLoadingMode(mode) {
    if (mode !== 'pages' && mode !== 'infinite') return;
    try {
        localStorage.setItem('catalog-loading-mode', mode);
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
    applyFiltersAndSort(snapshot?.page ?? Number(params.p), snapshot);
    restoreCatalogPosition(snapshot);
}

function setCatalogSearch(input, query) {
    STATE.catalogSearchQuery = query;
    document.getElementById('search-input').value = input;
    document.getElementById('catalog-search-clear').hidden = !input;
}

function renderSkeletonCard() {
    const isListView = STATE.viewMode === 'list';
    const card = `
        <div class="novel-card skeleton-card ${isListView ? 'list-view-card' : 'grid-view-card'}" aria-hidden="true">
            <div class="novel-cover skeleton"></div>
            <div class="novel-info">
                <div class="novel-title">
                    <span class="skeleton catalog-skeleton-line"></span>
                    <span class="skeleton catalog-skeleton-line"></span>
                </div>
                ${isListView ? '<div class="novel-author"><span class="skeleton catalog-skeleton-line"></span></div><div class="novel-meta-line"><span class="skeleton catalog-skeleton-line"></span></div>' : ''}
            </div>
        </div>`;
    return isListView ? card : `<div class="novel-card-link">${card}</div>`;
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
    const filterResult = document.getElementById('catalog-filter-result');
    for (const count of [novelsCount, filterResult].filter(Boolean)) {
        count.textContent = `${novels.length} ${getNounEnding(novels.length, 'новелла', 'новеллы', 'новелл')}`;
        count.classList.remove('skeleton-loader');
    }

    if (statsBar) statsBar.style.display = 'flex';
    grid.classList.toggle('list-view', STATE.viewMode === 'list');
    STATE.totalPages = Math.ceil(novels.length / STATE.itemsPerPage);
    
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
    const pageNovels = novels.slice(startIdx, endIdx);
    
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

function renderNovelCard(novel) {
    const isListView = STATE.viewMode === 'list';
    const useSlug = ['link_only', 'private'].includes(novel.access_type) && novel.slug;
    const identifier = useSlug ? novel.slug : novel.novel_id;
    const title = escapeHtml(novel.title);
    const attribute = catalogAttribute;
    let href = `?page=novel-details&amp;id=${encodeURIComponent(identifier)}`;
    let action = 'handleLinkClick(event)';
    let state = '';
    let overlay = '';
    if (novel.is_deleted) {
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
    const cardClass = ['novel-card', isListView ? 'list-view-card' : 'grid-view-card', state].filter(Boolean).join(' ');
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
            ${novel.cover_url ? `<img src="${attribute(novel.cover_url)}" alt="" loading="lazy" onerror="handleCoverError(this)" onload="handleCoverLoad(this)">` : ''}
            ${renderNovelCoverPlaceholder({ hidden: Boolean(novel.cover_url) })}
            ${language ? `<span class="novel-language" title="${catalogAttribute(language)}">${languageBadge}</span>` : ''}
        </div>`;
    if (!isListView) {
        return `<a ${linkAttributes}><div class="${cardClass}">
            ${cover}<div class="novel-info"><h3 class="novel-title">${title}</h3></div>
        </div></a>`;
    }
    const meta = [novel.orientation, novel.era, novel.perspective].filter(Boolean).join(' · ');
    const metaParts = [novel.original_chapter_count ? `${novel.original_chapter_count} глав в оригинале` : '', meta].filter(Boolean);
    return `<article class="${cardClass}">
        <a ${linkAttributes} aria-label="${attribute(novel.title)}"></a>
        ${cover}
        <div class="novel-info">
            <h3 class="novel-title">${title}</h3>
            ${novel.author ? `<p class="novel-author">${(novel.authors?.length ? novel.authors : [{ name: novel.author }]).map(author => `<a href="${getAuthorHref(author)}" class="author-link-inline" onclick="handleLinkClick(event)">${escapeHtml(author.name)}</a>`).join(', ')}</p>` : ''}
            ${metaParts.length || statusBadge ? `<div class="novel-meta-line">${metaParts.map(part => `<span>${escapeHtml(part)}</span>`).join('')}${statusBadge}</div>` : ''}
        </div>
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
    if (catalogVisibleBatches * CATALOG_BATCH_SIZE >= STATE.filteredNovels.length) return;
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

function loadMoreCatalogNovels() {
    const control = document.getElementById('catalog-load-more');
    const grid = document.getElementById('novels-grid');
    if (!grid || !control || control.hidden) return;
    const start = catalogVisibleBatches * CATALOG_BATCH_SIZE;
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

function getCatalogSearchMatch(novel, query) {
    const matches = value => String(value ?? '').toLocaleLowerCase('ru').includes(query);
    if (matches(novel.title)) return { field: 'title', value: novel.title };
    const alternate = getNovelAlternateTitles(novel.alt_titles).find(matches);
    if (alternate) return { field: 'alternate', value: alternate };
    if (matches(novel.author)) return { field: 'author', value: novel.author };
    const normalizePinyin = value => String(value || '').normalize('NFD').replace(/[\p{M}\s'’·-]/gu, '').toLowerCase();
    const pinyinQuery = normalizePinyin(query);
    for (const author of novel.authors || []) {
        if (pinyinQuery && normalizePinyin(author.pinyin).includes(pinyinQuery)) {
            return { field: 'author', value: author.pinyin };
        }
        const alias = getNovelAlternateTitles(author.aliases).find(matches);
        if (alias) return { field: 'author', value: alias };
    }
    return null;
}

function setupSearchAutocomplete() {
    const form = document.getElementById('catalog-search-form');
    const input = document.getElementById('search-input');
    const clear = document.getElementById('catalog-search-clear');
    const results = document.getElementById('catalog-search-results');
    if (!form || !input || !clear || !results) return;

    const dismiss = () => { results.hidden = true; };
    input.addEventListener('input', () => {
        const query = input.value.trim().toLocaleLowerCase('ru');
        clear.hidden = !input.value;
        if (!query && STATE.catalogSearchQuery) performSearch();
        if (query.length < 2) return dismiss();

        const suggestions = [];
        let matchCount = 0;
        for (const novel of STATE.novels) {
            const match = getCatalogSearchMatch(novel, query);
            if (!match) continue;
            matchCount += 1;
            if (suggestions.length === 8) continue;
            const reference = ['private', 'link_only'].includes(novel.access_type) && novel.slug
                ? novel.slug : novel.novel_id;
            const caption = match.field === 'title' ? novel.author : match.value;
            suggestions.push(`<li><a class="catalog-suggestion" href="?page=novel-details&amp;id=${encodeURIComponent(reference)}" onclick="handleLinkClick(event)">
                <span class="catalog-suggestion-cover" aria-hidden="true">
                    ${renderUiIcon('book-open')}
                    ${novel.cover_url ? `<img src="${catalogAttribute(novel.cover_url)}" alt="" onerror="this.remove()">` : ''}
                </span>
                <span class="catalog-suggestion-text">
                    <strong>${highlightMatch(novel.title, query)}</strong>
                    ${caption ? `<small>${highlightMatch(caption, query)}</small>` : ''}
                </span>
            </a></li>`);
        }
        results.innerHTML = suggestions.length
            ? `<ul aria-label="Подходящие новеллы">${suggestions.join('')}</ul>
                ${matchCount > 5 ? `<button class="catalog-search-show-all" type="submit">Показать в каталоге · ${matchCount}</button>` : ''}`
            : '<p class="catalog-search-empty">Совпадений нет</p>';
        results.hidden = false;
    });
    form.addEventListener('submit', event => {
        event.preventDefault();
        dismiss();
        performSearch();
    });
    clear.addEventListener('click', () => {
        input.value = '';
        clear.hidden = true;
        dismiss();
        performSearch();
        input.focus();
    });
    form.addEventListener('keydown', event => {
        if (results.hidden) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            dismiss();
            input.focus();
        } else if (event.key === 'ArrowDown' && event.target === input) {
            const first = results.querySelector('a');
            if (first) {
                event.preventDefault();
                first.focus();
            }
        }
    });
    form.addEventListener('focusout', event => {
        if (!form.contains(event.relatedTarget)) dismiss();
    });
    document.addEventListener('pointerdown', event => {
        if (!form.contains(event.target)) dismiss();
    });
    results.addEventListener('click', event => {
        if (event.target.closest('a')) dismiss();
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


function toggleSortPopup() {
    const popup = document.getElementById('sort-popup');
    const sortButton = document.getElementById('sort-btn');
    if (!popup || !sortButton) return;

    const isVisible = popup.style.display === 'block';

    if (isVisible) {
        popup.style.display = 'none';
        sortButton.setAttribute('aria-expanded', 'false');
        document.removeEventListener('click', closeSortPopupOnClickOutside, true);
    } else {
        // Позиционируем попап под кнопкой
        const rect = sortButton.getBoundingClientRect();
        popup.style.top = `${rect.bottom + window.scrollY + 5}px`; // 5px отступ снизу
        popup.style.display = 'block';
        sortButton.setAttribute('aria-expanded', 'true');
        const edgeGap = 8;
        const rightLimit = document.documentElement.clientWidth - popup.offsetWidth - edgeGap;
        const left = Math.max(edgeGap, Math.min(rect.left, rightLimit));
        popup.style.left = `${left + window.scrollX}px`;

        // Отмечаем активную опцию
        updateActiveSortOption();

        // Добавляем слушатель для закрытия по клику вне
        setTimeout(() => { // Небольшая задержка, чтобы не сработал на текущий клик
            document.addEventListener('click', closeSortPopupOnClickOutside, true);
        }, 0);
    }
}

function closeSortPopupOnClickOutside(event) {
    const popup = document.getElementById('sort-popup');
    const sortButton = document.getElementById('sort-btn');
    // Проверяем, что клик был не по попапу и не по кнопке
    if (popup && sortButton && !popup.contains(event.target) && !sortButton.contains(event.target)) {
        popup.style.display = 'none';
        sortButton.setAttribute('aria-expanded', 'false');
        document.removeEventListener('click', closeSortPopupOnClickOutside, true);
    }
}

function updateActiveSortOption() {
    const popup = document.getElementById('sort-popup');
    if (!popup) return;
    const currentSortValue = `${STATE.sortBy}_${STATE.sortOrder}`;
    popup.querySelectorAll('.sort-option').forEach(option => {
        option.classList.toggle('active', option.dataset.value === currentSortValue);
    });
}

function handleSortOptionClick(value, text) {
    const [field, order] = value.split('_');
    STATE.sortBy = field;
    STATE.sortOrder = order;

    // Сохраняем в localStorage
    try {
        localStorage.setItem('novel-sort-preference', value);
    } catch (err) {
        console.warn("Не удалось сохранить сортировку в localStorage:", err);
    }

    // Обновляем текст кнопки
    updateSortButtonText();

    // Закрываем попап
    const popup = document.getElementById('sort-popup');
    if (popup) popup.style.display = 'none';
    document.getElementById('sort-btn')?.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', closeSortPopupOnClickOutside, true);

    // Применяем сортировку
    applyFiltersAndSort();
}

function updateSortButtonText() {
    const sortButton = document.getElementById('sort-btn');
    if (!sortButton) return;
    const currentSortValue = `${STATE.sortBy}_${STATE.sortOrder}`;
    const options = { // Тексты опций для кнопки
        "updated_desc": "Обновление ↓",
        "updated_asc": "Обновление ↑",
        "added_desc": "Добавление ↓",
        "added_asc": "Добавление ↑",
        "title_asc": "Название А-Я",
        "title_desc": "Название Я-А"
    };
    const sortLabel = sortButton.querySelector('.sort-label');

    if (sortLabel) {
        sortLabel.textContent =
        options[currentSortValue] || 'Сортировка';
    }
}

function sortNovelsByCurrentPreference(novels) {
    const sortField = STATE.sortBy;
    const sortMultiplier =
        STATE.sortOrder === 'asc' ? 1 : -1;

    return [...novels].sort((a, b) => {
        if (
            sortField === 'title' ||
            sortField === 'author'
        ) {
            const valA = a[sortField] || '';
            const valB = b[sortField] || '';

            return valA.localeCompare(
                valB,
                'ru',
                { sensitivity: 'base' }
            ) * sortMultiplier;
        }

        if (
            sortField === 'updated' ||
            sortField === 'added'
        ) {
            const fieldName =
                sortField === 'updated'
                    ? 'updated_at'
                    : 'created_at';

            const valA = a[fieldName]
                ? new Date(a[fieldName])
                : new Date(0);

            const valB = b[fieldName]
                ? new Date(b[fieldName])
                : new Date(0);

            return (valA - valB) * sortMultiplier;
        }

        return 0;
    });
}

function applyFiltersAndSort(page = 1, snapshot = null) {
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

    console.log("Applying filters:", STATE.currentFilters); // Лог для отладки

    const query = STATE.catalogSearchQuery;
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
        const values = [...new Set([...configured, ...STATE.novels.map(novel => String(novel[field] ?? '').trim())].filter(Boolean))];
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


function initTooltips() {
    // Удаляем старый tooltip-элемент, если он есть
    const oldTooltip = document.getElementById('custom-tooltip');
    if (oldTooltip) {
        oldTooltip.remove();
    }

    // Создаём элемент tooltip один раз при инициализации
    const tooltip = document.createElement('div');
    tooltip.id = 'custom-tooltip';
    tooltip.className = 'custom-tooltip'; // Убедись, что стиль .custom-tooltip есть в CSS
    document.body.appendChild(tooltip);

    // --- Используем делегирование событий ---
    document.body.removeEventListener('mouseover', handleTooltipMouseOver); // Убираем старый слушатель (если был)
    document.body.removeEventListener('mouseout', handleTooltipMouseOut);
    document.body.removeEventListener('mousemove', handleTooltipMouseMove);

    document.body.addEventListener('mouseover', handleTooltipMouseOver);
    document.body.addEventListener('mouseout', handleTooltipMouseOut);
    document.body.addEventListener('mousemove', handleTooltipMouseMove);
}

function handleTooltipMouseOver(e) {
    const target = e.target.closest('[data-description]');
    const tooltip = document.getElementById('custom-tooltip');
    if (target && tooltip) {
        const description = target.dataset.description;
        if (description && description.trim() !== '') {
            const host = target.closest('dialog') || document.body;
            if (tooltip.parentElement !== host) host.appendChild(tooltip);
            tooltip.textContent = description;
            updateTooltipPosition(e, tooltip); // Сначала позиционируем
            tooltip.classList.add('show'); // Добавляем класс для плавного появления
        } else {
            tooltip.classList.remove('show'); // Убираем класс, если описание пустое
        }
    }
}

function handleTooltipMouseOut(e) {
    const target = e.target.closest('[data-description]');
    const tooltip = document.getElementById('custom-tooltip');
    if (target && tooltip) {
         tooltip.classList.remove('show'); // Просто убираем класс при уходе мыши
    }
}

function handleTooltipMouseMove(e) {
    const tooltip = document.getElementById('custom-tooltip');
    if (tooltip?.classList.contains('show')) {
        updateTooltipPosition(e, tooltip);
    }
}

function updateTooltipPosition(e, tooltip) {
    // Убедимся, что tooltip существует перед доступом к offsetWidth/offsetHeight
    if (!tooltip) return;
    const tooltipWidth = tooltip.offsetWidth;
    const tooltipHeight = tooltip.offsetHeight;
    const cursorPadding = 15;

    let left = e.clientX + cursorPadding;
    let top = e.clientY + cursorPadding;

    // Проверка выхода за края окна
    const scrollX = 0;
    const scrollY = 0;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    // Проверка правого края
    if (left + tooltipWidth > scrollX + viewportWidth) {
        left = e.clientX - tooltipWidth - cursorPadding;
    }
    // Проверка левого края
    if (left < scrollX) {
         left = e.clientX + cursorPadding; // Возвращаем справа от курсора
    }

    // Проверка нижнего края
    if (top + tooltipHeight > scrollY + viewportHeight) {
        top = e.clientY - tooltipHeight - cursorPadding;
    }
     // Проверка верхнего края
    if (top < scrollY) {
         top = e.clientY + cursorPadding; // Возвращаем снизу от курсора
    }

    // После переноса относительно курсора подсказка всё равно должна помещаться
    // на узком экране и внутри верхнего слоя диалога.
    tooltip.style.left = `${Math.max(8, Math.min(left, viewportWidth - tooltipWidth - 8))}px`;
    tooltip.style.top = `${Math.max(8, Math.min(top, viewportHeight - tooltipHeight - 8))}px`;
}

function toggleViewMode(mode) {
    if (!['grid', 'list'].includes(mode) || STATE.viewMode === mode) return; // Проверка

    STATE.viewMode = mode;
    localStorage.setItem('novel-view-mode', mode);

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
    STATE.catalogSearchQuery = input.value.trim().toLocaleLowerCase('ru');
    applyFiltersAndSort();
}

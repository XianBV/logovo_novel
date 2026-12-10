/* ==========================================
   ЛОГОВО НОВЕЛЛ — ЗАПУСК ПРИЛОЖЕНИЯ
   Загрузка данных, события и инициализация
   ========================================== */

console.log('📦 script.js загружен');

// Страницы каталога и редактора используют общий список новелл, теги и
// конфигурацию. Остальным страницам достаточно данных текущей сессии.
function getInitialDataScopeForPage(page) {
    const fullDataPages = [
        'home',
        'catalog',
        'author',
        'add-novel',
        'edit-novel'
    ];

    if (fullDataPages.includes(page)) return 'full';
    // Админ-панель получает данные отдельными прямыми запросами после
    // безопасной загрузки текущей сессии.
    if (page === 'admin') return 'session';
    return 'session';
}

function hasLoadedInitialDataScope(requiredScope) {
    const loadedScope = STATE.initialDataScope;

    if (loadedScope === 'full') return true;
    if (requiredScope === 'session') {
        return loadedScope === 'session' || loadedScope === 'admin';
    }

    return loadedScope === requiredScope;
}

async function loadInitialDataForPage(page) {
    const requiredScope = getInitialDataScopeForPage(page);

    if (hasLoadedInitialDataScope(requiredScope)) {
        return;
    }

    const response = await requestInitialData(requiredScope);

    if (!response.success) throw new Error(response.error);

    STATE.currentUser = (
        response.user &&
        response.user.user_id !== null &&
        response.user.user_id !== undefined
    ) ? response.user : null;

    if (requiredScope === 'full') {
        STATE.novels = Array.isArray(response.novels)
            ? response.novels
            : [];
        STATE.filteredNovels = STATE.novels;
        STATE.config = response.config || {};
        STATE.tags = Array.isArray(response.tags) ? response.tags : [];
    }

    STATE.currentRoleTheme = response.roleTheme || STATE.currentRoleTheme || 'default';

    STATE.novelDetailsLayout = response.novelDetailsLayout === 'fixed'
        ? 'fixed'
        : 'adaptive';
    document.documentElement.dataset.novelDetailsLayout = STATE.novelDetailsLayout;

    STATE.initialDataScope = requiredScope;
}

async function requestInitialData(scope) {
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const response = await apiRequest('getInitialData', { scope }, attempt > 0);
            if (!response.success) throw new Error(response.error);
            return response;
        } catch (error) {
            const transient = [502, 503, 504].includes(error.status) ||
                /fetch failed|failed to fetch|networkerror|network request failed|сетевая ошибка|HTTP (502|503|504)\b/i.test(String(error.message));
            if (attempt || !transient) throw error;
            await new Promise(resolve => setTimeout(resolve, 400));
        }
    }
}

function renderInitialDataError(page, error) {
    const container = document.getElementById('page-content-container');
    if (!container) return;
    hideSection('search-section');
    hideSection('novels-container');
    showSection('page-content-container');
    const title = page === 'catalog' ? 'Не удалось загрузить каталог' : 'Не удалось загрузить страницу';
    const novelId = page === 'chapter-read' ? new URLSearchParams(window.location.search).get('novel') : null;
    renderReadingError(container, {
        title,
        description: error?.status >= 500 ? 'Сайт временно не смог загрузить данные. Попробуйте ещё раз чуть позже.' : 'Проверьте соединение и повторите загрузку.',
        retry: () => window.location.reload(),
        novelId
    });
}

function restoreSortPreference() {
    const defaultSort = {
        field: 'title',
        order: 'asc'
    };

    try {
        const savedSort = localStorage.getItem('novel-sort-preference');

        if (!savedSort) {
            STATE.sortBy = defaultSort.field;
            STATE.sortOrder = defaultSort.order;
            return;
        }

        const [field, order] = savedSort.split('_');

        const validFields = ['updated', 'added', 'title'];
        const validOrders = ['asc', 'desc'];

        if (
            validFields.includes(field) &&
            validOrders.includes(order)
        ) {
            STATE.sortBy = field;
            STATE.sortOrder = order;
        } else {
            STATE.sortBy = defaultSort.field;
            STATE.sortOrder = defaultSort.order;
        }
    } catch (error) {
        console.warn(
            'Не удалось восстановить сортировку:',
            error
        );

        STATE.sortBy = defaultSort.field;
        STATE.sortOrder = defaultSort.order;
    }
}

async function initializeApp() {
    setupPageScrollbar();
    if (STATE.isInitialized) return;
    const year = new Date().getFullYear();
    document.getElementById('footer-year-range').textContent = year > 2025 ? `–${year}` : '';
    const telegramReturn = typeof captureTelegramReturn === 'function' ? captureTelegramReturn() : null;
    if (telegramReturn && await telegramReturn) return;

    restoreSortPreference();

    console.log('🚀 Инициализация приложения...');

    // СРАЗУ восстанавливаем состояние из localStorage
    const savedUser = localStorage.getItem('currentUser');
    const savedRole = localStorage.getItem('userRole');
    
    if (savedUser) {
        try {
            STATE.currentUser = JSON.parse(savedUser);
            
            // Немедленно показываем UI элементы без ожидания
            if (savedRole === 'admin' || savedRole === 'owner') {
                const adminBtn = document.getElementById('admin-btn');
                if (adminBtn) adminBtn.style.display = 'inline-flex';
            }
            
            updateUserDisplay();
        } catch (e) {
            console.error('Ошибка восстановления пользователя:', e);
        }
    }

    // --- ЭТАП 1: МГНОВЕННАЯ ОТРИСОВКА ---
    applyTheme(currentThemePalette, currentThemeMode);
    setupEventListeners();
    if (typeof captureAccountEmailLink === 'function') captureAccountEmailLink();
    updateSortButtonText();

    const urlParams = new URLSearchParams(window.location.search);
    const { page, params } = document.querySelector('meta[name="lovo-not-found"]')
        ? { page: 'not-found', params: {} }
        : readPageRoute(urlParams);
    setPageTitle(PAGE_TITLES.get(page));
    if (page === 'admin') setAdminHeader(true);
    if (page === 'not-found') {
        await renderPage(page, params);
        STATE.isInitialized = true;
        return;
    }

    const savedViewMode = localStorage.getItem('novel-view-mode');
    STATE.viewMode = savedViewMode === 'list' ? 'list' : 'grid';
    for (const [mode, id] of [['grid', 'grid-view'], ['list', 'list-view']]) {
        const button = document.getElementById(id);
        if (!button) continue;
        const selected = STATE.viewMode === mode;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', String(selected));
    }

    // Сразу показываем заглушку для текущей страницы
    if (isCatalogRoute(page)) {
        renderCatalogPage(true); // Скелет каталога
    } else {
            const pageContainer = document.getElementById('page-content-container');
            if (pageContainer) {
                showSection('page-content-container');
                
                // ✨ НАЧАЛО ИСПРАВЛЕНИЯ ✨
                if (page === 'chapter-read') {
                    // Если это страница чтения, мы не показываем
                    // общий индикатор. Мы ждём, пока renderChapterReadPage
                    // сам покажет загрузчик с закладкой.
                    pageContainer.innerHTML = '';
                } else if (page === 'admin') {
                    showAdminStartup(pageContainer);
                } else if (isNovelEditorPage(page)) {
                    if (!pageContainer.querySelector('.novel-editor-startup')) pageContainer.innerHTML = renderNovelEditorLoading();
                } else if (page === 'novel-glossary' || page === 'novel-term-editor') {
                    showNovelGlossaryLoading(pageContainer);
                } else if (page === 'novel-gallery') {
                    showNovelGlossaryLoading(pageContainer, 'Загрузка галереи');
                } else if (page === 'novel-details') {
                    showNovelDetailsSkeleton(pageContainer, params.id);
                } else if (page === 'home') {
                    showHomeSkeleton(pageContainer);
                } else if (page === 'profile') {
                    showProfileStartup(pageContainer, params.tab);
                } else {
                    // Для всех остальных страниц
                    // показываем общий индикатор загрузки.
                    pageContainer.innerHTML = renderPageLoadingMarkup();
                }
                // ✨ КОНЕЦ ИСПРАВЛЕНИЯ ✨
            }
        }

    // --- ЭТАП 2: ЕДИНЫЙ ЗАПРОС ДАННЫХ ---
    try {
        // Загружаем только те общие данные, которые нужны текущей странице.
        await loadInitialDataForPage(page);

        // --- ЭТАП 3: ФИНАЛЬНАЯ ОТРИСОВКА ---
        updateUserDisplay();
        setupSearchAutocomplete();

        try {
            const savedSort = localStorage.getItem('novel-sort-preference');
            if (savedSort && savedSort.includes('_')) {
                const [field, order] = savedSort.split('_');
                // Проверяем, что значения валидны (опционально, но полезно)
                // Нужен список допустимых полей и порядков
                const validFields = ['updated', 'added', 'title']; // Добавь все свои поля
                const validOrders = ['asc', 'desc'];
                if (validFields.includes(field) && validOrders.includes(order)) {
                    STATE.sortBy = field;
                    STATE.sortOrder = order;
                    console.log(`🗂️ Сортировка восстановлена: ${field} ${order}`);
                }
            }
        } catch (err) {
            console.warn("Не удалось прочитать сортировку из localStorage:", err);
        }

        // Обновляем значение select'а ПОСЛЕ чтения из localStorage
        const sortSelectEl = document.getElementById('sort-select'); // Переименовал, чтобы не конфликтовать
        if(sortSelectEl) sortSelectEl.value = `${STATE.sortBy}_${STATE.sortOrder}`;

        updateSortButtonText();

        if (isCatalogRoute(page)) {
            await renderCatalogPage(false, params, window.history.state?.catalogState);
        } else {
            const navigationType = window.performance?.getEntriesByType?.('navigation')?.[0]?.type;
            const restoreReaderScroll = page === 'chapter-read' &&
                (navigationType === 'reload' || navigationType === 'back_forward');
            await renderPage(page, params, {
                restoreReaderScroll,
                readerEntryId: restoreReaderScroll ? window.history.state?.readerEntryId : null
            });
        }
        
        STATE.isInitialized = true;
        console.log('Инициализация завершена!');
        
    } catch (error) {
        console.error('❌ Ошибка инициализации:', error);
        renderInitialDataError(page, error);
    }
}


function setupBrandNavigationMenu(header, link) {
    const menu = header.querySelector('#brand-navigation-menu');
    if (!link || !menu) return;
    const items = [...menu.querySelectorAll('[role="menuitem"]')];
    let hold = null;
    let consumedTouch = false;
    const cancelHold = () => {
        if (!hold) return;
        clearTimeout(hold.timer);
        hold = null;
    };
    const inAdmin = () => header.classList.contains('is-admin-workspace');
    const close = (returnFocus = false) => {
        if (menu.hidden) return;
        menu.hidden = true;
        link.setAttribute('aria-expanded', 'false');
        if (returnFocus) link.focus({ preventScroll: true });
    };
    const open = () => {
        if (inAdmin()) return;
        const { page } = readPageRoute(new URLSearchParams(location.search));
        const current = document.querySelector('meta[name="lovo-not-found"]') ? 'not-found' : page;
        items.forEach(item => {
            const target = new URL(item.href).searchParams.get('page');
            if (target === current) item.setAttribute('aria-current', 'page');
            else item.removeAttribute('aria-current');
        });
        menu.hidden = false;
        link.setAttribute('aria-expanded', 'true');
        items[0]?.focus({ preventScroll: true });
    };
    link.addEventListener('contextmenu', event => {
        if (inAdmin() || event.shiftKey) return;
        event.preventDefault();
        if (hold || event.pointerType === 'touch' || event.pointerType === 'pen') consumedTouch = true;
        cancelHold();
        open();
    });
    link.addEventListener('pointerdown', event => {
        consumedTouch = false;
        cancelHold();
        if (inAdmin() || !event.isPrimary || !['touch', 'pen'].includes(event.pointerType)) return;
        hold = { id: event.pointerId, x: event.clientX, y: event.clientY, timer: setTimeout(() => {
            consumedTouch = true;
            open();
        }, 500) };
    });
    window.addEventListener('pointermove', event => {
        if (hold?.id === event.pointerId && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 9) cancelHold();
    }, { passive: true });
    for (const type of ['pointerup', 'pointercancel']) {
        window.addEventListener(type, event => { if (hold?.id === event.pointerId) cancelHold(); }, { passive: true });
    }
    link.addEventListener('click', event => {
        if (!consumedTouch || !event.detail) return;
        consumedTouch = false;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);
    link.addEventListener('keydown', event => {
        if (inAdmin() || !(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10') || event.key === 'ArrowDown')) return;
        event.preventDefault();
        open();
    });
    menu.addEventListener('keydown', event => {
        const index = items.indexOf(document.activeElement);
        if (event.key === 'Escape') {
            event.preventDefault();
            close(true);
        } else if (event.key === 'Tab') {
            close(true);
        } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
                (index + (['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1) + items.length) % items.length;
            items[next]?.focus();
        }
    });
    menu.addEventListener('click', event => { if (event.target.closest('a')) close(true); });
    document.addEventListener('pointerdown', event => {
        if (!menu.contains(event.target) && !link.contains(event.target)) close();
    });
    window.addEventListener('popstate', () => close());
    window.addEventListener('blur', () => { cancelHold(); close(); });
}

function setupEventListeners() {
    const authorSubmissionForm = document.getElementById(
        'author-submission-form'
    );

    if (authorSubmissionForm) {
        authorSubmissionForm.addEventListener(
            'submit',
            handleAuthorSubmission
        );
    }
    
    // Фильтры
    bindClick('filter-toggle', toggleFilters);
    bindClick('apply-filters', applyFilters);
    bindClick('clear-filters', clearFilters);
    bindClick('sort-btn', toggleSortPopup);

    // ✨ ОБНОВЛЕННЫЙ БЛОК СОРТИРОВКИ ✨
    //const sortSelect = document.getElementById('sort-select');
    //if (sortSelect) {
        // Устанавливаем начальное значение из STATE
    //    sortSelect.value = `${STATE.sortBy}_${STATE.sortOrder}`;

        // Добавляем обработчик изменения
    //    sortSelect.addEventListener('change', (e) => {
    //        const [field, order] = e.target.value.split('_');
    //        STATE.sortBy = field;
    //        STATE.sortOrder = order;
            // Сохраняем выбор в localStorage (опционально)
    //        try {
    //            localStorage.setItem('novel-sort-preference', e.target.value); // Сохраняем строку 'updated_desc' и т.п.
    //        } catch (err) {
    //            console.warn("Не удалось сохранить сортировку в localStorage:", err);
    //      }
    //        applyFiltersAndSort(); // Переприменяем фильтры и сортировку
    //    });
    //}
    
    // Кнопки
    bindClick('admin-btn', () => {
        if (document.getElementById('main-header')?.classList.contains('is-admin-workspace')) navigateTo('catalog');
        else openAdminPanel();
    });
    if (typeof setupNotificationCenter === 'function') setupNotificationCenter();
    
    setupThemeSwitcher();
    
    // Переключение видов
    bindClick('grid-view', () => toggleViewMode('grid'));
    bindClick('list-view', () => toggleViewMode('list'));
    
    // Логотип ведёт в каталог; в админ-панели — к обзору.
    const logo = document.querySelector('#main-header .logo');
    if (logo) {
        const brandLink = logo.querySelector('.brand-link');
        setupBrandNavigationMenu(logo.closest('#main-header'), brandLink);
        brandLink?.addEventListener('click', (event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            if (logo.closest('.is-admin-workspace')) {
                const overview = document.querySelector('[data-admin-tab="stats"]');
                if (overview) showAdminTab('stats', overview);
            } else navigateTo('catalog');
        });
        if (typeof refreshHeaderBranding === 'function') refreshHeaderBranding();
    }

    // Обработчики для опций внутри попапа сортировки
    document.querySelectorAll('#sort-popup .sort-option').forEach(option => {
        option.addEventListener('click', () => {
            handleSortOptionClick(option.dataset.value, option.textContent);
        });
    });

    // ✨ Обновляем текст кнопки сортировки при инициализации ✨
    updateSortButtonText();
    
    // Горячие клавиши
    document.addEventListener('keydown', (e) => {
        // Ctrl+K - фокус на поиск
        if (e.ctrlKey && e.key === 'k') {
            e.preventDefault();
            const searchInput = document.getElementById('search-input');
            if (searchInput) searchInput.focus();
        }
        
        // Ctrl+N - добавить новеллу (если есть права)
        if (e.ctrlKey && e.key === 'n' && ['creator', 'admin', 'owner'].includes(STATE.currentUser?.role)) {
            e.preventDefault();
            navigateTo('add-novel');
        }
    });
    
    console.log('Обработчики событий настроены');
}

function bindClick(id, handler) {
    const el = document.getElementById(id);
    if (el && typeof handler === 'function') {
        el.addEventListener('click', handler);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeApp);
} else {
    initializeApp();
}

console.log('✅ Приложение готово к инициализации');

/* ==========================================
   ЛОГОВО НОВЕЛЛ — НАВИГАЦИЯ
   SPA-маршрутизация и хлебные крошки
   ========================================== */

console.log('📦 navigation.js загружен');

const PAGE_TITLES = new Map([
    ['not-found', 'Страница не найдена'],
    ['novel-term-editor', 'Редактор термина'],
    ['home', 'Подборки'], ['catalog', 'Каталог'], ['novel-details', 'Новелла'],
    ['glossary', 'Общий глоссарий'], ['glossary-request', 'Заявки на термины'], ['submission','Заявка'], ['novel-glossary', 'Глоссарий'], ['novel-gallery', 'Галерея'], ['chapter-read', 'Чтение главы'], ['author', 'Автор'],
    ['creator', 'Профиль пользователя'], ['profile', 'Профиль'], ['profile-settings', 'Настройки профиля'],
    ['collection', 'Коллекция'],
    ['add-novel', 'Добавление новеллы'], ['edit-novel', 'Редактирование новеллы'],
    ['add-chapter', 'Добавление главы'], ['edit-chapter', 'Редактирование главы'],
    ['manage-chapters', 'Управление главами'], ['admin', 'Панель администратора'],
    ['translation-calendar', 'Календарь перевода']
]);

function setPageTitle(title) {
    document.title = title ? `${title} — Логово новелл` : 'Логово новелл';
}

function readPageRoute(searchParams) {
    const { page, ...params } = Object.fromEntries(searchParams);
    const route = page || (params.author ? 'author' : 'catalog');
    return { page: PAGE_TITLES.has(route) ? route : 'not-found', params };
}

function getAuthorHref(author) {
    if (!/^\d+$/.test(String(author.id))) return `?page=author&amp;name=${encodeURIComponent(author.name)}`;
    return `?author=${author.id}`;
}

function goBackInHistory() {
    if (window.history.length > 1) {
        window.history.back();
    } else {
        navigateTo('catalog');
    }
}

function isCatalogRoute(page) {
    return page === 'catalog';
}

function isNovelEditorPage(page) {
    return page === 'add-novel' || page === 'edit-novel';
}

function renderIncompleteReadingLink(page, container) {
    const titles = {
        'chapter-read': 'Ссылка на главу неполная',
        'novel-details': 'Ссылка на новеллу неполная',
        'manage-chapters': 'Ссылка на управление главами неполная',
        creator: 'Ссылка на профиль неполная'
    };
    const title = titles[page];
    const description = page === 'creator' ? 'Вернитесь назад или откройте каталог.' : 'Найдите нужную новеллу в каталоге.';
    document.getElementById('main-header')?.classList.remove('is-hidden');
    if (!container) return;
    renderReadingError(container, { title, description, illustrate: false });
}

const PROFILE_BREADCRUMB_PAGES = new Set(['novel-details', 'add-novel', 'edit-novel']);
const PROFILE_BREADCRUMB_TABS = new Set(['created', 'requests']);

const PERSON_BREADCRUMB_PAGES = new Set(['creator', 'author']);
const PROFILE_RETURN_PAGES = new Set([...PROFILE_BREADCRUMB_PAGES, 'profile-settings', 'translation-calendar', 'collection']);

function profileReturnLink(page, fallbackTab = '') {
    const origin = window.history.state?.page === page ? window.history.state.crumbOrigin : null;
    const fromProfile = origin?.page === 'profile';
    const tab = fromProfile ? origin.tab : fallbackTab;
    const suffix = PROFILE_BREADCRUMB_TABS.has(tab) ? '&amp;tab=' + tab : '';
    return `href="?page=profile${suffix}"${fromProfile ? ' data-breadcrumb-origin="profile"' : ''} onclick="handleLinkClick(event)"`;
}

function getBreadcrumbOrigin(source, destination, currentOrigin, replace = false) {
    if (destination === 'chapter-read') {
        if (source.page === 'manage-chapters') return {page: 'manage-chapters', distance: 1};
        if (source.page === 'chapter-read' && currentOrigin?.page === 'manage-chapters') {
            return {page: 'manage-chapters', distance: currentOrigin.distance + 1};
        }
    }
    if (PERSON_BREADCRUMB_PAGES.has(destination)) {
        const distance = replace ? 0 : 1;
        if (source.page === 'admin') {
            const { section, resource, tag } = source.params;
            return { page: 'admin', section, resource, tag, distance };
        }
        if (source.page === 'novel-details' && source.params.id) {
            const title = document.title.replace(/ — Логово новелл$/, '');
            return { page: source.page, id: source.params.id, title, distance };
        }
        return null;
    }
    if (source.page === 'admin' && source.params.section === 'novels' && destination === 'novel-details') {
        return { page: 'admin', section: 'novels', distance: replace ? 0 : 1 };
    }
    if (source.page === 'collection' && destination === 'novel-details') {
        return {page:'collection',distance:replace ? 0 : 1};
    }
    if (!PROFILE_RETURN_PAGES.has(destination)) return null;
    if (source.page === 'profile') {
        return { page: 'profile', tab: PROFILE_BREADCRUMB_TABS.has(source.params.tab) ? source.params.tab : '',
            distance: replace ? 0 : 1 };
    }
    if ((currentOrigin?.page === 'profile' || currentOrigin?.section === 'novels' && currentOrigin.page === 'admin') &&
        ((source.page === 'novel-details' && destination === 'edit-novel') ||
         (source.page === 'edit-novel' && destination === 'novel-details'))) {
        return { ...currentOrigin, distance: currentOrigin.distance ? currentOrigin.distance + (replace ? 0 : 1) : 0 };
    }
    return null;
}

function navigateTo(page, params = {}, options = {}) {
    const source = readPageRoute(new URLSearchParams(window.location.search));
    const fromProjects = source.page === 'profile' && source.params.tab === 'created';
    if (source.page === 'profile' && page === 'collection') {
        history.replaceState({...history.state,returnFromCollection:true}, '');
    }
    if (fromProjects) STATE.rememberProject?.();
    if (source.page === 'profile' && source.params.tab === 'requests') STATE.rememberRequests?.();
    const fromCatalog = isCatalogRoute(source.page);
    if (options.returnToCatalog && isCatalogRoute(page) && !Object.keys(params).length &&
        source.page === 'novel-details' && window.history.state?.fromCatalog) {
        window.history.back();
        return;
    }
    if (fromCatalog) saveCatalogHistoryPosition(options.novelId);
    const fromGlossary = source.page === 'novel-glossary' && page === 'novel-term-editor' && source.params.id === params.id;
    if (fromGlossary) {
        history.replaceState({ ...history.state, glossaryY: window.scrollY }, '');
    }
    if (source.page === 'novel-term-editor' && page === 'novel-glossary' && params.id === source.params.id && history.state?.fromGlossary) {
        history.back();
        return;
    }

    // ✨ ГЛАВНОЕ ИСПРАВЛЕНИЕ: Создаём URL с чистого листа
    const rawNotFound = document.querySelector('meta[name="lovo-not-found"]');
    const url = new URL(rawNotFound ? document.baseURI : window.location.origin + window.location.pathname);
    
    // 1. Добавляем обязательный параметр 'page'
    if (page !== 'author' || !params.author) url.searchParams.set('page', page);
    
    // 2. Добавляем только те параметры, которые нужны для ЭТОЙ страницы
    Object.keys(params).forEach(key => {
        if (params[key] !== null && params[key] !== undefined) {
            url.searchParams.set(key, params[key]);
        }
    });

    if (rawNotFound) {
        window.location.assign(url.href);
        return;
    }

    // Обновляем адресную строку и рендерим страницу
    const replace = (options.replaceSiteSearch && window.history.state?.siteSearchOpen) ||
        (source.page === 'novel-term-editor' && page === 'novel-glossary' && params.id === source.params.id);
    const crumbOrigin = getBreadcrumbOrigin(source, page, window.history.state?.crumbOrigin, replace);
    if (!replace && source.page === 'admin' && source.params.section === 'novels' && page !== 'admin') {
        const row = options.adminNovelRow;
        const bodyScroll = document.body.scrollTop > 0 && !window.scrollY;
        window.history.replaceState({ ...window.history.state, ...source, adminNovelsPosition: {
            ...(bodyScroll ? { bodyScroll: true } : {}),
            y: bodyScroll ? document.body.scrollTop : window.scrollY,
            rowId: row?.dataset.novelItem,
            top: row?.getBoundingClientRect().top
        } }, '');
    }
    window.history[replace ? 'replaceState' : 'pushState']({ page, params, ...(crumbOrigin ? { crumbOrigin } : {}), ...(fromGlossary ? { fromGlossary: true } : {}),
        ...(fromProjects ? { fromProjects: true } : {}),
        ...(source.page === 'manage-chapters' && params.returnTo === 'manage-chapters' ? { fromChapterManager: true } : {}),
        ...(fromCatalog && page === 'novel-details' ? { fromCatalog: true } : {}) }, '', url);
    renderPage(page, params, { scrollToTop: true });
}

let pendingPageRender = null;

async function renderPage(page, params = {}, options = {}) {
    const request = { page, params: { ...params }, options: { ...options } };
    if (isRendering) {
        // Пока старая страница загружается, сохраняем последний выбранный маршрут.
        pendingPageRender = request;
        return;
    }
    isRendering = true;
    try {
        let next = request;
        while (next) {
            pendingPageRender = null;
            try {
                await renderPageContent(next.page, next.params, next.options);
            } catch (error) {
                console.error('Ошибка подготовки страницы:', error);
                if (!error.apiRequest && typeof reportBrowserIncident === 'function') reportBrowserIncident('RENDER_FAILED');
                if (!pendingPageRender) renderInitialDataError(next.page, error);
            }
            next = pendingPageRender;
        }
    } finally {
        isRendering = false;
    }
}

async function renderPageContent(page, params = {}, options = {}) {
    const editorForm = document.querySelector('#novel-form.novel-editor-workspace');
    const editorRoute = editorForm?.novelDraftRoute;
    if (editorRoute && (page !== editorRoute.page || String(params.id || '') !== editorRoute.id)) {
        editorForm.clearNovelDraft?.();
    }
    if (typeof closeSiteSearchSurface === 'function') closeSiteSearchSurface();
    const { scrollToTop = false, restoreReaderScroll = false, readerEntryId = null } = options;
    const readerOptions = {
        previousReaderEntryId: readerEntryId, restoreFromHistory: restoreReaderScroll,
        managerPreview: params.preview === '1' || (restoreReaderScroll && window.history.state?.managerPreview === true)
    };
    setPageTitle(PAGE_TITLES.get(page));
    if (typeof setAdminHeader === 'function') setAdminHeader(page === 'admin');

    if (typeof clearProfileScrollSpace === 'function') clearProfileScrollSpace();
    STATE.projectCleanup?.();
    STATE.requestCleanup?.();
    STATE.chapterManagerCleanup?.();
    STATE.readerCleanup?.();
    // Страница чтения создаёт свой обработчик сохранения позиции. Перед
    // переходом сохраняем её один раз и не оставляем слушатель на новой странице.
    if (typeof window.chapterReadingPositionCleanup === 'function') {
        // Место чтения сразу записывается в браузер, а сетевой запрос уходит
        // в фоне. Переход на страницу новеллы не должен ждать ответ сервера.
        void window.chapterReadingPositionCleanup();
    }

    window.scrollTo(0, 0);
    document.body.scrollTop = 0;

    // ✨ ИСПРАВЛЕНИЕ №2: Принудительно включаем скролл
    // (на случай, если модальное окно не закрылось и оставило overflow: hidden)
    try {
        document.body.style.overflow = 'auto';
        document.documentElement.style.overflow = 'auto'; // И для <html> на всякий случай
    } catch (e) {}

    // Убираем горячие клавиши и полноэкранный режим редактора главы
    // перед переходом на другую виртуальную страницу.
    window.CSS?.highlights?.delete('glossary-phrase');
    if (typeof STATE.chapterEditorCleanup === 'function') {
        STATE.chapterEditorCleanup();
    }

    // --- Дальше идет ВЕСЬ ВАШ КОД ИЗ renderPage без изменений ---

    // --- ✨ НОВЫЙ БЛОК: Удаление плавающей кнопки полки ---
    const floatingButton = document.querySelector('.floating-shelf-button');
    if (floatingButton && page !== 'novel-details') { // Удаляем, если НЕ страница деталей
        floatingButton.remove();
        console.log("Плавающая кнопка полки удалена.");
    }

    const chapterEditorPages = ['add-chapter', 'edit-chapter'];
    const isChapterEditorPage = chapterEditorPages.includes(page);
    document.body.classList.toggle('chapter-editor-page-open', isChapterEditorPage);
    document.body.classList.toggle('chapter-manager-open', page === 'manage-chapters');
    document.body.classList.toggle('profile-page-open', page === 'profile');
    document.body.classList.toggle('personal-settings-open', page === 'profile-settings');
    document.body.classList.toggle('common-glossary-page-open', page === 'glossary');

    const mainHeader = document.getElementById('main-header');
    if (mainHeader) {
        if (page !== 'chapter-read' && !isChapterEditorPage) {
            mainHeader.classList.remove('is-hidden'); // Показываем
        } else {
            mainHeader.classList.add('is-hidden'); // Скрываем
        }
    }
    
    console.log(`📄 Рендеринг: ${page}`, params);

    // При первом переходе на главную список новелл может ещё не быть загружен.
    // Сразу заменяем предыдущую страницу скелетом каталога, чтобы переход
    // ощущался мгновенным, а данные спокойно догружались уже на главной.
    const isCatalogPage = isCatalogRoute(page);
    const catalogViewElements = ['search-section', 'novels-container'];
    const pageViewContainer = document.getElementById('page-content-container');

    if (!isCatalogPage) {
        stopCatalogAutoLoad();
        catalogViewElements.forEach(id => hideSection(id));
        if (pageViewContainer) {
            pageViewContainer.style.display = 'block';
            if (page === 'admin') showAdminStartup(pageViewContainer);
            else if (isNovelEditorPage(page)) showNovelEditorStartup(pageViewContainer);
            else if (page === 'novel-glossary' || page === 'novel-term-editor') showNovelGlossaryLoading(pageViewContainer);
            else if (page === 'novel-gallery') showNovelGlossaryLoading(pageViewContainer, 'Загрузка галереи');
            else if (page === 'novel-details') showNovelDetailsSkeleton(pageViewContainer, params.id);
            else if (isChapterEditorPage) showChapterDeskLoading(pageViewContainer);
            else if (page === 'manage-chapters') showChapterManagerSkeleton(pageViewContainer);
            else if (page === 'home') showHomeSkeleton(pageViewContainer);
            else if (page === 'profile') showProfileStartup(pageViewContainer, params.tab);
            else if (page === 'collection') showCollectionStartup(pageViewContainer);
            else if (page === 'creator') showCreatorProfileStartup(pageViewContainer);
            else if (page === 'author') showAuthorPageStartup(pageViewContainer);
            else pageViewContainer.innerHTML = renderPageLoadingMarkup();
        }
    }
    if (document.documentElement.dataset?.adminBoot !== undefined) {
        document.documentElement.removeAttribute('data-admin-boot');
    }
    if (document.documentElement.dataset?.novelEditorBoot !== undefined) {
        document.documentElement.removeAttribute('data-novel-editor-boot');
    }

    const chapterNumberRoute = String(params.novel ?? '').trim() && String(params.chapter ?? '').trim();
    const legacyId = String(params.id ?? '').trim();
    if ((['novel-details', 'creator'].includes(page) && !legacyId) || (page === 'chapter-read' && !chapterNumberRoute && !legacyId)) {
        renderIncompleteReadingLink(page, pageViewContainer);
        return;
    }

    const needsCatalogData = (
        isCatalogPage &&
        !hasLoadedInitialDataScope('full')
    );

    if (needsCatalogData) {
        catalogViewElements.forEach(id => showSection(id));

        if (pageViewContainer) {
            pageViewContainer.style.display = 'none';
            pageViewContainer.innerHTML = '';
        }

        await renderCatalogPage(true);
    }

    // Если приложение было открыто сразу на лёгкой странице (например,
    // чтение главы), при переходе в каталог или редактор подгружаем
    // недостающие общие данные один раз.
    try {
        await loadInitialDataForPage(page);
        updateUserDisplay();
    } catch (error) {
        console.error('Ошибка начальной загрузки страницы:', error);
        if (pendingPageRender) return;
        mainHeader?.classList.remove('is-hidden');
        renderInitialDataError(page, error);
        return;
    }

    // Не рисуем промежуточную страницу, если за время загрузки уже выбрана другая.
    if (pendingPageRender) return;

    // ✨ НАШ НОВЫЙ "ОХРАННИК" ✨
    // Список страниц, для которых нужны права 'creator' или выше
    const creatorPages = ['add-novel', 'edit-novel', 'add-chapter', 'edit-chapter', 'manage-chapters'];
    // Проверяем, нужна ли для страницы авторизация
    if ((creatorPages.includes(page) || ['profile', 'translation-calendar','collection'].includes(page)) && !STATE.currentUser) {
        // Сначала базовая проверка: если пользователь вообще не вошел
        showToast('Для доступа к этой странице необходимо войти', 'warning');
        navigateTo('catalog'); // Просто перенаправляем в каталог
        return;
    }

    if (page === 'add-novel' && !checkUserPermission('create')) {
        showToast('У вас недостаточно прав для доступа к этой странице', 'error');
        navigateTo('catalog'); // Перенаправляем в каталог
        return;
    }

    if (page === 'admin') {
        if (!hasUserPermission('access_admin')) {
            showToast(
                'У вас нет доступа к админ-панели',
                'error'
            );
            navigateTo('catalog');
            return;
        }
    }
    
    if (isCatalogPage) {
        catalogViewElements.forEach(id => showSection(id));
        if (pageViewContainer) {
            pageViewContainer.style.display = 'none';
            pageViewContainer.innerHTML = '';
        }
    }
    
    try {
        switch(page) {
            case 'home':
                renderHomePage();
                break;
            case 'catalog':
                await renderCatalogPage(false, params, options.catalogState);
                break;

            case 'admin':
                await renderAdminPage(params.section, params.resource);
                break;
                
            case 'novel-details':
                await renderNovelDetailsPage(params.id);
                break;

            case 'submission':
                await redirectSubmissionPage(params.id);
                break;
            case 'glossary-request':
                await renderGlossaryRequestPage(params.id);
                break;
            case 'glossary':
                await renderCommonGlossaryPage(params);
                break;

            case 'novel-glossary':
                await renderNovelGlossaryPage(params.id, null, params.term ? { id: params.term, name: params.termName } : null);
                break;
            case 'novel-term-editor':
                await renderNovelGlossaryPage(params.id, { termId: params.term });
                break;

            case 'novel-gallery':
                await renderNovelGalleryPage(params.id);
                break;
                
            case 'add-novel':
                await renderNovelFormPage();
                break;
                
            case 'edit-novel':
                if (params.id) await renderNovelFormPage(params.id);
                break;
                
            case 'chapter-read':
                if (chapterNumberRoute) {
                    await renderChapterReadPage(
                        params.novel,
                        params.chapter,
                        readerOptions
                    );
                } else {
                    // Временная поддержка старых ссылок
                    await renderChapterReadPage(params.id, null, readerOptions);
                }
                break;
                
            case 'add-chapter':
                if (params.novelId) {
                    await renderChapterFormPage(
                        params.novelId,
                        null,
                        null,
                        params.returnTo,
                        params.suggestedNumber
                    );
                }
                break;
                
            case 'edit-chapter':
                if (
                    params.novel &&
                    params.chapter !== undefined &&
                    params.chapter !== ''
                ) {
                    await renderChapterFormPage(
                        params.novel,
                        null,
                        params.chapter,
                        params.returnTo
                    );
                } else if (params.id) {
                    // Старые ссылки продолжают работать и после загрузки заменяются на канонические.
                    await renderChapterFormPage(
                        null,
                        params.id,
                        null,
                        params.returnTo
                    );
                }
                break;

            case 'manage-chapters':
                if (params.id) await renderChapterManagerPage(params.id);
                else renderIncompleteReadingLink(page, pageViewContainer);
                break;

            case 'translation-calendar':
                renderTranslationCalendarPage();
                break;
                
            case 'author':
                await renderAuthorPage(params);
                break;
            
            case 'profile':
                await renderProfilePage(params.tab);
                break;
            case 'collection':
                await renderReadingCollection(pageViewContainer, params);
                break;

            case 'profile-settings': // ✨ NEW CASE ✨
                await renderProfileSettingsPage();
                break;
            
            case 'creator':
                await renderCreatorPage(legacyId);
                break;
                
            default:
                renderPageNotFound(pageViewContainer);
        }
    } catch (error) {
        console.error('Ошибка рендеринга:', error);
        if (!error.apiRequest && typeof reportBrowserIncident === 'function') reportBrowserIncident('RENDER_FAILED');
        if (!pendingPageRender) renderInitialDataError(page, error);
    } finally {
        // --- (Логика прокрутки) ---
        if (page === 'novel-glossary' && !scrollToTop && Number.isFinite(history.state?.glossaryY)) {
            window.scrollTo(0, history.state.glossaryY);
        } else if (scrollToTop && page !== 'chapter-read') {
            window.scrollTo(0, 0);
            document.documentElement.scrollTop = 0; 
            document.body.scrollTop = 0; 
        }
        if (page === 'novel-details' && params.fromChapter && !pendingPageRender) {
            revealChapterInToc(params.fromChapter);
        }
        // --- КОНЕЦ ВСТАВКИ ---

    }
}

function handleLinkClick(event) {
    // 1. Проверяем, что это простой левый клик
    if (
        event.button !== 0 || // Не левая кнопка
        event.ctrlKey ||       // Нажат Ctrl
        event.metaKey ||       // Нажат Cmd (Mac)
        event.shiftKey ||      // Нажат Shift
        event.altKey           // Нажат Alt
    ) {
        return; // Разрешаем стандартное поведение (открыть в новой вкладке, etc.)
    }
    
    // 2. Находим сам тег <a> (клик мог быть по <span> внутри него)
    // currentTarget - это тот, на ком висит onclick
    const link = event.currentTarget; 
    
    // 3. Предотвращаем переход по ссылке
    event.preventDefault();
    
    try {
        // 4. Получаем URL из href
        const url = new URL(link.href);
        
        // 5. Парсим параметры
        const { page, params } = readPageRoute(url.searchParams);
        
        const origin = window.history.state?.crumbOrigin;
        if (link.dataset.breadcrumbOrigin === page &&
            origin?.page === page && Number.isSafeInteger(origin.distance) &&
            origin.distance > 0 && origin.distance < window.history.length) {
            window.history.go(-origin.distance);
            return;
        }

        // 6. Вызываем нашу SPA-навигацию
        navigateTo(page, params, { returnToCatalog: true, novelId: link.dataset.novelId,
            adminNovelRow: link.closest?.('[data-novel-item]') });
        
    } catch (error) {
        console.error('Ошибка SPA-навигации:', error);
        // В случае ошибки, просто переходим по ссылке как обычно
        window.location.href = link.href;
    }
}

function getBreadcrumbs(page, params = {}) {
    if (page === 'home' || page === 'catalog') {
        return '';
    }

    const origin = (PROFILE_BREADCRUMB_PAGES.has(page) || PERSON_BREADCRUMB_PAGES.has(page)) &&
        window.history.state?.page === page
        ? window.history.state.crumbOrigin : null;
    let breadcrumbs = origin?.page === 'profile'
        ? `<a ${profileReturnLink(page)}>Профиль</a>`
        : '<a href="?page=catalog" onclick="handleLinkClick(event)">Каталог</a>';
    if (origin?.page === 'collection') {
        breadcrumbs = '<a href="?page=collection" data-breadcrumb-origin="collection" onclick="handleLinkClick(event)">Коллекция</a>';
    }
    
    if (PERSON_BREADCRUMB_PAGES.has(page)) {
        const divider = ' <span aria-hidden="true">›</span> ';
        if (origin?.page === 'admin') {
            const query = new URLSearchParams({ page: 'admin' });
            for (const key of ['section', 'resource', 'tag']) {
                if (origin[key]) query.set(key, origin[key]);
            }
            breadcrumbs = `<a href="?${query.toString().replaceAll('&', '&amp;')}" data-breadcrumb-origin="admin" onclick="handleLinkClick(event)">Админ-панель</a>`;
        } else if (origin?.page === 'novel-details' && origin.id) {
            breadcrumbs += `${divider}<a href="?page=novel-details&amp;id=${encodeURIComponent(origin.id)}" data-breadcrumb-origin="novel-details" onclick="handleLinkClick(event)">${escapeHtml(origin.title || 'Новелла')}</a>`;
        }
        if (params.name) breadcrumbs += `${divider}<span aria-current="page">${escapeHtml(params.name)}</span>`;
        else if (params.loading) breadcrumbs += `${divider}<span class="skeleton person-crumb-skeleton" aria-hidden="true"></span>`;
        return `<nav class="breadcrumbs" aria-label="Хлебные крошки">${breadcrumbs}</nav>`;
    }

    if (origin?.page === 'admin') {
        breadcrumbs = '<a href="?page=admin&amp;section=novels" data-breadcrumb-origin="admin" onclick="handleLinkClick(event)">Админ-панель</a>';
    }

    // ✨ Включаем все ваши 'case'
    switch(page) {
        case 'novel-details': {
            const title = escapeHtml(params.title || 'Новелла');
            breadcrumbs += ` <span aria-hidden="true">›</span> <span class="novel-crumb" aria-current="page">${title}</span>`;
            break;
        }
        case 'glossary': {
            const { topic, parent, entryTitle, index } = params;
            const divider = ' <span aria-hidden="true">›</span> ';
            if (topic || entryTitle || index) breadcrumbs += `${divider}<a href="?page=glossary" onclick="handleLinkClick(event)">Глоссарий</a>`;
            if (index && entryTitle) breadcrumbs += `${divider}<a href="?page=glossary&amp;view=index" onclick="handleLinkClick(event)">Все термины</a>`;
            if (parent) breadcrumbs += `${divider}<a href="?page=glossary&amp;topic=${encodeURIComponent(parent.topic_id)}" onclick="handleLinkClick(event)">${escapeHtml(parent.title)}</a>`;
            if (topic && entryTitle) breadcrumbs += `${divider}<a href="?page=glossary&amp;topic=${encodeURIComponent(topic.topic_id)}" onclick="handleLinkClick(event)">${escapeHtml(topic.title)}</a>`;
            breadcrumbs += `${divider}<span aria-current="page">${escapeHtml(entryTitle || topic?.title || (index ? 'Все термины' : 'Глоссарий'))}</span>`;
            return `<nav class="breadcrumbs common-glossary-crumbs" aria-label="Хлебные крошки">${breadcrumbs}</nav>`;
        }
        case 'novel-glossary':
        case 'novel-gallery':
            if (params.id) breadcrumbs += ` <span aria-hidden="true">›</span> <a href="?page=novel-details&amp;id=${encodeURIComponent(params.id)}" onclick="handleLinkClick(event)">${escapeHtml(params.title || 'Новелла')}</a>`;
            breadcrumbs += ` <span aria-hidden="true">›</span> <h1 aria-current="page">${page === 'novel-gallery' ? 'Галерея' : 'Глоссарий'}</h1>`;
            return `<nav class="breadcrumbs novel-glossary-crumbs" aria-label="Хлебные крошки">${breadcrumbs}</nav>`;
        case 'manage-chapters':
            breadcrumbs += ` <span aria-hidden="true">›</span> <a href="?page=novel-details&id=${encodeURIComponent(params.id || '')}" onclick="handleLinkClick(event)">${escapeHtml(params.title || 'Новелла')}</a>`;
            breadcrumbs += ' <span aria-hidden="true">›</span> <span aria-current="page">Управление главами</span>';
            break;
        case 'chapter-read':
            // ✨ ИСПРАВЛЕНО:
            breadcrumbs += ` <span aria-hidden="true">›</span> <a href="?page=novel-details&amp;id=${encodeURIComponent(params.novelId || '')}" onclick="handleLinkClick(event)">${escapeHtml(params.novelTitle || 'Новелла')}</a>`;
            breadcrumbs += ` <span aria-hidden="true">›</span> <span aria-current="page">${escapeHtml(params.chapterTitle || 'Глава')}</span>`;
            break;
        case 'profile':
            breadcrumbs += ' <span aria-hidden="true">›</span> <span aria-current="page">Мой профиль</span>';
            break;
        case 'profile-settings': // ✨ NEW CASE ✨
            breadcrumbs += ` <span aria-hidden="true">›</span> <a ${profileReturnLink(page)}>Мой профиль</a>`;
            breadcrumbs += ' <span aria-hidden="true">›</span> <span aria-current="page">Настройки</span>';
            break;
        case 'add-chapter':
        case 'edit-chapter':
            // ✨ ИСПРАВЛЕНО:
            breadcrumbs += ` <span aria-hidden="true">›</span> <a href="?page=novel-details&amp;id=${encodeURIComponent(params.novelId || '')}" onclick="handleLinkClick(event)">${escapeHtml(params.novelTitle || 'Новелла')}</a>`;
            breadcrumbs += ` <span aria-hidden="true">›</span> <span aria-current="page">${page === 'add-chapter' ? 'Добавление главы' : 'Редактирование главы'}</span>`;
            break;
        case 'add-novel':
            breadcrumbs += ' <span aria-hidden="true">›</span> <span aria-current="page">Добавить новеллу</span>';
            break;
        case 'edit-novel':
            // ✨ ИСПРАВЛЕНО:
            breadcrumbs += ` <span aria-hidden="true">›</span> <a href="?page=novel-details&id=${encodeURIComponent(params.id || '')}" onclick="handleLinkClick(event)">${escapeHtml(params.title || 'Новелла')}</a>`;
            breadcrumbs += ` <span aria-hidden="true">›</span> <span aria-current="page">Редактирование</span>`;
            break;
    }
    
    // Возвращаем готовый HTML в контейнере
    return `<nav class="breadcrumbs" aria-label="Хлебные крошки">${breadcrumbs}</nav>`;
}

// A document restored from the browser's back/forward cache is not a reload.
window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    const form = document.querySelector('#novel-form.novel-editor-workspace');
    if (!form?.novelDraftRoute) return;
    form.clearNovelDraft?.();
    const { page, params } = readPageRoute(new URLSearchParams(location.search));
    void renderPage(page, params);
});

window.addEventListener('popstate', event => {
    if (typeof syncSiteSearchHistory === 'function' && syncSiteSearchHistory(event)) return;
    if (event.state && event.state.page) {
        renderPage(event.state.page, event.state.params || {}, {
            catalogState: event.state.catalogState,
            readerEntryId: event.state.readerEntryId,
            restoreReaderScroll: true
        });
        return;
    }

    const { page, params } = readPageRoute(new URLSearchParams(window.location.search));

    renderPage(page, params, { scrollToTop: false });
});

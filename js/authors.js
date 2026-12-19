/* ==========================================
   ЛОГОВО НОВЕЛЛ — АВТОРЫ
   Страницы авторов, поиск и заявки
   ========================================== */

console.log('📦 authors.js загружен');

function renderAuthorPageNavigation(name, loading = false) {
    return `<div class="author-topline">${getBreadcrumbs('author', { name, loading })}</div>`;
}

function showAuthorPageStartup(container) {
    container.innerHTML = `
        <div class="page-content author-page author-startup">
            <span class="visually-hidden" role="status">Загрузка страницы автора</span>
            ${renderAuthorPageNavigation(null, true)}
            <header class="author-header" aria-hidden="true">
                <div class="author-avatar"><div class="skeleton author-avatar-skeleton"></div></div>
                <div class="author-name-skeleton skeleton"></div>
            </header>
            <div class="author-books-heading" aria-hidden="true">
                <div class="author-book-count-skeleton skeleton"></div>
            </div>
            <div class="novels-grid" aria-hidden="true">
                ${Array.from({ length: 4 }, () => renderShelfSkeletonCard()).join('')}
            </div>
        </div>`;
}

async function renderAuthorPage(params) {
    const container = document.getElementById('page-content-container');
    if (!container) return;

    const currentUrl = window.location.href;
    const authorId = params.author?.match(/^(?:[a-z0-9]+-)*(\d+)$/)?.[1];
    const matchesAuthor = item => authorId ? String(item.id) === authorId : item.name === params.name;
    let author = STATE.novels.flatMap(novel => novel.authors || []).find(matchesAuthor);
    let seriesRequest;
    let seriesAuthorId;
    const loadSeries = id => {
        const key = String(id);
        if (seriesAuthorId !== key) {
            seriesAuthorId = key;
            seriesRequest = null;
        }
        seriesRequest ||= apiRequest('getAuthorSeries', { author_id: key }).then(response => {
            if (!response.success) throw new Error(response.error || 'Не удалось загрузить серии');
            return response;
        }).catch(error => {
            if (seriesAuthorId === key) seriesRequest = null;
            throw error;
        });
        return seriesRequest;
    };
    // По известному ID запрашиваем серии одновременно с карточкой автора.
    const initialSeriesId = authorId || (author?.id ? String(author.id) : null);
    const initialSeries = initialSeriesId ? loadSeries(initialSeriesId).catch(() => null) : null;
    let access;
    try {
        if (authorId || params.name) {
            const response = await apiRequest('getAuthor', authorId ? { id: authorId } : { name: params.name });
            if (response.success && response.author) {
                author = response.author;
                access = response;
            }
        }
    } catch (error) {
        console.warn('Не удалось загрузить карточку автора', error);
    }
    if (window.location.href !== currentUrl) return;

    if (!author && params.name && STATE.novels.some(novel => novel.author === params.name)) {
        author = { name: params.name };
    }
    if (!author) {
        renderReadingError(container, { title: 'Автор не найден', description: 'Проверьте ссылку или вернитесь в каталог.', illustrate: false });
        return;
    }

    const seriesData = author.id && await (String(author.id) === initialSeriesId
        ? initialSeries : loadSeries(author.id).catch(() => null));
    if (window.location.href !== currentUrl) return;

    if (/^\d+$/.test(String(author.id))) {
        const canonical = new URL(getAuthorHref(author), currentUrl);
        if (canonical.href !== currentUrl) {
            const route = readPageRoute(canonical.searchParams);
            window.history.replaceState({ ...window.history.state, ...route }, '', canonical);
        }
    }
    setPageTitle(author.pinyin ? `${author.name} (${author.pinyin})` : author.name);
    const authorNovels = STATE.novels.filter(novel => !novel.deleted_at && !novel.is_deleted &&
        (novel.authors?.some(item => author.id != null ? String(item.id) === String(author.id) : item.name === author.name) ||
            (!novel.authors?.length && novel.author === author.name)));

    const aliases = getNovelAlternateTitles(author.aliases).filter(alias => alias !== author.name && alias !== author.pinyin);
    const legacyCanEdit = String(STATE.currentUser?.user_id) === '0' || ['owner', 'admin'].includes(STATE.currentUser?.role);
    const canEditProfile = !!author.id && !!access && (access.can_edit_profile ?? legacyCanEdit);
    const canEditSeries = !!author.id && !!access && (access.can_edit_series ?? legacyCanEdit);
    const canOpenProfile = !!author.id && (access?.can_open_profile ?? canEditProfile);
    const canOpenSeries = !!author.id && (access?.can_open_series ?? canEditSeries);
    const bookCount = authorNovels.length;
    const bookLabel = getNounEnding(bookCount, 'новелла', 'новеллы', 'новелл');
    const avatar = getAuthorWebUrl(author.avatar_url);
    const officialUrl = getAuthorWebUrl(author.official_url);

    container.innerHTML = `
        <div class="page-content author-page">
            ${renderAuthorPageNavigation(author.name)}
            <header class="author-header">
                <div class="author-avatar-wrap"><div class="author-avatar" aria-hidden="true">
                    ${renderUiIcon('login')}
                    ${avatar ? `<img src="${catalogAttribute(avatar)}" alt="" referrerpolicy="no-referrer" onerror="this.hidden=true">` : ''}
                </div>
                    ${canOpenProfile ? `<button id="author-settings-button" type="button" class="profile-icon-action" aria-label="Редактировать профиль автора" title="Редактировать профиль автора" aria-haspopup="dialog">${renderUiIcon('edit')}</button>` : ''}
                </div>
                <h1>${escapeHtml(author.name)}</h1>
                ${author.pinyin ? `<p class="author-pinyin">${escapeHtml(author.pinyin)}</p>` : ''}
                ${aliases.length ? `<div class="author-aliases"><small>Также известен как:</small><span>${aliases.map(escapeHtml).join(' • ')}</span></div>` : ''}
                ${officialUrl ? `<a class="author-official-link" href="${catalogAttribute(officialUrl)}" target="_blank" rel="noopener noreferrer">Официальная страница ↗</a>` : ''}
            </header>
            <div class="author-books-heading">
                <p class="author-book-count">${bookCount} ${bookLabel}</p>
                ${canOpenSeries ? `<button id="author-series-settings-button" type="button" class="profile-icon-action" aria-label="Редактировать серии" title="Редактировать серии" aria-haspopup="dialog">${renderUiIcon('library')}</button>` : ''}
            </div>
            ${author.bio ? `<section class="author-bio"><h2>Об авторе</h2><p>${escapeHtml(author.bio)}</p></section>` : ''}
            <div id="author-series">${getAuthorCollectionMarkup(seriesData?.series, authorNovels)}</div>
        </div>`;

    const seriesRoot = document.getElementById('author-series');
    const openSettings = (trigger, tab) => trigger?.addEventListener('click', () => {
        openAuthorSettings({ author, authorNovels, seriesRoot, loadSeries: () => loadSeries(author.id), trigger, tab, canEditProfile, canEditSeries, canOpenProfile, canOpenSeries });
    });
    openSettings(document.getElementById('author-settings-button'), 'profile');
    openSettings(document.getElementById('author-series-settings-button'), 'series');
}

function getAuthorNovelYear(novel) {
    return /^(?:1\d{3}|2\d{3})$/.test(String(novel?.year ?? '').trim()) ? Number(novel.year) : 0;
}

function compareAuthorNovelsByYear(a, b) {
    return getAuthorNovelYear(b) - getAuthorNovelYear(a) || String(a?.title ?? '').localeCompare(String(b?.title ?? ''), 'ru');
}

function compareAuthorSeriesNames(a, b) {
    return a.name.localeCompare(b.name, 'ru', { sensitivity: 'base', numeric: true });
}

function getAuthorWebUrl(value) {
    if (!value) return '';
    try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
}

function renderAuthorSeries(root, series = [], authorNovels) {
    root.innerHTML = getAuthorCollectionMarkup(series, authorNovels);
}

function getAuthorCollectionMarkup(series = [], authorNovels) {
    const remainingNovels = new Map(authorNovels.map(novel => [String(novel.novel_id), novel]));
    const sections = [...series].sort(compareAuthorSeriesNames).map(item => {
        const books = [];
        for (const id of item.novel_ids) {
            const key = String(id);
            const novel = remainingNovels.get(key);
            if (!novel) continue;
            books.push(novel);
            remainingNovels.delete(key);
        }
        if (!books.length) return '';
        return `<section class="author-series-shelf">
            <h2>${escapeHtml(item.name)}</h2>
            ${renderNovelCollection(books, 'author-series-shelf-books')}
        </section>`;
    }).join('');
    const standalone = remainingNovels.size ? renderNovelCollection([...remainingNovels.values()].sort(compareAuthorNovelsByYear)) : '';
    return `${sections}${standalone || !sections ? `<section class="author-novels" aria-label="${sections ? 'Новеллы вне серий' : 'Новеллы автора'}">
        ${standalone || '<p class="text-muted">Произведения пока не добавлены.</p>'}
    </section>` : ''}`;
}

function renderAuthorSeriesCover(novel) {
    const cover = getAuthorWebUrl(novel?.cover_url);
    return `<span class="author-series-book-cover" aria-hidden="true">${renderNovelCover(novel, cover)}</span>`;
}

function refreshAuthorDirectory() {
    clearCache();
    const panel = document.getElementById('admin-tab-authors');
    if (panel?.hasChildNodes()) {
        if (panel.hidden) panel.dataset.authorDirectoryDirty = 'true';
        else panel.dispatchEvent(new Event('refresh-active-authors'));
    }
    document.getElementById('novel-author-search')?.dispatchEvent(new Event('refresh-novel-authors'));
}

function announceAuthorDirectoryChange() {
    refreshAuthorDirectory();
    try { localStorage.setItem('novel-lair-author-directory-change', String(Date.now())); } catch {}
}

globalThis.window?.addEventListener?.('storage', event => {
    if (event.key === 'novel-lair-author-directory-change') refreshAuthorDirectory();
});

globalThis.window?.addEventListener?.('focus', () => {
    if (document.activeElement?.id === 'novel-author-search') {
        document.activeElement.dispatchEvent(new Event('refresh-novel-authors'));
    }
});

function setupAuthorAutocomplete() {
    const authorInput = document.getElementById('novel-author-search');
    const authorValueInput = document.getElementById('novel-author-value');

    if (!authorInput || !authorValueInput) {
        return;
    }

    let autocompleteList = null;
    let debounceTimer = null;
    let requestNumber = 0;
    let lastEmptyQuery = null;

    function removeAutocompleteList() {
        if (autocompleteList) {
            autocompleteList.remove();
            autocompleteList = null;
        }
    }

    function createAutocompleteList() {
        removeAutocompleteList();

        autocompleteList = document.createElement('div');
        autocompleteList.className =
            'autocomplete-list author-autocomplete';
        autocompleteList.setAttribute('role', 'listbox');
        autocompleteList.style.width =
            `${authorInput.offsetWidth}px`;

        authorInput.parentElement.appendChild(autocompleteList);

        return autocompleteList;
    }

    function showAutocompleteState(message, stateClass = '') {
        const list = createAutocompleteList();

        const state = document.createElement('div');
        state.className =
            `autocomplete-item author-autocomplete-state ${stateClass}`;
        state.setAttribute('role', 'status');
        state.textContent = message;

        list.appendChild(state);
        return list;
    }

    function selectAuthor(author) {
        authorInput.value = author.name;
        authorValueInput.value = author.name;
        authorInput.dataset.authorId = author.id;
        lastEmptyQuery = null;
        clearTimeout(debounceTimer);
        requestNumber += 1;
        removeAutocompleteList();
        authorValueInput.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function showAuthorActions(query) {
        const list = showAutocompleteState('Автор не найден', 'is-empty');
        list.setAttribute('role', 'group');
        list.setAttribute('aria-label', 'Результаты поиска автора');
        const actions = [
            [hasUserPermission('submit_author', Boolean(STATE.currentUser)), 'Предложить автора', false],
            [hasUserPermission('create_author', false), 'Добавить автора', true]
        ].filter(([allowed]) => allowed);
        if (!actions.length) return;

        const row = document.createElement('div');
        row.className = 'novel-editor-author-result-actions';
        for (const [, label, direct] of actions) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'autocomplete-item author-autocomplete-add';
            button.setAttribute(direct ? 'data-create-novel-author' : 'data-propose-novel-author', '');
            button.innerHTML = renderUiIcon('plus') + '<strong>' + label + '</strong>';
            button.addEventListener('click', () => {
                removeAutocompleteList();
                openAuthorSubmissionModal(query, { direct, trigger: authorInput, onCreated: direct ? selectAuthor : undefined });
            });
            row.appendChild(button);
        }
        list.appendChild(row);
    }

    const refreshSearch = () => {
        if (lastEmptyQuery && lastEmptyQuery === authorInput.value.trim()) {
            authorInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
    };
    authorInput.addEventListener('click', () => {
        if (!autocompleteList) refreshSearch();
    });
    authorInput.addEventListener('refresh-novel-authors', refreshSearch);

    function renderAuthors(authors, query) {
        const list = createAutocompleteList();

        authors.forEach(author => {
            const item = document.createElement('button');

            item.type = 'button';
            item.className = 'autocomplete-item author-result-item';
            item.setAttribute('role', 'option');

            const aliases = [...new Set([author.pinyin, ...getNovelAlternateTitles(author.aliases)].filter(Boolean))]
                .filter(alias => alias !== author.name);

            const aliasesHtml = aliases.length > 0
                ? `
                    <span class="author-result-aliases">
                        ${aliases
                            .map(alias => highlightMatch(alias, query))
                            .join('<span class="author-alias-separator"> • </span>')}
                    </span>
                `
                : '';

            item.innerHTML = `
                <span class="author-result-content">
                    <span class="author-result-name">
                        ${highlightMatch(author.name, query)}
                    </span>

                    ${aliasesHtml}
                </span>
            `;

            item.addEventListener('click', () => selectAuthor(author));

            list.appendChild(item);
        });
    }

    authorInput.addEventListener('input', function() {
        const query = this.value.trim();

        authorValueInput.value = query;
        lastEmptyQuery = null;

        /*
         * Пользователь изменил текст после выбора автора —
         * старый ID больше нельзя считать выбранным.
         */
        delete authorInput.dataset.authorId;

        removeAutocompleteList();

        if (debounceTimer) {
            clearTimeout(debounceTimer);
        }

        requestNumber += 1;
        const currentRequest = requestNumber;

        if (query.length === 0) {
            return;
        }

        if (query.length < 2) {
            showAutocompleteState(
                'Введите хотя бы 2 символа'
            );
            return;
        }

        showAutocompleteState(
            'Ищем авторов…',
            'is-loading'
        );

        debounceTimer = setTimeout(async () => {
            try {
                const response = await apiRequest(
                    'searchAuthors',
                    { query },
                    true
                );

                /*
                 * Не отображаем устаревший ответ,
                 * если пользователь уже изменил запрос.
                 */
                if (
                    currentRequest !== requestNumber ||
                    authorInput.value.trim() !== query
                ) {
                    return;
                }

                if (!response.success) {
                    throw new Error(
                        response.error ||
                        'Не удалось выполнить поиск'
                    );
                }

                const authors = Array.isArray(response.authors)
                    ? response.authors
                    : [];

                if (authors.length === 0) {
                    lastEmptyQuery = query;
                    showAuthorActions(query);
                    return;
                }

                renderAuthors(authors, query);

            } catch (error) {
                console.error(
                    'Ошибка автодополнения авторов:',
                    error
                );

                if (
                    currentRequest === requestNumber &&
                    authorInput.value.trim() === query
                ) {
                    showAutocompleteState(
                        'Не удалось загрузить авторов',
                        'is-error'
                    );
                }
            }
        }, 300);
    });

    document.addEventListener('click', event => {
        const clickInsideInput =
            authorInput.contains(event.target);

        const clickInsideList =
            autocompleteList &&
            autocompleteList.contains(event.target);

        if (!clickInsideInput && !clickInsideList) {
            removeAutocompleteList();
        }
    });

    authorInput.parentElement.addEventListener('keydown', event => {
        if (event.key === 'Escape' && autocompleteList) {
            event.preventDefault();
            requestNumber += 1;
            removeAutocompleteList();
            authorInput.focus({ preventScroll: true });
        }
        if (event.key === 'ArrowDown' && event.target === authorInput) {
            const first = autocompleteList?.querySelector('button');
            if (!first) return;
            event.preventDefault();
            first.focus();
        }
    });
}

function openAuthorSubmissionModal(suggestedName = '', { direct = false, trigger, onCreated } = {}) {
    if (!STATE.currentUser) {
        showToast(
            'Для отправки заявки необходимо войти',
            'warning'
        );

        showModal('auth-modal');
        return;
    }

    const nameInput = document.getElementById(
        'author-submission-name'
    );

    const aliasesInput = document.getElementById(
        'author-submission-aliases'
    );

    const bioInput = document.getElementById(
        'author-submission-bio'
    );

    if (!nameInput || !aliasesInput || !bioInput) {
        showToast(
            'Форма предложения автора не найдена',
            'error'
        );
        return;
    }

    const modal = document.getElementById('author-submission-modal');
    if (!hasUserPermission(direct ? 'create_author' : 'submit_author', !direct)) {
        showToast('У этого аккаунта нет права на это действие', 'warning');
        return;
    }
    modal.authorCreateDirect = direct;
    modal.authorCreated = onCreated;
    modal.querySelector('#author-submission-title').textContent = direct ? 'Добавить автора' : 'Предложить нового автора';
    modal.querySelector('.author-submission-description').textContent = direct
        ? 'Автор сразу появится в общем списке. Профиль можно заполнить позже.'
        : 'Заявка появится у администрации. Автор будет добавлен в общий список только после проверки.';
    modal.querySelector('#author-submission-submit').textContent = direct ? 'Добавить автора' : 'Отправить заявку';
    const draftKey = JSON.stringify([STATE.currentUser.user_id, direct, suggestedName.trim()]);
    if (modal.authorDraftKey !== draftKey) {
        nameInput.value = suggestedName.trim();
        aliasesInput.value = '';
        bioInput.value = '';
        modal.authorDraftKey = draftKey;
    }
    modal.authorReturnFocus = trigger || document.getElementById('novel-author-search') || document.activeElement;
    modal.onclick = event => {
        if (event.target === modal) hideModal(modal.id);
    };
    showModal(modal.id);

    setTimeout(() => {
        if (modal.getAttribute('aria-hidden') === 'true') return;
        nameInput.focus();
        nameInput.select();
    }, 50);
}


async function handleAuthorSubmission(event) {
    event.preventDefault();

    const nameInput = document.getElementById(
        'author-submission-name'
    );

    const aliasesInput = document.getElementById(
        'author-submission-aliases'
    );

    const bioInput = document.getElementById(
        'author-submission-bio'
    );

    const submitButton = document.getElementById(
        'author-submission-submit'
    );

    const name = nameInput.value.trim();

    const aliases = aliasesInput.value
        .split(/\r?\n/)
        .map(alias => alias.trim())
        .filter(Boolean);

    const bio = bioInput.value.trim();

    if (!name) {
        showToast('Укажите имя автора', 'warning');
        nameInput.focus();
        return;
    }

    const modal = nameInput.closest('.modal');
    const direct = modal.authorCreateDirect === true;
    submitButton.disabled = true;
    submitButton.textContent = direct ? 'Добавляем…' : 'Отправка…';

    try {
        const response = await apiPostRequest(
            direct ? 'createAuthor' : 'createAuthorSubmission',
            {
                name,
                aliases,
                bio
            }
        );

        if (!response.success) {
            throw new Error(
                response.error ||
                (direct ? 'Не удалось добавить автора' : 'Не удалось отправить заявку')
            );
        }

        if (direct) {
            if (response.author) modal.authorCreated?.(response.author);
            announceAuthorDirectoryChange();
        }
        delete modal.authorDraftKey;
        hideModal('author-submission-modal');

        showToast(
            direct ? 'Автор добавлен' : 'Заявка на автора отправлена на модерацию',
            'success'
        );

    } catch (error) {
        console.error(
            'Ошибка отправки заявки автора:',
            error
        );

        showToast(error.message, 'error');

    } finally {
        submitButton.disabled = false;
        submitButton.textContent = direct ? 'Добавить автора' : 'Отправить заявку';
    }
}

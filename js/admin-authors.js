function adminAuthorWorksMarkup(works, series) {
    const remaining = new Map(works.map(work => [String(work.novel_id), work]));
    const collection = (name, books) => {
        if (!books.length) return '';
        const rows = books.map(work => {
            const reference = work.access_type !== 'public' && work.slug ? work.slug : work.novel_id;
            const year = getAuthorNovelYear(work);
            const access = work.access_type === 'private' ? 'Приватная' : work.access_type === 'link_only' ? 'По ссылке' : '';
            return '<li><a href="?page=novel-details&amp;id='+encodeURIComponent(reference)+'" onclick="handleLinkClick(event)">'+escapeHtml(work.title)+'</a>'+
                (access ? '<span class="admin-author-work-access">'+escapeHtml(access)+'</span>' : '')+
                (year ? '<span class="admin-author-work-year">'+year+'</span>' : '')+'</li>';
        }).join('');
        return '<section class="admin-author-shelf">'+(name ? '<h4>'+escapeHtml(name)+'</h4>' : '')+'<ul>'+rows+'</ul></section>';
    };
    const grouped = [...series].sort(compareAuthorSeriesNames).map(group => {
        const books = [];
        for (const id of group.novel_ids) {
            const key = String(id);
            if (!remaining.has(key)) continue;
            books.push(remaining.get(key));
            remaining.delete(key);
        }
        return collection(group.name, books);
    }).join('');
    const standalone = collection(grouped ? 'Вне серий' : '', [...remaining.values()].sort(compareAuthorNovelsByYear));
    return grouped + standalone || '<p class="admin-author-empty-works">Произведения пока не добавлены.</p>';
}

function adminAuthorLoading(message) {
    return '<div role="status"><span class="admin-author-loading" aria-hidden="true"><i></i><i></i><i></i></span><p>'+message+'</p></div>';
}

function setupAdminAuthorList(root) {
    const narrow = matchMedia('(max-width: 650px)');
    const sessionKey = 'novel_lair_admin_authors_'+STATE.currentUser.user_id;
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(sessionKey)); } catch {}
    let query = typeof saved?.query === 'string' ? saved.query.slice(0, 200) : '';
    let offset = Number.isSafeInteger(saved?.offset) && saved.offset >= 0 ? saved.offset : 0;
    let selected = typeof saved?.selected === 'string' ? saved.selected : '';
    let openOnMobile = saved?.openOnMobile === true;
    let listRequest = 0;
    let recordRequest = 0;
    let recordData;
    let authors = [];
    let pageSize = 30;
    let listScroll = null;
    let searchTimer;
    let composing = false;

    root.innerHTML = '<div class="admin-author-directory">'+
        '<header class="admin-author-toolbar"><h2 class="visually-hidden">Авторы</h2><p class="admin-author-count" data-author-count role="status"></p>'+
        '<form class="admin-author-search" role="search" aria-label="Поиск по авторам">'+
        '<div class="admin-author-field">'+renderUiIcon('search')+'<input type="search" name="query" autocomplete="off" spellcheck="false" autocapitalize="none" maxlength="200" placeholder="Поиск автора" aria-label="Поиск автора" aria-describedby="admin-author-search-hint">'+
        '<button type="button" class="admin-author-clear" aria-label="Очистить поиск" data-author-clear hidden>'+renderUiIcon('close')+'</button></div>'+
        '<span id="admin-author-search-hint" class="visually-hidden">По имени, другим именам или написанию латиницей</span></form></header>'+
        '<div class="admin-author-workspace" data-view="index" aria-busy="true">'+
        '<div class="admin-author-state" data-author-state>'+adminAuthorLoading('Загружаем авторов…')+'</div>'+
        '<section class="admin-author-index" aria-label="Указатель авторов" hidden><ul></ul>'+
        '<nav class="admin-author-pages" aria-label="Страницы указателя" hidden>'+
        '<button type="button" data-author-page="previous">Назад</button><span></span><button type="button" data-author-page="next">Дальше</button></nav></section>'+
        '<section class="admin-author-record" aria-label="Карточка автора" hidden>'+
        '<button class="admin-author-back" type="button" data-author-back>'+renderUiIcon('arrow-left')+'К списку</button>'+
        '<div data-author-detail></div></section></div></div>';

    const form = root.querySelector('form');
    const search = form.elements.query;
    const clear = root.querySelector('[data-author-clear]');
    const count = root.querySelector('[data-author-count]');
    const workspace = root.querySelector('.admin-author-workspace');
    const state = root.querySelector('[data-author-state]');
    const index = root.querySelector('.admin-author-index');
    const list = index.querySelector('ul');
    const pages = index.querySelector('nav');
    const previous = pages.querySelector('[data-author-page="previous"]');
    const next = pages.querySelector('[data-author-page="next"]');
    const record = root.querySelector('.admin-author-record');
    const detail = record.querySelector('[data-author-detail]');
    async function refreshAfterTrash(result) {
        recordData = null;
        if (result?.target_id) {
            selected = result.target_id;
            query = search.value = '';
            clear.hidden = true;
        } else selected = '';
        openOnMobile = false;
        syncView();
        const trashPanel = root.closest('.admin-content')?.querySelector('#admin-tab-trash');
        if (trashPanel) trashPanel.dataset.authorTrashDirty = 'true';
        await loadPage(result?.target_id ? 0 : offset);
        if (root.hidden || !root.isConnected) return;
        (narrow.matches ? search : root.querySelector('.admin-author-choice[aria-current="true"]') || search).focus({preventScroll:true});
    }
    search.value = query;

    function remember() {
        try { sessionStorage.setItem(sessionKey, JSON.stringify({ query, offset, selected, openOnMobile })); } catch {}
    }

    function syncView() {
        workspace.dataset.view = openOnMobile ? 'record' : 'index';
    }

    function setState(mark, message, action = '') {
        state.innerHTML = mark === 'refresh' ? adminAuthorLoading(message) : '<div><span class="admin-author-state-icon">'+renderUiIcon(mark)+'</span>'+
            '<p role="status">'+message+'</p>'+action+'</div>';
        state.hidden = false;
        index.hidden = true;
        record.hidden = true;
    }

    function selectInList() {
        for (const row of list.querySelectorAll('[data-author-id]')) {
            if (row.dataset.authorId === selected) row.setAttribute('aria-current', 'true');
            else row.removeAttribute('aria-current');
        }
    }

    function renderList(items) {
        list.innerHTML = items.map(author => {
            const alias = getNovelAlternateTitles(author.aliases).find(name => name !== author.name);
            const second = author.pinyin || alias;
            const total = Number.isSafeInteger(author.work_count) ? author.work_count : null;
            const label = total === null ? '' : total
                ? total.toLocaleString('ru-RU')+' '+getNounEnding(total, 'работа', 'работы', 'работ')
                : 'Без работ';
            return '<li><button type="button" class="admin-author-choice" data-author-id="'+catalogAttribute(author.id)+'">'+
                '<span><strong>'+escapeHtml(author.name)+'</strong>'+(second ? '<small>'+escapeHtml(second)+'</small>' : '')+'</span>'+
                (label ? '<span class="admin-author-tally">'+label+'</span>' : '')+'</button></li>';
        }).join('');
        selectInList();
    }

    function renderRecord(data) {
        const author = data.author;
        const aliases = getNovelAlternateTitles(author.aliases).filter(alias => alias !== author.name && alias !== author.pinyin);
        const official = getAuthorWebUrl(author.official_url);
        const avatar = getAuthorWebUrl(author.avatar_url);
        const field = (label, value, copyable = true) => value ? '<div><dt>'+label+'</dt><dd'+(copyable ? ' class="admin-author-copyable"' : '')+'>'+value+'</dd></div>' : '';
        const edit = (section, label, mark) => '<button class="admin-author-action" type="button" data-author-edit="'+section+'" aria-haspopup="dialog">'+renderUiIcon(mark)+label+'</button>';
        detail.innerHTML = '<header class="admin-author-identity"><div class="admin-author-person">'+
            '<span class="admin-author-avatar" aria-hidden="true">'+renderUiIcon('avatar-silhouette')+
            (avatar ? '<img src="'+catalogAttribute(avatar)+'" alt="" referrerpolicy="no-referrer" onerror="this.hidden=true">' : '')+'</span>'+
            '<div><div class="admin-author-title-line"><h3 class="admin-author-copyable" tabindex="-1">'+escapeHtml(author.name)+'</h3>'+
            (author.id != null ? '<bdi class="admin-author-id admin-author-copyable">ID '+escapeHtml(String(author.id))+'</bdi>' : '')+'</div>'+
            (author.pinyin ? '<p class="admin-author-copyable">'+escapeHtml(author.pinyin)+'</p>' : '')+
            (aliases.length ? '<p class="admin-author-alternate"><span>Другие имена:</span> <bdi class="admin-author-copyable">'+aliases.map(escapeHtml).join(' · ')+'</bdi></p>' : '')+
            '</div></div>'+
            '<div class="admin-author-actions"><a class="admin-author-action" href="'+getAuthorHref(author)+'" onclick="handleLinkClick(event)">'+renderUiIcon('id-card')+'Страница автора</a>'+
            (data.can_open_profile ? edit('profile', data.can_edit_profile ? 'Редактировать профиль' : 'Открыть профиль', 'edit') : '')+'</div></header>'+
            (author.bio || official ? '<dl class="admin-author-facts">'+
                field('Об авторе', escapeHtml(author.bio || ''))+
                field('Официальная ссылка', official ? '<a class="admin-author-action" href="'+catalogAttribute(official)+'" target="_blank" rel="noopener noreferrer">'+renderUiIcon('link')+'Официальная страница</a>' : '', false)+
            '</dl>' : '')+
            '<section class="admin-author-works"><header><h3>Работы на сайте</h3>'+
                (data.can_open_series ? edit('series', data.can_edit_series ? 'Управлять сериями' : 'Открыть серии', 'shelf') : '')+'</header>'+
                '<div data-author-works>'+(data.can_read_works ? adminAuthorWorksMarkup(data.works, data.series.series) :
                    '<p class="admin-author-empty-works">Список работ недоступен с вашими правами.</p>')+'</div></section>';
    }

    function renderFocusedRecord(focus) {
        renderRecord(recordData);
        if (focus) {
            const heading = detail.querySelector('h3');
            heading.focus({ preventScroll: true });
            if (narrow.matches) heading.scrollIntoView({ block: 'nearest' });
        }
    }

    async function loadRecord(id, focus = false) {
        const number = ++recordRequest;
        selected = id;
        remember();
        selectInList();
        const previousDialog = record.querySelector('dialog');
        if (previousDialog && previousDialog.dataset.authorId !== id) previousDialog.remove();
        if (recordData && String(recordData.author.id) === id) {
            if (!detail.querySelector('.admin-author-identity')) renderFocusedRecord(focus);
            else if (focus) detail.querySelector('h3').focus({ preventScroll: true });
            return;
        }
        recordData = null;
        detail.setAttribute('aria-busy', 'true');
        detail.innerHTML = '<div class="admin-author-state">'+adminAuthorLoading('Загружаем карточку…')+'</div>';
        if (focus) record.querySelector('[data-author-back]').focus({ preventScroll: true });
        try {
            const response = await apiRequest('getAdminContentList', { kind: 'authors', author_id: id });
            if (number !== recordRequest || !root.isConnected) return;
            if (!response.success || !response.author) throw new Error();
            recordData = response;
            renderFocusedRecord(focus && (!narrow.matches || openOnMobile));
        } catch {
            if (number !== recordRequest || !root.isConnected) return;
            detail.innerHTML = '<div class="admin-author-state"><div><p role="status">Не удалось загрузить карточку.</p>'+
                '<button type="button" class="admin-author-action" data-author-record-retry>'+renderUiIcon('refresh')+'Повторить</button></div></div>';
            if (focus) detail.querySelector('button').focus({ preventScroll: true });
        } finally {
            if (number === recordRequest) detail.removeAttribute('aria-busy');
        }
    }

    async function loadPage(newOffset = 0, focus = '') {
        const number = ++listRequest;
        recordRequest++;
        detail.removeAttribute('aria-busy');
        offset = newOffset;
        remember();
        workspace.setAttribute('aria-busy', 'true');
        count.textContent = '';
        setState('refresh', 'Загружаем авторов…');
        try {
            const response = await apiRequest('getAdminContentList', { kind: 'authors', query, offset });
            if (number !== listRequest || !root.isConnected) return;
            if (!response.success || !Array.isArray(response.items)) throw new Error();
            if (offset && !response.items.length) return await loadPage(0, focus);
            if (!response.directory) {
                setState('author-writing', 'Для указателя авторов нужно обновить API сайта.');
                return;
            }
            authors = response.items;
            if (!authors.length) {
                if (query) count.textContent = 'Нет совпадений';
                else count.innerHTML = '<strong>0</strong> авторов';
                selected = '';
                openOnMobile = false;
                remember();
                setState('author-writing', query ? 'Автор не найден. Попробуйте поискать по-другому.' : 'Здесь появятся авторы новелл, добавленных на сайт.',
                    query ? '<button type="button" class="admin-author-action" data-author-empty-clear>Сбросить поиск</button>' : '');
                if (focus) search.focus({ preventScroll: true });
                return;
            }

            if (!authors.some(author => String(author.id) === selected)) {
                selected = String(authors[0].id);
                openOnMobile = false;
                recordData = null;
            }
            pageSize = response.pageSize;
            count.innerHTML = !offset && !response.hasMore
                ? '<strong>'+authors.length+'</strong> '+getNounEnding(authors.length, 'автор', 'автора', 'авторов')
                : 'Показано <strong>'+(offset+1)+'–'+(offset+authors.length)+'</strong>';
            pages.hidden = !offset && !response.hasMore;
            previous.disabled = !offset;
            next.disabled = !response.hasMore;
            pages.querySelector('span').textContent = 'Страница '+(Math.floor(offset/pageSize)+1);
            state.hidden = true;
            index.hidden = false;
            record.hidden = false;
            renderList(authors);
            syncView();
            remember();
            if (!narrow.matches || openOnMobile) await loadRecord(selected);
            else detail.innerHTML = '';
            if (number !== listRequest || !root.isConnected) return;
            if (focus === 'profile') (detail.querySelector('[data-author-edit="profile"]') || search).focus({ preventScroll: true });
            if (focus === 'list') list.querySelector('button')?.focus({ preventScroll: true });
        } catch {
            if (number !== listRequest || !root.isConnected) return;
            setState('author-writing', 'Не удалось загрузить авторов.',
                '<button type="button" class="admin-author-action" data-author-retry>'+renderUiIcon('refresh')+'Повторить</button>');
            if (focus) state.querySelector('button').focus({ preventScroll: true });
        } finally {
            if (number === listRequest) workspace.removeAttribute('aria-busy');
        }
    }

    function searchFor(value) {
        clearTimeout(searchTimer);
        const nextQuery = value.trim();
        search.value = nextQuery;
        clear.hidden = !nextQuery;
        if (nextQuery === query) return;
        query = nextQuery;
        openOnMobile = false;
        recordData = null;
        void loadPage();
    }

    function goBack() {
        openOnMobile = false;
        syncView();
        remember();
        list.querySelector('[aria-current="true"]')?.focus({ preventScroll: true });
        if (listScroll) {
            document.body.scrollTop = listScroll.body;
            window.scrollTo({ top: listScroll.window, behavior: 'instant' });
        }
        listScroll = null;
    }

    clear.hidden = !query;
    function scheduleSearch() {
        clear.hidden = !search.value;
        clearTimeout(searchTimer);
        if (!composing) searchTimer = setTimeout(() => {
            if (root.isConnected && search.value.trim() !== query) searchFor(search.value);
        }, 480);
    }

    form.addEventListener('submit', event => {
        event.preventDefault();
        if (!composing) searchFor(search.value);
    });
    search.addEventListener('compositionstart', () => { composing = true; clearTimeout(searchTimer); });
    search.addEventListener('compositionend', () => { composing = false; scheduleSearch(); });
    search.addEventListener('input', scheduleSearch);
    search.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !event.isComposing && (search.value || query)) {
            event.preventDefault();
            searchFor('');
        }
    });
    clear.addEventListener('click', () => { searchFor(''); search.focus(); });
    state.addEventListener('click', event => {
        if (event.target.closest('[data-author-retry]')) void loadPage(offset, 'list');
        if (event.target.closest('[data-author-empty-clear]')) { searchFor(''); search.focus(); }
    });
    previous.addEventListener('click', () => { void loadPage(Math.max(0, offset-pageSize), 'list'); });
    next.addEventListener('click', () => { void loadPage(offset+pageSize, 'list'); });
    list.addEventListener('click', event => {
        const option = event.target.closest('[data-author-id]');
        if (!option) return;
        if (narrow.matches) {
            listScroll = { body: document.body.scrollTop, window: window.scrollY };
            openOnMobile = true;
            syncView();
        }
        void loadRecord(option.dataset.authorId, narrow.matches || event.detail === 0);
    });
    list.addEventListener('keydown', event => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        const options = [...list.querySelectorAll('[data-author-id]')];
        const at = options.indexOf(event.target);
        if (at === -1) return;
        event.preventDefault();
        const position = event.key === 'Home' ? 0 : event.key === 'End' ? options.length-1 :
            Math.max(0, Math.min(options.length-1, at+(event.key === 'ArrowDown' ? 1 : -1)));
        options[position].focus();
    });
    record.addEventListener('click', event => {
        if (event.target.closest('[data-author-back]')) goBack();
        if (event.target.closest('[data-author-record-retry]')) void loadRecord(selected, true);
        const trigger = event.target.closest('[data-author-edit]');
        if (!trigger || !recordData) return;
        const data = recordData;
        const seriesRoot = detail.querySelector('[data-author-works]');
        openAuthorSettings({
            author: data.author, authorNovels: data.works, seriesRoot, loadSeries: async () => data.series, trigger,
            tab: trigger.dataset.authorEdit, canOpenProfile: data.can_open_profile, canOpenSeries: data.can_open_series,
            canEditProfile: data.can_edit_profile, canEditSeries: data.can_edit_series,
            onProfileSaved: async author => { data.author = author; detail.innerHTML = ''; await loadPage(offset, 'profile'); },
            onArchive: data.can_manage_author_trash ? (button, closeEditor) => {
                openAuthorArchiveDialog(root, button, data.author, result => {
                    closeEditor();
                    return refreshAfterTrash(result);
                });
            } : undefined,
            onSeriesSaved: (series, result) => {
                data.series = { ...data.series, ...result, series };
                seriesRoot.innerHTML = adminAuthorWorksMarkup(data.works, series);
            }
        });
    });
    record.addEventListener('keydown', event => {
        if (narrow.matches && event.key === 'Escape' && !event.target.closest('dialog')) goBack();
    });
    const onResize = () => {
        if (!root.isConnected) { narrow.removeEventListener('change', onResize); return; }
        if (!narrow.matches && authors.length && state.hidden && !recordData && !detail.hasAttribute('aria-busy')) void loadRecord(selected);
    };
    narrow.addEventListener('change', onResize);
    root.addEventListener('refresh-active-authors', () => { recordData = null; void loadPage(offset); });
    void loadPage(offset);
}

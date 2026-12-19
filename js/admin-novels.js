const ADMIN_NOVEL_VISIBILITY = {
    '': ['Видимость', 'door-open'],
    public: ['Публичная', 'globe'],
    link_only: ['По ссылке', 'link'],
    private: ['Приватная', 'lock']
};
const ADMIN_NOVEL_TRANSLATION = ['', 'Продолжается', 'Заморожен', 'Завершен', 'Заброшен'];
const adminNovelDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Qyzylorda' });

function adminNovelRegistryRow(item, expanded) {
    const id = String(item.novel_id);
    const escapedId = catalogAttribute(id);
    const reference = item.access_type !== 'public' && item.slug ? item.slug : id;
    const href = `?page=novel-details&amp;id=${encodeURIComponent(reference)}`;
    const title = item.title || 'Без названия';
    const access = ADMIN_NOVEL_VISIBILITY[item.access_type];
    const cover = /^https?:\/\//i.test(item.cover_url || '')
        ? item.cover_url : '';
    const creator = item.creator?.username || 'Не указан';
    const authorList = item.author_links?.length ? item.author_links : (item.authors || []).map(name=>({name}));
    const authors = authorList.filter(author=>author?.name).map(author=>
        `<a href="${getAuthorHref(author)}" onclick="handleLinkClick(event)">${escapeHtml(author.name)}</a>`).join(', ') || 'Не указан';
    const creatorLink = item.creator?.user_id != null && item.creator.username
        ? `<a href="?page=creator&amp;id=${encodeURIComponent(item.creator.user_id)}" onclick="handleLinkClick(event)">${escapeHtml(creator)}</a>`
        : escapeHtml(creator);
    const chapter = item.last_published_chapter;
    const date = value => {
        const time = value == null ? NaN : Date.parse(value);
        return Number.isFinite(time) ? `<time datetime="${new Date(time).toISOString()}">${adminNovelDate.format(time).replace(/\sг\./,'')}</time>` : '';
    };
    const added = date(item.created_at);
    const lastDate = date(item.last_published_at);
    const statuses = [
        ['Статус оригинала', item.creation_failed ? 'Сбой создания' : item.original_status],
        ['Статус перевода', item.translation_status === 'processing' ? 'Подготовка' : item.translation_status]
    ];
    const chapterTitle = chapter?.title?.trim() || '';
    const chapterLabel = [chapter?.number != null ? `Глава ${chapter.number}` : '',
        chapterTitle === `Глава ${chapter?.number}` ? '' : chapterTitle].filter(Boolean).join(' · ');
    const publication = item.published_count === null ? 'Нет доступа к главам'
        : !lastDate ? 'Главы ещё не выходили' : chapterLabel || 'Без названия';
    const coverContent = renderNovelCover(item, cover);
    return `<li class="admin-novel-item" data-novel-item="${escapedId}">
        <div class="admin-novel-row" data-novel-row="${escapedId}"${expanded ? ' data-expanded' : ''}>
            <button type="button" class="admin-novel-expand" data-novel-expand="${escapedId}"
                aria-label="${catalogAttribute(`Детали: ${title}`)}" aria-expanded="${expanded}" aria-controls="admin-novel-details-${escapedId}">
                ${renderUiIcon('chevron-down')}
            </button>
            ${item.can_open
                ? `<a class="admin-novel-cover" href="${href}" onclick="handleLinkClick(event)" aria-label="${catalogAttribute(`Открыть «${title}»`)}">${coverContent}</a>`
                : `<span class="admin-novel-cover" aria-hidden="true">${coverContent}</span>`}
            <div class="admin-novel-identity">
                ${item.can_open ? `<a class="admin-novel-name" href="${href}" onclick="handleLinkClick(event)">${escapeHtml(title)}</a>`
                    : `<strong class="admin-novel-name">${escapeHtml(title)}</strong>`}
                <p class="admin-novel-author"><span>Автор:</span> ${authors}</p>
            </div>
            <div class="admin-novel-creator"><span class="admin-novel-meta-label">Создатель</span><span>${creatorLink}</span></div>
            <div class="admin-novel-access"><span class="admin-novel-meta-label">Видимость</span><span class="admin-novel-access-value" data-access="${catalogAttribute(item.access_type || '')}">${access ? renderUiIcon(access[1]) + access[0] : 'Не указана'}</span></div>
            <div class="admin-novel-added"><span class="admin-novel-meta-label">Добавлена</span>${added || '—'}</div>
        </div>
        <div class="admin-novel-details" id="admin-novel-details-${escapedId}"${expanded ? '' : ' hidden'}>
            <dl>
                ${statuses.map(([label,value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value || 'Не указан')}</dd></div>`).join('')}
                <div><dt>Последняя глава</dt><dd>${escapeHtml(publication)}</dd></div>
                <div><dt>Дата выхода</dt><dd>${lastDate || '—'}</dd></div>
            </dl>
        </div>
    </li>`;
}

function adminNovelRegistryFilter(kind, label, icon, entries) {
    return `<details class="admin-novel-filter" data-novel-filter="${kind}">
        <summary class="admin-overview-shortcut" aria-label="${label}">${renderUiIcon(icon)}<span data-novel-filter-label>${label}</span>${renderUiIcon('chevron-down')}</summary>
        <div class="admin-novel-filter-options" aria-label="${label}">
            ${entries.map(([value,text,symbol])=>`<button type="button" data-novel-filter-value="${catalogAttribute(value)}" aria-pressed="false">
                ${symbol?renderUiIcon(symbol):''}<span>${escapeHtml(text)}</span></button>`).join('')}
        </div>
    </details>`;
}

function setupAdminNovelRegistry(root) {
    const canSeeNonpublic = hasUserPermission('view_nonpublic_novels');
    const key = `novel_lair_admin_novels_${STATE.currentUser.user_id}`;
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(key)); } catch {}
    let query = typeof saved?.query === 'string' ? saved.query.slice(0, 2048) : '';
    let visibility = canSeeNonpublic && Object.hasOwn(ADMIN_NOVEL_VISIBILITY, saved?.visibility) ? saved.visibility : '';
    let translation = ADMIN_NOVEL_TRANSLATION.includes(saved?.translation) ? saved.translation : '';
    let offset = Number.isSafeInteger(saved?.offset) && saved.offset >= 0 ? saved.offset : 0;
    let expandedId = typeof saved?.expandedId === 'string' ? saved.expandedId : '';

    root.innerHTML = `<div class="admin-novel-registry">
        <div class="admin-novel-toolbar">
            <form class="admin-novel-search" role="search" autocomplete="off">
                <div class="admin-novel-search-field">${renderUiIcon('search')}
                    <input type="text" role="searchbox" name="registry_query" maxlength="2048" placeholder="Название или имя"
                        aria-label="Поиск по названию, автору или создателю" autocomplete="off" spellcheck="false" autocapitalize="none" enterkeyhint="search">
                    <button type="button" class="admin-novel-clear" data-novel-clear aria-label="Очистить поиск" hidden>${renderUiIcon('close')}</button>
                </div>
                <span class="admin-novel-count" role="status" aria-atomic="true">
                    <span class="visually-hidden">Показаны строки: </span><span data-novel-status>—</span>
                </span>
            </form>
            <div class="admin-novel-filters">
                ${canSeeNonpublic ? adminNovelRegistryFilter('visibility','Видимость','door-open',Object.entries(ADMIN_NOVEL_VISIBILITY).map(([value,[label,icon]]) => [value,value?label:'Любая видимость',icon])) : ''}
                ${adminNovelRegistryFilter('translation','Перевод','clock',ADMIN_NOVEL_TRANSLATION.map(value=>[value,value || 'Любой статус','']))}
                <button type="button" class="admin-novel-reset admin-overview-shortcut" data-novel-reset disabled
                    aria-label="Сбросить поиск и фильтры" ${adminHint('Сбросить поиск и фильтры')}>
                    ${renderUiIcon('refresh')}
                </button>
            </div>
        </div>
        <div data-novel-results tabindex="-1"><p class="admin-novel-empty">Загрузка новелл…</p></div>
        <nav class="admin-novel-pages" aria-label="Страницы реестра" hidden>
            <button type="button" class="admin-overview-shortcut" data-novel-page="prev">Назад</button>
            <span></span>
            <button type="button" class="admin-overview-shortcut" data-novel-page="next">Дальше</button>
        </nav>
    </div>`;
    const form = root.querySelector('form');
    const search = form.elements.registry_query;
    const clear = form.querySelector('[data-novel-clear]');
    const filters = [...root.querySelectorAll('[data-novel-filter]')];
    const status = root.querySelector('[data-novel-status]');
    const reset = root.querySelector('[data-novel-reset]');
    const results = root.querySelector('[data-novel-results]');
    const pages = root.querySelector('.admin-novel-pages');
    const previous = pages.querySelector('[data-novel-page="prev"]');
    const next = pages.querySelector('[data-novel-page="next"]');
    let requestNumber = 0;
    let pageSize = 30;
    let hasMore = false;
    let searchTimer;
    let composing = false;
    const restoreRoute = readPageRoute(new URLSearchParams(window.location.search));
    let returnPosition = restoreRoute.page === 'admin' && restoreRoute.params.section === 'novels'
        ? window.history.state?.adminNovelsPosition : null;
    search.value = query;
    clear.hidden = !search.value;

    function remember() {
        try { sessionStorage.setItem(key, JSON.stringify({ query, visibility, translation, offset, expandedId })); } catch {}
    }

    function syncReset() {
        reset.disabled = !(query || search.value.trim() || visibility || translation);
    }

    function syncControls() {
        syncReset();
        clear.hidden = !search.value;
        for (const filter of filters) {
            const isAccess = filter.dataset.novelFilter === 'visibility';
            const value = isAccess ? visibility : translation;
            const title = isAccess ? 'Видимость' : 'Перевод';
            const label = isAccess ? ADMIN_NOVEL_VISIBILITY[value][0] : value || title;
            const summary = filter.querySelector('summary');
            summary.querySelector('[data-novel-filter-label]').textContent = label;
            summary.setAttribute('aria-label', value ? `${title}: ${label}` : title);
            filter.toggleAttribute('data-filter-active',Boolean(value));
            for (const button of filter.querySelectorAll('[data-novel-filter-value]')) {
                button.setAttribute('aria-pressed', String(button.dataset.novelFilterValue === value));
            }
        }
    }

    async function load(newOffset = 0, restorePageFocus = false) {
        clearTimeout(searchTimer);
        const request = ++requestNumber;
        offset = newOffset;
        syncControls();
        remember();
        status.closest('[role="status"]').setAttribute('aria-busy','true');
        results.setAttribute('aria-busy', 'true');
        previous.disabled = true;
        next.disabled = true;
        try {
            const response = await apiRequest('getAdminContentList', { kind: 'novels', query, visibility, translation, offset, registry_summary: 'true' });
            if (request !== requestNumber || !root.isConnected) return;
            if (!response.success || !Array.isArray(response.items)) throw new Error();
            if (offset && !response.items.length) return await load(0, restorePageFocus);
            if (!response.registry) {
                status.textContent = '—';
                results.innerHTML = '<p class="admin-novel-empty">Подробности реестра пока недоступны.</p>';
                pages.hidden = true;
                return;
            }
            pageSize = response.pageSize || 30;
            hasMore = response.hasMore;
            const items = response.items;
            status.textContent = items.length ? `${offset + 1}–${offset + items.length}` : '0';
            results.innerHTML = items.length ? `<div class="admin-novel-list-heading" aria-hidden="true">
                <span>Новелла</span><span>Создатель</span><span>Видимость</span><span>Добавлена</span>
            </div><ul class="admin-novel-list" aria-label="Реестр новелл">
                ${items.map(item => adminNovelRegistryRow(item, String(item.novel_id) === expandedId)).join('')}
            </ul>` : `<p class="admin-novel-empty">${query || visibility || translation ? 'Новелл с такими условиями нет.' : 'В реестре пока нет новелл.'}</p>`;
            pages.hidden = !offset && !hasMore;
            pages.querySelector('span').textContent = `Страница ${Math.floor(offset / pageSize) + 1}`;
            previous.disabled = !offset;
            next.disabled = !hasMore;
            if (restorePageFocus && !root.hidden) results.focus({ preventScroll: true });
            if (returnPosition && !root.hidden) {
                const position = returnPosition;
                returnPosition = null;
                const row = [...results.querySelectorAll('[data-novel-item]')]
                    .find(item => item.dataset.novelItem === position.rowId);
                const scroller = position.bodyScroll ? document.body : window;
                const currentY = position.bodyScroll ? document.body.scrollTop : window.scrollY;
                const y = row && Number.isFinite(position.top)
                    ? currentY + row.getBoundingClientRect().top - position.top : position.y;
                if (Number.isFinite(y)) scroller.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
            }
        } catch {
            if (request !== requestNumber || !root.isConnected) return;
            status.textContent = '—';
            results.innerHTML = '<div class="admin-novel-empty"><p role="status">Не удалось загрузить новеллы.</p><button type="button" class="admin-overview-shortcut" data-novel-retry>Повторить</button></div>';
            pages.hidden = true;
        } finally {
            if (request === requestNumber) {
                results.removeAttribute('aria-busy');
                status.closest('[role="status"]').removeAttribute('aria-busy');
            }
        }
    }

    function applySearch() {
        clearTimeout(searchTimer);
        if(composing || !root.isConnected) return;
        const value=search.value.trim();
        if(value===query)return;
        query=value;
        void load();
    }
    function scheduleSearch() {
        clear.hidden = !search.value;
        syncReset();
        clearTimeout(searchTimer);
        if(!composing)searchTimer=setTimeout(applySearch,480);
    }
    form.addEventListener('submit', event => {
        event.preventDefault();
        applySearch();
    });
    search.addEventListener('compositionstart',()=>{composing=true;clearTimeout(searchTimer);});
    search.addEventListener('compositionend',()=>{composing=false;scheduleSearch();});
    search.addEventListener('input',scheduleSearch);
    clear.addEventListener('click',()=>{
        search.value='';
        clear.hidden=true;
        syncReset();
        search.focus();
        applySearch();
    });
    reset.addEventListener('click', () => {
        const applied = Boolean(query || visibility || translation);
        clearTimeout(searchTimer);
        query = visibility = translation = search.value = '';
        search.focus({ preventScroll: true });
        syncControls();
        if(applied)void load();
    });
    for(const filter of filters){
        const summary=filter.querySelector('summary');
        const choices=[...filter.querySelectorAll('[data-novel-filter-value]')];
        filter.addEventListener('toggle',()=>{
            if(filter.open)for(const other of filters)if(other!==filter)other.open=false;
        });
        filter.addEventListener('click',event=>{
            const choice=event.target.closest('[data-novel-filter-value]');
            if(!choice)return;
            if(filter.dataset.novelFilter==='visibility')visibility=choice.dataset.novelFilterValue;
            else translation=choice.dataset.novelFilterValue;
            query=search.value.trim();
            filter.open=false;
            summary.focus();
            void load();
        });
        filter.addEventListener('focusout',event=>{
            if(!filter.contains(event.relatedTarget))filter.open=false;
        });
        filter.addEventListener('keydown',event=>{
            if(!filter.open)return;
            if(event.key==='Escape'){event.preventDefault();filter.open=false;summary.focus();}
            else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
                event.preventDefault();
                const position=choices.indexOf(document.activeElement);
                const step=event.key==='ArrowDown'?1:-1;
                choices[(position<0?(step>0?0:choices.length-1):(position+step+choices.length)%choices.length)]?.focus();
            }
        });
    }
    root.addEventListener('pointerdown',event=>{
        for(const filter of filters)if(filter.open && !filter.contains(event.target))filter.open=false;
    });
    results.addEventListener('click', event => {
        if (event.target.closest('[data-novel-retry]')) void load(offset, true);
        const button = event.target.closest('[data-novel-expand]');
        if (!button) return;
        const targetId = button.dataset.novelExpand;
        expandedId = targetId === expandedId ? '' : targetId;
        for (const row of results.querySelectorAll('[data-novel-expand]')) {
            const isExpanded = row.dataset.novelExpand === expandedId;
            row.setAttribute('aria-expanded', String(isExpanded));
            row.closest('[data-novel-row]').toggleAttribute('data-expanded',isExpanded);
            document.getElementById(row.getAttribute('aria-controls')).hidden = !isExpanded;
        }
        remember();
    });
    results.addEventListener('error', event => {
        if (event.target.matches('.admin-novel-cover img')) event.target.hidden = true;
    }, true);
    previous.addEventListener('click', () => { if (offset) void load(Math.max(0, offset - pageSize), true); });
    next.addEventListener('click', () => { if (hasMore) void load(offset + pageSize, true); });
    const toolbar = root.querySelector('.admin-novel-toolbar');
    setupAdminOverviewHints(toolbar);
    toolbar.querySelector('.admin-overview-tooltip').id = 'admin-novel-reset-hint';
    void load(offset);
}

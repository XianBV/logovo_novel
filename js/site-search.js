/* Search stays separate from the current page and its catalog filters. */
let siteSearchFrom = '';
let siteSearchRevision = 0;
let siteSearchTimer;
let siteSearchLoadingTimer;
let siteSearchRequest = null;
let siteSearchSnapshot = null;

function getSiteSearchDialog() {
    return document.getElementById('site-search-dialog');
}

function clearSiteSearchWork() {
    clearTimeout(siteSearchTimer);
    stopSiteSearchLoading();
    siteSearchRevision += 1;
    siteSearchSnapshot = null;
    siteSearchRequest = null;
}

function stopSiteSearchLoading() {
    clearTimeout(siteSearchLoadingTimer);
    const loader = document.getElementById('site-search-loading');
    if (loader) loader.hidden = true;
}

function setSiteSearchStatus(text) {
    document.getElementById('site-search-status').textContent = text;
    document.getElementById('site-search-results').replaceChildren();
}

function openSiteSearch(pushHistory = true) {
    const dialog = getSiteSearchDialog();
    const trigger = document.getElementById('site-search-toggle');
    if (!dialog || dialog.open || !trigger?.getClientRects().length) return;
    const input = document.getElementById('site-search-input');
    if (pushHistory) {
        if (isCatalogRoute(readPageRoute(new URLSearchParams(location.search)).page)) saveCatalogHistoryPosition();
        history.pushState({ ...history.state, siteSearchOpen: true }, '', location.href);
        input.value = '';
        document.getElementById('site-search-clear').hidden = true;
    }
    siteSearchFrom = location.href;
    dialog.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    input.focus({ preventScroll: true });
    scheduleSiteSearch(true);
}

function closeSiteSearchSurface(restoreFocus = false) {
    const dialog = getSiteSearchDialog();
    if (!dialog?.open) return;
    clearSiteSearchWork();
    dialog.close();
    const trigger = document.getElementById('site-search-toggle');
    trigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger?.focus({ preventScroll: true });
}

function cancelSiteSearch() {
    const dialog = getSiteSearchDialog();
    if (!dialog?.open) return;
    if (history.state?.siteSearchOpen) history.back();
    else closeSiteSearchSurface(true);
}

function syncSiteSearchHistory(event) {
    if (event.state?.siteSearchOpen) {
        openSiteSearch(false);
        return true;
    }
    if (getSiteSearchDialog()?.open && location.href === siteSearchFrom) {
        closeSiteSearchSurface(true);
        return true;
    }
    return false;
}

const siteSearchScripts = {
    han: /\p{Script=Han}/u, kana: /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
    hangul: /\p{Script=Hangul}/u, latin: /\p{Script=Latin}/u, russian: /\p{Script=Cyrillic}/u,
    thai: /\p{Script=Thai}/u, arabic: /\p{Script=Arabic}/u, hindi: /\p{Script=Devanagari}/u,
    greek: /\p{Script=Greek}/u
};

function getSiteSearchOriginalTitle(novel) {
    const titles = getNovelAlternateTitles(novel.alt_titles);
    const language = catalogTitleSearchKey(novel.language);
    let scripts;
    if (/китай|chinese|^zh\b/.test(language)) scripts = ['han'];
    else if (/япон|japanese|^ja\b/.test(language)) scripts = ['kana', 'han'];
    else if (/корей|korean|^ko\b/.test(language)) scripts = ['hangul'];
    else if (/русск|russian|^ru\b/.test(language)) scripts = ['russian'];
    else if (/тайск|thai|^th\b/.test(language)) scripts = ['thai'];
    else if (/араб|arabic|^ar\b/.test(language)) scripts = ['arabic'];
    else if (/хинди|hindi|^hi\b/.test(language)) scripts = ['hindi'];
    else if (/греч|greek|^el\b/.test(language)) scripts = ['greek'];
    else if (/англ|english|франц|french|немец|german|испан|spanish|итальян|italian|португ|portuguese|вьетнам|vietnamese/.test(language)) scripts = ['latin'];
    else return '';
    if (scripts.some(script => siteSearchScripts[script].test(novel.title))) return '';
    const candidates = titles.filter(title => catalogTitleSearchKey(title) !== catalogTitleSearchKey(novel.title));
    for (const script of scripts) {
        const matches = candidates.filter(title => siteSearchScripts[script].test(title));
        // Latin-script alternatives can be translations; don't guess among several.
        if (matches.length && (script !== 'latin' || matches.length === 1)) return matches[0];
    }
    return '';
}

function getSiteSearchAuthorLabels(author) {
    const name = author.name;
    const spelling = String(author.pinyin ?? '').trim();
    if (spelling && [siteSearchScripts.han, siteSearchScripts.kana, siteSearchScripts.hangul].some(script => script.test(name))
        && catalogTitleSearchKey(spelling) !== catalogTitleSearchKey(name)) {
        return { title: spelling, caption: name };
    }
    return { title: name, caption: '' };
}

function getSiteSearchHits(data, query) {
    query = catalogTitleSearchKey(query);
    const roman = value => catalogTitleSearchKey(value).normalize('NFD').replace(/[\p{M}\s'’·-]/gu, '');
    const romanQuery = /\p{Script=Latin}/u.test(query) ? roman(query) : '';
    const matches = value => catalogTitleSearchKey(value).includes(query);
    const priority = value => catalogTitleSearchKey(value) === query ? 0 : catalogTitleSearchKey(value).startsWith(query) ? 1 : 2;
    const books = [];
    const authors = new Map();
    const authorMatches = new Map();
    const addAuthor = author => {
        if (!author?.name) return false;
        const key = author.id ?? author.name;
        if (authorMatches.has(key)) return authorMatches.get(key);
        const alt = getNovelAlternateTitles(author.aliases).find(matches)
            || (romanQuery && roman(author.pinyin).includes(romanQuery) ? author.pinyin : '');
        const matched = matches(author.name) || Boolean(alt);
        authorMatches.set(key, matched);
        if (matched) authors.set(key, { author, rank: matches(author.name) ? priority(author.name) : 3 });
        return matched;
    };
    for (const novel of data.novels || []) {
        if (novel.deleted_at || novel.is_deleted) continue;
        const hit = getCatalogSearchMatch(novel, query);
        const authorHit = (novel.authors || []).map(addAuthor).some(Boolean);
        if (hit) books.push({ novel, rank: (hit.field === 'title' ? 0 : 3) + priority(hit.value) });
        else if (authorHit || matches(novel.author)) books.push({ novel, rank: 6 });
    }
    for (const author of data.authors || []) addAuthor(author);
    books.sort((a, b) => a.rank - b.rank);
    const people = [...authors.values()].sort((a, b) => a.rank - b.rank || a.author.name.localeCompare(b.author.name, 'ru'));
    const tags = (data.tags || []).filter(tag => tag.name && tag.is_active !== false && matches(tag.name))
        .sort((a, b) => priority(a.name) - priority(b.name) || a.name.localeCompare(b.name, 'ru'));
    const terms = (data.terms || []).filter(term => term.term).sort((a, b) =>
        Math.min(priority(a.term), priority(a.original_text)) - Math.min(priority(b.term), priority(b.original_text))
        || a.term.localeCompare(b.term, 'ru'));
    const users = (data.users || []).filter(user => user.username && user.user_id != null)
        .sort((a, b) => priority(a.username) - priority(b.username) || a.username.localeCompare(b.username, 'ru'));
    return { books, people, tags, terms, users };
}

function renderSiteSearchSection(label, items) {
    if (!items.length) return '';
    return '<section class="site-search-group" aria-label="' + label + '"><h2>' + label + '</h2><ul>'
        + items.map(item => '<li>' + item + '</li>').join('') + '</ul></section>';
}

function renderSiteSearchHits(data, raw, query, partial = false) {
    const { books, people, tags, terms, users } = getSiteSearchHits(data, query);
    if (!books.length && !people.length && !tags.length && !terms.length && !users.length) {
        setSiteSearchStatus(partial ? 'Не все разделы ответили. Нажмите Enter, чтобы повторить.' : 'Ничего не найдено. Попробуйте другой запрос.');
        return;
    }
    document.getElementById('site-search-status').textContent = partial ? 'Не все разделы ответили. Enter — повторить.' : '';
    const resultLink = (href, icon, title, caption, cover = '', avatar = false, book = null) =>
        '<a class="catalog-suggestion" href="' + href + '"><span class="catalog-suggestion-cover' + (cover || book ? ' has-image' : '') + (avatar ? ' site-search-avatar' : '') + '" aria-hidden="true">'
        + (book ? renderNovelCover(book) : avatar && !hasAvatarPhoto(cover) ? renderUserAvatarSymbol(title, cover) : renderUiIcon(icon)
        + (cover ? '<img src="' + catalogAttribute(cover) + '" alt="" loading="lazy" onerror="this.remove()">' : ''))
        + '</span><span class="catalog-suggestion-text"><strong>' + highlightMatch(title, query) + '</strong>'
        + (caption ? '<small><bdi>' + highlightMatch(caption, query) + '</bdi></small>' : '') + '</span></a>';
    const bookLinks = books.slice(0, 8).map(({ novel }) => {
        const reference = ['private', 'link_only'].includes(novel.access_type) && novel.slug ? novel.slug : novel.novel_id;
        return resultLink('?page=novel-details&amp;id=' + encodeURIComponent(reference), 'book-open', novel.title,
            getSiteSearchOriginalTitle(novel), novel.cover_url, false, novel);
    });
    const authorLinks = people.slice(0, 6).map(({ author }) => {
        const { title, caption } = getSiteSearchAuthorLabels(author);
        return resultLink(getAuthorHref(author), 'author-writing', title, caption);
    });
    const tagLinks = tags.slice(0, 6).map(tag => resultLink('?page=catalog&amp;tag=' + encodeURIComponent(tag.name), 'tag-mark', tag.name, ''));
    const termLinks = terms.slice(0, 6).map(term => resultLink('?page=glossary&amp;term=' + encodeURIComponent(term.term_id),
        'glossary-az', term.term, term.original_text !== term.term ? term.original_text : ''));
    const userLinks = users.slice(0, 6).map(user => resultLink('?page=creator&amp;id=' + encodeURIComponent(user.user_id),
        'avatar-silhouette', user.username, '', user.avatar_url, true));
    document.getElementById('site-search-results').innerHTML =
        renderSiteSearchSection('Новеллы', bookLinks)
        + (books.filter(book => book.rank < 6).length > bookLinks.length ? '<a class="site-search-all" href="?page=catalog&amp;q=' + encodeURIComponent(raw) + '">Все совпадения в каталоге</a>' : '')
        + renderSiteSearchSection('Авторы', authorLinks)
        + renderSiteSearchSection('Теги', tagLinks)
        + renderSiteSearchSection('Термины глоссария', termLinks)
        + renderSiteSearchSection('Пользователи', userLinks);
}

function getSiteSearchData() {
    if (hasLoadedInitialDataScope('full')) return Promise.resolve({ novels: STATE.novels, tags: STATE.tags });
    if (siteSearchSnapshot) return Promise.resolve(siteSearchSnapshot);
    if (siteSearchRequest) return siteSearchRequest;
    const identity = localStorage.getItem('session_token');
    const request = requestInitialData('full').then(response => {
        if (siteSearchRequest === request && getSiteSearchDialog()?.open && identity === localStorage.getItem('session_token')) {
            siteSearchSnapshot = { novels: response.novels, tags: response.tags };
        }
        if (identity !== localStorage.getItem('session_token')) throw new Error('Сессия изменилась');
        return { novels: response.novels, tags: response.tags };
    }).finally(() => {
        if (siteSearchRequest === request) siteSearchRequest = null;
    });
    siteSearchRequest = request;
    return request;
}

function scheduleSiteSearch(immediate = false) {
    clearTimeout(siteSearchTimer);
    stopSiteSearchLoading();
    const input = document.getElementById('site-search-input');
    const raw = input.value.trim();
    const revision = ++siteSearchRevision;
    if (!raw) {
        setSiteSearchStatus('Введите название, имя, тег или термин.');
        return;
    }
    if (raw.length < 2 && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(raw)) {
        setSiteSearchStatus('Введите ещё один символ.');
        return;
    }
    setSiteSearchStatus('');
    const current = () => revision === siteSearchRevision && getSiteSearchDialog()?.open;
    const search = async () => {
        const identity = localStorage.getItem('session_token');
        siteSearchLoadingTimer = setTimeout(() => {
            if (!current()) return;
            setSiteSearchStatus('Ищем…');
            document.getElementById('site-search-loading').hidden = false;
        }, 175);
        const [catalog, directory] = await Promise.allSettled([
            getSiteSearchData(), apiRequest('searchSiteDirectory', { query: raw.normalize('NFC').toLocaleLowerCase('ru') }).then(response => {
                if (!response?.success) throw new Error('Поиск недоступен');
                return response;
            })
        ]);
        if (!current()) return;
        stopSiteSearchLoading();
        if (identity !== localStorage.getItem('session_token')) {
            setSiteSearchStatus('Сессия изменилась. Нажмите Enter, чтобы повторить.');
            return;
        }
        if (catalog.status === 'rejected' && directory.status === 'rejected') {
            setSiteSearchStatus('Не удалось загрузить поиск. Нажмите Enter, чтобы повторить.');
            return;
        }
        renderSiteSearchHits({ ...catalog.value, ...directory.value }, raw, raw.toLocaleLowerCase('ru'),
            catalog.status === 'rejected' || directory.status === 'rejected');
    };
    if (immediate) void search();
    else siteSearchTimer = setTimeout(search, 260);
}

function setupSiteSearch() {
    const dialog = getSiteSearchDialog();
    const trigger = document.getElementById('site-search-toggle');
    if (!dialog || !trigger || dialog.dataset.bound) return;
    dialog.dataset.bound = 'true';
    const input = document.getElementById('site-search-input');
    const results = document.getElementById('site-search-results');
    const clear = document.getElementById('site-search-clear');
    const onInput = event => {
        clear.hidden = !input.value;
        if (!event?.isComposing) scheduleSiteSearch();
    };
    trigger.addEventListener('click', () => openSiteSearch());
    document.getElementById('site-search-back').addEventListener('click', cancelSiteSearch);
    dialog.addEventListener('cancel', event => { event.preventDefault(); cancelSiteSearch(); });
    input.addEventListener('input', onInput);
    input.addEventListener('compositionend', onInput);
    clear.addEventListener('click', () => { input.value = ''; onInput(); input.focus(); });
    document.getElementById('site-search-form').addEventListener('submit', event => {
        event.preventDefault();
        scheduleSiteSearch(true);
    });
    dialog.addEventListener('keydown', event => {
        if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        const links = [...results.querySelectorAll('a')];
        if (!links.length || (event.target !== input && !links.includes(event.target))) return;
        if (event.target === input && event.key === 'ArrowUp') return;
        event.preventDefault();
        const i = links.indexOf(event.target);
        (links[i + (event.key === 'ArrowDown' ? 1 : -1)] || input).focus();
    });
    results.addEventListener('click', event => {
        const link = event.target.closest('a');
        if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const { page, params } = readPageRoute(new URL(link.href).searchParams);
        closeSiteSearchSurface();
        navigateTo(page, params, { replaceSiteSearch: true });
    });
    document.addEventListener('keydown', event => {
        if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || event.isComposing || event.target?.closest('textarea, [contenteditable="true"]')) return;
        if (dialog.open) { event.preventDefault(); input.focus(); }
        else if (trigger.getClientRects().length && !document.querySelector('dialog[open]')) {
            event.preventDefault();
            openSiteSearch();
        }
    });
}

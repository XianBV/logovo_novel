/* ==========================================
   ЛОГОВО НОВЕЛЛ — НОВЕЛЛЫ
   Страница новеллы, форма и управление
   ========================================== */

console.log('📦 novels.js загружен');

function renderUiIcon(name) {
    const sprite = { 'novel-card':'20261218-novel-card', play:"20261217-covers", pause:"20261217-covers", 'shelf-reading':'20261213-shelves', 'shelf-planned':'20261213-shelves', 'brand-monogram':'20261205brand-mark', 'chart-bars':'20261206chart', refresh:'20261208runtime-errors', 'error-bug':'20261210-error-bug-mark', 'glossary-az':'20261210-admin-icon-set', 'library-trend':'20261210-admin-icon-set', 'author-writing':'20261210-author-writing', 'novel-spines':'20261210-novel-spines', 'door-open':'20261211-registry-door', 'tag-mark':'20261211-tag-label' }[name] || '20261124rich-editor';
    return `<svg class="ui-icon" aria-hidden="true" focusable="false"><use href="assets/icons.svg?v=${sprite}#icon-${name}"></use></svg>`;
}

function renderNovelProgress(novel, chapters, canEdit) {
    const translated = Math.max(Number(novel.chapter_count) || 0, chapters.length);
    const original = Math.max(0, Number(novel.original_chapter_count) || 0);
    const available = chapters.filter(chapter => !chapter.is_future).length;
    const translatedPercent = original ? Math.round(100 * Math.min(translated, original) / original) : null;
    return `
        <div class="novel-progress">
            <div class="novel-progress-meters">
                ${canEdit ? `<div data-novel-progress="translation">
                    <div class="novel-progress-caption">
                        <span class="novel-progress-label">${renderUiIcon('edit')} Перевод</span>
                        <strong>${original ? `${translated} / ${original} · ${translatedPercent}%` : `${translated} ${getNounEnding(translated, 'глава', 'главы', 'глав')}`}</strong>
                    </div>
                    ${original ? `<progress aria-label="Прогресс перевода" max="${original}" value="${Math.min(translated, original)}"></progress>` : ''}
                </div>` : ''}
                <div data-novel-progress="reading"${canEdit ? ' hidden' : ''}>
                    <div class="novel-progress-caption">
                        <span class="novel-progress-label">${renderUiIcon('book-open')} Чтение</span>
                        <strong data-reading-progress-count>${available ? `0 / ${available} · 0%` : 'Нет глав'}</strong>
                    </div>
                    ${available ? `<progress data-reading-progress aria-label="Прогресс чтения" max="${available}" value="0"></progress>` : ''}
                </div>
            </div>
            ${canEdit ? '<button type="button" class="btn btn-secondary btn-sm novel-progress-toggle" onclick="toggleNovelProgress(this)">К чтению</button>' : ''}
        </div>
    `;
}

function toggleNovelProgress(button) {
    const widget = button.closest('.novel-progress');
    const translation = widget.querySelector('[data-novel-progress="translation"]');
    const reading = widget.querySelector('[data-novel-progress="reading"]');
    const showReading = reading.hidden;
    reading.hidden = !showReading;
    translation.hidden = showReading;
    button.textContent = showReading ? 'К переводу' : 'К чтению';
}

function showNovelDetailsSkeleton(container, novelId) {
    const editionPreview = new URLSearchParams(window.location.search).get('layout') === 'edition';
    const knownNovel = novelId && STATE.novels.find(novel => String(novel.novel_id) === String(novelId) || novel.slug === novelId);
    const bars = (widths) => widths.map(width => `<span class="skeleton novel-skeleton-line" style="width: ${width}%"></span>`).join('');
    const breadcrumbs = knownNovel
        ? getBreadcrumbs('novel-details', { title: knownNovel.title })
        : `<div class="novel-skeleton-breadcrumbs">${bars([68, 44])}</div>`;
    const actions = knownNovel
        ? renderNovelPageActions(knownNovel.novel_id, novelId, canOpenNovelEditor(knownNovel))
        : `<div class="novel-page-actions">
            <span class="action-btn skeleton"></span><span class="action-btn skeleton"></span><span class="action-btn skeleton"></span>
        </div>`;
    const cover = `<div class="novel-cover-open skeleton"></div>`;
    const reading = `<div class="start-reading-container"><div class="btn btn-primary start-reading-btn skeleton"></div></div>`;
    const coverGroup = `<div class="novel-cover-float">${cover}${editionPreview ? '' : reading}</div>`;
    const heading = `<div class="novel-header-center">${bars([62, 26])}${editionPreview ? reading : ''}</div>`;
    const info = `<div class="info-table">${Array.from({ length: 6 }, () => `<div>${bars([70, 55])}</div>`).join('')}</div>`;
    const description = bars([98, 96, 84, 100, 79, 92, 65]);
    container.innerHTML = `
        <div class="page-content novel-details-page novel-details-page-skeleton${editionPreview ? ' is-edition-preview' : ''}" aria-busy="true" aria-label="Загрузка новеллы">
            <div aria-hidden="true" inert class="page-header">${breadcrumbs}${actions}</div>
            ${editionPreview ? '' : `<div aria-hidden="true" class="fixed-mobile-novel-panels">
                <div class="fixed-mobile-novel-panel fixed-mobile-overview-panel">
                    <div class="fixed-mobile-overview-cover">${cover}${reading}</div>
                    <div class="fixed-mobile-overview-description"><h2>${bars([60])}</h2>${description}</div>
                </div>
            </div>`}
            <div aria-hidden="true" class="novel-content-wrapper">
                ${editionPreview ? `<div class="novel-edition-hero">${coverGroup}${heading}</div>` : coverGroup}
                <aside class="novel-info-desktop"><h3>${bars([68])}</h3>${info}</aside>
                <div class="novel-description-float">
                    <div class="description-tabs">
                        <span class="tab-btn skeleton"></span>
                        <span class="tab-btn skeleton" id="info-tab-button"></span>
                    </div>
                    ${description}
                </div>
                <div class="novel-float-clear"></div>
            </div>
            <div aria-hidden="true" class="novel-taxonomy novel-taxonomy-top"><div class="tags-list">${bars([46])}</div></div>
            ${editionPreview ? '' : `<hr class="section-divider">${heading}`}
            <hr class="section-divider">
            <div aria-hidden="true" class="chapters-section-v2">
                <div class="chapters-header-v2"><div class="chapters-primary-controls">
                    <span class="skeleton skeleton-button"></span><span class="skeleton skeleton-button"></span>
                </div></div>
                <div class="chapters-list-container-v2">${bars([95, 87, 94])}</div>
            </div>
        </div>`;
    return container.firstElementChild;
}

function novelDetailsReference(novel) {
    return ['link_only', 'private'].includes(novel.access_type) && novel.slug
        ? novel.slug : novel.novel_id;
}

function syncNovelDetailsAddress(requestedId, reference) {
    const url = new URL(window.location.href);
    const id = url.searchParams.get('id');
    // Пока шла загрузка, пользователь мог открыть другую книгу.
    if (url.searchParams.get('page') !== 'novel-details' || id !== String(requestedId)
        || !reference || id === String(reference)) return;
    url.searchParams.set('id', reference);
    window.history.replaceState({ ...window.history.state, ...readPageRoute(url.searchParams) }, '', url);
}

async function renderNovelDetailsPage(novelId) {
    const container = document.getElementById('page-content-container');
    if (!container) return;

    STATE.isChapterEditMode = false;
    window.currentReadingProgress = null;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const skeleton = container.querySelector('.novel-details-page-skeleton') || showNovelDetailsSkeleton(container, novelId);
    
    try {
        const response = await apiRequest('getNovel', { id: novelId });
        if (!skeleton.isConnected) return;
        
        if (response.success && response.novel) {
            setPageTitle(response.novel.title);
            const reference = novelDetailsReference(response.novel);
            syncNovelDetailsAddress(novelId, reference);
            const breadcrumbs = getBreadcrumbs('novel-details', {
                id: reference,
                title: response.novel.title
            });

            renderNovelDetailsContent(response.novel, response.novel.chapters || [], breadcrumbs);

        } else {
            throw new Error(response.error || 'Новелла не найдена');
        }
    } catch (error) {
        if (!skeleton.isConnected) return;
        if (!error.apiRequest) reportBrowserIncident('RENDER_FAILED');
        const notFound = error.status === 404 || error.code === 'NOVEL_NOT_FOUND';
        const inaccessible = notFound || [400, 403].includes(error.status);
        renderReadingError(container, {
            title: notFound ? 'Новелла не найдена' : inaccessible ? 'Новелла недоступна' : 'Не удалось загрузить новеллу',
            notFound,
            description: inaccessible ? 'Проверьте ссылку или найдите новеллу в каталоге.' : 'Попробуйте загрузить страницу ещё раз.',
            retry: inaccessible ? null : retryReadingPage
        });
    }
    // No showLoading(false) needed
}

const GLOSSARY_LANGUAGE_MARKS = new Map([
    ['китайский', 'кит.'], ['японский', 'яп.'], ['корейский', 'кор.'],
    ['английский', 'англ.'], ['русский', 'рус.'], ['французский', 'фр.'],
    ['немецкий', 'нем.'], ['испанский', 'исп.'], ['итальянский', 'итал.'],
    ['латинский', 'лат.'], ['греческий', 'греч.'], ['санскрит', 'санскр.']
]);
const GLOSSARY_LANGUAGE_NAMES = new Map([...GLOSSARY_LANGUAGE_MARKS].map(([name, mark]) => [mark, name]));

function glossaryLanguageKey(value) {
    const key = glossarySearchKey(value);
    return GLOSSARY_LANGUAGE_NAMES.get(key) || key;
}

function glossaryLanguageLabel(key) {
    return key ? key[0].toLocaleUpperCase('ru') + key.slice(1) : 'Язык не указан';
}

function renderGlossaryTermHeading(term) {
    const language = String(term.original_language ?? '').trim();
    const mark = GLOSSARY_LANGUAGE_MARKS.get(language.toLocaleLowerCase('ru')) ?? language;
    const original = String(term.original_text ?? '').trim();
    const title = escapeHtml(term.term);
    const attribution = [mark, original].filter(Boolean).join(' ');
    return title + (attribution
        ? ` <span class="glossary-term-original">(<bdi>${escapeHtml(attribution)}</bdi>)</span>`
        : '');
}

function glossarySearchKey(value) {
    return String(value ?? '').normalize('NFC').trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
}

function glossaryTermMatches(term, query) {
    return [term.term, term.original_text, term.alt_names].some(value => glossarySearchKey(value).includes(query));
}

function glossaryMatchRank(term, query) {
    const aliases = String(term.alt_names ?? '').split(/[,;\n，；、]+/);
    const names = [term.term, term.original_text, ...aliases].map(glossarySearchKey);
    if (names.includes(query)) return 0;
    if (names.some(name => name.startsWith(query))) return 1;
    if (glossaryTermMatches(term, query)) return 2;
    return glossarySearchKey(term.definition).includes(query) ? 3 : -1;
}

function glossaryTopicTree(topics) {
    const byId = new Map();
    const children = new Map();
    for (const topic of [...topics].sort((a, b) => a.title.localeCompare(b.title, 'ru'))) {
        const id = String(topic.topic_id);
        const parent = String(topic.parent_topic_id ?? '');
        byId.set(id, topic);
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent).push(topic);
    }
    return { byId, children };
}

function glossaryTopicTermIds(topicId, tree) {
    return new Set([topicId, ...(tree.children.get(topicId) || []).map(topic => String(topic.topic_id))]);
}

function glossaryAlphabetLetter(value) {
    const first = Array.from(value.trim())[0].toLocaleUpperCase('ru');
    return /^[0-9]$/.test(first) ? '0–9' : first;
}

function glossaryLanguageLabels(terms) {
    const labels = new Map();
    for (const term of terms) {
        const key = glossaryLanguageKey(term.original_language);
        labels.set(key, glossaryLanguageLabel(key));
    }
    return labels;
}

function glossaryLanguageOptions(select, terms) {
    const current = select.value;
    const labels = glossaryLanguageLabels(terms);
    const options = [...labels].sort(([, a], [, b]) => a.localeCompare(b, 'ru'));
    select.innerHTML = '<option value="">Все языки</option>' + options.map(([key, label]) =>
        `<option value="language:${catalogAttribute(key)}">${escapeHtml(label)}</option>`).join('');
    if ([...select.options].some(option => option.value === current)) select.value = current;
    return labels;
}

function glossaryTermCount(count) {
    return `${count} ${getNounEnding(count, 'термин', 'термина', 'терминов')}`;
}

function renderGlossaryTopicLink(topic, count, children) {
    return `<li>
        <a href="?page=glossary&amp;topic=${encodeURIComponent(topic.topic_id)}" onclick="handleLinkClick(event)">
            <span class="glossary-topic-symbol">${renderUiIcon(topic.parent_topic_id ? 'bookmark' : 'library')}</span>
            <small class="glossary-topic-count">${glossaryTermCount(count)}</small>
            <strong>${escapeHtml(topic.title)}</strong>
            ${topic.description || children.length ? `<small class="glossary-topic-summary">${escapeHtml(topic.description || children.map(child => child.title).join(' · '))}</small>` : ''}
        </a>
    </li>`;
}

function glossaryHref(params = {}) {
    return '?' + new URLSearchParams({ page: 'glossary', ...params });
}

function renderGlossaryArticle(term, tree, { preview = false, detail = false, featured = false, fromIndex = false } = {}) {
    const topics = (term.topic_ids || []).map(id => tree.byId.get(String(id))).filter(Boolean);
    const aliases = String(term.alt_names || '').split(/[,;\n，；、]+/).map(name => name.trim()).filter(Boolean);
    const title = escapeHtml(term.term);
    const language = term.original_language && glossaryLanguageLabel(glossaryLanguageKey(term.original_language));
    const heading = detail ? 'h1' : 'h3';
    const href = glossaryHref({ ...(fromIndex ? { view: 'index' } : {}), term: term.term_id });
    return `<article class="glossary-article">
        <div class="glossary-article-heading"><${heading}>${preview || detail ? title : `<a href="${catalogAttribute(href)}" onclick="handleLinkClick(event)">${title}</a>`}</${heading}>
            ${language ? `<span class="glossary-language-badge">${escapeHtml(language)}</span>` : ''}</div>
        ${term.original_text ? `<div class="glossary-origin"><bdi>${escapeHtml(term.original_text)}</bdi></div>` : ''}
        ${term.definition ? `<p class="glossary-definition">${escapeHtml(term.definition)}</p>` : ''}
        ${!featured && aliases.length ? `<p class="glossary-alias-line"><strong>Другие названия</strong> ${escapeHtml(aliases.join(', '))}</p>` : ''}
        ${!featured && topics.length ? `<div class="glossary-article-topics">${topics.map(topic => {
            const parent = tree.byId.get(String(topic.parent_topic_id));
            const path = escapeHtml([parent?.title, topic.title].filter(Boolean).join(' › '));
            return preview ? `<span>${path}</span>` : `<a href="?page=glossary&amp;topic=${encodeURIComponent(topic.topic_id)}" onclick="handleLinkClick(event)">${path}</a>`;
        }).join('')}</div>` : ''}
    </article>`;
}

function renderGlossaryEmptyState(forAdmin = false) {
    const heading = forAdmin ? 'h4' : 'h2';
    return `<div class="common-glossary-empty" data-glossary-empty hidden>
        ${renderUiIcon('glossary-az')}
        <${heading}>Глоссарий пока пуст</${heading}>
        <p>${forAdmin ? 'Начните с названия и пояснения. Оригинал и темы можно добавить позже.' : 'Здесь появятся пояснения к словам и понятиям из переводов.'}</p>
        ${forAdmin ? '<div data-glossary-first-action></div>' : ''}
    </div>`;
}

function renderGlossaryLoading({ label = 'Загрузка глоссария', workspace = false, visible = false } = {}) {
    return `<div class="glossary-loading${workspace ? ' glossary-loading-workspace' : ''}" data-glossary-loading role="status"${visible ? '' : ' hidden'}>
        ${workspace ? renderUiIcon('glossary-az') : ''}
        <span class="${workspace ? 'glossary-loading-label' : 'visually-hidden'}">${escapeHtml(label)}</span>
        <span class="glossary-loading-track" aria-hidden="true"></span>
    </div>`;
}

function glossarySearchField(label) {
    return `<div class="common-glossary-search">${renderUiIcon('search')}
        <label class="visually-hidden" for="common-glossary-query">${escapeHtml(label)}</label>
        <input id="common-glossary-query" type="search" class="form-input" placeholder="Поиск" autocomplete="off">
        <button type="button" data-glossary-clear aria-label="Очистить поиск" hidden>${renderUiIcon('close')}</button>
    </div>`;
}

function glossaryLanguageField() {
    return `<label class="glossary-select" data-glossary-language-control hidden>
        <span class="visually-hidden">Язык оригинала</span><select class="form-select" data-glossary-language></select>
        ${renderUiIcon('chevron-down')}</label>`;
}

function setupGlossaryFilters(page, terms, params, onChange) {
    const search = page.querySelector('#common-glossary-query');
    const clear = page.querySelector('[data-glossary-clear]');
    const language = page.querySelector('[data-glossary-language]');
    const labels = glossaryLanguageOptions(language, terms);
    language.parentElement.hidden = labels.size < 2;
    if ([...language.options].some(option => option.value === params.lang)) language.value = params.lang;
    search.value = params.q || '';
    function filter(editing = false) {
        const query = glossarySearchKey(search.value);
        const scoped = terms.filter(term => !language.value || language.value === `language:${glossaryLanguageKey(term.original_language)}`);
        const matches = query ? scoped.map(term => ({ term, rank: glossaryMatchRank(term, query) }))
            .filter(item => item.rank >= 0).sort((a, b) => a.rank - b.rank).map(item => item.term) : scoped;
        clear.hidden = !search.value;
        onChange(matches, query, editing);
    }
    function rememberFilters() {
        const url = new URL(location.href);
        for (const [key, value] of [['q', search.value.trim()], ['lang', language.value]]) {
            if (value) url.searchParams.set(key, value);
            else url.searchParams.delete(key);
        }
        history.replaceState({ ...history.state, ...readPageRoute(url.searchParams) }, '', url);
    }
    search.addEventListener('input', () => filter(true));
    search.addEventListener('change', rememberFilters);
    clear.addEventListener('click', () => {
        search.value = '';
        rememberFilters();
        filter(true);
        search.focus();
    });
    language.addEventListener('change', () => { rememberFilters(); filter(true); });
    filter();
}

function renderGlossaryDirectory(page, terms, tree, membership, params) {
    const index = params.view === 'index';
    const roots = tree.children.get('') || [];
    page.innerHTML = `<div class="glossary-directory-head">
        ${getBreadcrumbs('glossary', { index })}
        ${glossarySearchField('Найти термин или иероглиф')}
    </div>
    <div class="glossary-feature" data-feature hidden>
        <div data-example></div>
        <button type="button" class="glossary-text-button" data-another aria-label="Показать другой термин" title="Показать другой термин">${renderUiIcon('redo')}</button>
    </div>
    <div class="glossary-directory-title"><h1 class="glossary-section-heading"></h1>
        ${index ? '' : '<a href="?page=glossary&amp;view=index" onclick="handleLinkClick(event)">Все термины</a>'}
        ${glossaryLanguageField()}
    </div>
    <p class="common-glossary-status" role="status"></p>
    <div class="common-glossary-content"><nav class="common-glossary-index" aria-label="Переход по буквам" hidden></nav>
        <div class="common-glossary-results" data-glossary-list></div></div>`;
    const list = page.querySelector('[data-glossary-list]');
    const feature = page.querySelector('[data-feature]');
    const status = page.querySelector('[role="status"]');
    const heading = page.querySelector('h1');
    const alphabet = page.querySelector('.common-glossary-index');
    const content = page.querySelector('.common-glossary-content');
    const renderArticles = entries => `<div class="glossary-articles">${entries.map(term => renderGlossaryArticle(term, tree, { fromIndex: index })).join('')}</div>`;
    if (!index && terms.length) {
        let current = terms.findIndex(term => String(term.term_id) === history.state?.glossaryFeatureId);
        if (current < 0) current = Math.floor(Math.random() * terms.length);
        function showExample() {
            feature.querySelector('[data-example]').innerHTML = renderGlossaryArticle(terms[current], tree, { featured: true });
            history.replaceState({ ...history.state, glossaryFeatureId: String(terms[current].term_id) }, '');
        }
        const another = feature.querySelector('[data-another]');
        another.hidden = terms.length < 2;
        another.addEventListener('click', () => {
            current = (current + 1 + Math.floor(Math.random() * (terms.length - 1))) % terms.length;
            showExample();
        });
        showExample();
    }
    setupGlossaryFilters(page, terms, params, (matches, query) => {
        const language = page.querySelector('[data-glossary-language]');
        const directory = !index && !query && !language.value;
        language.parentElement.hidden = directory || language.options.length <= 2;
        feature.hidden = !directory || !terms.length;
        alphabet.hidden = true;
        content.classList.remove('has-alphabet');
        heading.textContent = directory ? 'Тематический указатель' : query ? 'Результаты поиска' : 'Алфавитный указатель';
        status.textContent = '';
        if (directory) {
            list.innerHTML = roots.length ? `<ul class="common-glossary-topic-list">${roots.map(topic => {
                const id = String(topic.topic_id);
                const children = tree.children.get(id) || [];
                return renderGlossaryTopicLink(topic, membership.get(id)?.size || 0, children);
            }).join('')}</ul>` : '<p class="common-glossary-status">Темы пока не заполнены. Все статьи доступны в алфавитном указателе.</p>';
            return;
        }
        if (query || !matches.length) {
            status.textContent = matches.length ? glossaryTermCount(matches.length) : 'Ничего не найдено.';
            list.innerHTML = renderArticles(matches);
            return;
        }
        const groups = new Map();
        for (const term of matches) {
            const letter = glossaryAlphabetLetter(term.term);
            if (!groups.has(letter)) groups.set(letter, []);
            groups.get(letter).push(term);
        }
        alphabet.hidden = groups.size < 2;
        content.classList.toggle('has-alphabet', !alphabet.hidden);
        alphabet.innerHTML = [...groups.keys()].map((letter, i) => `<button type="button" data-letter="${i}">${escapeHtml(letter)}</button>`).join('');
        list.innerHTML = [...groups].map(([letter, group], i) => `<section class="common-glossary-letter">
            <h2 id="glossary-letter-${i}" tabindex="-1">${escapeHtml(letter)}</h2>${renderArticles(group)}</section>`).join('');
    });
    alphabet.addEventListener('click', event => {
        const button = event.target.closest('[data-letter]');
        if (button) list.querySelector('#glossary-letter-' + button.dataset.letter)?.focus();
    });
}

function renderGlossaryReadingRoom(page, terms, tree, membership, params) {
    const entry = params.term && terms.find(term => String(term.term_id) === String(params.term));
    const requestedTopic = tree.byId.get(String(params.topic));
    const entryTopics = (entry?.topic_ids || []).map(id => tree.byId.get(String(id))).filter(Boolean);
    let topic = requestedTopic;
    if (entry && !membership.get(String(topic?.topic_id))?.has(String(entry.term_id))) {
        topic = params.view === 'index' ? null : entryTopics.find(item => item.parent_topic_id) || entryTopics[0];
    }
    const id = String(topic?.topic_id);
    const parent = tree.byId.get(String(topic?.parent_topic_id));
    const children = tree.children.get(id) || [];
    const scoped = topic ? terms.filter(term => membership.get(id)?.has(String(term.term_id))) : terms;
    const missing = params.term && !entry ? 'Термин не найден' : params.topic && !requestedTopic && !entry ? 'Тема не найдена' : '';
    let active = missing ? null : entry || scoped[0];
    const context = topic?.title || 'Все термины';
    page.innerHTML = `<div class="glossary-directory-head"><div data-reading-crumbs></div>
            <div${scoped.length ? '' : ' hidden'}>${glossarySearchField('Найти термин в оглавлении')}</div></div>
        <div class="glossary-reading-room">
            <div class="glossary-reading-pane" data-article></div>
            <nav class="glossary-outline" aria-label="Оглавление">
                ${topic ? `<h2>${escapeHtml(topic.title)}</h2>` : ''}
                ${topic?.description ? `<p class="glossary-outline-description">${escapeHtml(topic.description)}</p>` : ''}
                ${children.length ? `<h3>Подтемы</h3><ul class="glossary-subtopic-links">${children.map(child => `<li><a href="${catalogAttribute(glossaryHref({topic: child.topic_id}))}" onclick="handleLinkClick(event)">${escapeHtml(child.title)}</a></li>`).join('')}</ul>` : ''}
                ${glossaryLanguageField()}
                <p class="common-glossary-status" role="status"></p><ul class="glossary-term-links"></ul>
            </nav>
        </div>`;
    const pane = page.querySelector('[data-article]');
    const room = page.querySelector('.glossary-reading-room');
    const links = page.querySelector('.glossary-term-links');
    let articleOpen;
    function readingHref(term) {
        const q = page.querySelector('#common-glossary-query').value.trim();
        const lang = page.querySelector('[data-glossary-language]').value;
        return glossaryHref({ ...(topic ? { topic: id } : { view: term ? 'index' : 'contents' }),
            ...(term && { term: term.term_id }), ...(q && { q }), ...(lang && { lang }) });
    }
    function showArticle(explicit) {
        articleOpen = Boolean(explicit || missing);
        room.dataset.mobileView = articleOpen ? 'article' : 'contents';
        const title = active?.term || missing || context;
        const index = !topic && ['index', 'contents'].includes(new URLSearchParams(location.search).get('view'));
        setPageTitle(articleOpen ? title : context);
        page.querySelector('[data-reading-crumbs]').innerHTML = getBreadcrumbs('glossary', { topic, parent, index, entryTitle: explicit || missing ? title : '' });
        pane.innerHTML = active ? renderGlossaryArticle(active, tree, { detail: true }) :
            `<h1>${escapeHtml(missing || context)}</h1><p>${missing ? 'Проверьте ссылку или вернитесь к темам.' : 'В этой теме пока нет терминов.'}</p>
            <a href="?page=glossary" onclick="handleLinkClick(event)">К тематическому указателю</a>`;
        if (active) pane.insertAdjacentHTML('beforeend', `<a class="glossary-contents-return" href="${catalogAttribute(readingHref())}" onclick="handleLinkClick(event)">К оглавлению</a>`);
    }
    showArticle(Boolean(params.term));
    setupGlossaryFilters(page, scoped, params, (matches, query, editing) => {
        if (editing) room.dataset.mobileView = query || !articleOpen ? 'contents' : 'article';
        const back = pane.querySelector('.glossary-contents-return');
        if (back) back.href = readingHref();
        links.innerHTML = matches.map(term => `<li><a href="${catalogAttribute(readingHref(term))}" data-open-term="${catalogAttribute(term.term_id)}"
            ${term === active ? 'aria-current="page"' : ''}>${escapeHtml(term.term)}</a></li>`).join('');
        const status = page.querySelector('.common-glossary-status');
        status.textContent = !scoped.length ? 'Здесь пока нет терминов.' : !matches.length ? 'Ничего не найдено.' : '';
        if (query && !matches.length && topic) {
            status.insertAdjacentHTML('beforeend', ` <a href="${catalogAttribute(glossaryHref({ view: 'index', q: query }))}" onclick="handleLinkClick(event)">Искать во всём глоссарии</a>`);
        }
    });
    links.addEventListener('click', event => {
        const link = event.target.closest('a[data-open-term]');
        if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        active = scoped.find(term => String(term.term_id) === link.dataset.openTerm);
        if (!active) return;
        if (articleOpen && room.dataset.mobileView === 'contents' && matchMedia('(max-width: 700px)').matches) {
            const contents = new URL(readingHref(), location.href);
            history.pushState(readPageRoute(contents.searchParams), '', contents);
        }
        if (location.href !== link.href) history.pushState(readPageRoute(new URL(link.href).searchParams), '', link.href);
        links.querySelector('[aria-current]')?.removeAttribute('aria-current');
        link.setAttribute('aria-current', 'page');
        showArticle(true);
        const heading = pane.querySelector('h1');
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: 'nearest' });
    });
}

async function renderCommonGlossaryPage(params = {}) {
    const container = document.getElementById('page-content-container');
    if (!container) return;
    container.innerHTML = `<section class="page-content common-glossary-page">
        ${getBreadcrumbs('glossary')}<div class="glossary-results-area">${renderGlossaryLoading({ workspace: true })}</div>
        <p class="common-glossary-status" role="status"></p>
        <button type="button" class="btn btn-secondary btn-sm" data-glossary-retry hidden>Повторить</button>
        ${renderGlossaryEmptyState()}</section>`;
    const page = container.querySelector('.common-glossary-page');
    const loading = page.querySelector('[data-glossary-loading]');
    const retry = page.querySelector('[data-glossary-retry]');
    const status = page.querySelector('.common-glossary-status');
    async function load() {
        retry.hidden = true;
        status.textContent = '';
        loading.hidden = false;
        try {
            const response = await apiRequest('getCommonGlossary', { include_topics: true });
            if (!response.success) throw new Error(response.error);
            const terms = response.terms.filter(term => term?.term?.trim()).sort((a, b) => a.term.localeCompare(b.term, 'ru'));
            const tree = glossaryTopicTree(response.topics || []);
            const membership = new Map();
            for (const term of terms) {
                for (const key of term.topic_ids || []) {
                    const topic = tree.byId.get(String(key));
                    if (!topic) continue;
                    for (const id of [topic.topic_id, topic.parent_topic_id].filter(Boolean).map(String)) {
                        if (!membership.has(id)) membership.set(id, new Set());
                        membership.get(id).add(String(term.term_id));
                    }
                }
            }
            if (params.topic || params.term || params.view === 'contents') renderGlossaryReadingRoom(page, terms, tree, membership, params);
            else if (terms.length || tree.byId.size) renderGlossaryDirectory(page, terms, tree, membership, params);
            else page.querySelector('[data-glossary-empty]').hidden = false;
        } catch {
            status.textContent = 'Не удалось открыть глоссарий.';
            retry.hidden = false;
        } finally {
            loading.hidden = true;
        }
    }
    retry.addEventListener('click', load);
    await load();
}

function showNovelGlossaryLoading(container, label) {
    if (container.firstElementChild?.classList.contains('novel-glossary-loading')) return;
    container.innerHTML = `<section class="page-content novel-glossary-page novel-glossary-loading">
        ${renderGlossaryLoading({ workspace: true, visible: true, label })}
    </section>`;
}

function renderNovelGlossaryTerms(terms, canEdit) {
    if (!terms.length) return '<p class="novel-glossary-status novel-glossary-empty">Терминов пока нет</p>';
    const groups = new Map();
    const tree = glossaryTopicTree([]);
    const sorted = [...terms].sort((a, b) => a.term.localeCompare(b.term, 'ru'));
    for (const term of sorted) {
        const key = glossarySearchKey(term.category);
        if (!groups.has(key)) groups.set(key, { label: term.category, terms: [] });
        groups.get(key).terms.push(term);
    }
    const renderGroup = entries => `<div class="glossary-articles">${entries.map(term => `<div class="novel-glossary-entry" data-view-novel-term="${catalogAttribute(term.term_id)}" data-novel-term-name="${catalogAttribute(term.term)}">
        ${renderGlossaryArticle(term, tree, { preview: true })}
        ${canEdit ? `<button class="btn btn-ghost btn-sm" type="button" data-edit-novel-term="${catalogAttribute(term.term_id)}"
            aria-label="${catalogAttribute(`Редактировать «${term.term}»`)}">${renderUiIcon('edit')}</button>` : ''}
    </div>`).join('')}</div>`;
    if (groups.size === 1 && groups.has('')) return renderGroup(sorted);
    const uncategorized = groups.get('');
    groups.delete('');
    const entries = [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, 'ru'));
    if (uncategorized) entries.push(uncategorized);
    return entries.map(group => `<section class="novel-glossary-group">
        <h2>${escapeHtml(group.label || 'Без категории')}</h2>${renderGroup(group.terms)}
    </section>`).join('');
}

function renderNovelGlossaryEditor() {
    return `<form class="novel-glossary-editor admin-glossary-form" autocomplete="off">
        <header class="admin-glossary-form-heading">
            <h2 data-novel-term-title tabindex="-1">Новый термин</h2>
            <button type="button" class="btn btn-ghost btn-sm admin-glossary-form-back" data-close-novel-term>
                ${renderUiIcon('arrow-left')} К списку
            </button>
        </header>
        <div class="glossary-editor-body">
            <div class="glossary-editor-fields">
                <fieldset class="glossary-field-group">
                    <legend>Словарная статья</legend>
                    <label>Название в переводе<input name="term" class="form-input" maxlength="160" required placeholder="Например, Заклинатель"></label>
                    <label>Пояснение<textarea name="definition" class="form-textarea" rows="5" maxlength="3000" required placeholder="Что означает термин?"></textarea></label>
                </fieldset>
                <fieldset class="glossary-field-group">
                    <legend>Написание и перевод</legend>
                    <div class="admin-glossary-original-fields">
                        <label>Оригинал<input name="original_text" class="form-input" maxlength="300" dir="auto"></label>
                        <div class="glossary-language-field">
                            <label for="novel-glossary-language">Язык оригинала</label>
                            <div class="glossary-language-picker">
                                <input id="novel-glossary-language" class="form-input" name="original_language" role="combobox" aria-autocomplete="list"
                                    aria-controls="novel-glossary-language-suggestions" aria-expanded="false" autocomplete="off" maxlength="80" placeholder="Введите язык">
                                <button type="button" tabindex="-1" aria-label="Показать варианты языка">${renderUiIcon('chevron-down')}</button>
                                <ul id="novel-glossary-language-suggestions" role="listbox" aria-label="Языки оригинала" hidden></ul>
                            </div>
                        </div>
                    </div>
                    <label>Другие названия<input name="alt_names" class="form-input" maxlength="300" placeholder="Варианты перевода через запятую"></label>
                </fieldset>
                <fieldset class="glossary-field-group">
                    <legend>Категория</legend>
                    <div class="glossary-language-field"><label for="novel-term-category">Название категории</label>
                        <div class="glossary-language-picker">
                            <input id="novel-term-category" name="category" class="form-input" maxlength="80" placeholder="Например, Персонажи" role="combobox" aria-autocomplete="list" aria-controls="novel-category-suggestions" aria-expanded="false">
                            <button type="button" tabindex="-1" aria-label="Показать категории">${renderUiIcon('chevron-down')}</button>
                            <ul id="novel-category-suggestions" role="listbox" aria-label="Категории этой новеллы" hidden></ul>
                        </div>
                    </div>
                </fieldset>
            </div>
            <aside class="glossary-proof" aria-label="Предпросмотр статьи">
                <h5>${renderUiIcon('eye')} Как увидит читатель</h5>
                <div data-novel-term-preview></div>
            </aside>
        </div>
        <p role="alert" data-novel-term-error></p>
        <footer class="novel-glossary-editor-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-delete-novel-term hidden>Удалить термин</button>
            <button type="submit" class="btn btn-primary btn-sm">Добавить термин</button>
        </footer>
    </form>
    <dialog class="glossary-delete-dialog" aria-labelledby="novel-term-delete-title" data-novel-term-confirm>
        <h4 id="novel-term-delete-title">Удалить термин?</h4>
        <p data-novel-term-confirm-text></p>
        <p role="alert" data-novel-term-error></p>
        <div class="novel-glossary-editor-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-novel-term-cancel autofocus>Отмена</button>
            <button type="button" class="btn btn-danger btn-sm" data-novel-term-remove>Удалить</button>
        </div>
    </dialog>`;
}

function novelTermCategories(terms) {
    const names = ['Персонажи', 'Места', 'Организации', 'Предметы', 'Понятия', 'Другое'];
    const categories = new Map(names.map(name => [glossarySearchKey(name), name]));
    for (const term of terms) {
        const name = term.category?.trim();
        if (name && !categories.has(glossarySearchKey(name))) categories.set(glossarySearchKey(name), name);
    }
    return [...categories.values()];
}

function setupNovelGlossaryEditor(page, novelId, terms, current, language) {
    const form = page.querySelector('.novel-glossary-editor');
    const dialog = page.querySelector('[data-novel-term-confirm]');
    const error = form.querySelector('[role="alert"]');
    const save = form.querySelector('[type="submit"]');
    const close = form.querySelector('[data-close-novel-term]');
    const remove = form.querySelector('[data-delete-novel-term]');
    const heading = form.querySelector('[data-novel-term-title]');
    const confirm = dialog.querySelector('[data-novel-term-remove]');
    const cancel = dialog.querySelector('[data-novel-term-cancel]');
    const preview = form.querySelector('[data-novel-term-preview]');
    const tree = glossaryTopicTree([]);
    const termId = current?.term_id || crypto.randomUUID();
    let busy = false;
    setupGlossaryLanguagePicker(form, () => glossaryLanguageLabels(terms));
    setupGlossarySuggestions(form.elements.category, () => novelTermCategories(terms));

    function renderPreview() {
        const article = Object.fromEntries(new FormData(form));
        preview.innerHTML = article.term.trim() || article.definition.trim()
            ? renderGlossaryArticle({ ...article, term: article.term.trim() || 'Название термина' }, tree, { preview: true })
            : '<p class="glossary-proof-empty">Предпросмотр появится, когда вы введёте название или пояснение.</p>';
    }
    for (const field of ['term', 'definition', 'original_text', 'original_language', 'alt_names', 'category']) {
        form.elements[field].value = current?.[field] || '';
    }
    if (!current) form.elements.original_language.value = language || '';
    heading.textContent = current ? 'Редактировать термин' : 'Новый термин';
    save.textContent = current ? 'Сохранить' : 'Добавить термин';
    remove.hidden = !current;
    renderPreview();
    heading.focus({ preventScroll: true });
    const closeEditor = () => navigateTo('novel-glossary', { id: novelId });
    async function commit(action, data, output) {
        if (busy) return;
        busy = true;
        for (const control of [save, close, remove, confirm, cancel]) control.disabled = true;
        output.textContent = '';
        try {
            const result = await apiPostRequest(action, { ...data, id: novelId, term_id: termId });
            if (!result.success) throw new Error(result.error || 'Не удалось сохранить изменения.');
            if (!page.isConnected) return;
            if (dialog.open) dialog.close();
            closeEditor();
            showToast(result.term ? (current ? 'Термин сохранён' : 'Термин добавлен') : 'Термин удалён', 'success');
        } catch (failure) {
            output.textContent = failure.message || 'Не удалось сохранить изменения.';
        } finally {
            busy = false;
            for (const control of [save, close, remove, confirm, cancel]) control.disabled = false;
        }
    }
    close.addEventListener('click', () => closeEditor());
    form.addEventListener('input', renderPreview);
    form.addEventListener('submit', event => {
        event.preventDefault();
        commit(current ? 'updateNovelGlossaryTerm' : 'addNovelGlossaryTerm', Object.fromEntries(new FormData(form)), error);
    });
    const deleteError = dialog.querySelector('[role="alert"]');
    remove.addEventListener('click', () => {
        dialog.querySelector('[data-novel-term-confirm-text]').textContent = `«${current.term}» исчезнет из глоссария новеллы.`;
        deleteError.textContent = '';
        dialog.showModal();
    });
    cancel.addEventListener('click', () => dialog.close());
    confirm.addEventListener('click', () => commit('deleteNovelGlossaryTerm', {}, deleteError));
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
}

async function renderNovelGlossaryPage(novelId, editor = null, focusTerm = null) {
    const container = document.getElementById('page-content-container');
    if (!container) return;

    showNovelGlossaryLoading(container);

    try {
        if (!novelId) throw new Error('Новелла не найдена.');
        const response = await apiRequest('getNovelGlossary', { id: novelId }, true);
        if (!response.success || !response.novel) {
            throw new Error(response.error || 'Новелла не найдена');
        }

        const { novel, terms } = response;
        if (editor) {
            if (!response.can_add_terms) throw new Error('У вас нет доступа к редактированию этого глоссария.');
            const current = terms.find(term => term.term_id === editor.termId);
            if (editor.termId && !current) throw new Error('Термин не найден.');
            setPageTitle(`${current ? 'Редактирование термина' : 'Новый термин'} · ${novel.title}`);
            container.innerHTML = `<section class="page-content novel-glossary-page">${renderNovelGlossaryEditor()}</section>`;
            setupNovelGlossaryEditor(container.firstElementChild, novelId, terms, current, novel.language);
            return;
        }
        setPageTitle(`Глоссарий · ${novel.title}`);
        const breadcrumbs = getBreadcrumbs('novel-glossary', {
            id: novelId,
            title: novel.title
        });

        container.innerHTML = `
            <section class="page-content novel-glossary-page">
                <header class="novel-glossary-topbar">
                    ${breadcrumbs}
                    <nav class="novel-glossary-links" aria-label="Разделы">
                    <a class="novel-glossary-common" href="?page=novel-gallery&amp;id=${encodeURIComponent(novelId)}" aria-label="Галерея новеллы" onclick="handleLinkClick(event)">
                        ${renderUiIcon('image')} <span>Галерея</span>
                    </a>
                    <a class="novel-glossary-common" href="?page=glossary" aria-label="Общий глоссарий" onclick="handleLinkClick(event)">
                        ${renderUiIcon('glossary-az')} <span>Общий глоссарий</span>
                    </a>
                    </nav>
                </header>
                <div class="novel-glossary-list" data-novel-glossary-library>
                    ${terms.length || response.can_add_terms ? `<div class="novel-glossary-actions">
                        ${terms.length ? `<div class="novel-glossary-search">
                            ${renderUiIcon('search')}
                            <input type="search" data-novel-term-search aria-label="Поиск по глоссарию новеллы" placeholder="Термин, оригинал или категория" autocomplete="off">
                            <button type="button" aria-label="Очистить поиск" hidden>${renderUiIcon('close')}</button>
                        </div>` : ''}
                        ${response.can_add_terms ? '<button type="button" class="novel-glossary-action" data-add-novel-term>Новый термин</button>' : ''}
                    </div>` : ''}
                    <p class="novel-glossary-status novel-glossary-empty" data-no-terms role="status" hidden>Совпадений нет</p>
                    <div class="novel-glossary-list" data-novel-glossary-list>${renderNovelGlossaryTerms(terms, response.can_add_terms)}</div>
                </div>
            </section>
        `;
        const page = container.firstElementChild;
        const search = page.querySelector('[data-novel-term-search]');
        if (search) {
            const clear = search.nextElementSibling;
            const list = page.querySelector('[data-novel-glossary-list]');
            const entries = new Map(terms.map(term => [String(term.term_id), term]));
            const rows = [...list.querySelectorAll('[data-view-novel-term]')];
            function filter() {
                const query = glossarySearchKey(search.value);
                clear.hidden = !search.value;
                for (const row of rows) {
                    const term = entries.get(row.dataset.viewNovelTerm);
                    row.hidden = Boolean(query) && !glossaryTermMatches(term, query) && !glossarySearchKey(term.category).includes(query);
                }
                for (const group of list.querySelectorAll('.novel-glossary-group')) {
                    group.hidden = !group.querySelector('[data-view-novel-term]:not([hidden])');
                }
                list.hidden = rows.every(row => row.hidden);
                page.querySelector('[data-no-terms]').hidden = !list.hidden;
            }
            search.value = history.state?.novelTermSearch || '';
            filter();
            search.oninput = filter;
            clear.onclick = () => { search.value = ''; filter(); search.focus(); };
        }
        if (focusTerm) {
            const entries = [...page.querySelectorAll('[data-view-novel-term]')];
            const target = entries.find(entry => entry.dataset.viewNovelTerm === focusTerm.id) ||
                entries.find(entry => focusTerm.name && glossarySearchKey(entry.dataset.novelTermName) === glossarySearchKey(focusTerm.name));
            if (target) {
                target.tabIndex = -1;
                target.focus({ preventScroll: true });
                requestAnimationFrame(() => { if (target.isConnected) target.scrollIntoView({ block: 'center' }); });
            }
        }
        if (response.can_add_terms) page.addEventListener('click', event => {
            const trigger = event.target.closest('[data-add-novel-term], [data-edit-novel-term]');
            if (!trigger) return;
            history.replaceState({ ...history.state, novelTermSearch: trigger.dataset.editNovelTerm ? search?.value : '' }, '');
            navigateTo('novel-term-editor', { id: novelId, term: trigger.dataset.editNovelTerm });
        });
    } catch (error) {
        container.innerHTML = `${renderCatalogErrorNav(novelId)}
            <section class="page-content novel-glossary-page">
                <p class="novel-glossary-status" role="status">${escapeHtml(error.message || 'Не удалось открыть глоссарий.')}</p>
                ${editor ? `<a href="?page=novel-glossary&amp;id=${encodeURIComponent(novelId)}" onclick="handleLinkClick(event)">К списку терминов</a>` : ''}
                ${novelId ? '<button type="button" class="btn btn-secondary btn-sm" data-retry-novel-glossary>Повторить</button>' : ''}
            </section>
        `;
        container.querySelector('[data-retry-novel-glossary]')?.addEventListener('click', () => renderNovelGlossaryPage(novelId, editor, focusTerm));
    }
}

function canOpenNovelEditor(novel) {
    return (novel.can_edit ?? checkUserPermission('edit', novel)) || novel.can_delete_novel ||
        novel.can_view_novel_permissions || novel.can_grant_novel_permissions || novel.can_revoke_novel_permissions;
}

function renderNovelPageActions(novelId, novelReference, canEdit) {
    const glossaryHref = `?page=novel-glossary&amp;id=${encodeURIComponent(novelReference)}`;
    const galleryHref = `?page=novel-gallery&amp;id=${encodeURIComponent(novelReference)}`;
    const editorHref = `?page=edit-novel&amp;id=${encodeURIComponent(novelId)}`;
    return `
        <div class="novel-page-actions${canEdit ? ' has-editor' : ''}">
            <button type="button" class="action-btn" onclick="handleShareNovel(${Number(novelId)})" data-novel-hint aria-label="Поделиться">
                ${renderUiIcon('share')}
            </button>
            <a class="action-btn novel-action-direct" href="${glossaryHref}" onclick="handleLinkClick(event)" data-novel-hint aria-label="Глоссарий">
                ${renderUiIcon('glossary-az')}
            </a>
            <a class="action-btn novel-action-gallery" href="${galleryHref}" onclick="handleLinkClick(event)" data-novel-hint aria-label="Галерея">
                ${renderUiIcon('image')}
            </a>
            ${canEdit ? `
                <a class="action-btn novel-action-direct" href="${editorHref}" onclick="handleLinkClick(event)" data-novel-hint aria-label="Редактировать новеллу">
                    ${renderUiIcon('edit')}
                </a>
            ` : ''}
            <details class="novel-actions-menu">
                <summary class="action-btn" aria-label="Действия с новеллой">${renderUiIcon('more')}</summary>
                <div class="novel-actions-menu-list">
                    ${canEdit ? `<a href="${glossaryHref}" onclick="handleLinkClick(event)">${renderUiIcon('glossary-az')} Глоссарий</a>` : ''}
                    <a href="${galleryHref}" onclick="handleLinkClick(event)">${renderUiIcon('image')} Галерея</a>
                    ${canEdit ? `<a href="${editorHref}" onclick="handleLinkClick(event)">${renderUiIcon('edit')} Редактор</a>` : ''}
                </div>
            </details>
        </div>
    `;
}

function setupNovelPageActions(container) {
    const menu = container.querySelector('.novel-actions-menu');
    if (!menu) return;
    const summary = menu.querySelector('summary');
    const closeOnOutsidePress = event => {
        if (!menu.contains(event.target)) menu.open = false;
    };
    menu.addEventListener('toggle', () => {
        if (menu.open) document.addEventListener('pointerdown', closeOnOutsidePress);
        else document.removeEventListener('pointerdown', closeOnOutsidePress);
    });
    menu.addEventListener('focusout', event => {
        if (!menu.contains(event.relatedTarget)) menu.open = false;
    });
    menu.addEventListener('keydown', event => {
        if (event.key === 'Escape' && menu.open) {
            menu.open = false;
            summary.focus();
            event.stopPropagation();
        }
    });
    menu.addEventListener('click', event => {
        if (event.target.closest('a')) menu.open = false;
    });
}

function renderNovelFacetRow(label, key, value) {
    const text = String(value ?? '').trim();
    if (!text) return '';
    const href = `?page=catalog&amp;facet=${key}&amp;value=${encodeURIComponent(text)}`;
    return `<div><span>${label}:</span><span><a class="novel-facet-link" href="${href}" onclick="handleLinkClick(event)">${escapeHtml(text)}</a></span></div>`;
}

function renderNovelDetailsContent(novel, chapters, breadcrumbs) {
    const container = document.querySelector('.novel-details-page');
    if (!container) return;
    container.classList.remove('novel-details-page-skeleton');
    container.removeAttribute('aria-busy');
    container.removeAttribute('aria-label');

    const editionPreview = new URLSearchParams(window.location.search).get('layout') === 'edition';
    container.classList.toggle('is-edition-preview', editionPreview);

    const actualTranslationWordCount = chapters.reduce((sum, chapter) => sum + (Number(chapter.word_count) || 0), 0);
    const coverUrls = novelCoverUrls(novel);
    
    const canEdit = novel.can_edit ?? checkUserPermission('edit', novel);
    const canEditChapters = novel.can_edit_chapters ?? canEdit;
    const canAddChapters = novel.can_add_chapters ?? canEdit;
    const canManageChapters = canEditChapters || novel.can_delete_chapters || novel.can_bulk_delete_chapters;
    const canReadChapters = novel.can_read_chapters !== false;
    const novelReference = novelDetailsReference(novel);
    const progressHtml = renderNovelProgress(novel, chapters, canEdit);
    const alternateTitles = getNovelAlternateTitles(novel.alt_titles);

    window.currentNovelShareData = {
        novel_id: novel.novel_id,
        title: novel.title,
        access_type: novel.access_type,
        slug: novel.slug
    };

    const tagsHtml = novel.tags?.map(t => `
        <span class="tag-badge clickable"
            data-description="${t.description ? escapeHtml(t.description) : ''}"
            onclick="filterByTag(${inlineStringArgument(t.name)})">
            ${escapeHtml(t.name)}
        </span>
    `).join('') || '';

    let additionalLinksHtml = ''; // Объявляем переменную
    if (novel.additional_links) {
        try {
            // Используем makeLinksClickable для превращения ссылок в кликабельные
            additionalLinksHtml = `
                <div>
                    <span>Доп. ссылки:</span>
                    <span class="additional-links-display">${makeLinksClickable(novel.additional_links)}</span>
                </div>`;
        } catch (e) {
             console.error("Ошибка в makeLinksClickable:", e);
             additionalLinksHtml = `<div><span>Доп. ссылки:</span> <span>${escapeHtml(novel.additional_links)}</span></div>`; // Fallback без кликабельности
        }
    }

    // РАСШИРЕННАЯ ИНФОРМАЦИОННАЯ ТАБЛИЦА
    const infoTableHtml = `
        <div class="info-table">
            ${novel.creator ? `<div><span>Создатель:</span> <span class="author-name"><a href="?page=creator&id=${novel.creator.user_id}" onclick="handleLinkClick(event)">${escapeHtml(novel.creator.username)}</a></span></div>` : ''}
            ${renderNovelFacetRow('Язык оригинала', 'language', novel.language)}
            ${renderNovelFacetRow('Год', 'year', novel.year)}
            ${renderNovelFacetRow('Статус оригинала', 'originalStatus', novel.original_status)}
            ${renderNovelFacetRow('Статус перевода', 'translationStatus', novel.translation_status)}
            ${renderNovelFacetRow('Эра', 'era', novel.era)}
            ${renderNovelFacetRow('Тип отношений', 'orientation', novel.orientation)}
            ${renderNovelFacetRow('Перспектива', 'perspective', novel.perspective)}
            <div><span>Слов (ориг./пер.):</span> <span>${formatNumber(novel.original_word_count || 0)} / ${formatNumber(actualTranslationWordCount)}</span></div>
            <div><span>Глав (ориг./пер.):</span> <span>${novel.original_chapter_count || 0} / ${novel.chapter_count || 0}</span></div>
            ${novel.access_type ? `<div class="info-access-row"><span>Доступ:</span><span class="info-value">${getAccessIcon(novel.access_type)}<span>${getAccessLabel(novel.access_type)}</span></span></div>` : ''}
            ${novel.created_at ? `<div><span>Добавлена:</span> <span>${formatDate(novel.created_at)}</span></div>` : ''}
            ${additionalLinksHtml}
        </div>
    `;

    // КНОПКА НАЧАТЬ ЧТЕНИЕ
    const hasSignedInReader = Boolean(STATE.currentUser && STATE.currentUser.user_id != null);
    const hasPublicChapters = chapters.some(chapter => !chapter.is_future);
    const isSubscribed = novel.chapter_notifications_subscribed === true;
    const chapterNotificationButton = `
        <button type="button" class="btn btn-secondary chapter-notification-btn" data-novel-reference="${escapeHtml(String(novelReference)).replaceAll('"', '&quot;')}" aria-pressed="${isSubscribed}" onclick="toggleChapterNotifications(this)">
            ${renderUiIcon('bell')}<span>${isSubscribed ? 'Уведомления включены' : 'Уведомить о выходе глав'}</span>
        </button>
    `;
    const startReadingButton = !canReadChapters ? '' : hasPublicChapters ? `
        <div class="start-reading-container">
            <button class="btn btn-primary start-reading-btn" onclick="startReading()"${hasSignedInReader ? ' disabled aria-busy="true"' : ''}>
                ${hasSignedInReader ? 'Загрузка чтения…' : 'Начать чтение'}
            </button>
        </div>
    ` : `<div class="start-reading-container">${chapterNotificationButton}</div>`;

    const authorName = novel.author || 'Автор не указан';
    const readableAuthorName = novel.authors?.[0]?.pinyin;

    const coverButton = coverUrls.length ? `
        <button type="button" class="novel-cover-open" aria-label="Открыть обложки новеллы «${escapeHtml(novel.title)}»">
            <img src="${escapeHtml(coverUrls[0])}" alt="Обложка новеллы «${escapeHtml(novel.title)}»"
                onerror="handleCoverError(this)" onload="handleCoverLoad(this)">
            ${renderNovelCoverPlaceholder(novel, true)}
        </button>
    ` : renderNovelCoverPlaceholder(novel);
    const coverHtml = coverUrls.length < 2 ? coverButton : `
        <div class="novel-cover-carousel" role="group" aria-label="Обложки новеллы">
            ${coverButton}
            <div class="novel-cover-controls">
                <button type="button" data-cover-step="-1" aria-label="Предыдущая обложка">${renderUiIcon('chevron-down')}</button>
                <span class="novel-cover-position" data-cover-position>1 / ${coverUrls.length}</span>
                <button type="button" data-cover-step="1" aria-label="Следующая обложка">${renderUiIcon('chevron-down')}</button>
            </div>
        </div>`;

    const headingHtml = `
        <div class="novel-header-center" data-debug="header-container">
            <h1 class="novel-main-title" id="novel-title" data-debug="main-title">${alternateTitles.length ? `
                <button type="button" class="novel-alt-titles-trigger" title="Другие названия" aria-haspopup="dialog" onclick="document.getElementById('novel-alt-titles').showModal()">${escapeHtml(novel.title)}</button>
            ` : escapeHtml(novel.title)}</h1>
            <div class="author-container">
                <span class="author-label">Автор:</span>
                <span class="author-name"><a href="${getAuthorHref(novel.authors?.[0] || { name: authorName })}" onclick="handleLinkClick(event)">${escapeHtml(authorName)}${readableAuthorName ? ` <span lang="zh-Latn">(${escapeHtml(readableAuthorName)})</span>` : ''}</a></span>
            </div>
            ${novel.adult_content === true ? '<small class="novel-adult-mark">18+</small>' : ''}
            ${alternateTitles.length ? `
                <dialog id="novel-alt-titles" class="novel-alt-titles-dialog" aria-labelledby="novel-alt-titles-heading" onclick="closeDialogOnBackdrop(event)">
                    <header>
                        <h2 id="novel-alt-titles-heading">Другие названия</h2>
                        <button type="button" class="novel-alt-titles-close" aria-label="Закрыть" onclick="this.closest('dialog').close()">${renderUiIcon('close')}</button>
                    </header>
                    <ul>${alternateTitles.map(title => `<li>${escapeHtml(title)}</li>`).join('')}</ul>
                </dialog>
            ` : ''}
            ${editionPreview ? startReadingButton : ''}
        </div>
    `;

    const coverGroupHtml = `
        <div class="novel-cover-float">
            ${coverHtml}
            ${editionPreview ? '' : startReadingButton}
        </div>
    `;

    const fixedMobilePanelsHtml = editionPreview ? '' : `
        <section class="fixed-mobile-novel-panels" aria-label="Основная информация о новелле">
            <article class="fixed-mobile-novel-panel fixed-mobile-overview-panel">
                <div class="fixed-mobile-overview-cover">
                    ${coverHtml}
                    ${startReadingButton}
                </div>
                <div class="fixed-mobile-overview-description">
                    <h2>${renderUiIcon('book')}<span>Описание</span></h2>
                    <div class="fixed-mobile-description">${renderCollapsibleNovelDescription(novel.description, 'fixed-novel-description')}</div>
                </div>
            </article>
            <article class="fixed-mobile-novel-panel fixed-mobile-info-panel">
                <h2>Основная информация</h2>
                ${infoTableHtml}
            </article>
        </section>
    `;

    const chaptersHtml = renderChaptersListV2(chapters, novel.has_volumes, canEditChapters, window.readChapterIds || [], novelReference);

    container.innerHTML = `
        <div class="page-header">
            ${breadcrumbs || '<div></div>'}
            ${renderNovelPageActions(novel.novel_id, novelReference, canOpenNovelEditor(novel))}
        </div>
        ${fixedMobilePanelsHtml}
        
        <!-- ОСНОВНОЙ КОНТЕЙНЕР С ОБТЕКАНИЕМ -->
        <div class="novel-content-wrapper">
            ${editionPreview ? `<div class="novel-edition-hero">${coverGroupHtml}${headingHtml}</div>` : coverGroupHtml}

            <!-- САЙДБАР ИНФОРМАЦИИ ДЛЯ ДЕСКТОПА -->
            <aside class="novel-info-desktop">
                <h3>Основная информация</h3>
                ${infoTableHtml}
                
                ${novel.rating ? `
                    <div class="rating-container">
                        <div class="rating-display">
                            <span class="rating-label">Рейтинг:</span>
                            <div class="rating-stars">
                                ${renderStars(novel.rating)}
                            </div>
                            <span class="rating-value">${novel.rating}/5</span>
                        </div>
                    </div>
                ` : ''}
            </aside>
            
            <!-- ОПИСАНИЕ, КОТОРОЕ ОБТЕКАЕТ -->
            <div class="novel-description-float">
                <div class="description-tabs">
                    <button type="button" class="tab-btn active" onclick="switchDescriptionTab('description')">Описание</button>
                    <button type="button" class="tab-btn" onclick="switchDescriptionTab('info')" id="info-tab-button">Информация</button>
                </div>
                
                <div id="float-description" class="tab-content active">
                    ${renderCollapsibleNovelDescription(novel.description, 'novel-description')}
                </div>
                
                <div id="float-info" class="tab-content">
                    ${infoTableHtml}
                </div>
            </div>

            <!-- ОКОНЧАНИЕ ВЕРХНЕЙ ГРУППЫ -->
            <div class="novel-float-clear"></div>
        </div>
        <div class="novel-taxonomy novel-taxonomy-top">
            <div class="tags-list">
                <strong>Теги:</strong>
                ${tagsHtml || '<span class="text-muted">Не указаны</span>'}
            </div>
        </div>
        
        ${editionPreview ? '' : `<hr class="section-divider">${headingHtml}`}
        <hr class="section-divider">

        <!-- ГЛАВЫ -->
        <section class="chapters-section-v2">
            
            <div class="chapters-header-v2">
                <div class="chapters-primary-controls">
                    <button class="btn btn-secondary btn-sm chapter-sort-icon-btn" id="chapter-sort-btn-v2" onclick="toggleChapterOrderV2()" title="${chapterSortOrder === 'asc' ? 'Показать сначала новые главы' : 'Показать сначала старые главы'}" aria-label="${chapterSortOrder === 'asc' ? 'Показать сначала новые главы' : 'Показать сначала старые главы'}">
                        ${renderUiIcon('sort')}
                    </button>
                    <div class="novel-shelf-control-anchor" id="novel-shelf-control-anchor"></div>
                </div>
                <div class="chapters-secondary-row">
                    ${canReadChapters && hasPublicChapters && isSubscribed ? chapterNotificationButton : ''}
                    ${canAddChapters || canManageChapters ? `
                    <div class="novel-chapter-edit-controls">
                        <span class="novel-chapter-stats-placeholder">Статистика <small>в разработке</small></span>
                        <div class="chapters-secondary-controls">
                            ${canAddChapters ? `<button class="btn btn-primary btn-sm" onclick="navigateTo('add-chapter', {novelId: ${inlineStringArgument(novel.novel_id)}})">
                                + Добавить
                            </button>` : ''}
                            ${canManageChapters ? `<button class="btn btn-secondary btn-sm" onclick="navigateTo('manage-chapters', {id: ${inlineStringArgument(novelReference)}})" title="Управлять главами" aria-label="Управлять главами">
                                ${renderUiIcon('edit')}
                            </button>` : ''}
                        </div>
                    </div>
                    ` : ''}
                    ${progressHtml}
                </div>
            </div>

            <div class="chapters-list-container-v2">
                ${novel.has_volumes ? '' : renderChaptersTableHeaderV2()}
                <div id="chapters-list-v2">
                    ${chapters.length > 0 ? chaptersHtml : `<p class="text-muted no-chapters">${canReadChapters ? 'Пока нет глав' : 'Главы недоступны для этого аккаунта'}</p>`}
                </div>
            </div>
        </section>
        `;

    setupNovelPageActions(container);

    const shelfButtonContainer = document.createElement('div');
    shelfButtonContainer.className = 'novel-shelf-control';
    const shelfControlAnchor = document.getElementById('novel-shelf-control-anchor');
    shelfControlAnchor?.appendChild(shelfButtonContainer);

    const shelfTypes = ['want_to_read', 'reading', 'completed', 'favorite', 'dropped'];
    let selectedShelf = (novel.userShelves || []).find(type => shelfTypes.includes(type)) || null;
    const shelfIcon = type => renderUiIcon(READING_SHELF_TYPES[type]?.icon || 'shelf');

    shelfButtonContainer.innerHTML = `
        <button type="button" class="shelf-trigger" aria-expanded="false" aria-haspopup="menu">
            <span class="shelf-trigger-icon">${shelfIcon(selectedShelf)}</span>
            <span class="shelf-trigger-label">${selectedShelf ? READING_SHELF_TYPES[selectedShelf].title : 'В полку'}</span>
        </button>
        <div class="shelf-menu" role="menu" aria-label="Выбор полки">
            <p class="shelf-menu-title">Моя полка</p>
            <div class="shelf-options">
                ${shelfTypes.map(type => `
                    <button type="button" class="shelf-option${type === selectedShelf ? ' is-selected' : ''}" data-shelf-type="${type}" role="menuitemradio" aria-checked="${type === selectedShelf}">
                        <span>${READING_SHELF_TYPES[type].title}</span>${type === selectedShelf ? renderUiIcon('check') : ''}
                    </button>
                `).join('')}
            </div>
        </div>
    `;

    const closeShelfMenu = () => {
        shelfButtonContainer.classList.remove('menu-visible');
        shelfButtonContainer.querySelector('.shelf-trigger')?.setAttribute('aria-expanded', 'false');
        document.documentElement.classList.remove('shelf-menu-open');
        document.body.classList.remove('shelf-menu-open');
        document.documentElement.style.removeProperty('--shelf-scrollbar-compensation');
    };

    const updateShelfControl = (nextShelf) => {
        selectedShelf = nextShelf;
        novel.userShelves = nextShelf ? [nextShelf] : [];
        shelfButtonContainer.querySelector('.shelf-trigger-icon').innerHTML = shelfIcon(nextShelf);
        shelfButtonContainer.querySelector('.shelf-trigger-label').textContent = nextShelf ? READING_SHELF_TYPES[nextShelf].title : 'В полку';
        shelfButtonContainer.querySelectorAll('.shelf-option').forEach(option => {
            const isSelected = option.dataset.shelfType === nextShelf;
            option.classList.toggle('is-selected', isSelected);
            option.setAttribute('aria-checked', String(isSelected));
            const icon = option.querySelector('.ui-icon');
            if (isSelected && !icon) option.insertAdjacentHTML('beforeend', renderUiIcon('check'));
            if (!isSelected && icon) icon.remove();
        });
    };

    const shelfTrigger = shelfButtonContainer.querySelector('.shelf-trigger');
    const shelfMenu = shelfButtonContainer.querySelector('.shelf-menu');
    const positionShelfMenu = () => {
        const triggerRect = shelfTrigger.getBoundingClientRect();
        const menuRect = shelfMenu.getBoundingClientRect();
        const safeMargin = 10;
        const gap = 8;
        const roomRight = window.innerWidth - triggerRect.left;
        const roomBelow = window.innerHeight - triggerRect.bottom;
        const roomAbove = triggerRect.top;

        let left = roomRight >= menuRect.width + safeMargin
            ? triggerRect.left
            : triggerRect.right - menuRect.width;
        let top = roomBelow >= menuRect.height + gap + safeMargin
            ? triggerRect.bottom + gap
            : triggerRect.top - menuRect.height - gap;

        if (roomAbove < menuRect.height + gap + safeMargin && roomBelow >= menuRect.height + gap + safeMargin) {
            top = triggerRect.bottom + gap;
        }

        left = Math.max(safeMargin, Math.min(left, window.innerWidth - menuRect.width - safeMargin));
        top = Math.max(safeMargin, Math.min(top, window.innerHeight - menuRect.height - safeMargin));
        shelfMenu.style.left = `${Math.round(left)}px`;
        shelfMenu.style.top = `${Math.round(top)}px`;
    };

    shelfTrigger.addEventListener('click', () => {
        if (!STATE.currentUser) {
            showToast('Для полок нужно войти в аккаунт', 'warning');
            return;
        }
        const isVisible = shelfButtonContainer.classList.toggle('menu-visible');
        shelfTrigger.setAttribute('aria-expanded', String(isVisible));
        if (isVisible) {
            const bodyWidth = document.body.getBoundingClientRect().width;
            const appWidth = document.getElementById('app')?.getBoundingClientRect().width
                ?? document.body.clientWidth;
            const scrollbarWidth = Math.max(
                0,
                bodyWidth - appWidth
            );
            document.documentElement.style.setProperty('--shelf-scrollbar-compensation', `${scrollbarWidth}px`);
        }
        document.documentElement.classList.toggle('shelf-menu-open', isVisible);
        document.body.classList.toggle('shelf-menu-open', isVisible);
        if (isVisible) requestAnimationFrame(positionShelfMenu);
    });

    let isShelfSaving = false;
    shelfButtonContainer.addEventListener('click', async (event) => {
        const shelfOption = event.target.closest('[data-shelf-type]');
        if (!shelfOption || isShelfSaving) return;

        isShelfSaving = true;
        shelfOption.classList.add('is-saving');
        shelfOption.setAttribute('aria-busy', 'true');
        shelfOption.insertAdjacentHTML('beforeend', '<span class="shelf-option-loading" aria-label="Сохраняется"></span>');

        try {
            const nextShelf = shelfOption.dataset.shelfType;
            if (nextShelf === selectedShelf) {
                const response = await apiPostRequest('removeFromReadingList', { novel_id: novel.novel_id });
                if (!response.success) throw new Error(response.error);
                updateShelfControl(null);
                clearCache();
            } else {
                const response = await apiPostRequest('addToReadingList', { novel_id: novel.novel_id, list_type: nextShelf });
                if (!response.success) throw new Error(response.error);
                updateShelfControl(nextShelf);
                clearCache();
            }
            closeShelfMenu();
        } catch (error) {
            showToast(`Не удалось изменить полку: ${error.message}`, 'error');
        } finally {
            isShelfSaving = false;
            shelfOption.classList.remove('is-saving');
            shelfOption.removeAttribute('aria-busy');
            shelfOption.querySelector('.shelf-option-loading')?.remove();
        }
    });

    const handleShelfClickOutside = event => {
        if (!document.body.contains(shelfButtonContainer)) {
            document.removeEventListener('click', handleShelfClickOutside);
            return;
        }
        if (!shelfButtonContainer.contains(event.target)) closeShelfMenu();
    };
    document.addEventListener('click', handleShelfClickOutside);

    // ИНИЦИАЛИЗАЦИЯ ДОПОЛНИТЕЛЬНЫХ ФУНКЦИЙ
    initializeNovelPageFeatures(novel);
    window.currentNovelChapters = chapters;
    window.currentNovelHasVolumes = novel.has_volumes;

    initTooltips();

    // Сохраняем данные для сортировки
    window.currentNovelChaptersV2 = chapters;
    window.currentNovelHasVolumesV2 = novel.has_volumes;
    window.currentNovelCanEditV2 = canEditChapters;
    window.currentNovelReferenceV2 = novelReference;
    
    // АВТОМАТИЧЕСКОЕ ПЕРЕКЛЮЧЕНИЕ НА ОПИСАНИЕ ПРИ ПОЯВЛЕНИИ САЙДБАРА
    if (!editionPreview) setupAutoTabSwitching();
    setupFixedMobilePanels();
    setupDescriptionGlossaryLinks(container, novelReference);
    resolveDescriptionRequests(container);

    if (STATE.currentUser && STATE.currentUser.user_id != null) {
        loadAndDisplayReadingProgress(novel.novel_id);
    } else {
        updateStartReadingButton(null);
    }
}

function setupAutoTabSwitching() {
    const infoTabButton = document.getElementById('info-tab-button');
    if (!infoTabButton) return;

    function checkScreenSize() {
        if (!infoTabButton.isConnected) {
            window.removeEventListener('resize', checkScreenSize);
            return;
        }
        const hasSideInfo = document.documentElement.dataset.novelDetailsLayout === 'fixed'
            || window.innerWidth >= 1024;
        
        if (hasSideInfo && infoTabButton) {
            const infoTab = document.getElementById('float-info');
            if (infoTab && infoTab.classList.contains('active')) {
                switchDescriptionTab('description');
            }
            infoTabButton.style.display = 'none';
        } else if (infoTabButton) {
            infoTabButton.style.display = 'flex';
        }
    }
    
    checkScreenSize();
    window.addEventListener('resize', checkScreenSize);
}

async function toggleChapterNotifications(button) {
    if (STATE.currentUser?.user_id == null) {
        showModal('auth-modal');
        return;
    }

    const buttons = [...button.closest('.novel-details-page').querySelectorAll('.chapter-notification-btn')];
    const subscribe = button.getAttribute('aria-pressed') !== 'true';
    buttons.forEach(control => { control.disabled = true; });
    try {
        const response = await apiPostRequest('setNovelChapterSubscription', {
            novel: button.dataset.novelReference,
            subscribed: subscribe
        });
        if (!response.success) throw new Error(response.error || 'Не удалось сохранить уведомления');
        clearCache();
        buttons.forEach(control => {
            control.setAttribute('aria-pressed', String(response.subscribed));
            control.querySelector('span').textContent = response.subscribed ? 'Уведомления включены' : 'Уведомить о выходе глав';
        });
        showToast(response.subscribed ? 'Новые главы появятся в уведомлениях сайта' : 'Подписка на главы отключена', 'success');
    } catch (error) {
        showToast(error.message || 'Не удалось сохранить уведомления', 'error');
    } finally {
        buttons.forEach(control => { control.disabled = false; });
    }
}

function setupFixedMobilePanels() {
    const panelsContainer = document.querySelector('.fixed-mobile-novel-panels');
    if (!panelsContainer) return;

    let frameId = null;
    const syncHeight = () => {
        frameId = null;
        const isFixedMobile = document.documentElement.dataset.novelDetailsLayout === 'fixed'
            && window.matchMedia('(max-width: 767px)').matches;
        if (!isFixedMobile) {
            panelsContainer.style.height = '';
            return;
        }

        const panels = Array.from(panelsContainer.querySelectorAll('.fixed-mobile-novel-panel'));
        if (!panels.length) return;
        const viewportCenter = panelsContainer.scrollLeft + panelsContainer.clientWidth / 2;
        const activePanel = panels.reduce((closest, panel) => (
            Math.abs(panel.offsetLeft + panel.offsetWidth / 2 - viewportCenter)
            < Math.abs(closest.offsetLeft + closest.offsetWidth / 2 - viewportCenter)
                ? panel
                : closest
        ));
        panelsContainer.style.height = `${activePanel.offsetHeight}px`;
    };

    const scheduleHeightSync = () => {
        if (frameId !== null) return;
        frameId = requestAnimationFrame(syncHeight);
    };

    panelsContainer.addEventListener('scroll', scheduleHeightSync, { passive: true });
    panelsContainer.addEventListener('novel-description-toggle', scheduleHeightSync);
    window.addEventListener('resize', scheduleHeightSync, { once: true });
    requestAnimationFrame(syncHeight);
}

function novelCoverUrls(novel) {
    const urls = Array.isArray(novel.cover_urls) && novel.cover_urls.length ? novel.cover_urls : [novel.cover_url];
    return [...new Set(urls.filter(url => typeof url === 'string' && url.trim()))];
}

const COVER_AUTO_ADVANCE_MS = 9000;
const COVER_WHEEL_IDLE_MS = 150;
const COVER_WHEEL_ACTIVE_PX = 7;
const COVER_WHEEL_THRESHOLD_PX = 58;
const coverSlides = new WeakMap();

function slideCoverImage(image, src, direction = 0) {
    const previous = coverSlides.get(image);
    if (previous?.url === src) return;
    previous?.stop?.();
    coverSlides.delete(image);
    if (image.getAttribute('src') === src) return;

    const setImage = () => { image.src = src; };
    if (!direction || matchMedia('(prefers-reduced-motion: reduce)').matches ||
        !image.naturalWidth || image.hidden || !image.parentElement?.getClientRects().length ||
        typeof image.animate !== 'function') {
        setImage();
        return;
    }

    const pending = new Image();
    pending.referrerPolicy = image.referrerPolicy;
    let cancelled = false;
    let clearAnimation;
    let state = { url: src, stop: () => { cancelled = true; clearAnimation?.(); } };
    coverSlides.set(image, state);

    pending.onload = () => {
        if (cancelled || !image.isConnected) return;
        const ghost = image.cloneNode(false);
        ghost.removeAttribute('onload');
        ghost.removeAttribute('onerror');
        ghost.removeAttribute('id');
        ghost.alt = '';
        ghost.setAttribute('aria-hidden', 'true');
        ghost.classList.add('cover-slide-ghost');
        image.parentElement.append(ghost);
        setImage();
        const sign = Math.sign(direction);
        const options = { duration: 285, easing: 'cubic-bezier(.22,.65,.32,1)' };
        const outgoing = ghost.animate([
            { transform: 'translateX(0)' },
            { transform: 'translateX(' + (-sign * 100) + '%)' }
        ], options);
        const incoming = image.animate([
            { transform: 'translateX(' + (sign * 100) + '%)' },
            { transform: 'translateX(0)' }
        ], options);
        clearAnimation = () => {
            ghost.remove();
            outgoing.cancel();
            incoming.cancel();
        };
        const done = () => {
            ghost.remove();
            if (coverSlides.get(image) === state) coverSlides.delete(image);
        };
        incoming.finished.then(done, done);
    };
    pending.onerror = () => {
        if (cancelled || !image.isConnected) return;
        coverSlides.delete(image);
        // Keep the existing cover fallback path in charge of a failed download.
        setImage();
    };
    pending.src = src;
}

function coverWheelBurst(previous, distance, cross, time) {
    const magnitude = Math.abs(distance);
    const horizontal = !!distance && magnitude > Math.abs(cross) * 1.2;
    const strong = horizontal && magnitude >= COVER_WHEEL_ACTIVE_PX;
    // Only active movement extends the gesture. Tiny inertia may continue
    // while fingers are already off the pad, so it cannot keep it locked.
    const fresh = !previous || time - previous.lastActive >= COVER_WHEEL_IDLE_MS;
    let state = fresh ? null : { ...previous };
    if (!horizontal && Math.abs(cross) >= COVER_WHEEL_ACTIVE_PX && !state?.used) state = null;
    if (!strong) return { state, step: 0, horizontal };
    if (!state) state = { distance: 0, used: false, lastActive: time };
    state.lastActive = time;
    if (state.used) return { state, step: 0, horizontal };
    if (state.distance * distance < 0) state.distance = 0;
    state.distance += distance;
    if (Math.abs(state.distance) < COVER_WHEEL_THRESHOLD_PX) return { state, step: 0, horizontal };
    state.used = true;
    return { state, step: Math.sign(state.distance), horizontal };
}

const coverWheelSurfaces = new WeakMap();
const coverWheelSelector = '.novel-cover-open, .cover-gallery-main';
let coverWheelSurface, coverWheelState;

function resolveCoverWheelSurface(doc, x, y) {
    const hit = doc.elementFromPoint(x, y);
    const direct = hit?.closest(coverWheelSelector);
    if (direct) return direct;
    // The quiet controls sit over the image. Keep the same target even if
    // the browser has latched the wheel on the panel instead of the cover.
    const controls = hit?.closest('.novel-cover-controls');
    return controls?.closest('.novel-cover-carousel')?.querySelector('.novel-cover-open') || null;
}

function handleCoverWheel(event) {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const surface = resolveCoverWheelSurface(document, event.clientX, event.clientY);
    const step = surface && coverWheelSurfaces.get(surface);
    if (surface !== coverWheelSurface) coverWheelState = null;
    coverWheelSurface = surface;
    if (!step) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? surface.clientWidth : 1;
    const result = coverWheelBurst(coverWheelState, event.deltaX * unit, event.deltaY * unit, event.timeStamp);
    coverWheelState = result.state;
    if (result.horizontal) {
        if (event.cancelable) event.preventDefault();
        event.stopPropagation();
    }
    if (result.step) step(result.step);
}

let coverWheelListenerInstalled = false;
function installCoverWheelListener() {
    if (coverWheelListenerInstalled) return;
    coverWheelListenerInstalled = true;
    document.addEventListener('wheel', handleCoverWheel, { passive: false, capture: true });
}

function bindCoverGestures(surface, root, step) {
    let start, suppressClick = false;
    coverWheelSurfaces.set(surface, step);
    installCoverWheelListener();
    surface.addEventListener('dragstart', event => event.preventDefault());
    surface.addEventListener('pointerdown', event => {
        suppressClick = false;
        start = event.isPrimary && event.button === 0 ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
        if (start) surface.setPointerCapture(event.pointerId);
    });
    surface.addEventListener('pointercancel', () => { start = null; });
    surface.addEventListener('pointerup', event => {
        if (event.pointerId !== start?.id) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        start = null;
        suppressClick = Math.hypot(dx, dy) > 10;
        if (Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy) * 1.25) step(dx < 0 ? 1 : -1);
    });
    surface.addEventListener('click', event => {
        if (suppressClick && event.detail) event.stopImmediatePropagation();
        suppressClick = false;
    }, true);
    root.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        step(event.key === 'ArrowRight' ? 1 : -1);
    });
}

function initializeNovelPageFeatures(novel) {
    const urls = novelCoverUrls(novel);
    const buttons = [...document.querySelectorAll('button.novel-cover-open')];
    if (urls.length < 2) {
        buttons.forEach(button => button.addEventListener('click', () => showCoverGallery(urls, novel.title)));
        return;
    }
    // Desktop and mobile copies always point to the same cover.
    const roots = buttons.map(button => button.closest('.novel-cover-carousel'));
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const hover = matchMedia('(hover: hover)');
    let index = 0, timer;
    function schedule() {
        clearTimeout(timer);
        if (motion.matches || !roots.some(root => root.isConnected)) return;
        timer = setTimeout(() => {
            if (document.hidden || document.querySelector('dialog[open]') ||
                roots.some(root => (hover.matches && root.matches(':hover')) ||
                    root.matches(':has(:focus-visible), :active'))) schedule();
            else if (roots.some(root => root.isConnected)) step(1);
        }, COVER_AUTO_ADVANCE_MS);
    }
    function select(next, direction = Math.sign(next - index)) {
        const newIndex = (next + urls.length) % urls.length;
        if (newIndex !== index) {
            index = newIndex;
            roots.forEach((root, i) => {
                slideCoverImage(buttons[i].querySelector('img:not(.cover-slide-ghost)'), urls[index], direction);
                buttons[i].setAttribute('aria-label', 'Открыть обложку ' + (index + 1) + ' из ' + urls.length);
                root.querySelector('[data-cover-position]').textContent = (index + 1) + ' / ' + urls.length;
            });
        }
        schedule();
    }
    function step(direction) { select(index + direction, direction); }
    roots.forEach((root, i) => {
        const button = buttons[i];
        bindCoverGestures(button, root, step);
        button.addEventListener('click', () => showCoverGallery(urls, novel.title, index, select));
        root.querySelectorAll('[data-cover-step]').forEach(control =>
            control.addEventListener('click', () => step(Number(control.dataset.coverStep))));
        root.addEventListener('pointerleave', schedule);
        root.addEventListener('focusout', schedule);
    });
    schedule();
}

function showCoverGallery(coverUrls, title, index = 0, onSelect) {
    const images = [...new Set((coverUrls || []).filter(url => typeof url === 'string' && url.trim()))];
    if (!images.length) return;

    closeCoverGallery();

    const gallery = document.createElement('dialog');
    gallery.id = 'cover-gallery-popup';
    gallery.className = 'cover-gallery-popup';
    gallery.setAttribute('aria-label', 'Обложки новеллы');
    gallery.innerHTML = `
        <div class="cover-gallery-dialog">
            <button type="button" class="popup-close" aria-label="Закрыть просмотр обложек">${renderUiIcon('close')}</button>
            <div class="cover-gallery-main" tabindex="-1" autofocus><img src="${escapeHtml(images[index])}" alt="Обложка новеллы «${escapeHtml(title || '')}»"></div>
            ${images.length > 1 ? `
                <div class="cover-gallery-thumbnails" aria-label="Выбор обложки">
                    ${images.map((url, index) => `
                        <button type="button" class="cover-gallery-thumbnail${index === 0 ? ' is-active' : ''}" data-cover-index="${index}" aria-label="Показать обложку ${index + 1}">
                            <img src="${escapeHtml(url)}" alt="Миниатюра обложки ${index + 1}">
                        </button>
                    `).join('')}
                </div>` : ''}
        </div>
    `;

    const stage = gallery.querySelector('.cover-gallery-main');
    const mainImage = stage.querySelector('img');
    gallery.querySelector('.popup-close').addEventListener('click', () => gallery.close());
    gallery.addEventListener('click', event => {
        if (event.target.closest('.cover-gallery-thumbnails, .popup-close')) return;
        if (event.target === stage && mainImage.naturalWidth) {
            const box = mainImage.getBoundingClientRect();
            const scale = Math.min(box.width / mainImage.naturalWidth, box.height / mainImage.naturalHeight);
            const imageWidth = mainImage.naturalWidth * scale;
            const imageHeight = mainImage.naturalHeight * scale;
            if (Math.abs(event.clientX - (box.left + box.width / 2)) <= imageWidth / 2 &&
                Math.abs(event.clientY - (box.top + box.height / 2)) <= imageHeight / 2) return;
        }
        gallery.close();
    });
    const thumbnails = [...gallery.querySelectorAll('.cover-gallery-thumbnail')];
    function select(next, direction = Math.sign(next - index)) {
        const newIndex = (next + images.length) % images.length;
        if (index !== newIndex) slideCoverImage(mainImage, images[newIndex], direction);
        index = newIndex;
        thumbnails.forEach((item, i) => {
            item.classList.toggle('is-active', i === index);
            item.setAttribute('aria-pressed', String(i === index));
        });
        const current = thumbnails[index];
        if (current) {
            const strip = current.parentElement;
            const bounds = strip.getBoundingClientRect();
            const item = current.getBoundingClientRect();
            if (item.left < bounds.left) strip.scrollLeft += item.left - bounds.left;
            else if (item.right > bounds.right) strip.scrollLeft += item.right - bounds.right;
        }
    }
    if (thumbnails.length) {
        bindCoverGestures(stage, gallery, step => select(index + step, step));
        thumbnails.forEach((button, i) => button.addEventListener('click', () => select(i)));
    }
    gallery.addEventListener('close', () => { gallery.remove(); onSelect?.(index); }, { once: true });
    document.body.appendChild(gallery);
    gallery.showModal();
    if (thumbnails.length) select(index);
}

function closeCoverGallery() {
    const gallery = document.getElementById('cover-gallery-popup');
    if (!gallery) return;
    gallery.close();
    gallery.remove();
}

function isInReadingList(novelId) {
    // Эта функция должна быть уже реализована, но если нет:
    return STATE.currentUser?.reading_list?.includes(novelId) || false;
}

function renderStars(rating) {
    const fullStars = Math.floor(rating);
    const hasHalfStar = rating % 1 >= 0.5;
    let stars = '';
    
    for (let i = 0; i < 5; i++) {
        if (i < fullStars) {
            stars += '<span class="star">★</span>';
        } else if (i === fullStars && hasHalfStar) {
            stars += '<span class="star">★</span>';
        } else {
            stars += '<span class="star empty">☆</span>';
        }
    }
    return stars;
}

function getAccessLabel(accessType) {
    const labels = {
        public: 'Публичный',
        private: 'Приватный',
        link_only: 'По ссылке'
    };
    return labels[accessType] || accessType;
}

function getAccessIcon(accessType) {
    const icons = {
        public: 'globe',
        private: 'lock',
        link_only: 'link'
    };
    return icons[accessType] ? renderUiIcon(icons[accessType]) : '';
}

function switchDescriptionTab(tabName) {
    document.querySelectorAll('.description-tabs .tab-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    document.querySelector(`.tab-btn[onclick*="${tabName}"]`).classList.add('active');

    document.querySelectorAll('.novel-description-float .tab-content').forEach(content => {
        content.classList.remove('active');
    });
    document.getElementById(`float-${tabName}`).classList.add('active');
}

function renderCollapsibleNovelDescription(description, id) {
    const { novelDescriptionText, renderNovelDescription } = window.NovelDescription;
    const text = novelDescriptionText(description);
    const fullDescription = renderNovelDescription(description) || '<p>Описание пока не добавлено.</p>';
    const previewLimit = 480;
    if (text.length <= previewLimit) return fullDescription;

    const previewLength = text.slice(0, previewLimit).replace(/\s+\S*$/, '').trimEnd().length || previewLimit;
    return `
        <div data-description-preview>${renderNovelDescription(description, previewLength)}</div>
        <div id="${id}" hidden>${fullDescription}</div>
        <button type="button" class="novel-description-toggle" aria-expanded="false" aria-controls="${id}" onclick="toggleNovelDescription(this)">
            <span>Развернуть</span>${renderUiIcon('chevron-down')}
        </button>
    `;
}

function openGlossaryFlyout(panel, anchor, onClose, alignEnd = false, dismissOnScroll = false) {
    const controller = new AbortController();
    const { signal } = controller;
    const viewport = window.visualViewport;
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(position) : null;
    const owner = document.getElementById('page-content-container');
    const removalObserver = owner ? new MutationObserver(() => {
        if (!panel.isConnected || !anchor.isConnected || anchor.closest('[hidden]')) close();
    }) : null;

    function close(restoreFocus = false) {
        if (signal.aborted) return;
        controller.abort();
        observer?.disconnect();
        removalObserver?.disconnect();
        if (typeof panel.hidePopover === 'function' && panel.matches(':popover-open')) panel.hidePopover();
        panel.hidden = true;
        anchor.setAttribute('aria-expanded', 'false');
        onClose(restoreFocus);
    }

    function position() {
        if (!panel.isConnected || !anchor.isConnected || !anchor.getClientRects().length) return close();
        const left = (viewport?.offsetLeft ?? 0) + 8;
        const top = (viewport?.offsetTop ?? 0) + 8;
        const right = left + (viewport?.width ?? (document.documentElement.clientWidth || innerWidth)) - 16;
        const bottom = top + (viewport?.height ?? innerHeight) - 16;
        const rect = anchor.getBoundingClientRect();
        if (rect.bottom < top || rect.top > bottom || rect.right < left || rect.left > right) return close();
        const above = Math.max(0, rect.top - top - 6);
        const below = Math.max(0, bottom - rect.bottom - 6);
        panel.style.maxWidth = `${Math.max(0, right - left)}px`;
        panel.style.maxHeight = `${Math.max(above, below)}px`;
        const { width, height } = panel.getBoundingClientRect();
        const x = alignEnd ? rect.right - width : rect.left;
        panel.style.left = `${Math.max(left, Math.min(x, right - width))}px`;
        const preferAbove = panel.classList.contains('description-glossary-popup');
        const useAbove = (preferAbove && height <= above) || (height > below && above > below);
        const y = useAbove ? rect.top - height - 6 : rect.bottom + 6;
        panel.style.top = `${Math.max(top, Math.min(y, bottom - height))}px`;
    }

    panel.hidden = false;
    if (typeof panel.showPopover === 'function') {
        panel.setAttribute('popover', 'manual');
        panel.showPopover();
    }
    anchor.setAttribute('aria-expanded', 'true');
    observer?.observe(panel);
    observer?.observe(anchor);
    removalObserver?.observe(owner, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    const scroll = event => {
        if (event.target instanceof Node && panel.contains(event.target)) return;
        if (dismissOnScroll) close(panel.contains(document.activeElement));
        else position();
    };
    window.addEventListener('scroll', scroll, { capture: true, passive: true, signal });
    window.addEventListener('resize', position, { signal });
    window.addEventListener('popstate', () => close(), { signal });
    viewport?.addEventListener('resize', position, { signal });
    viewport?.addEventListener('scroll', scroll, { signal });
    document.addEventListener('pointerdown', event => {
        if (!panel.contains(event.target) && !anchor.contains(event.target)) close();
    }, { capture: true, signal });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        close(true);
    }, { capture: true, signal });
    position();
    return signal.aborted ? null : close;
}

async function resolveDescriptionRequests(container) {
    const buttons = [...container.querySelectorAll('button[data-request-id][data-glossary-term]')];
    if (!buttons.length) return;
    for (const button of buttons) button.disabled = true;
    const ids = [...new Set(buttons.map(button => button.dataset.requestId))];
    for (let start = 0; start < ids.length; start += 50) {
        try {
            const response = await apiRequest('resolveGlossaryRequests', { ids: ids.slice(start, start + 50).join(',') }, true);
            const approved = new Map((response.links || []).map(row => [row.request_id, row.term_id]));
            for (const button of buttons) {
                const id = approved.get(button.dataset.requestId);
                if (id) {
                    const { note } = window.NovelDescription.readPhraseReference(button.dataset.glossaryTerm);
                    button.dataset.glossaryTerm = window.NovelDescription.phraseReference(id, note);
                    delete button.dataset.requestId;
                    button.disabled = false;
                }
            }
        } catch { /* Pending references stay readable as ordinary text. */ }
    }
}

function setupDescriptionGlossaryLinks(container, novelReference) {
    let activeButton;
    let dismiss;
    container.addEventListener('click', async event => {
        const button = event.target.closest('button[data-glossary-term]');
        if (!button || button.disabled || !container.contains(button)) return;
        const data = window.NovelDescription.readPhraseReference(button.dataset.glossaryTerm);
        if (!data) return;
        if (activeButton === button) return dismiss(true);
        dismiss?.();
        const panel = document.createElement('div');
        panel.className = 'glossary-flyout description-glossary-popup';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-labelledby', 'description-glossary-title');
        panel.hidden = true;
        panel.tabIndex = -1;
        panel.innerHTML = `<h2 id="description-glossary-title"></h2>
        <p data-glossary-definition role="status"></p>
        <div data-scene-note hidden><small>От переводчика</small><p></p></div>`;
        const title = panel.querySelector('h2');
        const definition = panel.querySelector('[data-glossary-definition]');
        title.textContent = data.ref ? button.textContent : 'От переводчика';
        definition.textContent = data.ref ? 'Загружаем…' : data.note;
        if (data.ref && data.note) {
            panel.querySelector('[data-scene-note]').hidden = false;
            panel.querySelector('[data-scene-note] p').textContent = data.note;
        }
        activeButton = button;
        document.body.appendChild(panel);
        dismiss = openGlossaryFlyout(panel, button, restoreFocus => {
            panel.remove();
            activeButton = null;
            if (restoreFocus && button.isConnected) button.focus({ preventScroll: true });
        }, false, true);
        if (!dismiss) return;
        panel.focus({ preventScroll: true });
        if (!data.ref) return;
        try {
            const reference = data.ref;
            const local = reference.startsWith('novel:');
            const response = local ? await apiRequest('getNovelGlossary', { id: novelReference })
                : await apiRequest('getCommonGlossary', { term_id: reference });
            if (!response.success) throw new Error(response.error);
            const term = local ? response.terms.find(entry => entry.term_id === reference.slice(6)) : response.terms[0];
            if (term?.term) title.innerHTML = renderGlossaryTermHeading(term);
            definition.textContent = term?.definition || 'Для этого термина пока нет пояснения.';
        } catch {
            definition.textContent = 'Не удалось загрузить пояснение.';
        }
    });
}

function toggleNovelDescription(button) {
    const expanded = button.getAttribute('aria-expanded') !== 'true';
    button.parentElement.querySelector('[data-description-preview]').hidden = expanded;
    document.getElementById(button.getAttribute('aria-controls')).hidden = !expanded;
    button.setAttribute('aria-expanded', String(expanded));
    button.querySelector('span').textContent = expanded ? 'Свернуть' : 'Развернуть';
    button.dispatchEvent(new Event('novel-description-toggle', { bubbles: true }));
    if (!expanded) button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function handleCoverError(img) {
    img.hidden = true;
    const fallback = img.nextElementSibling;
    if (fallback?.classList.contains('novel-cover-placeholder')) fallback.hidden = false;
    
    // Пробуем альтернативную ссылку если это Google Drive
    if (img.src.includes('googleusercontent.com')) {
        const fileId = img.src.split('/d/')[1];
        if (fileId) {
            // Пробуем другую форму ссылки
            const failedUrl = img.src;
            const alternativeUrl = `https://drive.google.com/thumbnail?id=${fileId}&sz=s1000`;
            setTimeout(() => {
                if (img.isConnected && img.src === failedUrl) img.src = alternativeUrl;
            }, 1000);
        }
    }
}

function handleCoverLoad(img) {
    img.hidden = false;
    const fallback = img.nextElementSibling;
    if (fallback?.classList.contains('novel-cover-placeholder')) fallback.hidden = true;
}

function setupResponsiveSidebar() {
    if (window.innerWidth > 768) return; // Только для мобильных
    
    const infoGrid = document.querySelector('.novel-info-grid');
    if (!infoGrid) return;
    
    // Превращаем в табы
    const cover = infoGrid.querySelector('.novel-cover-large');
    const info = infoGrid.querySelector('.novel-details-info');
    
    if (!cover || !info) return;
    
    const tabsContainer = document.createElement('div');
    tabsContainer.className = 'mobile-novel-tabs';
    tabsContainer.innerHTML = `
        <div class="tab-buttons">
            <button class="tab-btn active" data-tab="description">Описание</button>
            <button class="tab-btn" data-tab="info">Информация</button>
        </div>
        <div class="tab-content tab-content-description active">
            ${cover.innerHTML}
            ${info.querySelector('.novel-description')?.outerHTML || ''}
        </div>
        <div class="tab-content tab-content-info">
            ${info.innerHTML.replace(info.querySelector('.novel-description')?.outerHTML || '', '')}
        </div>
    `;
    
    infoGrid.replaceWith(tabsContainer);
    
    // Обработчики переключения табов
    tabsContainer.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', function() {
            const tab = this.dataset.tab;
            
            tabsContainer.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            tabsContainer.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
            
            this.classList.add('active');
            tabsContainer.querySelector(`.tab-content-${tab}`).classList.add('active');
        });
    });
}

function setupNovelForm() {
    const form = document.getElementById('novel-form');
    if (!form) return;
    form.addEventListener('submit', handleNovelSubmit);
    form.addEventListener('input', event => {
        const error = event.target.nextElementSibling;
        if (error?.id === 'novel-editor-field-error') clearNovelEditorError(error);
    });

    form.addEventListener('keydown', (e) => {
        // Если нажат Enter и активный элемент - не textarea
        if (e.key === 'Enter') {
            // И активный элемент НЕ textarea И НЕ поле ввода альт. названий
            if (e.target.tagName === 'INPUT' && e.target.id !== 'alt-title-input') {
                e.preventDefault(); // Отменяем отправку формы
            }
        }
    });
}

function fileToBase64(file, maxWidth = 800, quality = 0.8) {
    return new Promise((resolve, reject) => {
        if (!file.type.startsWith('image/')) {
            reject(new Error('Файл должен быть изображением'));
            return;
        }
        
        // Проверка размера (макс 10MB)
        if (file.size > 10 * 1024 * 1024) {
            reject(new Error('Файл слишком большой (макс 10MB)'));
            return;
        }
        
        const reader = new FileReader();
        
        reader.onload = (e) => {
            const img = new Image();
            
            img.onload = () => {
                // Сжимаем изображение
                const canvas = document.createElement('canvas');
                let width = img.width;
                let height = img.height;
                
                // Масштабируем если больше maxWidth
                if (width > maxWidth) {
                    height = (height * maxWidth) / width;
                    width = maxWidth;
                }
                
                canvas.width = width;
                canvas.height = height;
                
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                
                // Конвертируем в Base64 с сжатием
                const base64 = canvas.toDataURL('image/jpeg', quality);
                
                // Вычисляем размер после сжатия
                const sizeKB = Math.round((base64.length * 3) / 4 / 1024);
                console.log(`📸 Изображение сжато: ${Math.round(file.size / 1024)}KB → ${sizeKB}KB`);
                
                resolve(base64);
            };
            
            img.onerror = () => reject(new Error('Не удалось загрузить изображение'));
            img.src = e.target.result;
        };
        
        reader.onerror = () => reject(new Error('Ошибка чтения файла'));
        reader.readAsDataURL(file);
    });
}

async function loadCoverFromUrl(address) {
    let url;
    try { url = new URL(address); } catch { throw new Error('Укажите корректную ссылку на изображение'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('Укажите корректную ссылку на изображение');
    }
    let response;
    try {
        response = await fetch(url.href, { mode: 'cors', credentials: 'omit', signal: AbortSignal.timeout(15000) });
    } catch {
        throw new Error('Не удалось получить изображение по ссылке. Сохраните его и выберите как файл.');
    }
    if (!response.ok) throw new Error('Не удалось получить изображение. Сохраните его и выберите как файл.');
    const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(type)) throw new Error('Поддерживаются JPG, PNG, GIF и WebP');
    const max = 10 * 1024 * 1024;
    if (Number(response.headers.get('content-length')) > max) throw new Error('Файл слишком большой (макс 10 МБ)');
    if (!response.body) throw new Error('Не удалось прочитать изображение');
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > max) { await reader.cancel(); throw new Error('Файл слишком большой (макс 10 МБ)'); }
            chunks.push(value);
        }
    } finally { reader.releaseLock(); }
    if (!size) throw new Error('Изображение пустое');
    return new Blob(chunks, { type });
}

function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

async function handleNovelSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    if (form.canSubmitNovelDraft?.() === false || !validateNovelEditorForm(form)) return;

    if (STATE.isSubmittingNovel) {
        showToast('Подождите, идёт отправка...', 'warning');
        return;
    }

    STATE.isSubmittingNovel = true;
    showLoading(true, {
        variant: 'novel-editor',
        title: 'Сохраняем новеллу',
        description: 'Подготавливаем данные…',
        progress: true
    });

    const novelData = {};
    const formData = new FormData(form);
    formData.delete('novel-permission-role');
    if (formData.get('novel_id')) formData.delete('access_type');
    formData.forEach((value, key) => { novelData[key] = value; });

    if (!novelData.novel_id) novelData.access_type = form.elements.namedItem('access_type')?.value || 'private';
    const adultContent = form.querySelector('input[name=adult_content]');
    if (adultContent) novelData.adult_content = adultContent.checked;
    novelData.is_personal = form.querySelector('#is-personal-novel')?.checked || false;
    novelData.tags = Array.from(form.querySelectorAll('#tags-container input:checked'), tag => tag.value);

    delete novelData.cover_url;
    try {
        Object.assign(novelData, await form.prepareCovers?.());
        if (novelData.covers?.length && new Blob([JSON.stringify(novelData)]).size > 16 * 1024 * 1024 - 1024) {
            throw new Error('Добавьте часть обложек после первого сохранения.');
        }
    } catch (error) {
        showToast('Ошибка загрузки обложки: ' + error.message, 'error');
        STATE.isSubmittingNovel = false;
        showLoading(false);
        return;
    }

    try {
        updateProgress(60, 'Отправка на сервер...');
        const action = novelData.novel_id ? 'updateNovel' : 'createNovel';
        
        // Отправляем данные
        const response = await apiPostRequest(action, novelData);

        if (!response.success) throw new Error(response.error || 'Не удалось сохранить новеллу');
        form.clearNovelDraft?.();
        clearCache();
        const url = new URL(window.location.pathname, window.location.origin);
        if ((response.publication_required || response.publication_status === 'pending') && !novelData.novel_id) {
            url.search = new URLSearchParams({page:'edit-novel', id: response.novel_id, publication: response.desired_access_type || novelData.access_type || 'private'});
            window.location.assign(url.href);
            return;
        }
        const id = novelDetailsReference({
            novel_id: response.novel_id || novelData.novel_id,
            slug: response.slug,
            access_type: response.access_type ?? form.elements.namedItem('access_type')?.value
        });
        url.search = new URLSearchParams({ page: 'novel-details', id });
        window.location.assign(url.href);
    } catch (error) {
        // Этот блок теперь ловит абсолютно все ошибки: и сжатия, и ответа сервера.
        console.error('Ошибка сохранения:', error);
        showToast('❌ Ошибка: ' + error.message, 'error');
        STATE.isSubmittingNovel = false; // Снимаем блокировку кнопки
        showLoading(false); // Прячем оверлей загрузки
    }
}

async function checkNovelExists(title, author, excludeId = null) {
    const existing = STATE.novels.find(novel => 
        novel.title.toLowerCase().trim() === title.toLowerCase().trim() &&
        novel.author.toLowerCase().trim() === author.toLowerCase().trim() &&
        novel.novel_id !== excludeId
    );
    return !!existing;
}

function setupAltTitlesInput() {
    const hiddenInput = document.getElementById('novel-alt-titles');
    const container = document.getElementById('alt-titles-container');
    const inputField = document.getElementById('alt-title-input');

    if (!hiddenInput || !container || !inputField) return;

    // Заполняем контейнер плашками из скрытого поля при загрузке
    const initialTitles = hiddenInput.value.split('|').map(t => t.trim()).filter(Boolean);
    initialTitles.forEach(title => createAltTitleTag(title, container, hiddenInput));

    // Добавление по Enter
    inputField.addEventListener('keypress', function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            addAltTitleTag();
        }
    });
}

function addAltTitleTag() {
    const inputField = document.getElementById('alt-title-input');
    const container = document.getElementById('alt-titles-container');
    const hiddenInput = document.getElementById('novel-alt-titles');

    if (!inputField || !container || !hiddenInput) return;

    const value = inputField.value.trim();
    if (value) {
        // Проверяем на дубликат
        const currentTitles = hiddenInput.value.split('|').map(t => t.trim().toLowerCase());
        if (currentTitles.includes(value.toLowerCase())) {
            showToast('Такое название уже добавлено', 'warning');
            return;
        }

        createAltTitleTag(value, container, hiddenInput);
        inputField.value = ''; // Очищаем поле ввода
        updateHiddenAltTitlesInput(container, hiddenInput); // Обновляем скрытое поле
    }
}

function createAltTitleTag(value, container, hiddenInput) {
    const tag = document.createElement('span');
    tag.className = 'selected-tag alt-title-tag'; // Добавляем доп. класс для стилизации, если нужно
    tag.dataset.value = value;
    tag.innerHTML = `
        ${escapeHtml(value)}
        <button type="button" onclick="removeAltTitleTag(this)" class="remove-tag-btn">×</button>
    `;
    container.appendChild(tag);
}

function removeAltTitleTag(button) {
    const container = document.getElementById('alt-titles-container');
    const hiddenInput = document.getElementById('novel-alt-titles');
    button.parentElement.remove();
    if (container && hiddenInput) {
        updateHiddenAltTitlesInput(container, hiddenInput); // Обновляем скрытое поле
    }
}

function updateHiddenAltTitlesInput(container, hiddenInput) {
    const titles = Array.from(container.querySelectorAll('.selected-tag'))
        .map(tag => tag.dataset.value.trim()) // Собираем значения из data-атрибутов
        .filter(Boolean); // Убираем пустые
    hiddenInput.value = titles.join(' | '); // Соединяем через |
    hiddenInput.dispatchEvent(new Event('input', { bubbles: true }));
}

function handleDeleteNovel(novelId) {
    showConfirmModal(
        'Переместить новеллу в корзину?',
        'После этого страница новеллы станет недоступна читателям.',
        () => deleteNovel(novelId)
    );
}

async function deleteNovel(novelId, permanent = false) {
    const loadingTitle = permanent ? 'Полное удаление...' : 'Перемещение в корзину...';
    showLoading(true, { title: loadingTitle, variant: document.querySelector('.novel-editor-page') ? 'novel-editor' : undefined });
    
    try {
        const response = await apiPostRequest('deleteNovel', { 
            novelId: novelId, 
            permanent: permanent // Теперь флаг передается правильно
        });
        
        if (response.success) {
            showToast(permanent ? 'Новелла удалена навсегда' : 'Новелла перемещена в корзину', 'success');
            clearCache();
            setTimeout(() => navigateTo('catalog'), 1000);
        } else {
            throw new Error(response.error || 'Ошибка удаления');
        }
    } catch (error) {
        showToast('Не удалось удалить: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

function handleErrorNovelClick(novelId) {
    // Останавливаем стандартное поведение, если клик был по ссылке
    if (event) event.preventDefault();
    
    showConfirmModal(
        'Ошибка создания новеллы',
        'При создании этой новеллы произошла ошибка. Хотите удалить эту запись навсегда и попробовать снова?',
        () => {
            // Пользователь нажал "Да", удаляем ошибочную запись навсегда
            deleteNovel(novelId, true); // true означает перманентное удаление
        }
    );
}

const NOVEL_PERMISSION_ROLES = [
    { value: 'read', label: 'Читатель', description: 'Чтение новеллы и глав.', icon: 'book-open' },
    { value: 'edit', label: 'Редактор', description: 'Работа с новеллой и главами.', icon: 'edit' },
    { value: 'translate', label: 'Переводчик', description: 'Работа с новеллой и главами.', icon: 'file-text' }
];

function renderNovelPermissions(novelId, { canView, canGrant, canRevoke }) {
    const revokeBySearch = canRevoke && !canView;
    return `
        <section class="novel-permissions" aria-labelledby="novel-permissions-title" data-novel-id="${Number(novelId)}" data-can-revoke="${canRevoke}">
            <h2 id="novel-permissions-title">Персональный доступ</h2>
            ${canGrant || revokeBySearch ? `<div class="add-permission-form">
                <div class="form-group">
                    <label for="novel-permission-user">Пользователь</label>
                    <div class="novel-permission-search">
                        <span class="novel-permission-search-marker">${renderUiIcon('search')}${renderUiIcon('check')}</span>
                        <input type="search" id="novel-permission-user" class="form-input" placeholder="Ник"
                            autocomplete="off" spellcheck="false" maxlength="100">
                        <button type="button" class="novel-permission-clear" aria-label="Очистить поиск" hidden>
                            ${renderUiIcon('close')}
                        </button>
                    </div>
                </div>
                ${canGrant ? `<fieldset class="novel-permission-roles">
                    <legend>Роль в проекте</legend>
                    ${renderNovelAccessOptions('novel-permission-role', NOVEL_PERMISSION_ROLES, 'read')}
                </fieldset>` : ''}
                <div class="novel-permission-controls">
                    ${canGrant ? `<button type="button" class="btn novel-permission-grant" onclick="grantUserPermission(${Number(novelId)})" disabled>
                        ${renderUiIcon('shield')} Выдать доступ
                    </button>` : ''}
                    ${revokeBySearch ? `<button type="button" class="btn btn-secondary" data-revoke-selected>Отозвать доступ</button>` : ''}
                </div>
            </div>` : ''}
            ${canView ? `<div class="novel-permission-grants">
                <h3>Кому выдан доступ</h3>
                <div id="permissions-list" class="novel-permission-list" aria-live="polite"></div>
            </div>` : ''}
        </section>`;
}

function setupNovelPermissions(novelId) {
    const panel = document.querySelector('.novel-permissions');
    if (!panel) return;
    const search = panel.querySelector('#novel-permission-user');
    if (search) setupUserSearchAutocomplete(search, novelId);
    panel.querySelector('[data-revoke-selected]')?.addEventListener('click', () => {
        if (!search.dataset.userId) {
            showToast('Выберите пользователя из результатов поиска', 'warning');
            return;
        }
        revokeUserPermission(novelId, search.dataset.userId);
    });
    const list = panel.querySelector('#permissions-list');
    if (!list) return;
    let requested = false;
    return async () => {
        if (requested) return;
        requested = true;
        list.textContent = 'Загружаем доступы…';
        requested = await loadNovelPermissions(novelId);
    };
}

function setupUserSearchAutocomplete(searchInput, novelId) {
    const searchField = searchInput.parentElement;
    const clear = searchField.querySelector('.novel-permission-clear');
    const grant = searchField.closest('.add-permission-form').querySelector('.novel-permission-grant');

    let autocompleteList = null;
    let debounceTimer = null;
    let searchRevision = 0;

    const dismiss = () => {
        autocompleteList?.remove();
        autocompleteList = null;
    };

    const openResults = () => {
        dismiss();
        autocompleteList = document.createElement('div');
        autocompleteList.className = 'autocomplete-list';
        searchField.appendChild(autocompleteList);
        return autocompleteList;
    };

    const showSearchMessage = message => {
        const list = openResults();
        const status = document.createElement('p');
        status.className = 'novel-permission-search-empty';
        status.textContent = message;
        status.setAttribute('role', 'status');
        list.appendChild(status);
        return list;
    };

    function resetSearch() {
        searchRevision++;
        dismiss();
        clearTimeout(debounceTimer);
        searchField.classList.remove('is-searching');
    }

    searchInput.addEventListener('input', function() {
        const query = this.value.trim();
        resetSearch();
        const revision = searchRevision;
        delete this.dataset.userId;

        clear.hidden = !this.value;
        if (grant) grant.disabled = query.length < 2;
        if (query.length < 2) return;

        showSearchMessage('Ищем по нику…');
        searchField.classList.add('is-searching');

        const isCurrentSearch = () => revision === searchRevision && searchField.contains(document.activeElement);
        debounceTimer = setTimeout(async () => {
            try {
                const response = await apiRequest('searchUserForPermission', { query, novelId });
                if (!isCurrentSearch()) return;
                if (!response.success) throw new Error(response.error);

                if (response.users.length === 0) {
                    showSearchMessage('Такой ник не найден.');
                    return;
                }

                const list = openResults();
                const highlightQuery = query.toLocaleLowerCase('ru');
                response.users.forEach(user => {
                    const item = document.createElement('button');
                    item.type = 'button';
                    item.className = 'autocomplete-item';
                    item.innerHTML = `${renderNovelPermissionAvatar(user.username, user.avatar_url)}
                        <span class="autocomplete-title">${highlightMatch(user.username, highlightQuery)}</span>`;
                    item.addEventListener('click', () => {
                        searchInput.value = user.username;
                        searchInput.dataset.userId = user.user_id;
                        searchInput.focus();
                        dismiss();
                    });
                    list.appendChild(item);
                });

            } catch (error) {
                if (!isCurrentSearch()) return;
                console.error('Ошибка автодополнения пользователей:', error);
                const list = showSearchMessage('Подсказки временно недоступны.');
                const retry = document.createElement('button');
                retry.type = 'button';
                retry.className = 'btn btn-ghost novel-permission-search-retry';
                retry.textContent = 'Повторить поиск';
                retry.addEventListener('click', () => {
                    searchInput.focus();
                    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
                });
                list.appendChild(retry);
            } finally {
                if (revision === searchRevision) searchField.classList.remove('is-searching');
            }
        }, 140);
    });

    clear.addEventListener('click', () => {
        searchInput.focus();
        searchInput.value = '';
        searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    searchField.addEventListener('focusout', event => {
        if (!searchField.contains(event.relatedTarget)) resetSearch();
    });

    searchField.addEventListener('keydown', event => {
        if (!autocompleteList) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            searchInput.focus();
            resetSearch();
            return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            const items = Array.from(autocompleteList.querySelectorAll('button'));
            if (!items.length) return;
            const index = items.indexOf(event.target);
            const next = event.key === 'ArrowDown' ? Math.min(index + 1, items.length - 1) : index - 1;
            event.preventDefault();
            (items[next] || searchInput).focus();
        }
    });
}

function renderNovelPermissionAvatar(username, avatarUrl) {
    const symbol = renderUserAvatarSymbol(username, avatarUrl);
    let image = '';
    if (hasAvatarPhoto(avatarUrl)) {
        try {
            const url = new URL(avatarUrl);
            if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
                image = `<img src="${catalogAttribute(url.href)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"
                    onload="this.classList.add('is-loaded')">`;
            }
        } catch {
            // Некорректная ссылка оставляет буквенную заглушку.
        }
    }
    return `<span class="novel-permission-avatar" aria-hidden="true">${image}<span>${symbol}</span></span>`;
}

async function grantUserPermission(novelId) {
    const input = document.getElementById('novel-permission-user');
    const query = input.value.trim();
    const permission = document.querySelector('.novel-permission-roles input:checked').value;

    if (!query) {
        showToast('Введите ник пользователя', 'warning');
        return;
    }

    showLoading(true, { variant: 'novel-editor', title: 'Выдаём доступ' });
    try {
        let targetUserId = input.dataset.userId;
        if (!targetUserId) {
            const searchResponse = await apiRequest('searchUserForPermission', { query, novelId });
            if (!searchResponse.success) throw new Error(searchResponse.error);
            const normalized = query.toLowerCase();
            const matches = searchResponse.users.filter(user => user.username.toLowerCase() === normalized);
            if (matches.length !== 1) throw new Error('Выберите пользователя из подсказок или введите точный ник');
            targetUserId = matches[0].user_id;
        }

        const grantResponse = await apiPostRequest('grantPermission', {
            novelId,
            targetUserId,
            permission
        });

        if (!grantResponse.success) throw new Error(grantResponse.error);

        showToast('Доступ выдан', 'success');
        loadNovelPermissions(novelId);
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));

    } catch (error) {
        showToast('Ошибка: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

async function loadNovelPermissions(novelId) {
    const listContainer = document.getElementById('permissions-list');
    if (!listContainer || listContainer.closest('.novel-permissions').dataset.novelId !== String(novelId)) return false;
    try {
        const response = await apiRequest('getNovelPermissions', { novelId }, true);
        if (!response.success) throw new Error(response.error);
        if (!listContainer.isConnected) return false;

        if (response.permissions.length === 0) {
            listContainer.textContent = 'Пока никому не выдан доступ.';
            return true;
        }

        const canRevoke = listContainer.closest('.novel-permissions').dataset.canRevoke === 'true';
        listContainer.innerHTML = `<ul class="novel-permission-members">${response.permissions.map(p => `
            <li class="novel-permission-member">
                ${renderNovelPermissionAvatar(p.username, p.avatar_url)}
                <span class="novel-permission-identity">
                    <strong>${escapeHtml(p.username)}</strong>
                </span>
                <span class="novel-permission-role">${escapeHtml(NOVEL_PERMISSION_ROLES.find(role => role.value === p.permission)?.label || p.permission)}</span>
                ${canRevoke ? `<button type="button" class="btn btn-ghost" onclick="revokeUserPermission(${Number(novelId)}, ${Number(p.user_id)})"
                    aria-label="Отозвать доступ у ${catalogAttribute(p.username)}">Отозвать</button>` : ''}
            </li>`).join('')}</ul>`;
        return true;

    } catch (error) {
        listContainer.textContent = `Не удалось загрузить доступы. ${error.message}`;
        return false;
    }
}

async function revokeUserPermission(novelId, userId) {
    showConfirmModal('Отозвать доступ?', 'Вы уверены?', async () => {
        showLoading(true, { variant: 'novel-editor', title: 'Отзываем доступ' });
        try {
            const response = await apiPostRequest('revokePermission', { novelId, targetUserId: userId });
            if (!response.success) throw new Error(response.error);
            showToast('Доступ отозван', 'success');
            loadNovelPermissions(novelId);
        } catch (error) {
            showToast('Ошибка: ' + error.message, 'error');
        } finally {
            showLoading(false);
        }
    });
}

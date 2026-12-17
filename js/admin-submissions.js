const adminSubmissionTypes = {
    author: { label: 'Автор', plural: 'Авторы', icon: 'author-writing', permission: 'review_author_submissions' },
    tag: { label: 'Тег', plural: 'Теги', icon: 'bookmark', permission: 'review_tag_submissions' },
    glossary: { label: 'Термин глоссария', plural: 'Термины глоссария', short: 'Термины', icon: 'glossary-az', permission: 'review_glossary_submissions' },
    novel_publication: { label: 'Публикация новеллы', plural: 'Публикация новелл', icon: 'file-text', permission: 'review_novel_publication' },
    novel_request: { label: 'Предложение добавить новеллу', plural: 'Предложения добавить новеллу', icon: 'novel-spines', permission: 'review_other_submissions' },
    other: { label: 'Другое', plural: 'Другое', icon: 'comment', permission: 'review_other_submissions' }
};
const adminSubmissionGroups = { queue: 'К проверке', work: 'В работе', history: 'Архив' };
const adminSubmissionGroupIcons = { queue: 'file-text', work: 'edit', history: 'archive' };
const adminSubmissionsPageSize = 50;
const adminSubmissionStatuses = { pending: 'Ожидает проверки', waiting: 'Ждём ответа', reply: 'Есть ответ',
    approved: 'Одобрено', rejected: 'Отклонено', cancelled: 'Отозвано', revise: 'На доработке' };
const adminSubmissionDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', year: 'numeric' });
const adminSubmissionShortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });

function adminSubmissionType(row) {
    if (row.payload?.kind === 'glossary') return 'glossary';
    return Object.hasOwn(adminSubmissionTypes, row.submission_type) ? row.submission_type : 'other';
}

function adminSubmissionMessages(row) {
    return Array.isArray(row.payload?.messages) ? row.payload.messages : [];
}

function adminSubmissionLastAction(row) {
    return [adminSubmissionMessages(row).at(-1)?.at, row.updated_at, row.created_at]
        .find(timestamp => Number.isFinite(Date.parse(timestamp)));
}

function adminSubmissionStatus(row) {
    if (row.status !== 'pending') return row.status;
    const lastAction = adminSubmissionMessages(row).at(-1)?.action;
    return lastAction === 'question' ? 'waiting' : lastAction === 'reply' ? 'reply' : 'pending';
}

function isAdminSubmissionActionable(row) {
    return ['reply', 'pending'].includes(adminSubmissionStatus(row));
}

function adminSubmissionGroup(row) {
    if (row.status === 'revise') return row.publication_superseded ? 'history' : 'work';
    if (row.status !== 'pending') return 'history';
    const status = adminSubmissionStatus(row);
    return status === 'reply' || status === 'waiting' ? 'work' : 'queue';
}

function updateAdminSubmissionOverview(root, dashboard, rows) {
    if (!root?.isConnected) return;
    const actionable = rows?.filter(isAdminSubmissionActionable);
    const count = root.querySelector('.admin-overview-shortcut[data-admin-jump="submissions"] span');
    if (count) count.textContent = actionable?.length ?? '—';
    const list = root.querySelector('.admin-queue-list');
    if (!list) return;
    const attention = adminAttentionEntries(dashboard?.errorNovels || [], actionable || []);
    list.innerHTML = attention.length
        ? `<ul>${attention.map(adminAttentionMarkup).join('')}</ul>`
        : `<p class="admin-overview-empty">${actionable && dashboard ? 'Новых задач нет.' : 'Не удалось загрузить задачи.'}</p>`;
}

// External SVG references can render a blank frame when their fragment changes.
// Keep the small set of changing glyphs in the document, from the shared sprite.
let adminSubmissionSprite;
function loadAdminSubmissionSprite() {
    const glyphs = new Set([...Object.values(adminSubmissionGroupIcons), ...Object.values(adminSubmissionTypes).map(type => type.icon)]);
    const ns = "http://www.w3.org/2000/svg";
    const sprite = document.createElementNS(ns, "svg");
    sprite.setAttribute("aria-hidden", "true");
    sprite.setAttribute("width", "0");
    sprite.setAttribute("height", "0");
    sprite.style.position = "absolute";
    const attrs = new Set(["d", "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r",
        "fill", "stroke-width", "stroke-linecap", "stroke-linejoin"]);
    function copyGeometry(part) {
        if (!["g", "path", "rect", "circle"].includes(part.localName)) return null;
        const geometry = document.createElementNS(ns, part.localName);
        for (const { name, value } of part.attributes) if (attrs.has(name)) geometry.setAttribute(name, value);
        for (const child of part.children) {
            const safe = copyGeometry(child);
            if (safe) geometry.append(safe);
        }
        return geometry;
    }
    return fetch("assets/icons.svg?v=20261210-submission-tab-icons").then(response => {
        if (!response.ok) throw new Error("Icon sprite unavailable");
        return response.text();
    }).then(xml => {
        const source = new DOMParser().parseFromString(xml, "image/svg+xml");
        const ids = new Map();
        for (const name of glyphs) {
            const shape = source.getElementById("icon-" + name);
            if (shape?.localName !== "symbol" || !shape.children.length) continue;
            const symbol = document.createElementNS(ns, "symbol");
            const id = "submission-glyph-" + name;
            symbol.setAttribute("id", id);
            symbol.setAttribute("viewBox", shape.getAttribute("viewBox") || "0 0 24 24");
            for (const part of shape.children) {
                const geometry = copyGeometry(part);
                if (geometry) symbol.append(geometry);
            }
            if (!symbol.children.length) continue;
            sprite.append(symbol);
            ids.set(name, "#" + id);
        }
        document.body.append(sprite);
        return ids;
    });
}

function setupAdminSubmissions(root, pending, users, updateOverview) {
    let localIcons = new Map();
    let revising = null;
    const categoryIcon = name => renderUiIcon(name).replace(/href="[^"]+"/, match => {
        const href = localIcons.get(name);
        return href ? 'href="' + href + '"' : match;
    });
    adminSubmissionSprite ??= loadAdminSubmissionSprite().catch(() => {
        adminSubmissionSprite = null;
        return new Map();
    });
    adminSubmissionSprite.then(icons => {
        localIcons = icons;
        if (!root.isConnected) return;
        root.querySelectorAll("use").forEach(use => {
            const name = use.getAttribute("href")?.split("#icon-")[1];
            if (icons.has(name)) use.setAttribute("href", icons.get(name));
        });
    });
    root.classList.add('admin-submissions');
    root.innerHTML = `
        <div class="admin-submissions-toolbar">
            <nav class="admin-submissions-groups" aria-label="Состояние заявки"></nav>
            <div class="admin-submissions-tools">
                <label class="admin-submission-search">
                    ${renderUiIcon('search')}
                    <input type="search" aria-label="Поиск заявок" placeholder="Поиск">
                </label>
                <label class="admin-submission-select">
                    <select aria-label="Категория заявок">
                        <option value="">Все категории</option>
                        ${Object.entries(adminSubmissionTypes).map(([type, info]) => `<option value="${type}">${info.plural}</option>`).join('')}
                    </select>
                    <span class="admin-submission-select-label" aria-hidden="true">
                        <span data-category-caption>Все категории</span>
                        <span class="admin-submission-select-measure" data-category-measure></span>
                    </span>
                    ${renderUiIcon('chevron-down')}
                    <svg class="ui-icon" aria-hidden="true" focusable="false"><use href="assets/icons.svg?v=20261210-category-filter#icon-category-filter"></use></svg>
                </label>
            </div>
        </div>
        <div class="admin-submissions-layout">
            <div class="admin-submission-queue">
                <ul class="admin-submission-list" tabindex="0" aria-label="Список заявок"></ul>
                <nav class="admin-submission-pages" aria-label="Страницы заявок" hidden>
                    <button type="button" data-submission-page="-1" aria-label="Предыдущая страница">${renderUiIcon('chevron-down')}</button>
                    <span role="status"></span>
                    <button type="button" data-submission-page="1" aria-label="Следующая страница">${renderUiIcon('chevron-down')}</button>
                </nav>
            </div>
            <p class="admin-submission-history-empty" role="status" hidden></p>
            <div class="admin-submission-loader" role="status" hidden>
                <span class="visually-hidden">Загружаем заявки…</span>
                <span class="admin-submission-loader-marks" aria-hidden="true"><i></i><i></i><i></i></span>
            </div>
            <section class="admin-submission-detail" aria-label="Содержание заявки"></section>
        </div>
        <p class="visually-hidden" data-submission-live role="status"></p>`;
    const groups = root.querySelector('.admin-submissions-groups');
    const search = root.querySelector('input[type=search]');
    const category = root.querySelector('select');
    const categoryLabel = root.querySelector('.admin-submission-select-label');
    const categoryCaption = categoryLabel.querySelector('[data-category-caption]');
    const categoryMeasure = categoryLabel.querySelector('[data-category-measure]');
    function drawCategoryLabel() {
        const full = category.selectedOptions[0]?.textContent || 'Все категории';
        const short = category.value ? adminSubmissionTypes[category.value]?.short : 'Все';
        if (categoryMeasure.textContent !== full) categoryMeasure.textContent = full;
        const text = short && categoryMeasure.getBoundingClientRect().width > categoryLabel.clientWidth ? short : full;
        if (categoryCaption.textContent !== text) categoryCaption.textContent = text;
    }
    const categoryObserver = new ResizeObserver(drawCategoryLabel);
    categoryObserver.observe(categoryLabel);
    categoryObserver.observe(categoryMeasure);
    const layout = root.querySelector('.admin-submissions-layout');
    const queue = root.querySelector('.admin-submission-queue');
    const list = queue.querySelector('.admin-submission-list');
    const pages = root.querySelector('.admin-submission-pages');
    const previous = pages.querySelector('[data-submission-page="-1"]');
    const next = pages.querySelector('[data-submission-page="1"]');
    const pageLabel = pages.querySelector('[role="status"]');
    const detail = root.querySelector('.admin-submission-detail');
    const emptyHistory = root.querySelector('.admin-submission-history-empty');
    const loader = root.querySelector('.admin-submission-loader');
    const live = root.querySelector('[data-submission-live]');
    const compact = matchMedia('(max-width: 680px)');
    const prior = history.state?.adminSubmissions;
    let linkedId = new URLSearchParams(location.search).get('submission');
    const names = new Map((users || []).filter(user => user.username).map(user => [String(user.user_id), user.username]));
    const senderLookups = new Map();
    const drafts = new Map();
    const saving = new Set();
    const problems = new Map();
    pending = pending?.filter(row => !row.publication_superseded);
    let historyRows = null;
    const legacyWaiting = prior?.group === 'waiting';
    let group = legacyWaiting ? 'work' : Object.hasOwn(adminSubmissionGroups, prior?.group) ? prior.group : 'queue';
    let pageIndex = Number.isSafeInteger(prior?.pageIndex) ? Math.max(0, prior.pageIndex) : 0;
    let selected = prior?.selected ?? null;
    let mobileDetail = Boolean(prior?.mobileDetail);
    let composing = null;
    let rejecting = null;
    let loading = false;
    let scrolls = prior?.listPosition || { top: prior?.top || 0, list: prior?.list || 0 };
    search.value = prior?.search || '';
    category.value = prior?.category || '';
    if (legacyWaiting && selected && !linkedId) {
        const previousRow = visibleRows(groupRows('work') || []).findIndex(row => rowId(row) === selected);
        pageIndex = previousRow < 0 ? 0 : Math.floor(previousRow / adminSubmissionsPageSize);
    }
    if (linkedId) {
        const row = pending?.find(item => rowId(item) === linkedId);
        group = row ? adminSubmissionGroup(row) : 'history';
        category.value = '';
        search.value = '';
    }

    function rowId(row) { return String(row.submission_id); }

    function remember() {
        const state = history.state;
        const route = readPageRoute(new URLSearchParams(location.search));
        if (!root.isConnected || route.page !== 'admin' ||
            root.closest('.admin-content')?.dataset.activeSection !== 'submissions') return;
        history.replaceState({ ...state, page: route.page, params: route.params, adminSubmissions: { group, pageIndex, selected, mobileDetail,
            search: search.value, category: category.value, top: window.scrollY, list: list.scrollTop, listPosition: scrolls } }, '');
    }

    function groupRows(key) {
        const rows = key === 'history' ? historyRows : pending;
        if (!rows) return null;
        const result = rows.filter(row => adminSubmissionGroup(row) === key);
        if (key === 'work') result.sort((a, b) => (Date.parse(adminSubmissionLastAction(b)) || 0) - (Date.parse(adminSubmissionLastAction(a)) || 0));
        return result;
    }

    function visibleRows(rows) {
        const query = search.value.trim().toLocaleLowerCase('ru');
        return rows.filter(row => (!category.value || adminSubmissionType(row) === category.value) &&
            (!query || [row.title, ...submissionAliases(row)].some(value => String(value || '').toLocaleLowerCase('ru').includes(query))));
    }

    function submissionAliases(row) {
        return Array.isArray(row.payload?.aliases) ? row.payload.aliases : [];
    }

    let endSlide = null;
    function setVisualState(open, animate = false) {
        const wasOpen = root.classList.contains('has-mobile-detail');
        if (wasOpen === open) return;
        endSlide?.();
        const shouldSlide = animate && compact.matches && !matchMedia('(prefers-reduced-motion: reduce)').matches
            && typeof layout.animate === 'function' && !root.hidden;
        if (!shouldSlide) {
            root.classList.toggle('has-mobile-detail', open);
            return;
        }
        const incoming = open ? detail : queue;
        const outgoing = open ? queue : detail;
        const direction = open ? 1 : -1;
        layout.classList.add('is-sliding');
        outgoing.classList.add('is-slide-out');
        outgoing.inert = true;
        root.classList.toggle('has-mobile-detail', open);
        const offset = (position) => ({ transform: `translateX(${100 * position}%)` });
        const timing = { duration: 260, easing: 'cubic-bezier(.25, .75, .3, 1)', fill: 'both' };
        const animations = [incoming.animate([offset(direction), offset(0)], timing),
            outgoing.animate([offset(0), offset(-direction)], timing)];
        const finish = () => {
            if (endSlide !== finish) return;
            endSlide = null;
            outgoing.classList.remove('is-slide-out');
            outgoing.inert = false;
            layout.classList.remove('is-sliding');
            animations.forEach(animation => animation.cancel());
        };
        endSlide = finish;
        Promise.allSettled(animations.map(animation => animation.finished)).then(finish);
    }

    function dateMarkup(value, short = false) {
        const time = new Date(value);
        if (!value || !Number.isFinite(time.getTime())) return '';
        const formatter = short && time.getFullYear() === new Date().getFullYear() ? adminSubmissionShortDate : adminSubmissionDate;
        return `<time datetime="${time.toISOString()}">${formatter.format(time)}</time>`;
    }

    function senderMarkup(row) {
        if (row.created_by == null) return '—';
        const id = String(row.created_by);
        return `<a href="?page=creator&amp;id=${encodeURIComponent(id)}" data-submission-sender="${catalogAttribute(id)}"
            onclick="handleLinkClick(event)">${escapeHtml(names.get(id) || `Пользователь #${id}`)}</a>`;
    }

    function loadSender(row) {
        const id = row.created_by == null ? '' : String(row.created_by);
        if (!id || names.has(id)) return;
        if (!senderLookups.has(id)) senderLookups.set(id, apiRequest('getUserPublicProfile', { userId: id })
            .then(result => result?.success && result.user?.username).catch(() => null));
        senderLookups.get(id).then(name => {
            if (!name || !root.isConnected) return;
            names.set(id, name);
            const link = detail.querySelector('[data-submission-sender]');
            if (link?.dataset.submissionSender === id) link.textContent = name;
        });
    }

    function rowMarkup(row) {
        const type = adminSubmissionTypes[adminSubmissionType(row)];
        const status = adminSubmissionStatus(row);
        const date = group === 'history' ? row.reviewed_at || row.updated_at : adminSubmissionLastAction(row);
        return `<li><button type="button" class="admin-submission-row" data-submission-id="${catalogAttribute(rowId(row))}"
            aria-current="${rowId(row) === selected}" aria-controls="admin-submission-current">
            ${categoryIcon(type.icon)}
            <span class="admin-submission-row-content"><strong>${escapeHtml(row.title || 'Заявка')}</strong><span class="admin-submission-row-meta"><small>${type === adminSubmissionTypes.glossary ? 'Термин<span class="visually-hidden"> глоссария</span>' : type.label}</small>
                <span class="admin-submission-row-status submission-status-${catalogAttribute(status)}">${status === 'pending' ? '<span class="admin-submission-status-full">Ожидает проверки</span><span class="admin-submission-status-short">К проверке</span>' : adminSubmissionStatuses[status] || 'Закрыта'}</span></span>
            </span>
            <span class="admin-submission-row-date">${dateMarkup(date || row.created_at, true)}</span>
        </button></li>`;
    }

    // Keep mounted SVGs when the workspace changes. Remounting an external <use>
    // can leave an empty frame before Chromium paints its glyph again.
    function syncSubmissionNode(node, next) {
        if (node.nodeType !== next.nodeType || node.nodeName !== next.nodeName || node.id !== next.id) {
            node.replaceWith(next.cloneNode(true));
            return;
        }
        if (node.nodeType === Node.TEXT_NODE) {
            if (node.data !== next.data) node.data = next.data;
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        for (const { name } of [...node.attributes]) if (!next.hasAttribute(name)) node.removeAttribute(name);
        for (const { name, value } of next.attributes) if (node.getAttribute(name) !== value) node.setAttribute(name, value);
        if (node instanceof HTMLTextAreaElement) {
            if (node.defaultValue !== next.defaultValue) node.defaultValue = next.defaultValue;
            if (node.value !== next.value) node.value = next.value;
            return;
        }
        const children = [...node.childNodes];
        next.childNodes.forEach((child, index) => {
            if (children[index]) syncSubmissionNode(children[index], child);
            else node.append(child.cloneNode(true));
        });
        children.slice(next.childNodes.length).forEach(child => child.remove());
    }

    function drawDetail(row) {
        const typeKey = adminSubmissionType(row);
        const type = adminSubmissionTypes[typeKey];
        const status = adminSubmissionStatus(row);
        const isPublication = typeKey === 'novel_publication';
        const snapshot = row.payload?.snapshot || {};
        const canReview = row.status === 'pending' && (!isPublication || String(row.created_by) !== String(STATE.currentUser?.user_id)) && (typeKey === 'glossary'
            ? hasUserPermission(type.permission, hasUserPermission('manage_common_glossary'))
            : hasUserPermission(type.permission));
        const glossaryId = row.payload?.request_id;
        const canAsk = canReview && !isPublication && (typeKey !== 'glossary' || Boolean(glossaryId));
        const actionsDisabled = loading || saving.has(rowId(row));
        const disabled = actionsDisabled ? ' disabled' : '';
        const aliases = submissionAliases(row);
        const messages = adminSubmissionMessages(row);
        const messagesWithText = messages.filter(message => typeof message?.text === 'string' && message.text.trim());
        const isComposing = composing === rowId(row);
        const isRejecting = rejecting === rowId(row);
        const isProposal = (typeKey === 'novel_request' && row.payload?.kind === 'novel_suggestion') ||
            (typeKey === 'other' && row.payload?.kind === 'other_suggestion');
        const canDecide = canReview && (isPublication || isProposal || ['author', 'tag'].includes(typeKey));
        const problem = problems.get(rowId(row));
        const messageLabel = { question: 'Модератор', reply: 'Отправитель', approved: 'Одобрено', rejected: 'Отклонено' };
        let relatedLink = '';
        if (canReview && typeKey === 'glossary' && glossaryId) {
            relatedLink = `<a class="admin-submission-action is-primary" href="?page=glossary-request&amp;id=${encodeURIComponent(glossaryId)}"
                onclick="handleLinkClick(event)">Рассмотреть термин</a>`;
        } else if (row.result_entity_type === 'author' && row.result_entity_id != null) {
            relatedLink = `<a href="${getAuthorHref({id: row.result_entity_id, name: row.title})}" onclick="handleLinkClick(event)">Карточка автора</a>`;
        } else if (row.result_entity_type === 'glossary_term' && row.result_entity_id != null) {
            relatedLink = `<a href="?page=glossary&amp;term=${encodeURIComponent(row.result_entity_id)}" onclick="handleLinkClick(event)">Статья глоссария</a>`;
        }
        const reviewCover = isPublication && Array.isArray(snapshot.cover_urls) && snapshot.cover_urls[0];
        const coverSrc = typeof reviewCover === 'string' && /^https?:\/\//i.test(reviewCover) ? reviewCover : '';
        const sameRow = detail.dataset.submissionCurrent === rowId(row);
        detail.dataset.submissionCurrent = rowId(row);
        const byline = `<span class="visually-hidden">Отправитель </span>${senderMarkup(row)}
            ${row.created_at ? ' · ' + dateMarkup(row.created_at, true) : ''}`;
        const markup = `<article id="admin-submission-current" aria-labelledby="admin-submission-title">
            <div class="admin-submission-reading" tabindex="0" role="region" aria-labelledby="admin-submission-title">
            <header class="admin-submission-heading">
            <button type="button" class="admin-submission-action admin-submission-back" data-submission-action="back" aria-label="К списку">
                ${renderUiIcon('chevron-down')}
            </button>
                <div class="admin-submission-names">
                    <div class="admin-submission-title-line"><h3 id="admin-submission-title" tabindex="-1">${isPublication && row.publication_novel_id
                        ? projectLink('novel-details', { id: row.publication_novel_id }, escapeHtml(row.title || 'Заявка'), 'submission-novel-link')
                        : escapeHtml(row.title || 'Заявка')}</h3>${row.submission_id == null ? '' : `<span class="admin-submission-number"><span class="visually-hidden">Номер заявки </span>№${escapeHtml(String(row.publication_id ?? rowId(row)))}</span>`}</div>
                    ${aliases.length ? `<p class="admin-submission-aliases"><span>Другие имена</span> <bdi>${escapeHtml(aliases.join(' · '))}</bdi></p>` : ''}
                </div>
                <div class="admin-submission-context">
                    <div class="admin-submission-kicker">
                        <div class="admin-submission-meta"><span class="admin-submission-kind">${categoryIcon(type.icon)}${type.label}</span>
                        <span class="admin-submission-status submission-status-${catalogAttribute(status)}">${adminSubmissionStatuses[status] || 'Закрыта'}</span></div>
                    </div>
                </div>
            </header>
            ${coverSrc ? `<p><img src="${catalogAttribute(coverSrc)}" alt="Обложка сохранённой версии" referrerpolicy="no-referrer" loading="lazy" width="84"></p>` : ''}
            ${isPublication ? `<p class="admin-submission-field"><span>После одобрения</span> ${escapeHtml(getAccessLabel(row.payload?.access_type))}</p>
                ${[['Автор', snapshot.authors?.map(author => author.name).filter(Boolean).join(' · '), true], ['Источник и ссылки', snapshot.additional_links, true], ['Тип', snapshot.novel_type], ['Язык оригинала', snapshot.language], ['Год', snapshot.year], ['Эра', snapshot.era], ['Тип отношений', snapshot.orientation], ['Перспектива', snapshot.perspective], ['Другие названия', snapshot.alt_titles]].filter(([, value]) => value).map(([label, value, copyable]) => `<p class="admin-submission-field"><span>${label}</span> ${copyable ? `<bdi class="admin-submission-copy-value">${escapeHtml(String(value))}</bdi>` : escapeHtml(String(value))}</p>`).join('')}
                ${row.payload?.previous_snapshot ? `<details class="admin-submission-field"><summary>Изменения с прошлой версии</summary>${Object.entries(snapshot).filter(([key, value]) => ['title','author','description','original_url','source_url','orientation','era','perspective','year','alt_titles','access_type','cover_url'].includes(key) && JSON.stringify(row.payload.previous_snapshot[key]) !== JSON.stringify(value)).map(([key]) => `<p>${escapeHtml(({title:'Название',author:'Автор',description:'Описание',original_url:'Источник',source_url:'Источник',orientation:'Тип отношений',era:'Эра',perspective:'Перспектива',year:'Год',alt_titles:'Другие названия',access_type:'Видимость',cover_url:'Обложка'})[key])}</p>`).join('') || '<p>В карточке нет изменений.</p>'}</details>` : ''}
                ${row.payload?.duplicates?.length ? `<p class="admin-submission-field"><span>Похожие новеллы</span> ${escapeHtml(row.payload.duplicates.map(item => item.title).join(' · '))}</p>` : ''}` : ''}
            ${row.payload?.original_language ? `<p class="admin-submission-field"><span>Язык оригинала</span> ${escapeHtml(row.payload.original_language)}</p>` : ''}
            ${typeKey === 'novel_request' && isProposal ? '<p class="admin-submission-field">Предложение добавить новеллу. Одобрение не публикует её.</p>' : ''}
            ${row.body ? `<blockquote class="admin-submission-body admin-submission-quote" aria-label="Текст заявки">${escapeHtml(row.body)}</blockquote>` : ''}
            ${messagesWithText.length ? `<section class="admin-submission-thread" aria-label="Переписка по заявке">
                ${messagesWithText.map(message => `<div><p><strong>${messageLabel[message.action] || 'Сообщение'}</strong> ${dateMarkup(message.at, true)}</p>
                    <p class="admin-submission-message">${escapeHtml(message.text)}</p></div>`).join('')}
                </section>` : ''}
            ${row.review_comment && !messagesWithText.some(message => message.text === row.review_comment)
                ? `<p class="admin-submission-body">${escapeHtml(row.review_comment)}</p>` : ''}
            </div>
            <p class="admin-submission-byline">${byline}</p>
            ${canAsk || canDecide || relatedLink || problem ? '<div class="admin-submission-controls">' : ''}
            ${problem ? `<p class="admin-submission-problem" role="alert">${escapeHtml(problem)}
                <button type="button" class="admin-submission-action" data-submission-action="refresh">Обновить заявки</button></p>` : ''}
            ${canAsk ? `<form id="admin-submission-compose" ${isComposing ? '' : 'hidden'}>
                <label for="admin-submission-question">Вопрос отправителю</label>
                <textarea class="form-textarea" id="admin-submission-question" name="question" required rows="3" maxlength="2000"${disabled}>${escapeHtml(drafts.get(rowId(row)) || '')}</textarea>
                <button type="submit" class="admin-submission-action is-primary"${disabled}>Отправить вопрос</button>
            </form>` : ''}
            ${canDecide ? `<form id="admin-submission-reject" class="admin-submission-reject" ${isRejecting ? '' : 'hidden'}>
                <label for="admin-submission-reason">${isPublication ? 'Причина отказа' : 'Причина отказа <span>необязательно</span>'}</label>
                <textarea class="form-textarea" id="admin-submission-reason" name="reason" rows="2" maxlength="2000"${isPublication ? ' required' : ''}${disabled}>${escapeHtml(drafts.get(rowId(row) + ':reason') || '')}</textarea>
                <div class="admin-submission-reject-actions">
                    <button type="button" class="admin-submission-action" data-submission-action="cancel-reject"${disabled}>Отмена</button>
                    <button type="submit" class="admin-submission-action is-danger is-confirm"${disabled}>Подтвердить отказ</button>
                </div>
            </form>` : ''}
            ${isPublication && canReview ? `<form id="admin-publication-revise" class="admin-submission-reject" ${revising === rowId(row) ? '' : 'hidden'}>
                <label for="admin-publication-note">Что нужно исправить?</label>
                <textarea class="form-textarea" id="admin-publication-note" name="revision_note" rows="3" maxlength="2000" required${disabled}>${escapeHtml(drafts.get(rowId(row) + ':revise') || '')}</textarea>
                <button type="submit" class="admin-submission-action is-primary"${disabled}>Вернуть на доработку</button>
            </form>` : ''}
            ${canAsk || canDecide || relatedLink ? `<div class="admin-submission-actions">
                ${isPublication && canReview ? `<button type="button" class="admin-submission-action" data-submission-action="revise" aria-controls="admin-publication-revise" aria-expanded="${revising === rowId(row)}"${disabled}>На доработку</button>` : ''}
                ${canAsk ? `<button type="button" class="admin-submission-action" data-submission-action="compose"
                    aria-expanded="${isComposing}" aria-controls="admin-submission-compose"${disabled}>${categoryIcon('comment')} Уточнить</button>` : ''}
                ${relatedLink}
                ${canDecide ? `
                    <button type="button" class="admin-submission-action is-danger" data-submission-action="reject" aria-controls="admin-submission-reject" aria-expanded="${isRejecting}"${disabled}>Отклонить</button>
                    <button type="button" class="admin-submission-action is-primary" data-submission-action="approved"${disabled}>${renderUiIcon('check')} ${isPublication && row.payload?.access_type !== 'private' ? 'Одобрить и опубликовать' : 'Одобрить'}</button>` : ''}
                </div>` : ''}
            ${canAsk || canDecide || relatedLink || problem ? '</div>' : ''}
        </article>`;
        const current = detail.firstElementChild;
        if (current) {
            const template = document.createElement('template');
            template.innerHTML = markup;
            syncSubmissionNode(current, template.content.firstElementChild);
        } else detail.innerHTML = markup;
        if (!sameRow) {
            detail.querySelector('article').scrollTop = 0;
            detail.querySelector('.admin-submission-reading').scrollTop = 0;
            const controls = detail.querySelector('.admin-submission-controls');
            if (controls) controls.scrollTop = 0;
        }
        loadSender(row);
    }

    function updateSubmissionContents(container, markup) {
        if (!container.hasChildNodes()) {
            container.innerHTML = markup;
            return;
        }
        const next = container.cloneNode(false);
        next.innerHTML = markup;
        syncSubmissionNode(container, next);
    }

    function drawGroups() {
        const markup = Object.entries(adminSubmissionGroups).map(([key, label]) => {
            const rows = groupRows(key);
            const count = rows && visibleRows(rows).length;
            return `<button type="button" data-submission-group="${key}" aria-pressed="${key === group}"
                aria-label="${label}${count == null ? '' : ', ' + count}">
                ${categoryIcon(adminSubmissionGroupIcons[key])}
                <span class="admin-submission-group-text"><span class="admin-submission-group-label">${label}</span>
                ${count == null ? '' : `<span class="admin-submission-group-count">${count}</span>`}</span></button>`;
        }).join('');
        updateSubmissionContents(groups, markup);
    }

    function draw({ keepSelection = true } = {}) {
        const rows = groupRows(group);
        const oldScroll = list.scrollTop;
        emptyHistory.hidden = true;
        loader.hidden = Boolean(rows) || !loading;
        pages.hidden = true;
        if (!rows) {
            setVisualState(false);
            detail.replaceChildren();
            const markup = loading ? '' : `<li class="admin-submission-empty"><p>Не удалось загрузить заявки.</p>
                    <button type="button" class="admin-submission-action" data-submission-action="refresh">Повторить</button></li>`;
            updateSubmissionContents(list, markup);
            return;
        }
        const items = visibleRows(rows);
        const pageCount = Math.max(1, Math.ceil(items.length / adminSubmissionsPageSize));
        if (linkedId) {
            const target = items.findIndex(row => rowId(row) === linkedId);
            if (target >= 0) {
                selected = linkedId;
                pageIndex = Math.floor(target / adminSubmissionsPageSize);
                mobileDetail = true;
            } else live.textContent = 'Заявка недоступна.';
            linkedId = null;
        }
        pageIndex = Math.min(pageIndex, pageCount - 1);
        const start = pageIndex * adminSubmissionsPageSize;
        const pageRows = items.slice(start, start + adminSubmissionsPageSize);
        const active = (keepSelection && pageRows.find(row => rowId(row) === selected)) || pageRows[0];
        selected = active ? rowId(active) : null;
        if (!active) {
            setVisualState(false);
            detail.replaceChildren();
            const filtered = Boolean(search.value.trim() || category.value);
            if (!filtered && group === 'history') {
                if (emptyHistory.textContent !== 'Рассмотренных заявок пока нет.') emptyHistory.textContent = 'Рассмотренных заявок пока нет.';
                emptyHistory.hidden = false;
                updateSubmissionContents(list, '');
                return;
            }
            const empty = filtered ? 'Ничего не нашлось'
                : { queue: 'Нет новых заявок.', work: 'Заявок в работе пока нет.' }[group];
            const markup = filtered ? `<li class="admin-submission-empty admin-submission-empty-centered admin-submission-no-matches">
                <span class="admin-submission-empty-icon" aria-hidden="true">${renderUiIcon('search')}</span>
                <strong>${empty}</strong><span>Измени запрос или выбери другую категорию.</span>
                <button type="button" class="admin-submission-action" data-submission-action="reset-filters">Сбросить фильтры</button>
            </li>` : `<li class="admin-submission-empty admin-submission-empty-centered">${empty}</li>`;
            updateSubmissionContents(list, markup);
            return;
        }
        updateSubmissionContents(list, pageRows.map(rowMarkup).join(''));
        list.scrollTop = oldScroll;
        pages.hidden = pageCount === 1;
        previous.disabled = pageIndex === 0;
        next.disabled = pageIndex === pageCount - 1;
        pageLabel.textContent = `${pageIndex + 1} из ${pageCount}`;
        setVisualState(mobileDetail);
        drawDetail(active);
    }

    async function refresh({ retry = false, restoreScroll = false } = {}) {
        if (loading || saving.size) return;
        const historyShown = group === 'history';
        loading = true;
        draw();
        try {
            const data = await apiRequest('getSubmissions', { status: historyShown ? 'all' : 'pending' }, true);
            if (!data?.success || !Array.isArray(data.submissions)) throw new Error('Заявки недоступны.');
            const all = [...data.submissions, ...novelPublicationRequests(data.publications)];
            pending = all.filter(row => adminSubmissionGroup(row) !== 'history');
            const linked = linkedId && all.find(row => rowId(row) === linkedId);
            if (linked) group = adminSubmissionGroup(linked);
            if (historyShown) {
                historyRows = all.filter(row => adminSubmissionGroup(row) === 'history')
                    .sort((a, b) => Date.parse(b.reviewed_at || b.updated_at || b.created_at) - Date.parse(a.reviewed_at || a.updated_at || a.created_at));
            }
            problems.clear();
            updateOverview(pending);
        } catch {
            if (groupRows(group)) live.textContent = 'Не удалось обновить заявки.';
        } finally {
            loading = false;
            if (!root.isConnected) return;
            const groupFocused = groups.contains(document.activeElement);
            drawGroups();
            draw();
            if (groupFocused) groups.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
            if (retry) {
                const retryButton = list.querySelector('[data-submission-action="refresh"]');
                if (retryButton) retryButton.focus({ preventScroll: true });
                else focusRow();
            }
            if (restoreScroll && group === 'history' && !root.hidden) {
                list.scrollTop = prior.list;
                window.scrollTo({ top: prior.top, behavior: 'instant' });
            }
            if (group === 'history' && !historyShown && !historyRows) refresh();
        }
    }

    function focusRow(id = selected) {
        const button = [...list.querySelectorAll('[data-submission-id]')].find(el => el.dataset.submissionId === id);
        (button || groups.querySelector('[aria-pressed="true"]'))?.focus({ preventScroll: true });
        return button;
    }

    function scrollToList() {
        requestAnimationFrame(() => {
            list.scrollTop = scrolls.list;
            if (compact.matches) window.scrollTo({ top: scrolls.top, behavior: 'instant' });
            focusRow();
            remember();
        });
    }

    function select(id) {
        const row = groupRows(group)?.find(item => rowId(item) === id);
        if (!row) return;
        selected = id;
        scrolls = { top: window.scrollY, list: list.scrollTop };
        mobileDetail = true;
        setVisualState(true, true);
        list.querySelectorAll('[data-submission-id]').forEach(button => {
            const active = String(button.dataset.submissionId === id);
            if (button.getAttribute('aria-current') !== active) button.setAttribute('aria-current', active);
        });
        drawDetail(row);
        if (compact.matches) {
            const heading = detail.querySelector('h3');
            heading?.focus({ preventScroll: true });
            const article = detail.querySelector('article');
            if (article) article.scrollTop = 0;
            const toolbar = root.querySelector('.admin-submissions-toolbar');
            if (toolbar.getBoundingClientRect().top < 0) toolbar.scrollIntoView({ block: 'start', behavior: 'instant' });
        } else focusRow();
        remember();
    }

    async function decide(action, message = '') {
        const row = pending?.find(item => rowId(item) === selected);
        if (!row || loading || saving.has(selected)) return;
        const id = rowId(row);
        const type = adminSubmissionType(row);
        const revision = adminSubmissionMessages(row).length;
        const endpoint = type === 'novel_publication' ? 'decideNovelPublication' : type === 'glossary' ? 'decideGlossaryRequest'
            : type === 'tag' && action !== 'question' ? 'reviewTagSubmission' : 'reviewSubmission';
        const identifier = type === 'glossary' ? { request_id: row.payload.request_id } : { submission_id: id };
        saving.add(id);
        problems.delete(id);
        drawDetail(row);
        try {
            const result = await apiPostRequest(endpoint, type === 'novel_publication'
                ? { submission_id: row.payload?.publication_id ?? row.submission_id, decision: ({ approved: 'approve', rejected: 'reject', revise: 'revise' })[action], reason: message }
                : { ...identifier, revision, decision: action, message });
            if (!result?.success) throw new Error(result?.error || 'Не удалось обработать заявку.');
            const now = new Date().toISOString();
            const reviewed = { ...row, updated_at: now };
            if (action === 'question') reviewed.payload = { ...row.payload, messages: [...adminSubmissionMessages(row), { action, text: message, at: now }] };
            else {
                reviewed.status = action;
                reviewed.reviewed_at = now;
                // The history request also returns any entity created by approval.
                historyRows = null;
                if (action === 'approved') {
                    if (type === 'author') announceAuthorDirectoryChange();
                    else clearCache();
                    if (STATE.initialDataScope === 'full') STATE.initialDataScope = 'session';
                }
            }
            pending = pending.map(item => rowId(item) === id ? reviewed : item).filter(item => ['pending', 'revise'].includes(item.status));
            if (type === 'novel_publication' && message) reviewed.review_comment = message;
            if (revising === id && action === 'revise') { revising = null; drafts.delete(id + ':revise'); }
            drafts.delete(id);
            if (action !== 'question') drafts.delete(id + ':reason');
            if (composing === id) composing = null;
            if (rejecting === id && action !== 'question') rejecting = null;
            if (!root.isConnected) return;
            const focused = selected === id;
            if (focused && adminSubmissionGroup(reviewed) !== group) mobileDetail = false;
            else if (focused && group === 'work' && action === 'question') {
                const position = visibleRows(groupRows(group)).findIndex(item => rowId(item) === id);
                if (position >= 0) pageIndex = Math.floor(position / adminSubmissionsPageSize);
            }
            live.textContent = { question: 'Вопрос отправлен.', approved: 'Заявка одобрена.', rejected: 'Заявка отклонена.', revise: 'Новелла возвращена на доработку.' }[action];
            showToast(live.textContent, 'success');
            updateOverview(pending);
            drawGroups();
            draw();
            if (focused && !root.hidden) {
                if (mobileDetail) detail.querySelector('[data-submission-action="compose"]')?.focus({ preventScroll: true });
                else scrollToList();
            }
            remember();
        } catch (error) {
            problems.set(id, error.message || 'Не удалось обработать заявку.');
        } finally {
            saving.delete(id);
            const active = pending?.find(item => rowId(item) === id);
            if (root.isConnected && active && selected === id) drawDetail(active);
            if (root.isConnected && group === 'history' && !historyRows) refresh();
        }
    }

    root.addEventListener('click', event => {
        const link = event.target.closest('a');
        if (link) remember();
    }, true);
    root.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        const nextGroup = button.dataset.submissionGroup;
        if (nextGroup) {
            group = nextGroup;
            mobileDetail = false;
            pageIndex = 0;
            list.scrollTop = 0;
            if (!groupRows(group)) refresh();
            drawGroups();
            draw({ keepSelection: false });
            groups.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
            remember();
            return;
        }
        if (button.dataset.submissionPage) {
            pageIndex += Number(button.dataset.submissionPage);
            list.scrollTop = 0;
            draw({ keepSelection: false });
            (button.disabled ? (button === previous ? next : previous) : button).focus({ preventScroll: true });
            remember();
            return;
        }
        if (button.dataset.submissionId) return select(button.dataset.submissionId);
        const action = button.dataset.submissionAction;
        if (action === 'reset-filters') {
            search.value = '';
            category.value = '';
            drawCategoryLabel();
            filterRows();
            search.focus({ preventScroll: true });
            return;
        }
        if (action === 'refresh') return refresh({ retry: true });
        if (action === 'back') {
            mobileDetail = false;
            setVisualState(false, true);
            scrollToList();
            remember();
        } else if (action === 'revise') {
            revising = revising === selected ? null : selected;
            rejecting = null;
            const row = pending?.find(item => rowId(item) === selected);
            if (row) drawDetail(row);
            detail.querySelector(revising ? '#admin-publication-note' : '[data-submission-action="revise"]')?.focus();
        } else if (action === 'compose' || action === 'reject' || action === 'cancel-reject') {
            revising = null;
            const revisionForm = detail.querySelector('#admin-publication-revise');
            if (revisionForm) revisionForm.hidden = true;
            detail.querySelector('[data-submission-action="revise"]')?.setAttribute('aria-expanded', 'false');
            if (action === 'compose') {
                composing = composing === selected ? null : selected;
                rejecting = null;
            } else {
                rejecting = action === 'cancel-reject' || rejecting === selected ? null : selected;
                composing = null;
            }
            for (const [key, open] of [['compose', composing === selected], ['reject', rejecting === selected]]) {
                const form = detail.querySelector('#admin-submission-' + key);
                if (form) form.hidden = !open;
                detail.querySelector('[data-submission-action="' + key + '"]')?.setAttribute('aria-expanded', String(open));
            }
            const target = action === 'compose'
                ? (composing ? '#admin-submission-question' : '[data-submission-action="compose"]')
                : (rejecting ? '#admin-submission-reason' : '[data-submission-action="reject"]');
            detail.querySelector(target)?.focus();
        } else if (action === 'approved') {
            decide('approved', '');
        }
    });
    function filterRows() {
        mobileDetail = false;
        pageIndex = 0;
        list.scrollTop = 0;
        drawGroups();
        draw({ keepSelection: false });
        remember();
    }
    search.addEventListener('input', filterRows);
    category.addEventListener('change', () => {
        drawCategoryLabel();
        filterRows();
    });
    detail.addEventListener('input', event => {
        if (event.target.name === 'question') drafts.set(selected, event.target.value);
        if (event.target.name === 'reason') drafts.set(selected + ':reason', event.target.value);
        if (event.target.name === 'revision_note') drafts.set(selected + ':revise', event.target.value);
    });
    detail.addEventListener('submit', event => {
        event.preventDefault();
        if (event.target.id === 'admin-submission-reject') {
            decide('rejected', event.target.elements.reason.value.trim());
            return;
        }
        if (event.target.id === 'admin-publication-revise') {
            const note = event.target.elements.revision_note;
            if (note.value.trim()) decide('revise', note.value.trim());
            else note.focus();
            return;
        }
        const textarea = event.target.elements.question;
        if (!textarea) return;
        const message = textarea.value.trim();
        if (message) decide('question', message);
        else textarea.focus();
    });

    drawCategoryLabel();
    drawGroups();
    draw();
    if (group === 'history') refresh({ restoreScroll: Boolean(prior) });
    if (prior) requestAnimationFrame(() => {
        if (!root.isConnected || root.hidden) return;
        list.scrollTop = prior.list;
        window.scrollTo({ top: prior.top, behavior: 'instant' });
    });
    return id => {
        const row = pending?.find(item => rowId(item) === String(id));
        if (!row) return;
        group = adminSubmissionGroup(row);
        category.value = '';
        drawCategoryLabel();
        search.value = '';
        const index = visibleRows(groupRows(group)).indexOf(row);
        pageIndex = Math.floor(index / adminSubmissionsPageSize);
        drawGroups();
        select(rowId(row));
        if (!compact.matches) focusRow()?.scrollIntoView({ block: 'nearest' });
    };
}

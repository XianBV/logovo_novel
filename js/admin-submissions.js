const adminSubmissionTypes = {
    author: { label: 'Автор', plural: 'Авторы', icon: 'id-card', permission: 'review_author_submissions' },
    tag: { label: 'Тег', plural: 'Теги', icon: 'bookmark', permission: 'review_tag_submissions' },
    glossary: { label: 'Термин глоссария', plural: 'Термины глоссария', icon: 'dictionary', permission: 'review_glossary_submissions' },
    novel_request: { label: 'Новеллы', plural: 'Новеллы', icon: 'book', permission: 'review_other_submissions' },
    other: { label: 'Другое', plural: 'Другое', icon: 'comment', permission: 'review_other_submissions' }
};
const adminSubmissionGroups = { queue: 'К проверке', work: 'В работе', waiting: 'Ждут ответа', history: 'История' };
const adminSubmissionGroupIcons = { queue: 'file-text', work: 'edit', waiting: 'clock', history: 'archive' };
const adminSubmissionsPageSize = 50;
const adminSubmissionStatuses = { pending: 'Ожидает проверки', waiting: 'Ждём ответа', reply: 'Есть ответ',
    approved: 'Одобрено', rejected: 'Отклонено', cancelled: 'Отозвано' };
const adminSubmissionDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', year: 'numeric' });
const adminSubmissionShortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });

function adminSubmissionType(row) {
    if (row.payload?.kind === 'glossary') return 'glossary';
    return Object.hasOwn(adminSubmissionTypes, row.submission_type) ? row.submission_type : 'other';
}

function adminSubmissionMessages(row) {
    return Array.isArray(row.payload?.messages) ? row.payload.messages : [];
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
    if (row.status !== 'pending') return 'history';
    const status = adminSubmissionStatus(row);
    return status === 'reply' ? 'work' : status === 'waiting' ? 'waiting' : 'queue';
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

function setupAdminSubmissions(root, pending, users, updateOverview) {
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
                    ${renderUiIcon('chevron-down')}
                    ${renderUiIcon('sliders')}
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
            <section class="admin-submission-detail" aria-label="Содержание заявки"></section>
        </div>
        <p class="visually-hidden" data-submission-live role="status"></p>`;
    const groups = root.querySelector('.admin-submissions-groups');
    const search = root.querySelector('input[type=search]');
    const category = root.querySelector('select');
    const list = root.querySelector('.admin-submission-list');
    const pages = root.querySelector('.admin-submission-pages');
    const previous = pages.querySelector('[data-submission-page="-1"]');
    const next = pages.querySelector('[data-submission-page="1"]');
    const pageLabel = pages.querySelector('[role="status"]');
    const detail = root.querySelector('.admin-submission-detail');
    const live = root.querySelector('[data-submission-live]');
    const compact = matchMedia('(max-width: 680px)');
    const prior = history.state?.adminSubmissions;
    let linkedId = new URLSearchParams(location.search).get('submission');
    const names = new Map((users || []).filter(user => user.username).map(user => [String(user.user_id), user.username]));
    const senderLookups = new Map();
    const drafts = new Map();
    const saving = new Set();
    const problems = new Map();
    const expandedTitles = new Set();
    const titleObserver = new ResizeObserver(() => {
        const title = detail.querySelector('#admin-submission-title');
        const toggle = detail.querySelector('[data-submission-action="title"]');
        if (title && toggle) toggle.hidden = title.dataset.expanded !== 'true' &&
            title.scrollHeight <= title.clientHeight + 1;
    });
    let historyRows = null;
    let group = Object.hasOwn(adminSubmissionGroups, prior?.group) ? prior.group : 'queue';
    let pageIndex = Number.isSafeInteger(prior?.pageIndex) ? Math.max(0, prior.pageIndex) : 0;
    let selected = prior?.selected ?? null;
    let mobileDetail = Boolean(prior?.mobileDetail);
    let composing = null;
    let commenting = null;
    let loading = false;
    let scrolls = prior?.listPosition || { top: prior?.top || 0, list: prior?.list || 0 };
    search.value = prior?.search || '';
    category.value = prior?.category || '';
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
        return rows.filter(row => adminSubmissionGroup(row) === key);
    }

    function visibleRows(rows) {
        const query = search.value.trim().toLocaleLowerCase('ru');
        return rows.filter(row => (!category.value || adminSubmissionType(row) === category.value) &&
            (!query || [row.title, ...submissionAliases(row)].some(value => String(value || '').toLocaleLowerCase('ru').includes(query))));
    }

    function submissionAliases(row) {
        return Array.isArray(row.payload?.aliases) ? row.payload.aliases : [];
    }

    function setVisualState(open) {
        root.classList.toggle('has-mobile-detail', open);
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
        const showStatus = status === 'reply' || group === 'history';
        const date = group === 'history' ? row.reviewed_at || row.updated_at : adminSubmissionMessages(row).at(-1)?.at;
        return `<li><button type="button" class="admin-submission-row" data-submission-id="${catalogAttribute(rowId(row))}"
            aria-current="${rowId(row) === selected}" aria-controls="admin-submission-current">
            ${renderUiIcon(type.icon)}
            <span><strong>${escapeHtml(row.title || 'Заявка')}</strong><small>${type.label}
                ${showStatus ? ` · <span class="submission-status-${status}">${adminSubmissionStatuses[status] || 'Закрыта'}</span>` : ''}</small></span>
            <span class="admin-submission-row-date">${dateMarkup(date || row.created_at, true)}</span>
        </button></li>`;
    }

    function drawDetail(row) {
        const typeKey = adminSubmissionType(row);
        const type = adminSubmissionTypes[typeKey];
        const status = adminSubmissionStatus(row);
        const canReview = row.status === 'pending' && (typeKey === 'glossary'
            ? hasUserPermission(type.permission, hasUserPermission('manage_common_glossary'))
            : hasUserPermission(type.permission));
        const glossaryId = row.payload?.request_id;
        const canAsk = canReview && (typeKey !== 'glossary' || Boolean(glossaryId));
        const actionsDisabled = loading || saving.has(rowId(row));
        const disabled = actionsDisabled ? ' disabled' : '';
        const aliases = submissionAliases(row);
        const messages = adminSubmissionMessages(row);
        const messagesWithText = messages.filter(message => typeof message?.text === 'string' && message.text.trim());
        const isComposing = composing === rowId(row);
        const isCommenting = commenting === rowId(row);
        const canDecide = canReview && ['author', 'tag'].includes(typeKey);
        const canComment = canDecide && typeKey === 'author';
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
        const readingScroll = detail.dataset.submissionCurrent === rowId(row)
            ? detail.querySelector('.admin-submission-reading')?.scrollTop : 0;
        detail.dataset.submissionCurrent = rowId(row);
        detail.innerHTML = `<article id="admin-submission-current" aria-labelledby="admin-submission-title">
            <div class="admin-submission-reading" tabindex="0" role="region" aria-labelledby="admin-submission-title">
            <button type="button" class="admin-submission-action admin-submission-back" data-submission-action="back">
                ${renderUiIcon('arrow-left')} К списку
            </button>
            <header class="admin-submission-heading">
                <div class="admin-submission-names">
                    <h3 id="admin-submission-title" tabindex="-1" data-expanded="${expandedTitles.has(rowId(row))}">${escapeHtml(row.title || 'Заявка')}</h3>
                    <button type="button" class="admin-submission-title-toggle" data-submission-action="title" aria-controls="admin-submission-title"
                        aria-expanded="${expandedTitles.has(rowId(row))}" ${expandedTitles.has(rowId(row)) ? '' : 'hidden'}>
                        ${expandedTitles.has(rowId(row)) ? 'Свернуть' : 'Показать полностью'}
                    </button>
                    ${aliases.length ? `<p class="admin-submission-aliases"><span>Другие имена</span> <bdi>${escapeHtml(aliases.join(' · '))}</bdi></p>` : ''}
                </div>
                <div class="admin-submission-context">
                    <div class="admin-submission-meta"><span class="admin-submission-kind">${renderUiIcon(type.icon)}${type.label}</span>
                        <span class="admin-submission-status submission-status-${catalogAttribute(status)}">${adminSubmissionStatuses[status] || 'Закрыта'}</span></div>
                    <p class="admin-submission-byline"><span class="visually-hidden">Отправитель </span>${senderMarkup(row)}
                        ${row.created_at ? ' · ' + dateMarkup(row.created_at, true) : ''}</p>
                </div>
            </header>
            ${row.payload?.original_language ? `<p class="admin-submission-field"><span>Язык оригинала</span> ${escapeHtml(row.payload.original_language)}</p>` : ''}
            ${row.body ? `<blockquote class="admin-submission-body admin-submission-quote" aria-label="Текст заявки">${escapeHtml(row.body)}</blockquote>` : ''}
            ${messagesWithText.length ? `<section class="admin-submission-thread" aria-label="Переписка по заявке">
                ${messagesWithText.map(message => `<div><p><strong>${messageLabel[message.action] || 'Сообщение'}</strong> ${dateMarkup(message.at, true)}</p>
                    <p class="admin-submission-message">${escapeHtml(message.text)}</p></div>`).join('')}
                </section>` : ''}
            ${row.review_comment && !messagesWithText.some(message => message.text === row.review_comment)
                ? `<p class="admin-submission-body">${escapeHtml(row.review_comment)}</p>` : ''}
            </div>
            ${canAsk || relatedLink || problem ? '<div class="admin-submission-controls">' : ''}
            ${problem ? `<p class="admin-submission-problem" role="alert">${escapeHtml(problem)}
                <button type="button" class="admin-submission-action" data-submission-action="refresh">Обновить заявки</button></p>` : ''}
            ${canAsk ? `<form id="admin-submission-compose" ${isComposing ? '' : 'hidden'}>
                <label for="admin-submission-question">Вопрос отправителю</label>
                <textarea class="form-textarea" id="admin-submission-question" name="question" required rows="3" maxlength="2000"${disabled}>${escapeHtml(drafts.get(rowId(row)) || '')}</textarea>
                <button type="submit" class="admin-submission-action is-primary"${disabled}>Отправить вопрос</button>
            </form>` : ''}
            ${canComment ? `<div class="admin-submission-comment" id="admin-submission-comment" ${isCommenting ? '' : 'hidden'}>
                <label for="admin-submission-decision-note">Комментарий к решению</label>
                <textarea class="form-textarea" id="admin-submission-decision-note" name="comment" rows="2" maxlength="2000"${disabled}>${escapeHtml(drafts.get(rowId(row) + ':comment') || '')}</textarea>
            </div>` : ''}
            ${canAsk || relatedLink ? `<div class="admin-submission-actions">
                ${canAsk ? `<button type="button" class="admin-submission-action" data-submission-action="compose"
                    aria-expanded="${isComposing}" aria-controls="admin-submission-compose"${disabled}>${renderUiIcon('comment')} Уточнить</button>` : ''}
                ${relatedLink}
                ${canComment ? `<button type="button" class="admin-submission-action" data-submission-action="comment"
                    aria-expanded="${isCommenting}" aria-controls="admin-submission-comment"${disabled}>Комментарий</button>` : ''}
                ${canDecide ? `
                    <button type="button" class="admin-submission-action is-danger" data-submission-action="rejected"${disabled}>Отклонить</button>
                    <button type="button" class="admin-submission-action is-primary" data-submission-action="approved"${disabled}>${renderUiIcon('check')} Одобрить</button>` : ''}
                </div>` : ''}
            ${canAsk || relatedLink || problem ? '</div>' : ''}
        </article>`;
        if (readingScroll) detail.querySelector('.admin-submission-reading').scrollTop = readingScroll;
        titleObserver.disconnect();
        titleObserver.observe(detail.querySelector('#admin-submission-title'));
        loadSender(row);
    }

    function drawGroups() {
        groups.innerHTML = Object.entries(adminSubmissionGroups).map(([key, label]) => {
            const rows = groupRows(key);
            const count = rows && visibleRows(rows).length;
            return `<button type="button" data-submission-group="${key}" aria-pressed="${key === group}"
                aria-label="${label}${count == null ? '' : ', ' + count}">
                ${renderUiIcon(adminSubmissionGroupIcons[key])}
                <span class="admin-submission-group-label">${label}</span>
                ${count == null ? '' : `<span class="admin-submission-group-count">${count}</span>`}</button>`;
        }).join('');
    }

    function draw({ keepSelection = true } = {}) {
        const rows = groupRows(group);
        const oldScroll = list.scrollTop;
        list.innerHTML = '';
        pages.hidden = true;
        if (!rows) {
            setVisualState(false);
            detail.replaceChildren();
            list.innerHTML = loading
                ? '<li class="admin-submission-empty" role="status">Загружаем заявки…</li>'
                : `<li class="admin-submission-empty"><p>Не удалось загрузить заявки.</p>
                    <button type="button" class="admin-submission-action" data-submission-action="refresh">Повторить</button></li>`;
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
            const empty = search.value.trim() || category.value ? 'По этим условиям заявок нет.'
                : { queue: 'Нет новых заявок.', work: 'Ответов на уточнения пока нет.', waiting: 'Ответов сейчас не ждём.',
                    history: 'Рассмотренных заявок пока нет.' }[group];
            list.innerHTML = `<li class="admin-submission-empty">${empty}</li>`;
            return;
        }
        list.innerHTML = pageRows.map(rowMarkup).join('');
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
            pending = data.submissions.filter(row => row.status === 'pending');
            const linked = linkedId && data.submissions.find(row => rowId(row) === linkedId);
            if (linked) group = adminSubmissionGroup(linked);
            if (historyShown) {
                historyRows = data.submissions.filter(row => row.status !== 'pending')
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
        selected = id;
        scrolls = { top: window.scrollY, list: list.scrollTop };
        mobileDetail = true;
        draw();
        if (compact.matches) {
            const heading = detail.querySelector('h3');
            heading?.focus({ preventScroll: true });
            detail.scrollIntoView({ block: 'start', behavior: 'instant' });
        } else focusRow();
        remember();
    }

    async function decide(action, message = '') {
        const row = pending?.find(item => rowId(item) === selected);
        if (!row || loading || saving.has(selected)) return;
        const id = rowId(row);
        const type = adminSubmissionType(row);
        const revision = adminSubmissionMessages(row).length;
        const endpoint = type === 'glossary' ? 'decideGlossaryRequest'
            : type === 'tag' && action !== 'question' ? 'reviewTagSubmission' : 'reviewSubmission';
        const identifier = type === 'glossary' ? { request_id: row.payload.request_id } : { submission_id: id };
        saving.add(id);
        problems.delete(id);
        drawDetail(row);
        try {
            const result = await apiPostRequest(endpoint, { ...identifier, revision, decision: action, message });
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
                    clearCache();
                    if (STATE.initialDataScope === 'full') STATE.initialDataScope = 'session';
                }
            }
            pending = pending.map(item => rowId(item) === id ? reviewed : item).filter(item => item.status === 'pending');
            drafts.delete(id);
            if (action !== 'question') drafts.delete(id + ':comment');
            if (composing === id) composing = null;
            if (commenting === id && action !== 'question') commenting = null;
            if (!root.isConnected) return;
            const focused = selected === id;
            if (focused && adminSubmissionGroup(reviewed) !== group) mobileDetail = false;
            live.textContent = { question: 'Вопрос отправлен.', approved: 'Заявка одобрена.', rejected: 'Заявка отклонена.' }[action];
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
        if (action === 'title') {
            const title = detail.querySelector('#admin-submission-title');
            const expand = title.dataset.expanded !== 'true';
            if (expand) expandedTitles.add(selected);
            else expandedTitles.delete(selected);
            title.dataset.expanded = String(expand);
            button.setAttribute('aria-expanded', String(expand));
            button.textContent = expand ? 'Свернуть' : 'Показать полностью';
            return;
        }
        if (action === 'refresh') return refresh({ retry: true });
        if (action === 'back') {
            mobileDetail = false;
            setVisualState(false);
            scrollToList();
            remember();
        } else if (action === 'compose') {
            composing = composing === selected ? null : selected;
            const form = detail.querySelector('form');
            form.hidden = !composing;
            button.setAttribute('aria-expanded', String(Boolean(composing)));
            if (composing) form.elements.question.focus();
        } else if (action === 'comment') {
            commenting = commenting === selected ? null : selected;
            const comment = detail.querySelector('#admin-submission-comment');
            comment.hidden = !commenting;
            button.setAttribute('aria-expanded', String(Boolean(commenting)));
            if (commenting) comment.querySelector('textarea').focus();
        } else if (['approved', 'rejected'].includes(action)) {
            decide(action, drafts.get(selected + ':comment')?.trim() || '');
        }
    });
    function filterRows() {
        pageIndex = 0;
        list.scrollTop = 0;
        drawGroups();
        draw({ keepSelection: false });
        remember();
    }
    search.addEventListener('input', filterRows);
    category.addEventListener('change', filterRows);
    detail.addEventListener('input', event => {
        if (event.target.name === 'question') drafts.set(selected, event.target.value);
        if (event.target.name === 'comment') drafts.set(selected + ':comment', event.target.value);
    });
    detail.addEventListener('submit', event => {
        event.preventDefault();
        const textarea = event.target.elements.question;
        const message = textarea.value.trim();
        if (message) decide('question', message);
        else textarea.focus();
    });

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
        search.value = '';
        const index = visibleRows(groupRows(group)).indexOf(row);
        pageIndex = Math.floor(index / adminSubmissionsPageSize);
        drawGroups();
        select(rowId(row));
        if (!compact.matches) focusRow()?.scrollIntoView({ block: 'nearest' });
    };
}

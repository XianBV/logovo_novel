// Personal correspondence. Drafts stay in this page and never enter the URL or response cache.
const REQUEST_KINDS = {
    author: ['Автор', 'Авторы', 'author-writing'],
    tag: ['Тег', 'Теги', 'bookmark'],
    glossary: ['Термин', 'Термины', 'glossary-az'],
    novel_request: ['Предложение новеллы', 'Предложения новелл', 'novel-spines'],
    novel_publication: ['Публикация новеллы', 'Публикации новелл', 'file-text'],
    other: ['Другое', 'Другие', 'comment']
};
const REQUEST_GROUPS = { question: 'Ждут ответа', pending: 'На рассмотрении', done: 'Завершённые' };
const REQUEST_STATES = {
    question: 'Нужен ответ', pending: 'На рассмотрении', approved: 'Одобрено',
    rejected: 'Отклонено', cancelled: 'Отозвано', answered: 'Ответ отправлен', revise: 'На доработке'
};
let profileRequestDrafts;
function requestDraftsFor(userId) {
    if (profileRequestDrafts?.userId !== userId) {
        profileRequestDrafts = { userId, replies: new Map(), sending: new Set(), fields: {}, kind: null };
    }
    return profileRequestDrafts;
}

function requestGroup(row) {
    if (row.status !== 'pending') return 'done';
    return (row.can_reply ?? row.latest === 'question') ? 'question' : 'pending';
}

function requestStatus(row) {
    if (requestGroup(row) === 'question') return 'question';
    return row.status === 'pending' && row.latest === 'reply' ? 'answered' : row.status;
}

function requestDate(value, time = false) {
    const date = new Date(value);
    if (!value || !Number.isFinite(+date)) return '';
    const today = new Date();
    const day = date.toDateString() === today.toDateString() ? 'Сегодня' :
        date.toLocaleDateString('ru', { day: 'numeric', month: 'short',
            ...(today.getFullYear() !== date.getFullYear() && { year: 'numeric' }) });
    return time ? day + ', ' + date.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' }) : day;
}

function inboxRow(row) {
    const category = Object.hasOwn(REQUEST_KINDS, row.category) ? row.category : 'other';
    const aliases = Array.isArray(row.aliases) ? row.aliases : [];
    const messages = Array.isArray(row.messages) ? row.messages : [];
    const text = [row.title, row.body, row.submission_id, row.review_comment, row.language,
        ...aliases, ...messages.map(m => m.text)].filter(Boolean).join(' ').toLocaleLowerCase('ru');
    return { ...row, category, id: String(row.submission_id), aliases, messages, text,
        latest: messages.at(-1)?.action || row.latest, loaded: Array.isArray(row.messages) };
}

function requestGroups(rows, category, search) {
    const term = search.trim().toLocaleLowerCase('ru');
    const groups = { question: [], pending: [], done: [] };
    for (const row of rows) {
        if (category !== 'all' && row.category !== category) continue;
        if (!term || row.text.includes(term)) groups[requestGroup(row)].push(row);
    }
    return groups;
}

function requestReplyPayload(row, message) {
    const term = row.category === 'glossary';
    const key = term ? { request_id: row.request_id } : { submission_id: row.id };
    return [term ? 'decideGlossaryRequest' : 'reviewSubmission',
        { ...key, decision: 'reply', message: message.trim(), revision: row.messages.length }];
}

function requestToolbar() {
    return `<div class="inbox-tools">
        <label>${renderUiIcon('search')}<input type="search" placeholder="Поиск по заявкам" aria-label="Поиск по названию, номеру и переписке"></label>
        ${renderProfileSubmissionForm()}
    </div>`;
}

function requestLoading() {
    return `<div class="inbox-loading" role="status" aria-label="Загрузка заявок">
        <span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span>
    </div>`;
}

function profileRequestSkeleton() {
    return `<section class="profile-inbox" inert>${requestToolbar()}${requestLoading()}</section>`;
}

function requestListMarkup(groups, selected, drafts) {
    return Object.entries(groups).filter(([, entries]) => entries.length).map(([key, entries]) =>
        `<section class="inbox-group">
            <h3 class="inbox-${key}">${REQUEST_GROUPS[key]} · ${entries.length}</h3>
            ${entries.map(row => {
                const [kind, , icon] = REQUEST_KINDS[row.category];
                const status = requestStatus(row);
                return `<button class="inbox-entry" type="button" data-request="${catalogAttribute(row.id)}"
                        aria-current="${selected === row.id}">
                    ${renderUiIcon(icon)}
                    <span><strong>${escapeHtml(row.title)}</strong>
                        <small>${[kind, requestDate(row.created_at)].filter(Boolean).join(' · ')}
                            ${key === 'done' ? `<span class="inbox-${catalogAttribute(status)}">${REQUEST_STATES[status] || 'Закрыто'}</span>` : ''}
                            <span class="inbox-draft"${key === 'question' && drafts.replies.get(row.id)?.trim() ? '' : ' hidden'}>Черновик</span>
                        </small>
                    </span>
                </button>`;
            }).join('')}
        </section>`).join('');
}

function requestThreadMarkup(row, drafts, remaining) {
    const [kind, , icon] = REQUEST_KINDS[row.category];
    const status = requestStatus(row);
    const draft = drafts.replies.get(row.id) || '';
    const busy = drafts.sending.has(row.id);
    const messages = row.messages.filter(m => m.text && !(m.text === row.review_comment && ['approved','rejected'].includes(m.action)));
    if (row.review_comment) messages.push({ text: row.review_comment, action: row.status,
        at: row.messages.findLast(m => m.action === row.status)?.at });
    const canReply = status === 'question' && (row.category !== 'glossary' || row.request_id);
    const links = [];
    if (row.category === 'novel_publication') links.push(projectLink('edit-novel', { id: row.publication_novel_id, publication: row.publication_access_type }, 'К настройкам публикации'));
    if (row.author_id) links.push(`<a href="${getAuthorHref({id: row.author_id, name: row.title})}" onclick="handleLinkClick(event)">Карточка автора</a>`);
    if (row.category === 'glossary' && row.request_id) {
        links.push(`<a href="?page=glossary-request&amp;id=${encodeURIComponent(row.request_id)}" onclick="handleLinkClick(event)">Переписка по термину</a>`);
        if (row.term_id && status === 'approved') links.push(`<a href="?page=glossary&amp;term=${encodeURIComponent(row.term_id)}" onclick="handleLinkClick(event)">Статья глоссария</a>`);
    }
    return `<header class="inbox-line">
        <span>${renderUiIcon(icon)}${kind} · № ${escapeHtml(String(row.publication_id ?? row.id))}${row.created_at ? ' · ' + requestDate(row.created_at) : ''}</span>
        <strong class="inbox-status inbox-${catalogAttribute(status)}">${REQUEST_STATES[status] || 'Закрыто'}</strong>
    </header>
    <div class="inbox-title">
        <button class="inbox-back" type="button" data-back aria-label="К списку заявок">${renderUiIcon('arrow-left')}</button>
        <h2 tabindex="-1">${row.category === 'novel_publication' && row.publication_novel_id
            ? projectLink('novel-details', { id: row.publication_novel_id }, escapeHtml(row.title), 'submission-novel-link')
            : escapeHtml(row.title)}</h2>
    </div>
    ${row.aliases.length ? `<p class="inbox-meta">Другие имена · ${escapeHtml(row.aliases.join(' · '))}</p>` : ''}
    ${row.language ? `<p class="inbox-meta">Язык оригинала · ${escapeHtml(row.language)}</p>` : ''}
    ${row.body ? `<p class="inbox-body">${escapeHtml(row.body)}</p>` : ''}
    ${messages.length ? `<ol aria-label="Переписка по заявке">${messages.map(m =>
        `<li><div class="inbox-line"><strong>${m.action === 'reply' ? 'Вы' : 'Модератор'}</strong><small>${requestDate(m.at,true)}</small></div>
        <p>${escapeHtml(m.text)}</p></li>`).join('')}</ol>` : ''}
    ${!messages.length && row.status === 'pending' ? '<p class="inbox-note">Заявка отправлена. Здесь появится ответ модератора.</p>' : ''}
    ${canReply ? `<form class="inbox-reply" data-id="${catalogAttribute(row.id)}">
        <textarea name="message" rows="3" aria-label="Ответ модератору" placeholder="Ответить модератору…" maxlength="2000" required${busy ? ' readonly' : ''}>${escapeHtml(draft)}</textarea>
        <div class="inbox-line"><small>${draft.length} / 2000</small>
            <button class="btn btn-primary btn-sm" type="submit"${busy || !draft.trim() ? ' disabled' : ''}>${busy ? 'Отправляю…' : 'Отправить'}</button>
        </div>
    </form>` : ''}
    ${links.length ? `<div class="inbox-links">${links.join('')}</div>` : ''}
    ${remaining && (canReply || status === 'answered') ? `<div class="inbox-line inbox-next">
        <small>Ещё вопросов · ${remaining}</small><button type="button" data-next>Следующий вопрос ${renderUiIcon('arrow-left')}</button>
    </div>` : ''}`;
}

function renderProfileSubmissionForm() {
    const types = [
        ['author', 'Автор', 'author-writing', 'submit_author', 'Имя автора', 200,
            '<label>Другие имена<input name="aliases" class="form-input" maxlength="500" placeholder="Через запятую"></label><label>Об авторе<textarea name="bio" class="form-textarea" maxlength="3000" rows="3"></textarea></label>'],
        ['tag', 'Тег', 'bookmark', 'submit_tag', 'Название тега', 80, ''],
        ['glossary', 'Термин', 'glossary-az', 'submit_glossary', 'Название термина', 160,
            '<label>Пояснение<textarea name="definition" class="form-textarea" maxlength="3000" rows="3" required></textarea></label><label>Язык оригинала<input name="original_language" class="form-input" maxlength="80"></label>'],
        ['novel_request', 'Новелла', 'novel-spines', 'submit_novel_request', 'Название новеллы', 200,
            '<label><span>Комментарий <small>(необязательно)</small></span><textarea name="description" class="form-textarea" maxlength="3000" rows="3" placeholder="О какой новелле речь? Можно указать ссылку на оригинал."></textarea></label>'],
        ['other', 'Другое', 'comment', 'submit_other', 'Тема заявки', 200,
            '<label>Подробности<textarea name="description" class="form-textarea" maxlength="3000" rows="3" required></textarea></label>']
    ].filter(([, , , permission]) => hasUserPermission(permission, Boolean(STATE.currentUser?.user_id != null)));
    if (!types.length) return '';
    return `<button type="button" class="btn" data-open-submission aria-haspopup="dialog" aria-label="Новая заявка">${renderUiIcon('plus')}<span>Новая заявка</span></button>
        <dialog class="profile-submission-dialog" aria-labelledby="profile-submission-heading">
            <form autocomplete="off">
                <header>
                    <h2 id="profile-submission-heading">Новая заявка</h2>
                    <button type="button" class="btn btn-ghost btn-icon" aria-label="Закрыть" data-close-submission>${renderUiIcon('close')}</button>
                </header>
                <div class="inbox-created" role="status" hidden><p>Заявка отправлена на рассмотрение.</p>
                    <button class="btn btn-secondary" type="button" data-show-created>К заявке</button></div>
                <div class="inbox-create-fields">
                <fieldset class="profile-submission-types">
                    <legend class="visually-hidden">Вид заявки</legend>
                    ${types.map(([key, label, icon], index) => `<label><input type="radio" name="type" value="${key}"${index === 0 ? ' checked' : ''}>${renderUiIcon(icon)}${label}</label>`).join('')}
                </fieldset>
                ${types.map(([key, , , , label, limit, extra], index) => `<fieldset class="profile-submission-fields" data-submission-form="${key}"${index ? ' hidden disabled' : ''}>
                    <legend class="visually-hidden">${label}</legend>
                    <label>${label}<input name="name" class="form-input" maxlength="${limit}" required></label>
                    ${extra}
                </fieldset>`).join('')}
                <p role="alert" data-submission-error hidden></p>
                <button type="submit" class="btn btn-primary">Отправить заявку</button>
                </div>
            </form>
        </dialog>`;
}

function setupProfileSubmissionForm(root, drafts, onCreated) {
    const dialog = root.querySelector('.profile-submission-dialog');
    if (!dialog) return;
    const opener = root.querySelector('[data-open-submission]');
    const form = dialog.querySelector('form');
    const send = form.querySelector('[type="submit"]');
    const success = form.querySelector('.inbox-created');
    const content = form.querySelector('.inbox-create-fields');
    const error = form.querySelector('[data-submission-error]');
    const radios = Array.from(form.querySelectorAll('[name="type"]'));
    const panels = Array.from(form.querySelectorAll('[data-submission-form]'));
    let termId = crypto.randomUUID();
    let created, refreshing;
    function switchKind(kind) {
        const active = radios.find(r => r.value === kind) || radios[0];
        active.checked = true;
        drafts.kind = active.value;
        for (const panel of panels) {
            panel.hidden = panel.disabled = panel.dataset.submissionForm !== active.value;
        }
        error.hidden = true;
    }
    function refill() {
        switchKind(drafts.kind);
        for (const panel of panels) {
            const values = drafts.fields[panel.dataset.submissionForm];
            for (const input of panel.elements) input.value = values?.[input.name] || '';
        }
    }
    opener.onclick = () => {
        if (!created) refill();
        dialog.showModal();
    };
    form.querySelector('[data-close-submission]').onclick = () => dialog.close();
    dialog.addEventListener('click', closeDialogOnBackdrop);
    dialog.addEventListener('close', () => {
        if (created) {
            success.hidden = true;
            content.hidden = false;
            created = null;
        }
        opener.focus({ preventScroll: true });
    });
    form.querySelector('[data-show-created]').onclick = async () => {
        const target = created;
        dialog.close();
        await refreshing;
        onCreated(target, true);
    };
    form.addEventListener('change', event => {
        if (event.target.name === 'type') switchKind(event.target.value);
    });
    form.addEventListener('input', event => {
        const panel = event.target.closest('[data-submission-form]');
        if (!panel) return;
        event.target.setCustomValidity('');
        const fields = drafts.fields[panel.dataset.submissionForm] ??= {};
        fields[event.target.name] = event.target.value;
    });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (send.disabled || created) return;
        for (const field of form.querySelectorAll('[required]:enabled')) {
            if (!field.value.trim()) {
                field.setCustomValidity('Заполните поле');
                field.reportValidity();
                return;
            }
        }
        const { type, name, aliases, bio, definition, original_language, description } = Object.fromEntries(new FormData(form));
        const action = { author: 'createAuthorSubmission', tag: 'createTagSubmission', glossary: 'submitGlossaryRequest',
            novel_request: 'createReaderProposal', other: 'createReaderProposal' }[type];
        const data = type === 'glossary' ? { request_id: termId, term: name, definition, original_language } : action === 'createReaderProposal' ? { type, title: name, description } : { name, aliases, bio };
        send.disabled = true;
        content.inert = true;
        error.hidden = true;
        try {
            const result = await apiPostRequest(action, data);
            if (!result.success) throw Error(result.error || 'Не удалось отправить заявку');
            delete drafts.fields[type];
            if (!root.isConnected) return;
            if (type === 'glossary') termId = crypto.randomUUID();
            created = result;
            content.hidden = true;
            success.hidden = false;
            if (dialog.open) success.querySelector('button').focus();
            else {
                created = null;
                content.hidden = false;
                success.hidden = true;
                showToast('Заявка отправлена на рассмотрение', 'success');
            }
            refreshing = onCreated(result, false);
        } catch (failure) {
            error.textContent = failure.message;
            error.hidden = false;
            if (!dialog.open && root.isConnected) showToast(failure.message, 'error');
        } finally {
            content.inert = false;
            send.disabled = false;
        }
    });
}

async function mountProfileRequests(container, isCurrent) {
    const userId = STATE.currentUser.user_id;
    const drafts = requestDraftsFor(userId);
    const urlId = new URLSearchParams(location.search).get('submission');
    const saved = history.state?.inbox;
    const restore = saved?.userId === userId ? saved : {};
    let category = restore.category || 'all';
    let selected = urlId || restore.id;
    let detail = Boolean(urlId || restore.detail);
    let rows = [], revision = 0, listY = 0, ready = false;
    const root = document.createElement('section');
    root.className = 'profile-inbox';
    root.setAttribute('aria-label', 'Переписка по заявкам');
    root.innerHTML = requestToolbar() + `
        <nav class="inbox-types" aria-label="Тип заявки"></nav>
        <div class="inbox-state">${requestLoading()}</div>
        <div class="inbox-split" hidden>
            <div class="inbox-list"></div>
            <article class="inbox-thread" aria-label="История заявки"></article>
        </div>
        <p class="visually-hidden" role="status" data-announce></p>`;
    container.replaceChildren(root);
    const q = s => root.querySelector(s);
    const list = q('.inbox-list'), panel = q('.inbox-thread'), nav = q('.inbox-types');
    const state = q('.inbox-state'), split = q('.inbox-split'), search = q('input[type=search]');
    search.value = restore.term || '';
    const active = () => root.isConnected && isCurrent() && STATE.currentUser?.user_id === userId;
    const current = () => rows.find(row => row.id === selected);
    const createdRow = target => rows.find(r => target.request_id ? r.request_id === target.request_id : r.id === String(target.submission_id));
    const narrow = () => root.getBoundingClientRect().width <= 560;
    const selectedEntry = () => list.querySelector('[aria-current=true]');
    const questions = () => {
        const start = rows.findIndex(row => row.id === selected) + 1;
        return [...rows.slice(start), ...rows.slice(0, start)]
            .filter(row => row.id !== selected && requestGroup(row) === 'question');
    };
    const announcement = text => { q('[data-announce]').textContent = text; };
    const remember = () => {
        if (!active()) return;
        history.replaceState({ ...history.state, inbox: { userId, category, id: selected, detail,
            term: search.value, y: window.scrollY, listTop: list.scrollTop, listY } }, '');
    };
    STATE.rememberRequests = remember;
    function setAddress(id) {
        const url = new URL(location.href);
        if (url.searchParams.get('page') !== 'profile' || url.searchParams.get('tab') !== 'requests') return;
        if (id) url.searchParams.set('submission', id);
        else url.searchParams.delete('submission');
        history.replaceState({ ...history.state, inbox: null, ...readPageRoute(url.searchParams) }, '', url);
    }
    function layout() {
        root.classList.toggle('is-detail', detail && narrow() && !split.hidden);
    }
    const resize = new ResizeObserver(layout);
    resize.observe(root);
    STATE.requestCleanup = () => {
        resize.disconnect();
        STATE.requestCleanup = STATE.rememberRequests = null;
    };

    function renderTypes() {
        const available = Object.keys(REQUEST_KINDS).filter(key => rows.some(row => row.category === key));
        if (!available.includes(category)) category = 'all';
        nav.hidden = available.length < 2;
        nav.innerHTML = ['all', ...available].map(key =>
            `<button type="button" data-category="${key}" aria-pressed="${category === key}">${key === 'all' ? 'Все' : REQUEST_KINDS[key][1]}</button>`).join('');
    }

    function showState(text, action, label) {
        state.hidden = false;
        split.hidden = true;
        state.innerHTML = `<div class="inbox-empty"><p role="status">${escapeHtml(text)}</p>
            ${action ? `<button type="button" data-${action}>${label}</button>` : ''}</div>`;
        layout();
    }

    function renderThread(row, focus = false) {
        if (!row || !active()) return;
        if (!row.loaded) {
            panel.innerHTML = requestLoading();
            void loadThread(row, focus);
            return;
        }
        panel.innerHTML = requestThreadMarkup(row, drafts, questions().length);
        if (focus) {
            panel.querySelector('h2').focus({ preventScroll: true });
            if (narrow() || panel.getBoundingClientRect().top < 70) panel.scrollIntoView({ block: 'start' });
        }
    }

    async function loadThread(row, focus = false) {
        const token = row.version = (row.version || 0) + 1;
        try {
            const glossary = row.category === 'glossary';
            if (glossary && !row.request_id) {
                row.loaded = true;
                row.can_reply = false;
            } else {
                const result = glossary
                    ? await apiRequest('getGlossaryRequests', { request_id: row.request_id }, true)
                    : await apiRequest('getSubmission', { submission_id: row.id }, true);
                if (!active() || token !== row.version || !rows.includes(row)) return;
                if (!result.success || !result.request) throw Error(result.error);
                const data = result.request;
                Object.assign(row, inboxRow({ ...row, ...data, messages: data.messages || [],
                    review_comment: data.comment ?? row.review_comment, body: data.definition ?? data.body ?? row.body }));
            }
            if (current() === row) render(focus);
        } catch {
            if (!active() || token !== row.version || current() !== row) return;
            panel.innerHTML = `<div class="inbox-empty"><button type="button" data-back>К списку заявок</button>
                <p role="alert">Не удалось загрузить переписку.</p><button type="button" data-reload>Повторить</button></div>`;
        }
    }

    function render(focus = false) {
        if (!ready) return;
        for (const button of nav.children) button.setAttribute('aria-pressed', String(button.dataset.category === category));
        const groups = requestGroups(rows, category, search.value);
        const visible = Object.values(groups).flat();
        if (!visible.length) {
            detail = false;
            list.replaceChildren();
            panel.replaceChildren();
            if (rows.length) showState('Ничего не нашлось', 'reset', 'Сбросить поиск');
            else showState(q('[data-open-submission]') ? 'Здесь появятся ваши заявки и ответы модераторов.' : 'У вас пока нет заявок.');
            return;
        }
        const row = visible.find(r => r.id === selected) || visible[0];
        selected = row.id;
        state.hidden = true;
        split.hidden = false;
        layout();
        const top = list.scrollTop;
        list.innerHTML = requestListMarkup(groups, selected, drafts);
        list.scrollTop = top;
        renderThread(row, focus);
    }

    async function load(target, focus = false) {
        const token = ++revision;
        if (!ready) {
            state.hidden = false;
            state.innerHTML = requestLoading();
        }
        try {
            const result = await apiRequest('getMySubmissions', { threads: '1' }, true);
            if (!active() || token !== revision) return;
            if (!result.success || !Array.isArray(result.requests)) throw Error(result.error);
            rows = [...result.requests, ...novelPublicationRequests(result.publications)].map(inboxRow)
                .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
            ready = true;
            if (target) {
                const created = createdRow(target);
                if (created) {
                    selected = created.id;
                    detail = false;
                    category = 'all';
                    search.value = '';
                    setAddress(null);
                }
            }
            renderTypes();
            render(focus);
            if (!target && restore.id && restore.id === selected) {
                list.scrollTop = restore.listTop || 0;
                listY = restore.listY || 0;
                if (Number.isFinite(restore.y)) requestAnimationFrame(() => { if (active()) window.scrollTo(0, restore.y); });
            } else if (selected && selected === urlId) {
                selectedEntry()?.scrollIntoView({ block: 'nearest' });
                if (narrow()) panel.scrollIntoView({ block: 'start' });
            }
        } catch (error) {
            if (!active() || token !== revision) return;
            ready = false;
            showState('Не удалось загрузить заявки.', 'retry', 'Повторить');
            console.warn('Не удалось загрузить заявки', error);
        }
    }

    function select(row) {
        if (!row) return;
        if (!detail) listY = window.scrollY;
        detail = true;
        selected = row.id;
        setAddress(selected);
        render(true);
        if (!narrow()) {
            const entry = selectedEntry()?.getBoundingClientRect();
            const bounds = list.getBoundingClientRect();
            if (entry?.top < bounds.top) list.scrollTop += entry.top - bounds.top;
            else if (entry?.bottom > bounds.bottom) list.scrollTop += entry.bottom - bounds.bottom;
        }
    }

    function filter(key) {
        category = key;
        detail = false;
        setAddress(null);
        list.scrollTop = 0;
        render();
    }

    search.oninput = () => filter(category);
    root.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button || button.closest('dialog')) return;
        const action = button.dataset;
        if (action.category) filter(action.category);
        else if (action.request) select(rows.find(r => r.id === action.request));
        else if ('next' in action) {
            const pending = questions();
            const next = requestGroups(pending, category, search.value).question[0];
            if (!next) { category = 'all'; search.value = ''; }
            select(next || pending[0]);
        } else if ('back' in action) {
            detail = false;
            setAddress(null);
            layout();
            selectedEntry()?.focus({ preventScroll: true });
            window.scrollTo(0, listY);
        } else if ('reset' in action) {
            search.value = '';
            filter('all');
            search.focus();
        } else if ('retry' in action) void load();
        else if ('reload' in action && current()) void loadThread(current(), true);
    });
    panel.addEventListener('input', event => {
        if (event.target.name !== 'message') return;
        const { value, form } = event.target;
        if (value) drafts.replies.set(selected, value);
        else drafts.replies.delete(selected);
        form.querySelector('button').disabled = !value.trim();
        form.querySelector('small').textContent = value.length + ' / 2000';
        const badge = selectedEntry()?.querySelector('.inbox-draft');
        if (badge) badge.hidden = !value.trim();
    });

    panel.addEventListener('submit', async event => {
        event.preventDefault();
        const form = event.target;
        const row = current();
        const message = form.elements.message.value.trim();
        if (!row || row.id !== form.dataset.id || !row.can_reply || row.status !== 'pending'
            || !message || message.length > 2000 || drafts.sending.has(row.id)) return;
        drafts.sending.add(row.id);
        form.elements.message.readOnly = true;
        const send = form.querySelector('button');
        send.disabled = true;
        send.textContent = 'Отправляю…';
        try {
            const result = await apiPostRequest(...requestReplyPayload(row, message));
            if (!result.success) throw Error(result.error || 'Не удалось отправить ответ');
            drafts.replies.delete(row.id);
            if (!active()) return;
            const saved = rows.find(r => r.id === row.id);
            if (!saved) return;
            if (requestGroup(saved) === 'question') {
                const messages = [...saved.messages, { action: 'reply', text: message, at: new Date().toISOString() }];
                Object.assign(saved, inboxRow({ ...saved, messages, can_reply: false }));
            }
            announcement('Ответ отправлен');
            if (selected === row.id) {
                render();
                const target = panel.querySelector('[data-next]') || panel.querySelector('h2');
                target?.focus({ preventScroll: true });
            } else {
                const groups = requestGroups(rows, category, search.value);
                const top = list.scrollTop;
                list.innerHTML = requestListMarkup(groups, selected, drafts);
                list.scrollTop = top;
                const remaining = questions().length;
                const next = q('.inbox-next');
                if (next && !remaining) next.remove();
                else if (next) next.querySelector('small').textContent = 'Ещё вопросов · ' + remaining;
            }
        } catch (failure) {
            drafts.sending.delete(row.id);
            if (!active()) return;
            if (selected !== row.id) {
                showToast('Не удалось отправить ответ. Текст сохранён.', 'error');
                return;
            }
            renderThread(row);
            const error = document.createElement('p');
            error.setAttribute('role', 'alert');
            error.textContent = failure.message + ' ';
            const reload = document.createElement('button');
            reload.type = 'button';
            reload.dataset.reload = '';
            reload.textContent = 'Обновить переписку';
            error.append(reload);
            panel.append(error);
        } finally {
            drafts.sending.delete(row.id);
        }
    });

    setupProfileSubmissionForm(root, drafts, (target, focus) => {
        if (!active()) return;
        if (!focus) return load(target);
        if (ready) select(createdRow(target));
    });
    await load();
}

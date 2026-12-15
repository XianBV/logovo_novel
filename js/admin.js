/* ==========================================
   ЛОГОВО НОВЕЛЛ — АДМИН-ПАНЕЛЬ
   Страница администрирования и управления
   ========================================== */

console.log('📦 admin.js загружен');

//=============================
// Админка
//=============================

async function renderAdminPage(section, resource) {
    const container = document.getElementById(
        'page-content-container'
    );

    if (!container) {
        return;
    }

    showAdminStartup(container);
    await loadAdminData(section);
    if (resource === 'drive' && section === 'stats') focusAdminDriveResource(container);
}

function focusAdminDriveResource(container) {
    const resource = container.querySelector('[data-admin-drive-resource]');
    if (!resource || resource.closest('[hidden]')) return;
    resource.focus({ preventScroll: true });
    resource.scrollIntoView({ block: 'nearest' });
}

function showAdminStartup(container) {
    if (container.querySelector('.admin-startup')) return;
    const template = document.getElementById('admin-startup-template');
    container.replaceChildren(template.content.cloneNode(true));
}

function setAdminHeader(active) {
    const header = document.getElementById('main-header');
    if (!header) return;
    header.classList.toggle('is-admin-workspace', active);
    const title = header.querySelector('.logo');
    const button = document.getElementById('admin-btn');
    const brandLink = title?.querySelector('.brand-link');
    brandLink?.setAttribute('aria-label', active ? 'Админ-панель: обзор' : 'Логово новелл: в каталог');
    brandLink?.setAttribute('href', active ? '?page=admin' : '?page=catalog');
    if (active) {
        brandLink?.removeAttribute('aria-haspopup');
        brandLink?.removeAttribute('aria-expanded');
        const menu = header.querySelector('#brand-navigation-menu');
        if (menu) menu.hidden = true;
    } else {
        brandLink?.setAttribute('aria-haspopup', 'menu');
        brandLink?.setAttribute('aria-expanded', 'false');
        const menu = header.querySelector('#brand-navigation-menu');
        if (menu) menu.hidden = true;
    }
    if (!button) return;
    button.setAttribute('aria-label', active ? 'На основной сайт' : 'Открыть админ-панель');
    button.querySelector('use')?.setAttribute('href', active ? 'assets/icons.svg?v=20261210-site-home#icon-site-home' : 'assets/icons.svg?v=20261210-workstation#icon-admin-workstation');
}

function openAdminPanel() {
    navigateTo('admin');
}

function getAdminContentRoot() {
    return (
        document.getElementById('admin-page-content') ||
        document.getElementById('admin-content')
    );
}

async function loadAdminData(section) {
    const content = getAdminContentRoot();
    if (!content) return;
    const activeSection = section === 'access' ? 'users' : section ?? content.dataset.activeSection;

    const firstLoad = !content.querySelector('.admin-tabs');
    const canOverview = hasUserPermission('view_admin_overview');
    const canStatistics = hasUserPermission('view_admin_statistics');
    const tagsRequest = activeSection === 'tags' ? null : apiRequest('getTags').catch(error => ({ success: false, error: error.message }));

    try {
        const [
            dashboardResponse,
            usersResponse, 
            tagsResponse,
            submissionsResponse
        ] = await Promise.all([
            canOverview || canStatistics ? apiRequest('getDashboardData', { stats_only: !canOverview }) : null,
            hasUserPermission('view_users') && hasUserPermission('view_submissions') ? apiRequest('getAllUsers') : null,
            tagsRequest,
            hasUserPermission('view_submissions') ? apiRequest('getSubmissions', { status: 'pending' }, true)
                .catch(error => ({ success: false, error: error.message })) : null
        ]);

        const dashboardData = dashboardResponse?.success
            ? dashboardResponse
            : null;
        const usersData = usersResponse?.success
            ? usersResponse.users
            : [];
        if (tagsResponse?.success && Array.isArray(tagsResponse.tags)) STATE.tags = tagsResponse.tags;


        // Логируем ошибки, если были
        if (dashboardResponse?.success === false) console.error("Ошибка загрузки статистики:", dashboardResponse.error);
        if (usersResponse?.success === false) console.error("Ошибка загрузки пользователей:", usersResponse.error);
        if (tagsResponse?.success === false) console.error("Ошибка загрузки тегов:", tagsResponse.error);

        const submissionsData = submissionsResponse?.success && Array.isArray(submissionsResponse.submissions)
            ? [...submissionsResponse.submissions, ...novelPublicationRequests(submissionsResponse.publications)] : null;
        if (submissionsResponse?.success === false) {
            console.error(
                'Ошибка загрузки заявок:',
                submissionsResponse?.error
            );
        }

        if (!content.isConnected) return;
        renderAdminPanel(dashboardData, usersData, tagsResponse || tagsRequest, submissionsData);
        const tabs = [...content.querySelectorAll('[data-admin-tab]')];
        const tab = tabs.find(button => button.dataset.adminTab === activeSection) || tabs[0];
        if (tab) showAdminTab(tab.dataset.adminTab, tab);

    } catch (error) { // Эта ошибка ловит проблемы с самим apiRequest (например, сеть)
        console.error("Критическая ошибка загрузки данных админки:", error);
        if (!content.isConnected) return;
        if (!firstLoad) {
            showToast('Не удалось обновить данные админ-панели', 'error');
            return;
        }
        const restoreFocus = content.contains(document.activeElement);
        content.innerHTML = `<div class="admin-startup-error">
            <p class="text-danger" role="alert">Не удалось загрузить админ-панель. Проверьте соединение и попробуйте ещё раз.</p>
            <button type="button" class="btn btn-secondary" data-admin-retry>Повторить загрузку</button>
        </div>`;
        const retry = content.querySelector('[data-admin-retry]');
        retry.addEventListener('click', async () => {
            retry.disabled = true;
            retry.textContent = 'Загрузка…';
            await loadAdminData(activeSection);
            if (!retry.isConnected) content.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
        }, { once: true });
        if (restoreFocus) retry.focus({ preventScroll: true });
    }
}

function renderAdminPanel(dashboardData, users, tags, submissions) {
    const content = getAdminContentRoot();
    if (!content) return;
    const groups = [
        ['', [['stats', 'Обзор', 'grid', 'view_admin_overview'], ['submissions', 'Заявки', 'file-text', 'view_submissions'], ['errors', 'Ошибки', 'error-bug', 'view_admin_errors'], ['library-stats', 'Статистика', 'library-trend', 'view_admin_statistics']]],
        ['Библиотека', [['novels', 'Новеллы', 'novel-spines', 'view_admin_novels'], ['authors', 'Авторы', 'author-writing', 'view_admin_authors'], ['tags', 'Теги', 'bookmark', 'view_admin_tags'], ['glossary', 'Глоссарий', 'glossary-az', 'manage_common_glossary']]],
        ['Управление', [
            ['users', 'Пользователи', 'login', 'view_users'],
            ...(hasUserPermission('view_site_branding', false) ? [['branding', 'Логотип', 'brand-monogram']] : []),
            ['trash', 'Корзина', 'trash', 'view_trash'], ['settings', 'Настройки', 'sliders', 'view_site_settings']
        ]]
    ].map(([label, tabs]) => [label, tabs.filter(([, , , permission]) => !permission || hasUserPermission(permission))])
        .filter(([, tabs]) => tabs.length);
    if (!groups.length) {
        content.innerHTML = '<p class="text-muted">Для этого аккаунта пока нет доступных разделов.</p>';
        return;
    }
    content.innerHTML = `
        ${hasUserPermission('view_admin_errors') ? '<aside class="admin-drive-warning" data-admin-drive-warning hidden></aside>' : ''}
        <nav class="admin-tabs" aria-label="Разделы админ-панели">
            ${groups.map(([label, tabs]) => `<div class="admin-nav-group">
                ${label ? `<span class="admin-nav-label">${label}</span>` : ''}
                ${tabs.map(([key, title, icon]) => `<button type="button" id="admin-nav-${key}" data-admin-tab="${key}" class="admin-nav-button" aria-controls="admin-tab-${key}">
                    ${renderUiIcon(icon)}<span>${title}</span>
                </button>`).join('')}
            </div>`).join('')}
        </nav>
        <div class="admin-workspace">
            ${groups.flatMap(([, tabs]) => tabs.map(([key]) => `<section id="admin-tab-${key}" class="admin-tab-content" aria-labelledby="admin-nav-${key}" hidden></section>`)).join('')}
        </div>`;
    const nav = content.querySelector('.admin-tabs');
    nav.addEventListener('click', event => {
        const tab = event.target.closest('[data-admin-tab]');
        if (tab) showAdminTab(tab.dataset.adminTab, tab);
    });
    const statsContent = document.getElementById('admin-tab-stats');
    const submissionsContent = document.getElementById('admin-tab-submissions');
    const refreshSubmissionOverview = rows => updateAdminSubmissionOverview(statsContent, dashboardData, rows);
    const openSubmission = submissionsContent && setupAdminSubmissions(submissionsContent, submissions, users, refreshSubmissionOverview);
    if (statsContent) statsContent.innerHTML = renderAdminOverview(dashboardData, submissions?.filter(isAdminSubmissionActionable), {
        calendar: ['admin', 'owner'].includes(STATE.currentUser?.role) || isPermissionManager(),
        submissions: hasUserPermission('view_submissions'),
        errors: hasUserPermission('view_admin_errors'),
        statistics: hasUserPermission('view_admin_statistics')
    });
    const driveWarning = content.querySelector('[data-admin-drive-warning]');
    const driveResource = statsContent?.querySelector('[data-admin-drive-resource]');
    const metrics = document.getElementById('admin-tab-library-stats');
    if (metrics) metrics.innerHTML = renderAdminStatistics(Boolean(driveWarning));
    const driveDetail = metrics?.querySelector('[data-admin-drive-detail]');
    const refreshDrive = driveWarning && setupAdminDriveConnection(driveWarning, driveResource, driveDetail);
    if (metrics) {
        setupAdminResourceStats(metrics, refreshDrive || undefined, driveResource?.querySelector('[data-overview-database]'));
        setupAdminLibraryStatistics(metrics);
        if (metrics.querySelector('[data-admin-supabase-usage]')) setupAdminSupabaseUsage(metrics);
    }
    driveWarning?.addEventListener('click', event => {
        if (!event.target.closest('[data-drive-open]')) return;
        const section = driveResource ? 'stats' : 'library-stats';
        const tab = nav.querySelector(`[data-admin-tab="${section}"]`);
        if (!tab) return;
        showAdminTab(section, tab);
        if (driveResource) focusAdminDriveResource(content);
        else driveDetail?.focus();
    });
    setupAdminOverviewHints(statsContent);
    statsContent?.addEventListener('click', event => {
        const shortcut = event.target.closest('[data-admin-jump]');
        if (!shortcut) return;
        const tab = nav.querySelector(`[data-admin-tab="${shortcut.dataset.adminJump}"]`);
        if (!tab) return;
        showAdminTab(tab.dataset.adminTab, tab);
        if (shortcut.dataset.adminEntry && openSubmission) openSubmission(shortcut.dataset.adminEntry);
        else tab.focus({ preventScroll: true });
    });

}

function isPermissionManager() {
    return STATE.currentUser?.role === 'owner' || String(STATE.currentUser?.user_id) === '0';
}

function showAdminTab(tabName, buttonElement) {
    const root = buttonElement?.closest('.admin-content');
    if (!root) return;
    const activeId = buttonElement.getAttribute('aria-controls');
    root.dataset.activeSection = tabName;
    const url = new URL(window.location.href);
    if (url.searchParams.get('page') === 'admin' && url.searchParams.get('section') !== tabName) {
        url.searchParams.set('section', tabName);
        if (url.searchParams.get('resource') === 'people-preview') url.searchParams.delete('resource');
        if (url.searchParams.get('resource') === 'tag-star') { url.searchParams.delete('resource'); url.searchParams.delete('tag'); }
        history.replaceState({ ...history.state, page: 'admin', params: Object.fromEntries([...url.searchParams].filter(([key]) => key !== 'page')) }, '', url);
    }
    root.querySelectorAll('.admin-tab-content').forEach(content => {
        content.hidden = content.id !== activeId;
        if (content.hidden) return;
        if (tabName === 'stats') content.querySelector('[data-overview-database]')?.dispatchEvent(new Event('admin-overview-open'));
        if (tabName === 'library-stats') content.dispatchEvent(new Event('admin-library-open'));
        if (tabName === 'users' && !content.hasChildNodes()) setupAdminUserDirectory(content);
        if (tabName === 'novels' && !content.hasChildNodes()) setupAdminNovelRegistry(content);
        if (tabName === 'authors') {
            if (!content.hasChildNodes()) setupAdminAuthorList(content);
            else if (content.dataset.authorDirectoryDirty === 'true') content.dispatchEvent(new Event('refresh-active-authors'));
            delete content.dataset.authorDirectoryDirty;
        }
        if (tabName === 'trash') {
            if (!content.hasChildNodes()) setupAdminTrash(content);
            else if (content.dataset.authorTrashDirty === 'true') {
                content.dispatchEvent(new Event('refresh-admin-trash'));
            }
        }
        if (tabName === 'tags') {
            const showStar = url.searchParams.get('section') === 'tags' && url.searchParams.get('resource') === 'tag-star';
            if (!content.hasChildNodes() || Boolean(content.querySelector('.tag-constellation')) !== showStar) {
                const mount = document.createElement('div');
                content.replaceChildren(mount);
                if (showStar) setupAdminTagConstellation(mount);
                else setupAdminTagDictionary(mount);
            }
        }
        if (tabName === 'errors' && !content.hasChildNodes()) setupAdminErrors(content);
        if (tabName === 'branding' && !content.hasChildNodes()) setupAdminBranding(content);
        if (tabName === 'settings' && !content.hasChildNodes()) setupAdminSettings(content);
        if (tabName === 'glossary' && !content.hasChildNodes()) setupAdminCommonGlossary(content);
        const calendar = content.querySelector('[data-admin-calendar]:empty');
        if (calendar) setupAdminCalendar(calendar);
    });
    root.querySelectorAll('[data-admin-tab]').forEach(button => {
        if (button === buttonElement) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    });
    const nav = buttonElement.closest('.admin-tabs');
    if (nav && nav.scrollWidth > nav.clientWidth) {
        const outer = nav.getBoundingClientRect();
        const inner = buttonElement.getBoundingClientRect();
        if (inner.left < outer.left) nav.scrollLeft += inner.left - outer.left - 8;
        else if (inner.right > outer.right) nav.scrollLeft += inner.right - outer.right + 8;
    }
}

let glossaryTopicDraft = null;

function confirmGlossaryDeletion(root, title, explanation) {
    const dialog = root.querySelector('[data-glossary-confirm]');
    dialog.querySelector('h4').textContent = title;
    dialog.querySelector('p').textContent = explanation;
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise(resolve => {
        dialog.addEventListener('close', () => resolve(dialog.returnValue === 'delete'), { once: true });
    });
}

function setupGlossaryLanguagePicker(form, getLabels) {
    setupGlossarySuggestions(form.elements.original_language, () =>
        [...new Set([...GLOSSARY_LANGUAGE_MARKS.keys(), ...getLabels().keys()])].filter(Boolean).map(glossaryLanguageLabel));
}

function setupGlossarySuggestions(input, getSuggestions) {
    const picker = input.closest('.glossary-language-picker');
    const list = picker.querySelector('[role="listbox"]');
    const toggle = picker.querySelector('button');
    let active = -1;

    function close() {
        list.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        active = -1;
    }
    function open(filter = '') {
        const query = glossarySearchKey(filter);
        const labels = getSuggestions().filter(label => glossarySearchKey(label).includes(query)).sort((a, b) => a.localeCompare(b, 'ru'));
        close();
        if (!labels.length) return;
        list.innerHTML = labels.map((label, index) => `<li role="option" aria-selected="false" id="${list.id}-${index}">${escapeHtml(label)}</li>`).join('');
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
        list.scrollTop = 0;
    }
    function choose(option) {
        input.value = option.textContent;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        close();
        input.focus({ preventScroll: true });
    }
    input.addEventListener('input', () => open(input.value));
    toggle.addEventListener('click', () => {
        input.focus({ preventScroll: true });
        if (list.hidden) open();
        else close();
    });
    list.addEventListener('mousedown', event => event.preventDefault());
    list.addEventListener('click', event => {
        const option = event.target.closest('[role="option"]');
        if (option) choose(option);
    });
    input.addEventListener('keydown', event => {
        if (event.isComposing) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (list.hidden) open();
            const options = list.children;
            if (!options.length) return;
            options[active]?.setAttribute('aria-selected', 'false');
            active = event.key === 'ArrowDown' ? Math.min(active + 1, options.length - 1)
                : active < 0 ? options.length - 1 : Math.max(0, active - 1);
            options[active].setAttribute('aria-selected', 'true');
            input.setAttribute('aria-activedescendant', options[active].id);
            options[active].scrollIntoView({ block: 'nearest' });
        } else if (event.key === 'Enter' && active >= 0) {
            event.preventDefault();
            choose(list.children[active]);
        } else if (event.key === 'Escape' && !list.hidden) {
            event.preventDefault();
            close();
        }
    });
    picker.addEventListener('focusout', event => { if (!picker.contains(event.relatedTarget)) close(); });
}

function renderAdminGlossaryTopics() {
    return `<dialog class="admin-glossary-topic-manager" id="admin-glossary-topic-manager" closedby="any" aria-labelledby="admin-glossary-topic-title">
        <header class="admin-glossary-topic-heading">
            <h4 id="admin-glossary-topic-title">Темы и подтемы</h4>
            <button type="button" class="admin-plan-icon" data-topic-close aria-label="Закрыть и сбросить черновик темы" title="Закрыть и сбросить черновик темы" autofocus>${renderUiIcon('close')}</button>
        </header>
        <div class="glossary-topic-browser">
            <div class="glossary-topic-list-heading">
                <p data-topic-list-empty hidden><span aria-hidden="true">${renderUiIcon('dictionary')}</span>«Я родилась!»<small>Первая тема уже репетирует свою реплику.</small></p>
                <button type="button" class="btn btn-secondary btn-sm" data-glossary-topic-new>Новая тема</button>
            </div>
            <div data-glossary-topic-list></div>
        </div>
        <form class="admin-glossary-form" data-glossary-topic-form hidden>
            <div class="glossary-topic-fields">
                <label>Название<input class="form-input" name="title" required maxlength="100"></label>
                <label>Родительская тема<span class="glossary-select"><select class="form-select" name="parent_topic_id" aria-describedby="glossary-parent-hint"></select>
                    ${renderUiIcon('chevron-down')}</span></label>
                <p id="glossary-parent-hint" class="glossary-topic-feedback" hidden></p>
                <label>Краткое описание<textarea class="form-textarea" name="description" rows="2" maxlength="600"></textarea></label>
                <button type="button" class="btn btn-ghost btn-sm glossary-remove" data-topic-delete hidden>Удалить тему</button>
                <p class="glossary-topic-feedback" data-topic-error role="alert" hidden></p>
            </div>
            <div class="admin-glossary-actions">
                <button type="button" class="btn btn-ghost btn-sm" data-topic-back>К списку тем</button>
                <button type="submit" class="btn btn-primary btn-sm">Сохранить тему</button>
            </div>
        </form>
        <p class="glossary-topic-feedback" data-topic-success role="status"></p>
    </dialog>`;
}

function setupAdminGlossaryTopicManager(root, reload) {
    const toggle = root.querySelector('[data-glossary-topics-toggle]');
    const panel = root.querySelector('#admin-glossary-topic-manager');
    const list = panel.querySelector('[data-glossary-topic-list]');
    const form = panel.querySelector('form');
    const submit = form.querySelector('[type="submit"]');
    const title = form.elements.title;
    const parent = form.elements.parent_topic_id;
    const description = form.elements.description;
    const add = panel.querySelector('[data-glossary-topic-new]');
    const browser = panel.querySelector('.glossary-topic-browser');
    const heading = panel.querySelector('h4');
    const close = panel.querySelector('[data-topic-close]');
    const errorMessage = panel.querySelector('[data-topic-error]');
    const success = panel.querySelector('[data-topic-success]');
    const parentHint = panel.querySelector('#glossary-parent-hint');
    const userId = STATE.currentUser?.user_id;
    let tree = glossaryTopicTree([]);
    let id = '';
    let opener;

    function showList(focus = false) {
        glossaryTopicDraft = null;
        form.hidden = true;
        browser.hidden = false;
        heading.textContent = 'Темы и подтемы';
        if (focus) (list.querySelector(`[data-glossary-topic="${id}"]`) || add).focus({ preventScroll: true });
    }
    function rememberDraft() {
        glossaryTopicDraft = { userId, id, title: title.value, description: description.value, parentId: parent.value };
    }
    function selectTopic(topic, draft) {
        id = String(topic?.topic_id ?? '');
        browser.hidden = true;
        form.hidden = false;
        errorMessage.hidden = true;
        form.querySelector('[data-topic-delete]').hidden = !id || !hasUserPermission('delete_common_glossary');
        success.textContent = '';
        heading.textContent = id ? 'Редактирование темы' : 'Новая тема';
        title.value = draft?.title ?? topic?.title ?? '';
        description.value = draft?.description ?? topic?.description ?? '';
        const parents = (tree.children.get('') || []).filter(item => String(item.topic_id) !== id);
        parent.innerHTML = '<option value="">Без родительской темы</option>' + (parents.length
            ? `<optgroup label="Основные темы">${parents.map(item =>
                `<option value="${catalogAttribute(item.topic_id)}">${escapeHtml(item.title)}</option>`).join('')}</optgroup>` : '');
        parent.value = draft?.parentId ?? String(topic?.parent_topic_id ?? '');
        if (parent.selectedIndex < 0) parent.value = '';
        const hasChildren = tree.children.has(id) && Boolean(id);
        parent.disabled = hasChildren || !parents.length;
        parentHint.hidden = !parent.disabled;
        parentHint.textContent = hasChildren ? 'У этой темы есть подтемы, поэтому она остаётся основной.'
            : 'Для подтемы нужна другая основная тема.';
        rememberDraft();
        title.focus({ preventScroll: true });
    }

    for (const trigger of [toggle, root.querySelector('[data-glossary-manage]')]) trigger.addEventListener('click', () => {
        opener = trigger;
        success.textContent = '';
        panel.showModal();
        const draft = glossaryTopicDraft;
        if (draft && draft.userId === userId && (!draft.id || tree.byId.has(draft.id))) selectTopic(tree.byId.get(draft.id), draft);
        else showList();
    });
    form.addEventListener('input', rememberDraft);
    close.addEventListener('click', () => {
        showList();
        form.reset();
        panel.close();
    });
    if (!('closedBy' in panel)) {
        const outside = event => {
            if (event.target !== panel) return false;
            const rect = panel.getBoundingClientRect();
            return event.clientX < rect.left || event.clientX >= rect.right || event.clientY < rect.top || event.clientY >= rect.bottom;
        };
        let startedOutside = false;
        panel.addEventListener('pointerdown', event => { startedOutside = outside(event); });
        panel.addEventListener('click', event => {
            if (startedOutside && outside(event) && !submit.disabled) panel.close();
            startedOutside = false;
        });
    }
    panel.addEventListener('cancel', event => { if (submit.disabled) event.preventDefault(); });
    panel.addEventListener('close', () => opener?.focus({ preventScroll: true }));
    panel.querySelector('[data-topic-back]').addEventListener('click', () => showList(true));
    add.addEventListener('click', () => selectTopic(null));
    form.querySelector('[data-topic-delete]').addEventListener('click', async () => {
        const topic = tree.byId.get(id);
        if (!topic || submit.disabled) return;
        const children = tree.children.get(id) || [];
        const explanation = (children.length ? `Вместе с темой удалятся подтемы: ${children.map(child => `«${child.title}»`).join(', ')}. ` : '')
            + 'Статьи останутся в глоссарии. Это действие нельзя отменить.';
        if (!await confirmGlossaryDeletion(root, `Удалить тему «${topic.title}»?`, explanation)) return;
        submit.disabled = close.disabled = form.inert = true;
        errorMessage.hidden = true;
        try {
            const result = await apiPostRequest('deleteCommonGlossaryTopic', { topic_id: id, child_ids: children.map(child => child.topic_id) });
            if (!result.success) {
                await reload();
                throw new Error(result.error);
            }
            clearCache();
            showList();
            if (await reload()) {
                success.textContent = 'Тема удалена';
                add.focus();
            } else {
                panel.close();
                showToast('Тема удалена. Обновите список.', 'success');
            }
        } catch (error) {
            errorMessage.textContent = error.message || 'Не удалось удалить тему.';
            errorMessage.hidden = false;
        } finally {
            submit.disabled = close.disabled = form.inert = false;
        }
    });
    list.addEventListener('click', event => {
        const trigger = event.target.closest('button[data-glossary-topic]');
        if (trigger && !submit.disabled) selectTopic(tree.byId.get(trigger.dataset.glossaryTopic));
    });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (submit.disabled) return;
        submit.disabled = true;
        close.disabled = true;
        errorMessage.hidden = true;
        form.inert = true;
        try {
            const result = await apiPostRequest('saveCommonGlossaryTopic', {
                topic_id: id || null, title: title.value, description: description.value, parent_topic_id: parent.value || null
            });
            if (!result.success) throw new Error(result.error);
            id = String(result.topic_id);
            glossaryTopicDraft = null;
            clearCache();
            if (await reload()) {
                showList(true);
                success.textContent = 'Тема сохранена';
            } else {
                errorMessage.textContent = 'Тема сохранена. Не удалось обновить список тем.';
                errorMessage.hidden = false;
            }
        } catch (error) {
            errorMessage.textContent = error.message || 'Не удалось сохранить тему';
            errorMessage.hidden = false;
        } finally {
            form.inert = false;
            close.disabled = false;
            submit.disabled = false;
        }
    });

    const topicButton = topic => `<button type="button" data-glossary-topic="${catalogAttribute(topic.topic_id)}">${escapeHtml(topic.title)}</button>`;
    return (nextTree, available) => {
        tree = nextTree;
        toggle.hidden = !available;
        if (!available && panel.open) panel.close();
        list.innerHTML = (tree.children.get('') || []).map(topic => {
            const subtopics = tree.children.get(String(topic.topic_id)) || [];
            return `<div>${topicButton(topic)}
                ${subtopics.length ? `<div class="admin-glossary-subtopics">${subtopics.map(topicButton).join('')}</div>` : ''}
            </div>`;
        }).join('');
        browser.querySelector('[data-topic-list-empty]').hidden = tree.byId.size > 0;
        add.textContent = tree.byId.size ? 'Новая тема' : 'Создать первую тему';
    };
}

function setupAdminCommonGlossary(root) {
    const views = { list: 'Список', letter: 'По алфавиту', language: 'По языкам' };
    let currentView = 'list';
    root.innerHTML = `<section class="admin-glossary">
        <header class="admin-glossary-heading">
            <div class="admin-glossary-title">
                <span data-glossary-count hidden></span>
            </div>
            <div class="admin-glossary-library-actions">
                <button type="button" class="btn btn-ghost btn-sm admin-glossary-topics-toggle" data-glossary-topics-toggle
                    aria-haspopup="dialog" aria-controls="admin-glossary-topic-manager" hidden>${renderUiIcon('list')} Темы и подтемы</button>
                <button type="button" class="btn btn-primary btn-sm" data-glossary-add disabled>Добавить термин</button>
            </div>
        </header>
        ${renderAdminGlossaryTopics()}
        <dialog class="glossary-delete-dialog" data-glossary-confirm aria-labelledby="glossary-delete-heading" aria-describedby="glossary-delete-impact">
            <form method="dialog">
                <h4 id="glossary-delete-heading"></h4><p id="glossary-delete-impact"></p>
                <div class="admin-glossary-actions">
                    <button class="btn btn-secondary btn-sm" value="cancel" autofocus>Отмена</button>
                    <button class="btn btn-danger btn-sm" value="delete">Удалить</button>
                </div>
            </form>
        </dialog>
        <div class="admin-glossary-layout">
            <section class="admin-glossary-library" aria-label="Список терминов">
                <div class="admin-glossary-controls" data-glossary-controls hidden>
                    <label class="common-glossary-search admin-glossary-search">
                        ${renderUiIcon('search')}
                        <span class="visually-hidden">Поиск по названию, оригиналу, другим названиям или пояснению</span>
                        <input type="search" class="form-input" placeholder="Поиск">
                    </label>
                    <span class="glossary-select" data-glossary-topic-filter-wrap hidden>
                        <select class="form-select" data-glossary-topic-filter aria-label="Фильтр по теме"></select>
                        ${renderUiIcon('chevron-down')}
                    </span>
                    <button type="button" class="admin-glossary-view" data-glossary-view aria-expanded="false" aria-controls="admin-glossary-views">
                        <span class="admin-glossary-view-label">Вид</span><span data-glossary-view-label>${views[currentView]}</span>
                        ${renderUiIcon('chevron-down')}
                    </button>
                    <div class="glossary-flyout admin-glossary-views" id="admin-glossary-views" role="group" aria-label="Вид списка" hidden>
                        ${Object.entries(views).map(([id, label]) => `<button type="button" data-glossary-view-choice="${id}" aria-pressed="${id === currentView}">
                            <span>${label}</span>${renderUiIcon('check')}
                        </button>`).join('')}
                    </div>
                </div>
                <div class="admin-glossary-results glossary-results-area">
                    <p data-glossary-status role="status"></p>
                    ${renderGlossaryLoading({ workspace: true })}
                    <button type="button" class="btn btn-secondary btn-sm" data-glossary-retry hidden>Повторить</button>
                    ${renderGlossaryEmptyState(true)}
                    <div data-glossary-list></div>
                </div>
            </section>
            <form class="admin-glossary-form" data-glossary-term-form autocomplete="off" hidden>
                <header class="admin-glossary-form-heading">
                    <h4 data-glossary-form-title>Новый термин</h4>
                    <button type="button" class="btn btn-ghost btn-sm admin-glossary-form-back" data-glossary-reset>
                        ${renderUiIcon('arrow-left')} К списку
                    </button>
                </header>
                <div class="glossary-editor-body">
                    <div class="glossary-editor-fields">
                        <fieldset class="glossary-field-group">
                            <legend>Словарная статья</legend>
                            <label>Название в переводе<input class="form-input" name="term" required maxlength="160" placeholder="Например, Заклинатель"></label>
                            <label>Пояснение<textarea class="form-textarea" name="definition" required rows="5" maxlength="3000" placeholder="Что означает термин?"></textarea></label>
                        </fieldset>
                        <fieldset class="glossary-field-group">
                            <legend>Написание и перевод</legend>
                            <div class="admin-glossary-original-fields">
                                <label>Оригинал<input class="form-input" name="original_text" maxlength="300" dir="auto"></label>
                                <div class="glossary-language-field"><label for="glossary-original-language">Язык оригинала</label>
                                    <div class="glossary-language-picker">
                                        <input id="glossary-original-language" class="form-input" name="original_language" role="combobox" aria-autocomplete="list" aria-controls="glossary-language-suggestions" aria-expanded="false" autocomplete="off" maxlength="80" placeholder="Введите язык">
                                        <button type="button" tabindex="-1" aria-label="Показать варианты языка" title="Показать варианты языка">${renderUiIcon('chevron-down')}</button>
                                        <ul id="glossary-language-suggestions" role="listbox" aria-label="Языки оригинала" hidden></ul>
                                    </div>
                                </div>
                            </div>
                            <label>Другие названия<input class="form-input" name="alt_names" maxlength="300" placeholder="Варианты перевода через запятую"></label>
                        </fieldset>
                        <fieldset class="glossary-field-group admin-glossary-topic-picks" data-glossary-topic-picks hidden>
                            <legend>Темы статьи</legend>
                            <button type="button" class="btn btn-ghost btn-sm" data-glossary-manage aria-haspopup="dialog" aria-controls="admin-glossary-topic-manager">Управление темами</button>
                            <p class="glossary-topic-hint" data-glossary-topic-hint></p>
                            <div data-glossary-topic-options></div>
                        </fieldset>
                    </div>
                    <aside class="glossary-proof" aria-label="Предпросмотр статьи">
                        <h5>${renderUiIcon('eye')} Как увидит читатель</h5>
                        <div data-glossary-preview></div>
                    </aside>
                </div>
                <div class="admin-glossary-actions">
                    <section class="glossary-duplicates" data-glossary-duplicates tabindex="-1" hidden>
                        <h5>Возможное совпадение</h5>
                        <div data-duplicate-links></div>
                        <label><input type="checkbox" data-duplicate-confirm> Это отдельная статья с таким же написанием</label>
                    </section>
                    <button type="button" class="btn btn-ghost btn-sm glossary-remove" data-term-delete hidden>Удалить термин</button>
                    <button type="submit" class="btn btn-primary btn-sm">Добавить термин</button>
                </div>
            </form>
        </div>
    </section>`;
    const form = root.querySelector('[data-glossary-term-form]');
    const duplicatePanel = form.querySelector('[data-glossary-duplicates]');
    const confirmation = duplicatePanel.querySelector('[data-duplicate-confirm]');
    let duplicateIds = [];
    function resetDuplicateWarning() {
        duplicatePanel.hidden = true;
        confirmation.checked = false;
        confirmation.required = false;
        duplicateIds = [];
    }
    for (const input of [form.elements.term, form.elements.original_text]) input.addEventListener('input', resetDuplicateWarning);
    const heading = form.querySelector('[data-glossary-form-title]');
    const preview = form.querySelector('[data-glossary-preview]');
    const save = form.querySelector('[type="submit"]');
    const cancelButtons = form.querySelectorAll('[data-glossary-reset]');
    const add = root.querySelector('[data-glossary-add]');
    const libraryActions = add.parentElement;
    const topActions = root.querySelector('.admin-glossary-heading');
    const empty = root.querySelector('[data-glossary-empty]');
    const emptyActions = empty.querySelector('[data-glossary-first-action]');
    const retry = root.querySelector('[data-glossary-retry]');
    const loading = root.querySelector('[data-glossary-loading]');
    const list = root.querySelector('[data-glossary-list]');
    const status = root.querySelector('[data-glossary-status]');
    const search = root.querySelector('input[type="search"]');
    const controls = root.querySelector('[data-glossary-controls]');
    const count = root.querySelector('[data-glossary-count]');
    const viewButton = root.querySelector('[data-glossary-view]');
    const viewLabel = viewButton.querySelector('[data-glossary-view-label]');
    const viewPanel = root.querySelector('#admin-glossary-views');
    const viewChoices = viewPanel.querySelectorAll('[data-glossary-view-choice]');
    let closeViews;
    const topicFilter = root.querySelector('[data-glossary-topic-filter]');
    const topicPicks = form.querySelector('[data-glossary-topic-picks]');
    const topicOptions = topicPicks.querySelector('[data-glossary-topic-options]');
    const refreshTopicManager = setupAdminGlossaryTopicManager(root, () => load({ quiet: true, fresh: true }));
    let languageLabels = new Map();
    setupGlossaryLanguagePicker(form, () => languageLabels);
    const languageKey = term => glossaryLanguageKey(term.original_language);
    let topicTree = glossaryTopicTree([]);
    let topicsAvailable = false;
    let terms = [];
    let loaded = false;
    let selected = '';
    let opener = add;
    const articleFields = ['term', 'original_text', 'original_language', 'alt_names', 'definition'];
    const drafts = new Map();
    let articleChanged = false;
    const renderTopicChoices = (selectedTopics = []) => {
        const checked = new Set(selectedTopics.map(String));
        const flattened = [...topicTree.byId.values()].filter(topic => !topic.parent_topic_id).flatMap(topic =>
            [topic, ...(topicTree.children.get(String(topic.topic_id)) || [])]);
        topicPicks.hidden = !loaded;
        const hint = topicPicks.querySelector('[data-glossary-topic-hint]');
        hint.textContent = topicsAvailable
            ? 'Можно выбрать несколько тем. Статья из подтемы появится и в родительской теме.'
            : 'Темы станут доступны после обновления базы глоссария. Термин можно сохранить уже сейчас.';
        hint.hidden = topicsAvailable && !flattened.length;
        topicPicks.querySelector('[data-glossary-manage]').hidden = !topicsAvailable;
        topicOptions.innerHTML = flattened.map(topic => `<label${topic.parent_topic_id ? ' class="admin-glossary-subtopic-choice"' : ''}>
            <input type="checkbox" name="glossary_topic" value="${catalogAttribute(topic.topic_id)}"${checked.has(String(topic.topic_id)) ? ' checked' : ''}>
            <span>${escapeHtml(topic.title)}</span></label>`).join('') || (topicsAvailable ? '<p>Пока нет тем. Можно создать первую или сохранить термин без темы.</p>' : '');
        topicOptions.hidden = !topicsAvailable;
        const current = topicFilter.value;
        topicFilter.closest('[data-glossary-topic-filter-wrap]').hidden = !flattened.length;
        topicFilter.innerHTML = '<option value="">Все темы</option><option value="none">Без темы</option>' + flattened.map(topic =>
            `<option value="${catalogAttribute(topic.topic_id)}">${topic.parent_topic_id ? '↳ ' : ''}${escapeHtml(topic.title)}</option>`).join('');
        if (topicTree.byId.has(current) || (current === 'none' && flattened.length)) topicFilter.value = current;
    };
    const renderRows = entries => `<ul class="admin-glossary-entries">${entries.map(term => `<li>
        <button type="button" class="admin-glossary-term" data-edit-term="${catalogAttribute(term.term_id)}" aria-label="Редактировать термин «${catalogAttribute(term.term)}»">
            <span>
                <span class="admin-glossary-term-title">
                    <span class="admin-glossary-name"><strong title="${catalogAttribute(term.term)}">${escapeHtml(term.term)}</strong>
                    ${languageKey(term) ? `<span class="admin-glossary-language-mark">${escapeHtml(languageLabels.get(languageKey(term)))}</span>` : ''}
                    </span>${term.original_text ? `<bdi>${escapeHtml(term.original_text)}</bdi>` : ''}
                </span>
                ${term.definition ? `<small>${escapeHtml(term.definition)}</small>` : ''}
            </span>
            ${renderUiIcon('edit')}
        </button>
    </li>`).join('')}</ul>`;
    const renderList = () => {
        const query = glossarySearchKey(search.value);
        const topicIds = topicFilter.value && glossaryTopicTermIds(topicFilter.value, topicTree);
        const matches = terms.filter(term =>
            (topicFilter.value === 'none' ? !term.topic_ids?.length : !topicIds || (term.topic_ids || []).some(id => topicIds.has(String(id)))) &&
            (glossaryTermMatches(term, query) || glossarySearchKey(term.definition).includes(query)));
        if (currentView !== 'list') {
            const groups = new Map();
            for (const term of matches) {
                const heading = currentView === 'language' ? languageLabels.get(languageKey(term)) : glossaryAlphabetLetter(term.term);
                if (!groups.has(heading)) groups.set(heading, []);
                groups.get(heading).push(term);
            }
            list.innerHTML = [...groups].sort(([a], [b]) => a.localeCompare(b, 'ru')).map(([heading, entries]) =>
                `<section class="admin-glossary-group"><h4>${escapeHtml(heading)}</h4>${renderRows(entries)}</section>`).join('');
        } else {
            list.innerHTML = matches.length ? renderRows(matches) : '';
        }
        count.hidden = !terms.length;
        count.textContent = matches.length === terms.length
            ? `${terms.length} ${getNounEnding(terms.length, 'термин', 'термина', 'терминов')}`
            : `${matches.length} из ${terms.length}`;
        status.textContent = terms.length && !matches.length ? 'По этому запросу ничего не найдено.' : '';
    };
    const syncEmpty = () => {
        const showEmpty = loaded && !terms.length;
        const place = showEmpty ? emptyActions : topActions;
        if (libraryActions.parentElement !== place) place.appendChild(libraryActions);
        add.textContent = showEmpty ? 'Добавить первый термин' : 'Добавить термин';
        add.disabled = !loaded;
        add.hidden = !form.hidden;
        empty.hidden = !showEmpty;
    };
    const load = async ({ quiet = false, fresh = false } = {}) => {
        retry.hidden = true;
        status.textContent = '';
        loading.hidden = quiet;
        list.inert = true;
        list.setAttribute('aria-busy', 'true');
        try {
            const result = await apiRequest('getCommonGlossary', { include_topics: true }, fresh);
            if (!result.success) throw new Error(result.error);
            terms = result.terms.filter(term => term?.term?.trim()).sort((a, b) => a.term.localeCompare(b.term, 'ru'));
            loaded = true;
            controls.hidden = !terms.length;
            topicsAvailable = result.topics_available === true;
            topicTree = glossaryTopicTree(result.topics || []);
            languageLabels = glossaryLanguageLabels(terms);
            renderTopicChoices(new FormData(form).getAll('glossary_topic'));
            refreshTopicManager(topicTree, topicsAvailable);
            if (!form.hidden) updatePreview();
            renderList();
            syncEmpty();
            return true;
        } catch {
            loaded = false;
            syncEmpty();
            retry.hidden = false;
            status.textContent = 'Не удалось загрузить общий глоссарий.';
            return false;
        } finally {
            loading.hidden = true;
            list.inert = false;
            list.removeAttribute('aria-busy');
        }
    };
    const updatePreview = () => {
        const fields = new FormData(form);
        const draft = Object.fromEntries(fields);
        draft.topic_ids = fields.getAll('glossary_topic');
        if (![draft.term, draft.definition, draft.alt_names, draft.original_language, draft.original_text].some(value => value.trim()) && !draft.topic_ids.length) {
            preview.innerHTML = '<p class="glossary-proof-empty">Здесь появится статья, когда вы начнёте заполнять поля.</p>';
            return;
        }
        draft.term = draft.term.trim() || 'Название термина';
        preview.innerHTML = renderGlossaryArticle(draft, topicTree, { preview: true });
    };
    const edit = (term, trigger) => {
        resetDuplicateWarning();
        selected = term ? String(term.term_id) : '';
        articleChanged = false;
        form.querySelector('[data-term-delete]').hidden = !selected || !hasUserPermission('delete_common_glossary');
        opener = trigger;
        form.hidden = false;
        syncEmpty();
        const article = drafts.get(selected) ?? term;
        for (const key of articleFields) form.elements[key].value = article?.[key] ?? '';
        renderTopicChoices(article?.topic_ids || []);
        heading.textContent = selected ? 'Редактирование термина' : 'Новый термин';
        save.textContent = selected ? 'Сохранить' : 'Добавить термин';
        updatePreview();
        form.elements.term.focus();
    };
    const closeEditor = (target = opener) => {
        form.hidden = true;
        syncEmpty();
        (target.isConnected ? target : add).focus();
    };
    list.addEventListener('click', event => {
        const button = event.target.closest('[data-edit-term]');
        if (!button || save.disabled) return;
        const term = terms.find(item => String(item.term_id) === button.dataset.editTerm);
        if (term) edit(term, button);
    });
    add.addEventListener('click', () => edit(null, add));
    form.querySelector('[data-term-delete]').addEventListener('click', async () => {
        const term = terms.find(item => String(item.term_id) === selected);
        if (!term || save.disabled) return;
        if (!await confirmGlossaryDeletion(root, `Удалить термин «${term.term}»?`,
            'Статья исчезнет из глоссария. В описаниях новелл текст останется, но открыть пояснение больше не получится. Это действие нельзя отменить.')) return;
        save.disabled = form.inert = true;
        try {
            const result = await apiPostRequest('deleteCommonGlossaryTerm', { term_id: selected });
            if (!result.success) throw new Error(result.error);
            drafts.delete(selected);
            clearCache();
            await load();
            closeEditor(loaded ? add : retry);
            showToast('Термин удалён', 'success');
        } catch (error) {
            showToast(error.message || 'Не удалось удалить термин.', 'error');
        } finally {
            save.disabled = form.inert = false;
        }
    });
    for (const button of cancelButtons) button.addEventListener('click', () => {
        if (articleChanged) {
            const fields = new FormData(form);
            const article = Object.fromEntries(articleFields.map(key => [key, fields.get(key)]));
            drafts.set(selected, { ...article, topic_ids: fields.getAll('glossary_topic') });
        }
        closeEditor();
    });
    search.addEventListener('input', renderList);
    viewButton.addEventListener('click', () => {
        if (closeViews) return closeViews(true);
        closeViews = openGlossaryFlyout(viewPanel, viewButton, restoreFocus => {
            closeViews = null;
            if (restoreFocus) viewButton.focus({ preventScroll: true });
        }, true);
        if (closeViews) viewPanel.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
    });
    for (const choice of viewChoices) choice.addEventListener('click', () => {
        currentView = choice.dataset.glossaryViewChoice;
        viewLabel.textContent = views[currentView];
        for (const button of viewChoices) button.setAttribute('aria-pressed', String(button === choice));
        renderList();
        closeViews?.(true);
    });
    viewPanel.addEventListener('focusout', event => {
        if (!viewPanel.contains(event.relatedTarget) && event.relatedTarget !== viewButton) closeViews?.();
    });
    topicFilter.addEventListener('change', renderList);
    retry.addEventListener('click', load);
    form.addEventListener('input', () => {
        articleChanged = true;
        updatePreview();
    });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (save.disabled) return;
        const fields = new FormData(form);
        const data = Object.fromEntries(fields);
        delete data.glossary_topic;
        if (topicsAvailable) data.topic_ids = fields.getAll('glossary_topic');
        if (selected) data.term_id = selected;
        if (!selected && confirmation.checked) data.confirmed_duplicate_ids = duplicateIds;
        save.disabled = true;
        form.inert = true;
        for (const button of cancelButtons) button.disabled = true;
        try {
            const result = await apiPostRequest('saveCommonGlossaryTerm', data);
            if (result.duplicates?.length) {
                duplicateIds = result.duplicates.map(entry => entry.term_id);
                duplicatePanel.querySelector('[data-duplicate-links]').innerHTML = result.duplicates.map(entry =>
                    `<p><a href="${catalogAttribute(glossaryHref({ term: entry.term_id, view: 'index' }))}" target="_blank" rel="noopener">${escapeHtml(entry.term)}</a>
                        ${entry.original_text ? `<bdi>${escapeHtml(entry.original_text)}</bdi>` : ''}
                        <small>${escapeHtml(entry.definition || '')}</small></p>`).join('');
                confirmation.checked = false;
                confirmation.required = true;
                duplicatePanel.hidden = false;
                return;
            }
            if (!result.success) throw new Error(result.error);
            drafts.delete(selected);
            clearCache();
            await load();
            const savedId = String(result.term_id ?? data.term_id ?? '');
            const editedRow = Array.from(list.querySelectorAll('[data-edit-term]')).find(button => button.dataset.editTerm === savedId);
            closeEditor(editedRow || add);
            showToast('Термин сохранён', 'success');
        } catch (error) {
            showToast(error.message || 'Не удалось сохранить термин', 'error');
        } finally {
            form.inert = false;
            save.disabled = false;
            for (const button of cancelButtons) button.disabled = false;
            if (!duplicatePanel.hidden && !confirmation.checked) duplicatePanel.focus();
        }
    });
    void load();
}

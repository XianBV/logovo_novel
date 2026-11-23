/* ==========================================
   ЛОГОВО НОВЕЛЛ — АДМИН-ПАНЕЛЬ
   Страница администрирования и управления
   ========================================== */

console.log('📦 admin.js загружен');

//=============================
// Админка
//=============================

async function renderAdminPage(section) {
    const container = document.getElementById(
        'page-content-container'
    );

    if (!container) {
        return;
    }

    showAdminStartup(container);
    await loadAdminData(section);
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
    if (title) title.textContent = active ? 'Админ-панель' : 'Логово новелл';
    if (!button) return;
    button.title = active ? 'На основной сайт' : 'Админ-панель';
    button.setAttribute('aria-label', active ? 'На основной сайт' : 'Открыть админ-панель');
    button.querySelector('use')?.setAttribute('href', `assets/icons.svg#icon-${active ? 'arrow-left' : 'sliders'}`);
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
    const activeSection = section ?? content.dataset.activeSection;

    const firstLoad = !content.querySelector('.admin-tabs');
    const canOverview = hasUserPermission('view_admin_overview');
    const canStatistics = hasUserPermission('view_admin_statistics');

    try {
        const [
            dashboardResponse,
            usersResponse, 
            tagsResponse,
            limitPersonalResponse,
            limitCommunityResponse,
            roleThemeResponse,
            novelDetailsLayoutResponse,
            submissionsResponse
        ] = await Promise.all([
            canOverview || canStatistics ? apiRequest('getDashboardData', { stats_only: !canOverview }) : null,
            hasUserPermission('view_users') ? apiRequest('getAllUsers') : null,
            apiRequest('getTags'),
            hasUserPermission('view_site_settings') ? apiRequest('getSetting', { key: 'global_limit_personal' }) : null,
            hasUserPermission('view_site_settings') ? apiRequest('getSetting', { key: 'global_limit_community' }) : null,
            hasUserPermission('view_site_settings') ? apiRequest('getSetting', { key: 'roleTheme' }) : null,
            hasUserPermission('view_site_settings') ? apiRequest('getSetting', { key: 'novelDetailsLayout' }) : null,
            hasUserPermission('view_submissions') ? apiRequest('getSubmissions', { status: 'pending' }, true) : null
        ]);

        const dashboardData = dashboardResponse?.success
            ? dashboardResponse
            : null;
        const usersData = usersResponse?.success
            ? usersResponse.users
            : [];
        const tagsData = tagsResponse?.success && Array.isArray(tagsResponse.tags)
            ? tagsResponse.tags
            : [];

        STATE.tags = tagsData;

        const limitsData = {
            personal: limitPersonalResponse?.success && limitPersonalResponse.value !== null
                ? limitPersonalResponse.value
                : 10, // Лимит по умолчанию, если в БД нет
            community: limitCommunityResponse?.success && limitCommunityResponse.value !== null
                ? limitCommunityResponse.value
                : 50
        };

        const novelDetailsLayout = novelDetailsLayoutResponse?.success
            ? (novelDetailsLayoutResponse.value === 'fixed' ? 'fixed' : 'adaptive')
            : STATE.novelDetailsLayout;
        if (roleThemeResponse?.success && roleThemeResponse.value) STATE.currentRoleTheme = roleThemeResponse.value;
        STATE.novelDetailsLayout = novelDetailsLayout;
        document.documentElement.dataset.novelDetailsLayout = novelDetailsLayout;

        // Логируем ошибки, если были
        if (dashboardResponse?.success === false) console.error("Ошибка загрузки статистики:", dashboardResponse.error);
        if (usersResponse?.success === false) console.error("Ошибка загрузки пользователей:", usersResponse.error);
        if (!tagsResponse?.success) console.error("Ошибка загрузки тегов:", tagsResponse?.error);

        const submissionsData =
            submissionsResponse?.success &&
            Array.isArray(submissionsResponse.submissions)
                ? submissionsResponse.submissions
                : [];

        if (submissionsResponse?.success === false) {
            console.error(
                'Ошибка загрузки заявок:',
                submissionsResponse?.error
            );
        }

        if (!content.isConnected) return;
        renderAdminPanel(dashboardData, usersData, tagsData, limitsData, novelDetailsLayout, submissionsResponse?.success ? submissionsData : null);
        const tabs = [...content.querySelectorAll('[data-admin-tab]')];
        const tab = tabs.find(button => button.dataset.adminTab === activeSection) || tabs[0];
        if (tab) showAdminTab(tab.dataset.adminTab, tab);

    } catch (error) { // Эта ошибка ловит проблемы с самим apiRequest (например, сеть)
        console.error("Критическая ошибка загрузки данных админки:", error);
        if (!content.isConnected) return;
        if (firstLoad) content.innerHTML = `<p class="text-danger admin-startup-error" role="alert">Ошибка загрузки данных. ${escapeHtml(error.message)}</p>`;
        else showToast('Не удалось обновить данные админ-панели', 'error');
    }
}

function renderUsersTableRows(users) {
    if (!users || users.length === 0) {
        return '<tr><td colspan="7" class="text-center">Пользователи не найдены</td></tr>';
    }
    const currentUserId = String(STATE.currentUser?.user_id ?? '');
    const currentUserIsOwner = STATE.currentUser?.role === 'owner' || currentUserId === '0';
    return users.map(user => {
        const isSelf = String(user.user_id) === currentUserId;
        const isProtectedOwner = user.role === 'owner' || String(user.user_id) === '0';
        const canBlock = !isSelf && !isProtectedOwner && (currentUserIsOwner || user.role !== 'admin') &&
            hasUserPermission(user.is_banned ? 'unblock_user' : 'block_user');
        const canDelete = currentUserIsOwner && !isSelf && !isProtectedOwner;
        return `
            <tr>
                <td>${user.user_id}</td>
                <td>${escapeHtml(user.username)}</td>
                <td>${escapeHtml(user.email || '-')}</td>
                <td><span class="role-badge role-${user.role}">${getDisplayRoleName(user.role)}</span></td>
                <td><span class="user-status-badge ${user.is_banned ? 'is-blocked' : 'is-active'}">${user.is_banned ? 'Заблокирован' : 'Активен'}</span></td>
                <td>${formatDate(user.created_at)}</td>
                <td class="table-actions">
                    ${currentUserIsOwner && !isProtectedOwner ? `<button class="btn btn-sm btn-secondary" onclick="editUserRole(${user.user_id}, '${user.role}')">Изменить роль</button>` : ''}
                    ${canBlock ? `<button class="btn btn-sm ${user.is_banned ? 'btn-secondary' : 'btn-warning'}" onclick="handleToggleUserBlock(${user.user_id}, ${user.is_banned ? 'false' : 'true'})">${user.is_banned ? 'Разблокировать' : 'Заблокировать'}</button>` : ''}
                    ${canDelete ? `<button class="btn btn-sm btn-danger" onclick="handleDeleteUser(${user.user_id})">Удалить навсегда</button>` : ''}
                </td>
            </tr>`;
    }).join('');
}

function renderAdminPanel(dashboardData, users, tags, limits, novelDetailsLayout, submissions) {
    const content = getAdminContentRoot();
    if (!content) return;
    const groups = [
        ['', [['stats', 'Обзор', 'grid', 'view_admin_overview'], ['submissions', 'Заявки', 'comment', 'view_submissions'], ['errors', 'Ошибки', 'warning', 'view_admin_errors'], ['library-stats', 'Статистика', 'list', 'view_admin_statistics']]],
        ['Библиотека', [['novels', 'Новеллы', 'library', 'view_admin_novels'], ['authors', 'Авторы', 'book-open', 'view_admin_authors'], ['tags', 'Теги', 'bookmark', 'view_admin_tags']]],
        ['Управление', [
            ['users', 'Пользователи', 'login', 'view_users'],
            ...(isPermissionManager() ? [['access', 'Разрешения', 'lock']] : []),
            ['trash', 'Корзина', 'trash', 'view_trash'], ['settings', 'Настройки', 'sliders', 'view_site_settings']
        ]]
    ].map(([label, tabs]) => [label, tabs.filter(([, , , permission]) => !permission || hasUserPermission(permission))])
        .filter(([, tabs]) => tabs.length);
    if (!groups.length) {
        content.innerHTML = '<p class="text-muted">Для этого аккаунта пока нет доступных разделов.</p>';
        return;
    }
    content.innerHTML = `
        <nav class="admin-tabs" aria-label="Разделы админ-панели">
            ${groups.map(([label, tabs]) => `<div class="admin-nav-group">
                ${label ? `<span class="admin-nav-label">${label}</span>` : ''}
                ${tabs.map(([key, title, icon]) => `<button type="button" data-admin-tab="${key}" class="admin-nav-button" aria-controls="admin-tab-${key}">
                    ${renderUiIcon(icon)}<span>${title}</span>
                </button>`).join('')}
            </div>`).join('')}
        </nav>
        <div class="admin-workspace">
            ${groups.flatMap(([, tabs]) => tabs.map(([key]) => `<div id="admin-tab-${key}" class="admin-tab-content" hidden></div>`)).join('')}
        </div>`;
    const nav = content.querySelector('.admin-tabs');
    nav.addEventListener('click', event => {
        const tab = event.target.closest('[data-admin-tab]');
        if (tab) showAdminTab(tab.dataset.adminTab, tab);
    });
    const statsContent = document.getElementById('admin-tab-stats');
    if (statsContent) statsContent.innerHTML = renderAdminOverview(dashboardData, submissions, {
        calendar: ['admin', 'owner'].includes(STATE.currentUser?.role) || isPermissionManager(),
        submissions: hasUserPermission('view_submissions'),
        errors: hasUserPermission('view_admin_errors'),
        statistics: hasUserPermission('view_admin_statistics')
    });
    const metrics = document.getElementById('admin-tab-library-stats');
    if (metrics) metrics.innerHTML = `<h2>Статистика библиотеки</h2>${adminLibraryMetrics(dashboardData?.stats)}`;
    statsContent?.addEventListener('click', event => {
        const shortcut = event.target.closest('[data-admin-jump]');
        if (!shortcut) return;
        const tab = nav.querySelector(`[data-admin-tab="${shortcut.dataset.adminJump}"]`);
        if (!tab) return;
        showAdminTab(tab.dataset.adminTab, tab);
        const entry = shortcut.dataset.adminEntry && document.getElementById(`admin-submission-${shortcut.dataset.adminEntry}`);
        if (entry) entry.focus();
        else tab.focus({ preventScroll: true });
    });

    const submissionsContent = document.getElementById(
        'admin-tab-submissions'
    );

    if (submissionsContent) {
        const typeNames = {
            author: 'Автор',
            tag: 'Тег',
            novel_request: 'Запрос новеллы',
            other: 'Другое'
        };

        const submissionsHtml =
            submissions && submissions.length > 0
                ? submissions.map(submission => {
                    const aliases = Array.isArray(
                        submission.payload?.aliases
                    )
                        ? submission.payload.aliases
                        : [];

                    return `
                        <article class="submission-card" id="admin-submission-${catalogAttribute(submission.submission_id)}" tabindex="-1">
                            <div class="submission-card-header">
                                <span class="submission-type">
                                    ${escapeHtml(
                                        typeNames[
                                            submission.submission_type
                                        ] || submission.submission_type
                                    )}
                                </span>

                                <span class="submission-status">
                                    Ожидает проверки
                                </span>
                            </div>

                            <h4>
                                ${escapeHtml(submission.title || '')}
                            </h4>

                            ${
                                aliases.length > 0
                                    ? `
                                        <p class="submission-aliases">
                                            <strong>
                                                Альтернативные имена:
                                            </strong>
                                            ${aliases
                                                .map(alias =>
                                                    escapeHtml(alias)
                                                )
                                                .join(', ')}
                                        </p>
                                    `
                                    : ''
                            }

                            ${
                                submission.body
                                    ? `
                                        <p class="submission-body">
                                            ${escapeHtml(submission.body)}
                                        </p>
                                    `
                                    : ''
                            }

                            <div class="submission-meta">
                                Отправитель: #${escapeHtml(
                                    String(submission.created_by || '—')
                                )}
                                ·
                                ${formatDate(submission.created_at)}
                            </div>
                        </article>
                    `;
                }).join('')
                : `
                    <div class="empty-state">
                        <p>Новых заявок пока нет.</p>
                    </div>
                `;

        submissionsContent.innerHTML = `
            <div class="admin-section-header">
                <div>
                    <h3>Заявки</h3>
                    <p class="text-muted">
                        Предложения, ожидающие модерации
                    </p>
                </div>

                <span class="submission-count">
                    ${submissions?.length || 0}
                </span>
            </div>

            <div class="submissions-list">
                ${submissionsHtml}
            </div>
        `;
    }

    // Вкладка "Пользователи"
    const usersContent = document.getElementById('admin-tab-users');
    if (usersContent) {
        usersContent.innerHTML = `
            <h3>Управление пользователями</h3>
            <div class="users-filters">
                ${hasUserPermission('search_users') ? `<input type="search" id="user-search-input" class="form-input" placeholder="Поиск по ID, имени или email...">
                <button class="btn btn-primary" id="user-search-btn">Найти</button>` : ''}
            </div>
            <div class="table-responsive">
                <table class="users-table">
                    <thead>
                        <tr><th>ID</th><th>Имя</th><th>Email</th><th>Роль</th><th>Статус</th><th>Создан</th><th>Действия</th></tr>
                    </thead>
                    <tbody>
                        ${renderUsersTableRows(users)}
                    </tbody>
                </table>
            </div>`;
        
        // --- ПРАВИЛЬНАЯ ПРИВЯЗКА СОБЫТИЙ ---
        // Для клика по кнопке
        document.getElementById('user-search-btn')?.addEventListener('click', handleSearchUsers);

        // Для нажатия Enter в поле поиска
        document.getElementById('user-search-input')?.addEventListener('keypress', e => {
            if (e.key === 'Enter') {
                handleSearchUsers();
            }
        });

    }

    // Вкладка "Доступы"
    const accessContent = document.getElementById('admin-tab-access');
    if (accessContent && isPermissionManager()) setupAdminPermissionSettings(accessContent, users);

    // Вкладка "Теги"
    const tagsContent = document.getElementById('admin-tab-tags');
    if (tagsContent) {
        let tagsHtml = '<p class="text-muted">Теги не загружены или отсутствуют.</p>';
        if (Array.isArray(tags)) {
            if (tags.length > 0) {
                 tagsHtml = tags.map(t => `
                    <div class="item" data-tag-name="${escapeHtml(t.name.toLowerCase())}">
                        <div class="tag-content">
                            <span>${escapeHtml(t.name)}</span>
                            ${t.description ? `<p class="item-description" data-full-description="${escapeHtml(t.description)}">${escapeHtml(t.description)}</p>` : ''}
                        </div>
                        <div class="table-actions">
                            ${hasUserPermission('edit_tag') ? `<button class="btn btn-sm btn-icon btn-secondary" title="Редактировать" onclick="openEditTagModal('${t.id}', '${escapeHtml(t.name)}', this)">
                                ✏️
                            </button>` : ''}
                            ${hasUserPermission('delete_tag') ? `<button class="btn btn-sm btn-danger" title="Удалить" onclick="handleDeleteTag('${t.id}', '${escapeHtml(t.name)}')">
                                🗑️
                            </button>` : ''}
                        </div>
                    </div>`).join('');
            } else {
                tagsHtml = '<p class="text-muted" style="padding: 15px;">Нет добавленных тегов.</p>'; // Добавляем отступ
            }
        } else {
             console.warn("Данные тегов не получены или имеют неверный формат:", tags);
        }

        tagsContent.innerHTML = `
            <h3>Управление тегами</h3>
            ${hasUserPermission('create_tag') ? `<div class="admin-form">
                <div class="form-input-container">
                    <input type="text" id="new-tag-input" placeholder="Название тега" class="form-input">
                    <textarea id="new-tag-desc" placeholder="Описание (опционально)" class="form-input"></textarea>
                </div>
                <button class="btn btn-primary btn-add" onclick="handleAddTag()" title="Добавить тег">+</button>
            </div>` : ''}

            <div class="tag-search-container">
                <input type="search" id="tag-search-input" class="form-input" placeholder="🔍 Поиск тегов..." oninput="filterAdminTags(this.value)">
            </div>

            <div class="items-list" id="admin-tags-list">
                ${tagsHtml}
            </div>`;
    }

    const settingsContent = document.getElementById('admin-tab-settings'); // Новое ID
    if (settingsContent) {
        // Генерируем опции для выпадающего списка
        const themeOptions = Object.keys(ROLE_THEMES).map(themeKey =>
            `<option value="${themeKey}" ${STATE.currentRoleTheme === themeKey ? 'selected' : ''}>
                ${themeKey.charAt(0).toUpperCase() + themeKey.slice(1)}
             </option>`
        ).join('');

        settingsContent.innerHTML = `
            <h3>🎨 Настройки отображения</h3>
            <div class="form-group">
                <label for="role-theme-select">Тема названий ролей</label>
                <select id="role-theme-select" class="form-select" onchange="handleRoleThemeChange(this)"${hasUserPermission('change_role_theme') ? '' : ' disabled'}>
                    ${themeOptions}
                </select>
                <small class="form-help">Выбранная тема будет видна всем пользователям на сайте.</small>
            </div>

            <div class="form-group">
                <label for="novel-details-layout-select">Макет страницы новеллы</label>
                <select id="novel-details-layout-select" class="form-select" onchange="handleNovelDetailsLayoutChange(this)"${hasUserPermission('change_novel_layout') ? '' : ' disabled'}>
                    <option value="adaptive" ${novelDetailsLayout === 'adaptive' ? 'selected' : ''}>Классика (адаптивный)</option>
                    <option value="fixed" ${novelDetailsLayout === 'fixed' ? 'selected' : ''}>Панорама (фиксированный)</option>
                </select>
                <small class="form-help">Общая настройка для всего сайта. Адаптивный макет перестраивает верхние блоки раньше; фиксированный дольше сохраняет обложку, описание и информацию в три колонки. На узких телефонах оба режима остаются удобными.</small>
            </div>

            <hr class="section-divider">
            <h3>Глобальные лимиты</h3>
            <small class="form-help">Лимиты по умолчанию для роли «Создатель».</small>

            <div class="form-group">
                <label for="global-limit-personal">Лимит личных новелл</label>
                <input type="number" id="global-limit-personal" class="form-input" value="${limits.personal}">
            </div>

            <div class="form-group">
                <label for="global-limit-community">Лимит общих новелл</label>
                <input type="number" id="global-limit-community" class="form-input" value="${limits.community}">
            </div>

            <div class="admin-actions">
                ${isPermissionManager() ? '<button class="btn btn-primary" onclick="handleSaveGlobalSettings()">Сохранить лимиты</button>' : ''}
            </div>
            `;
    }

    renderTrashTabContent();
}

/**
 * Фильтрует список тегов в админ-панели по введенному тексту.
 */
function filterAdminTags(query) {
    const listContainer = document.getElementById('admin-tags-list');
    if (!listContainer) return;

    const items = listContainer.querySelectorAll('.item');
    const normalizedQuery = query.toLowerCase().trim();

    items.forEach(item => {
        const tagName = item.dataset.tagName || ''; // Получаем имя из data-атрибута
        if (tagName.includes(normalizedQuery)) {
            item.style.display = 'flex'; // Показываем
        } else {
            item.style.display = 'none'; // Скрываем
        }
    });
}

// 1. Новая функция, которая создаёт красивое модальное окно
function showRoleChangeModal(userId, currentRole) {
    const roles = ['reader', 'creator', 'admin']; // Роль 'owner' нельзя назначить
    
    const optionsHtml = roles.map(role => 
        `<option value="${role}" ${role === currentRole ? 'selected' : ''}>
            ${getDisplayRoleName(role)}
        </option>`
    ).join('');

    const modal = document.createElement('div');
    modal.className = 'modal show visible';
    modal.innerHTML = `
        <div class="modal-content prompt-modal">
            <h3>Изменение роли</h3>
            <p class="modal-text">Выберите новую роль для пользователя с ID: ${userId}</p>
            <select class="form-select" id="role-select">${optionsHtml}</select>
            <div class="modal-actions">
                <button class="btn btn-primary">Сохранить</button>
                <button class="btn btn-secondary">Отмена</button>
            </div>
        </div>
    `;
    
    document.body.appendChild(modal);

    const cleanup = () => modal.remove();
    
    modal.querySelector('.btn-primary').onclick = async () => {
        const newRole = modal.querySelector('#role-select').value;
        cleanup();
        clearCache();
        
        // 2. Вызываем старую логику, но уже с выбранной ролью
        showLoading(true, { title: 'Изменение роли...' });
        try {
            const response = await apiPostRequest('updateUserRole', { user_id: userId, new_role: newRole });
            if (response.success) {
                showToast('Роль успешно изменена!', 'success');
                loadAdminData(); // Перезагружаем данные админки
            } else {
                throw new Error(response.error);
            }
        } catch (error) {
            showToast('Ошибка: ' + error.message, 'error');
        } finally {
            showLoading(false);
        }
    };
    
    modal.querySelector('.btn-secondary').onclick = cleanup;
}

/**
 * Открывает модальное окно для редактирования тега.
 */
function openEditTagModal(tagId, tagName, buttonElement) {
    // Находим родительский элемент .item, чтобы добраться до описания
    const itemElement = buttonElement.closest('.item');
    const descriptionElement = itemElement.querySelector('.item-description');
    // Получаем полное описание из data-атрибута или пусто, если элемента нет
    const currentDescription = descriptionElement ? descriptionElement.dataset.fullDescription || '' : '';

    // Удаляем старое модальное окно, если оно есть
    const existingModal = document.getElementById('edit-tag-modal');
    if (existingModal) {
        existingModal.remove();
    }

    // Создаем новое модальное окно
    const modal = document.createElement('div');
    modal.id = 'edit-tag-modal';
    modal.className = 'modal show visible'; // Классы для показа
    modal.innerHTML = `
        <div class="modal-content">
            <button class="close-btn" onclick="document.getElementById('edit-tag-modal').remove()">×</button>
            <h3>Редактирование тега</h3>
            <input type="hidden" id="edit-tag-id" value="${tagId}">

            <div class="form-group">
                <label for="edit-tag-name">Название *</label>
                <input type="text" id="edit-tag-name" class="form-input" value="${escapeHtml(tagName)}" required>
            </div>

            <div class="form-group">
                <label for="edit-tag-description">Описание</label>
                <textarea id="edit-tag-description" class="form-textarea" rows="4">${escapeHtml(currentDescription)}</textarea>

            <div class="modal-actions">
                <button class="btn btn-primary" onclick="handleUpdateTag()">Сохранить</button>
                <button class="btn btn-secondary" onclick="document.getElementById('edit-tag-modal').remove()">Отмена</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    // Фокус на поле названия
    const nameInput = document.getElementById('edit-tag-name');
    if (nameInput) {
        nameInput.focus();
        nameInput.select(); // Выделяем текст для удобства
    }
}

// 3. Старую функцию `editUserRole` теперь просто заменяем на вызов новой
function editUserRole(userId, currentRole) {
    showRoleChangeModal(userId, currentRole);
}

async function handleRoleThemeChange(selectElement) {
    const newTheme = selectElement.value;
    showLoading(true, { title: 'Смена темы ролей...' });
    try {
        const response = await apiPostRequest('setRoleTheme', { theme: newTheme });
        if (response.success) {
            showToast('Тема ролей успешно изменена!', 'success');
            // Обновляем состояние на клиенте, чтобы сразу видеть изменения
            STATE.currentRoleTheme = newTheme;
            // Можно перезагрузить админку для чистоты
            loadAdminData();
        } else {
            throw new Error(response.error);
        }
    } catch (error) {
        showToast('Ошибка: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

/**
 * Сохраняет глобальные лимиты из админ-панели
 */
async function handleSaveGlobalSettings() {
    const personalLimit = document.getElementById('global-limit-personal').value;
    const communityLimit = document.getElementById('global-limit-community').value;

    showLoading(true, { title: 'Сохранение лимитов...' });
    try {
        const response = await apiPostRequest('setGlobalLimits', { 
            personalLimit: personalLimit, 
            communityLimit: communityLimit 
        });
        
        if (response.success) {
            showToast(response.message, 'success');
        } else {
            throw new Error(response.error);
        }
    } catch (error) {
        showToast('Ошибка: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

// Обработчик для кнопки поиска
async function handleSearchUsers() {
    const query = document.getElementById('user-search-input').value;
    showLoading(true, { title: 'Поиск...' });
    try {
        const response = await apiRequest('searchUsers', { query });
        if (response.success) {
            const tableBody = document.querySelector('#admin-tab-users tbody');
            if (tableBody) {
                tableBody.innerHTML = renderUsersTableRows(response.users);
            }
        } else { 
            throw new Error(response.error); 
        }
    } catch (error) {
        showToast('Ошибка поиска: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

function handleToggleUserBlock(userId, shouldBlock) {
    showConfirmModal(
        shouldBlock ? 'Заблокировать пользователя' : 'Разблокировать пользователя',
        shouldBlock
            ? `Пользователь ID ${userId} сразу выйдет из аккаунта и не сможет войти снова, пока вы его не разблокируете.`
            : `Пользователь ID ${userId} снова сможет войти на сайт.`,
        async () => {
            showLoading(true, { title: shouldBlock ? 'Блокировка...' : 'Разблокировка...' });
            try {
                const response = await apiPostRequest(shouldBlock ? 'blockUser' : 'unblockUser', { user_id: userId });
                if (response.success) {
                    showToast(response.message, 'success');
                    await loadAdminData();
                } else { throw new Error(response.error); }
            } catch (error) {
                showToast('Ошибка: ' + error.message, 'error');
            } finally {
                showLoading(false);
            }
        }
    );
}

async function handleNovelDetailsLayoutChange(selectElement) {
    const previousLayout = STATE.novelDetailsLayout || 'adaptive';
    const newLayout = selectElement.value === 'fixed' ? 'fixed' : 'adaptive';
    showLoading(true, { title: 'Смена макета страницы новеллы...' });
    try {
        const response = await apiPostRequest('setNovelDetailsLayout', { layout: newLayout });
        if (!response.success) throw new Error(response.error);

        STATE.novelDetailsLayout = newLayout;
        document.documentElement.dataset.novelDetailsLayout = newLayout;
        showToast('Макет страницы новеллы изменён для всего сайта', 'success');
    } catch (error) {
        STATE.novelDetailsLayout = previousLayout;
        document.documentElement.dataset.novelDetailsLayout = previousLayout;
        selectElement.value = previousLayout;
        showToast('Ошибка: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

// Полное удаление доступно только владельцу и специально требует два подтверждения.
function handleDeleteUser(userId) {
    showConfirmModal(
        'Безвозвратное удаление пользователя',
        `Пользователь ID ${userId} и все его личные данные будут удалены. Его новеллы сохранятся и перейдут владельцу сайта. Продолжить?`,
        () => {
            showConfirmModal(
                'Последнее подтверждение',
                'Отменить это действие после удаления будет невозможно. Обычно безопаснее использовать блокировку.',
                async () => {
                    showLoading(true, { title: 'Полное удаление пользователя...' });
                    try {
                        const response = await apiPostRequest('deleteUser', { user_id: userId });
                        if (response.success) {
                            showToast(response.message, 'success');
                            await loadAdminData();
                        } else { throw new Error(response.error); }
                    } catch (error) {
                        showToast('Ошибка удаления: ' + error.message, 'error');
                    } finally {
                        showLoading(false);
                    }
                }
            );
        }
    );
}

/**
 * Обработчик добавления тега с проверкой дублей и индикатором загрузки.
 */
async function handleAddTag() {
    const input = document.getElementById('new-tag-input');
    const descInput = document.getElementById('new-tag-desc');
    const name = input?.value.trim();
    const description = descInput?.value.trim() || '';

    if (!name) {
        showToast('Введите название тега', 'warning');
        return;
    }

    // --- Клиентская проверка на дубликат ---
    const existingTags = Array.from(document.querySelectorAll('#admin-tab-tags .item span'))
                              .map(span => span.textContent.trim().toLowerCase());
    if (existingTags.includes(name.toLowerCase())) {
        showToast(`Тег "${name}" уже существует`, 'warning');
        return;
    }
    // --- Конец проверки ---

    showLoading(true, { title: 'Добавление тега...' }); // Показываем спиннер
    try {
        const response = await apiPostRequest('addTag', { name, description });
        if (response.success) {
            showToast('Тег добавлен', 'success');
            if (input) input.value = '';
            if (descInput) descInput.value = '';
            clearCache(); // Очищаем кэш
            await loadAdminData(); // Перезагружаем данные админки
        } else {
            throw new Error(response.error || 'Ошибка добавления тега');
        }
    } catch (error) {
        showToast('Ошибка: ' + error.message, 'error');
    } finally {
        showLoading(false); // Прячем спиннер
    }
}

/**
 * Обрабатывает сохранение изменений тега из модального окна.
 */
async function handleUpdateTag() {
    const id = document.getElementById('edit-tag-id').value;
    const nameInput = document.getElementById('edit-tag-name');
    const descriptionInput = document.getElementById('edit-tag-description');

    const name = nameInput?.value.trim();
    const description = descriptionInput?.value.trim() || '';

    if (!name) {
        showToast('Название тега не может быть пустым', 'warning');
        if (nameInput) nameInput.focus(); // Фокус на поле
        return;
    }

    showLoading(true, { title: 'Сохранение изменений...' });

    try {
        // Вызываем действие updateTag на сервере
        const response = await apiPostRequest('updateTag', { id, name, description });

        if (response.success) {
            showToast('Тег успешно обновлен', 'success');
            document.getElementById('edit-tag-modal')?.remove(); // Закрываем модалку
            clearCache(); // Очищаем кэш
            await loadAdminData(); // Перезагружаем данные админки
        } else {
            throw new Error(response.error || 'Ошибка обновления тега');
        }
    } catch (error) {
        showToast('Ошибка: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

/**
 * Обработчик удаления тега с подтверждением и индикатором загрузки.
 */
function handleDeleteTag(id, name) {
    showConfirmModal(
        'Удаление тега',
        `Вы уверены, что хотите удалить тег "${escapeHtml(name)}"? Он будет помечен как неактивный.`,
        async () => {
            showLoading(true, { title: 'Удаление тега...' }); // Показываем спиннер
            try {
                const response = await apiPostRequest('deleteTag', { id });
                if (response.success) {
                    showToast('Тег удалён (помечен неактивным)', 'success');
                    clearCache(); // Очищаем кэш
                    await loadAdminData(); // Перезагружаем данные админки
                } else {
                    throw new Error(response.error || 'Ошибка удаления тега');
                }
            } catch (error) {
                showToast('Ошибка: ' + error.message, 'error');
            } finally {
                showLoading(false); // Прячем спиннер
            }
        }
    );
}

// ==========================================
// ВКЛАДКИ И КОРЗИНА
// ==========================================

function isPermissionManager() {
    return STATE.currentUser?.role === 'owner' || String(STATE.currentUser?.user_id) === '0';
}

function setupAdminPermissionSettings(root, users) {
    root.innerHTML = `<div class="admin-permission-settings">
        <h3>Персональные доступы</h3>
        <form role="search" class="admin-content-search">
            <input type="search" name="query" class="form-input" maxlength="120" aria-label="Имя или почта пользователя" placeholder="Имя или почта пользователя">
            <button type="submit" class="btn btn-secondary">Найти</button>
        </form>
        <div class="form-group">
            <label for="admin-permission-user">Пользователь</label>
            <select id="admin-permission-user" class="form-select"></select>
            <p class="form-help" data-permission-role hidden></p>
        </div>
        <p data-permission-status role="status" class="text-muted"></p>
        <form data-permission-form hidden>
            <div data-permission-fields></div>
            <button type="submit" class="btn btn-primary btn-sm">Сохранить</button>
            <button type="button" class="btn btn-secondary btn-sm" data-reset-permissions>Вернуть по роли</button>
        </form>
    </div>`;
    const search = root.querySelector('form[role="search"]');
    const picker = root.querySelector('#admin-permission-user');
    const editor = root.querySelector('[data-permission-form]');
    const fields = root.querySelector('[data-permission-fields]');
    const status = root.querySelector('[data-permission-status]');
    const role = root.querySelector('[data-permission-role]');
    const showRole = value => {
        role.hidden = !value;
        role.textContent = value ? `Текущая роль · ${getDisplayRoleName(value)}` : '';
    };
    const renderUsers = rows => {
        const available = (rows || []).filter(user => user.role !== 'owner' && String(user.user_id) !== '0');
        picker.replaceChildren(new Option(available.length ? 'Выберите пользователя' : 'Пользователи не найдены', ''));
        for (const user of available) {
            const option = new Option(`${user.username || user.email || 'Пользователь'} · ID ${user.user_id}`, user.user_id);
            option.dataset.role = user.role || '';
            picker.add(option);
        }
        showRole('');
    };
    renderUsers(users);

    let requestId = 0;
    const showSettings = result => {
        showRole(result.role || picker.selectedOptions[0]?.dataset.role);
        const groups = new Map();
        for (const { key, group = 'Авторы', label, defaultAllowed } of result.permissions) {
            if (!groups.has(group)) {
                const section = document.createElement('details');
                section.open = groups.size === 0;
                const heading = document.createElement('summary');
                heading.textContent = group;
                section.append(heading);
                groups.set(group, section);
            }
            const row = document.createElement('label');
            row.className = 'admin-permission-row';
            const caption = document.createElement('span');
            caption.textContent = label;
            const select = document.createElement('select');
            select.className = 'form-select';
            select.name = key;
            const inherited = defaultAllowed === null ? 'По роли и доступу к проекту' : `По роли: ${defaultAllowed ? 'разрешено' : 'запрещено'}`;
            select.add(new Option(inherited, ''));
            select.add(new Option('Разрешить', 'true'));
            select.add(new Option('Запретить', 'false'));
            if (Object.hasOwn(result.overrides, key)) select.value = String(result.overrides[key]);
            row.append(caption, select);
            groups.get(group).append(row);
        }
        fields.replaceChildren(...groups.values());
        editor.hidden = false;
    };
    editor.querySelector('[data-reset-permissions]').addEventListener('click', () => {
        fields.querySelectorAll('select').forEach(select => { select.value = ''; });
    });
    search.addEventListener('submit', async event => {
        event.preventDefault();
        const query = search.elements.query.value.trim();
        const id = ++requestId;
        editor.hidden = true;
        picker.disabled = true;
        status.textContent = 'Поиск…';
        try {
            const result = await apiRequest('searchUsers', { query }, true);
            if (id !== requestId) return;
            if (!result.success) throw new Error(result.error);
            renderUsers(result.users);
            status.textContent = '';
        } catch (error) {
            if (id === requestId) status.textContent = error.message;
        } finally {
            if (id === requestId) picker.disabled = false;
        }
    });
    picker.addEventListener('change', async () => {
        const id = ++requestId;
        const user_id = picker.value;
        editor.hidden = true;
        showRole(picker.selectedOptions[0]?.dataset.role);
        status.textContent = user_id ? 'Загрузка доступов…' : '';
        if (!user_id) return;
        try {
            const result = await apiRequest('getUserPermissionOverrides', { user_id }, true);
            if (id !== requestId) return;
            if (!result.success) throw new Error(result.error);
            showSettings(result);
            status.textContent = '';
        } catch (error) {
            if (id === requestId) status.textContent = error.message;
        }
    });
    editor.addEventListener('submit', async event => {
        event.preventDefault();
        const user_id = picker.value;
        if (!user_id || editor.hidden || picker.disabled) return;
        const overrides = Object.fromEntries([...new FormData(editor)].filter(([, value]) => value).map(([key, value]) => [key, value === 'true']));
        for (const element of [picker, ...search.elements, ...editor.elements]) element.disabled = true;
        status.textContent = 'Сохранение…';
        try {
            const result = await apiPostRequest('setUserPermissionOverrides', { user_id, overrides });
            if (!result.success) throw new Error(result.error);
            showSettings(result);
            status.textContent = 'Разрешения сохранены.';
        } catch (error) {
            status.textContent = error.message;
        } finally {
            for (const element of [picker, ...search.elements, ...editor.elements]) element.disabled = false;
        }
    });
}

function showAdminTab(tabName, buttonElement) {
    const root = buttonElement?.closest('.admin-content');
    if (!root) return;
    const activeId = buttonElement.getAttribute('aria-controls');
    root.dataset.activeSection = tabName;
    root.querySelectorAll('.admin-tab-content').forEach(content => {
        content.hidden = content.id !== activeId;
        if (content.hidden) return;
        if (['authors', 'novels'].includes(tabName) && !content.hasChildNodes()) setupAdminContentList(content, tabName);
        if (tabName === 'errors' && !content.hasChildNodes()) setupAdminErrors(content);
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

function setupAdminContentList(root, kind) {
    const authors = kind === 'authors';
    root.innerHTML = `<div class="admin-content-list-header">
        <h3>${authors ? 'Авторы' : 'Новеллы'}</h3>
        <form role="search" class="admin-content-search">
            <input type="search" name="query" class="form-input" maxlength="120" aria-label="${authors ? 'Имя или псевдоним автора' : 'Название новеллы'}" placeholder="${authors ? 'Имя или псевдоним' : 'Название новеллы'}">
            <button type="submit" class="btn btn-secondary">Найти</button>
        </form>
    </div><div data-admin-list aria-live="polite"></div>`;
    const form = root.querySelector('form');
    const list = root.querySelector('[data-admin-list]');
    let requestNumber = 0;
    let query = '';
    const load = async (offset = 0) => {
        const request = ++requestNumber;
        list.innerHTML = '<p class="text-muted">Загрузка…</p>';
        try {
            const result = await apiRequest('getAdminContentList', { kind, query, offset });
            if (!root.isConnected || request !== requestNumber) return;
            if (!result.success) throw new Error(result.error);
            list.innerHTML = `${result.items.length ? `<ul class="admin-content-list">${result.items.map(item => {
                const href = authors ? getAuthorHref(item) : `?page=novel-details&amp;id=${encodeURIComponent(['private', 'link_only'].includes(item.access_type) && item.slug ? item.slug : item.novel_id)}`;
                const meta = authors ? item.pinyin : [item.year, { public: 'Публичная', private: 'Приватная', link_only: 'По ссылке' }[item.access_type]].filter(Boolean).join(' · ');
                return `<li><a href="${href}" onclick="handleLinkClick(event)">${escapeHtml(authors ? item.name : item.title)}</a>${meta ? `<small>${escapeHtml(meta)}</small>` : ''}</li>`;
            }).join('')}</ul>` : '<p class="text-muted">Ничего не найдено.</p>'}
            ${offset || result.hasMore ? `<div class="admin-content-list-pages">
                <button type="button" class="btn btn-secondary btn-sm" data-prev ${offset ? '' : 'disabled'}>Предыдущая</button>
                <span>Страница ${Math.floor(offset / result.pageSize) + 1}</span>
                <button type="button" class="btn btn-secondary btn-sm" data-next ${result.hasMore ? '' : 'disabled'}>Следующая</button>
            </div>` : ''}`;
            list.querySelector('[data-prev]')?.addEventListener('click', () => load(Math.max(0, offset - result.pageSize)));
            list.querySelector('[data-next]')?.addEventListener('click', () => load(offset + result.pageSize));
        } catch (error) {
            if (request === requestNumber) list.innerHTML = `<p class="text-muted">${escapeHtml(error.message || 'Не удалось загрузить список')}</p>`;
        }
    };
    form.addEventListener('submit', event => {
        event.preventDefault();
        query = form.elements.query.value.trim();
        void load();
    });
    void load();
}

async function renderTrashTabContent() {
    const container = document.getElementById('admin-tab-trash'); // ID вкладки
    if (!container) return;
    container.innerHTML = '<div class="loading-spinner"><div class="spinner"></div> Загрузка корзины...</div>';

    try {
        // Запрашиваем данные корзины с сервера
        const response = await apiRequest('getTrash');
        if (!response.success) throw new Error(response.error);

        const items = response.items || [];

        // Собираем HTML для каждого элемента
        const itemsHtml = items.map(item => {
            // ✨ ИСПОЛЬЗУЕМ ГОТОВОЕ ПОЛЕ 'title' ✨
            const title = item.title || `Неизвестный ${item.item_type}`;

            return `
                <div class="item trash-item">
                    <div class="trash-item-info">
                        <strong>${item.item_type === 'novel' ? 'Новелла' : 'Глава'}</strong>
                        <p>${escapeHtml(title)}</p>
                        <small>ID: ${item.item_id} | Удалено: ${formatDateShort(item.deleted_at)}</small>
                    </div>
                    <div class="table-actions trash-item-actions">
                         <button class="btn btn-sm btn-icon" title="Предпросмотр (скоро)" disabled>👁️</button>
                         ${hasUserPermission('restore_from_trash') ? `<button class="btn btn-sm btn-success" title="Восстановить"
                                onclick="restoreFromTrash('${item.item_type}', '${item.item_id}')">
                            ↩️
                         </button>` : ''}
                         ${hasUserPermission(item.item_type === 'novel' ? 'permanently_delete_novel' : 'permanently_delete_chapter') ? `<button class="btn btn-sm btn-danger" title="Удалить навсегда"
                                 onclick="deleteFromTrashPermanent('${item.item_type}', '${item.item_id}')">
                             🗑️
                         </button>` : ''}
                    </div>
                </div>`;
        }).join('');

        // Финальная отрисовка вкладки
        container.innerHTML = `
            <h3><i class="fas fa-trash"></i> Управление корзиной</h3>
            <div class="admin-actions">
                 ${hasUserPermission('empty_trash') ? `<button class="btn btn-danger" onclick="emptyTrashConfirm()">
                    <i class="fas fa-times-circle"></i> Очистить корзину
                </button>` : ''}
            </div>
            <div class="items-list">
                ${items.length > 0 ? itemsHtml : '<p class="text-muted" style="text-align: center; padding: 2rem;">Корзина пуста</p>'}
            </div>
        `;
    } catch (error) {
        container.innerHTML = `<p class="text-danger">Ошибка загрузки корзины: ${error.message}</p>`;
    }
}

function restoreFromTrash(itemType, itemId) {
    showConfirmModal('Восстановление элемента', 'Вы уверены, что хотите восстановить этот элемент?', async () => {
        showLoading(true, { title: 'Восстановление' });
        try {
            const response = await apiPostRequest('restoreFromTrash', { itemType, itemId });
            if (response.success) {
                showToast('Восстановлено!', 'success');
                clearCache();
                renderTrashTabContent(); // ✨ Обновляем содержимое вкладки
            } else { throw new Error(response.error || 'Ошибка восстановления'); }
        } catch (error) { showToast('Ошибка: ' + error.message, 'error'); } 
        finally { showLoading(false); }
    });
}

function deleteFromTrashPermanent(itemType, itemId) {
    showConfirmModal(
        'Удалить навсегда?',
        'ВНИМАНИЕ! Это действие необратимо. Элемент будет удален из системы полностью (включая файлы на Диске, если применимо). Продолжить?',
        async () => {
            showLoading(true, { title: 'Полное удаление...' });
            try {
                // ✨ ВЫЗЫВАЕМ ПРАВИЛЬНЫЕ ДЕЙСТВИЯ ✨
                const action = itemType === 'novel' ? 'permanentDeleteNovel' : 'permanentDeleteChapter';
                const params = itemType === 'novel' ? { novelId: itemId } : { chapterId: itemId };

                // permanent: true БОЛЬШЕ НЕ НУЖЕН

                const response = await apiPostRequest(action, params);

                if (response.success) {
                    showToast('Элемент удален навсегда', 'success');
                    renderTrashTabContent(); // Обновляем содержимое вкладки корзины
                } else {
                    throw new Error(response.error || `Не удалось удалить ${itemType}`);
                }
            } catch (error) {
                showToast(`Ошибка удаления: ${error.message}`, 'error');
            } finally {
                showLoading(false);
            }
        }
    );
}

function emptyTrashConfirm() {
    showConfirmModal(
        'Очистить корзину?',
        'Вы уверены, что хотите полностью очистить корзину? Все элементы в ней будут удалены НАВСЕГДА (включая файлы на Диске). Это действие необратимо.',
        async () => {
            showLoading(true, { title: 'Очистка корзины...' });
            try {
                const response = await apiPostRequest('emptyTrash', {}); // Вызываем emptyTrash на сервере
                if (response.success) {
                    showToast(response.message || 'Корзина очищена', 'success');
                    renderTrashTabContent(); // Обновляем вкладку
                } else {
                    // Показываем сообщение об ошибке с сервера, если есть
                    throw new Error(response.message || response.error || 'Не удалось очистить корзину');
                }
            } catch (error) {
                 // Показываем ошибку в виде модального окна, т.к. сообщение может быть длинным
                 showAlertModal('Ошибка при очистке', error.message, 'error');
                 // На всякий случай обновляем вкладку, чтобы увидеть, что осталось
                 renderTrashTabContent();
            } finally {
                showLoading(false);
            }
        }
    );
}

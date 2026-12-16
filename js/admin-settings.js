// Настройки загружаются при первом открытии. У каждого раздела свой черновик и статус.
function setupAdminSettings(root) {
    const owner = isPermissionManager();
    const parts = [
        ...(owner ? [['home', 'Главная', 'site-home', true]] : []),
        ['layout', 'Новеллы', 'novel-spines', hasUserPermission('change_novel_layout')],
        ['roles', 'Роли', 'login', hasUserPermission('change_role_theme')],
        ['login', 'Вход', 'door-open', hasUserPermission('change_login_theme')],
        ['limits', 'Лимиты', 'sliders', owner]
    ];
    const themes = { default: 'Стандартная', 'сянься': 'Сянься' };
    const themeKeys = Object.keys(themes);
    const loginThemes = { river: 'Фонарь на реке', quiet: 'Тихий вход' };
    const layouts = { adaptive: 'Классика', fixed: 'Панорама' };
    const get = selector => root.querySelector(selector);
    const icon = renderUiIcon, h = catalogAttribute;
    const saved = {}, draft = {}, errors = {};
    let section = parts[0][0], busy = false, feedback = '', editor, catalog;
    let activeShelf = 'recommendations';
    const panel = key => get('[data-pane="' + key + '"]');
    const changed = key => JSON.stringify(saved[key]) !== JSON.stringify(draft[key]);
    const validLimits = () => !draft.limits || Object.values(draft.limits).every(v =>
        /^\d+$/.test(v) && Number.isSafeInteger(Number(v)));
    root.classList.add('site-prefs');
    root.innerHTML = `<div class="prefs-grid">
        <nav aria-label="Разделы настроек">${parts.map(([key, title, glyph]) =>
            `<button type="button" data-part="${key}" aria-controls="prefs-${key}">${icon(glyph)}<span>${title}<small></small></span></button>`
        ).join('')}</nav>
        <div class="prefs-work">${parts.map(([key]) =>
            `<section data-pane="${key}" id="prefs-${key}" hidden></section>`).join('')}</div>
        </div><div class="prefs-save"><p role="status"></p>
        <button data-revert type="button" hidden>Отменить</button>
        <button data-save type="button" disabled>${icon('check')}Сохранить</button></div>`;
    setupAdminOverviewHints(root, 'prefs-hint');

    function update() {
        const dirty = parts.filter(([key]) => changed(key));
        const quantity = (n, one, many) => n + ' ' + getNounEnding(Number(n), one, many, many);
        const hints = {
            home: 'Подборки и объявление', layout: layouts[draft.layout], roles: themes[draft.roles],
            login: loginThemes[draft.login],
            limits: !validLimits() ? 'Проверьте значения' : draft.limits &&
                quantity(draft.limits.personal, 'личная', 'личных') + ' · ' + quantity(draft.limits.community, 'общая', 'общих')
        };
        for (const [key] of parts) {
            const button = get('[data-part="' + key + '"]');
            button.setAttribute('aria-current', key === section ? 'true' : 'false');
            button.classList.toggle('edited', changed(key));
            button.querySelector('small').textContent = errors[key] ? 'Ошибка загрузки' : hints[key] || '';
            panel(key).hidden = key !== section;
        }
        const writable = parts.find(([key]) => key === section)[3];
        const message = get('.prefs-save p');
        message.classList.toggle('prefs-error', !validLimits() || Boolean(feedback));
        message.textContent = busy ? 'Сохраняем…' : feedback || (!validLimits()
            ? 'Лимиты должны быть целыми числами от нуля.'
            : dirty.length ? 'Изменения — ' + dirty.map(([, title]) => title).join(', ')
            : !writable ? 'Доступно только для просмотра.' : 'Изменения применятся после сохранения.');
        get('[data-revert]').hidden = !dirty.length || busy;
        get('[data-save]').hidden = !dirty.length && !writable;
        get('[data-save]').disabled = busy || !dirty.length || !validLimits();
    }

    function renderRoles() {
        const roles = ['reader', 'creator', 'moderator', 'admin', 'owner'];
        return `<h2>Названия ролей</h2><p>Тема меняет названия на всём сайте. Права пользователей сохраняются.</p>
            <div class="prefs-roles">
            <div class="prefs-cycle" role="group" aria-label="Тема названий ролей">
                <button type="button" data-cycle="-1" aria-label="Предыдущая тема">${icon('arrow-left')}</button>
                <strong aria-live="polite"></strong>
                <button type="button" data-cycle="1" aria-label="Следующая тема">${icon('arrow-left')}</button>
            </div>
            ${roles.map((role,i) => `<div class="prefs-pair"><span>${h(ROLE_THEMES.default[role])}</span>
                ${icon('arrow-left')}<strong class="prefs-r${i}" data-role="${role}"></strong></div>`).join('')}
            </div>`;
    }

    function renderLogin() {
        return `<h2>Оформление входа</h2><p>Одна тема для всех посетителей. Примерить её можно без выхода из аккаунта.</p>
            <div class="prefs-roles prefs-login">
                <div class="prefs-cycle" role="group" aria-label="Оформление входа">
                    <button type="button" data-cycle="-1" aria-label="Предыдущая тема">${icon('arrow-left')}</button>
                    <strong aria-live="polite"></strong>
                    <button type="button" data-cycle="1" aria-label="Следующая тема">${icon('arrow-left')}</button>
                </div>
                <button type="button" data-login-preview aria-label="Посмотреть анимацию входа">
                    <span class="prefs-login-sample" aria-hidden="true"><i></i><i></i><i></i></span>
                    <span>Посмотреть анимацию</span>
                </button>
            </div>`;
    }

    function renderLayouts() {
        const bars = '<i></i>'.repeat(6);
        return `<h2>Страница новеллы</h2><p>Расположение обложки, описания и сведений о книге.</p>
            <div class="prefs-layouts" role="group" aria-label="Макет страницы новеллы">
            ${Object.entries(layouts).map(([key, name]) =>
                `<button type="button" data-option="${key}">
                    <span class="prefs-sketch" aria-hidden="true"><i></i><span>${bars}</span>${key === 'fixed' ? '<span>' + bars + '</span>' : ''}</span>
                    <strong>${name}${icon('check')}</strong>
                    <small>${key === 'fixed' ? 'Три колонки. На телефоне панели можно листать свайпом.' :
                        'На узком экране сведения о книге переходят в отдельную вкладку.'}</small>
                </button>`).join('')}</div>`;
    }

    function renderLimits() {
        return `<h2>Лимиты новелл</h2><p>Для каждого пользователя с правом создавать новеллы. Личный лимит имеет приоритет для своего типа новелл. У владельца ограничений нет.</p>
            <div class="prefs-nums">${['personal','community'].map((key,i) =>
                `<label>${i ? 'Общие' : 'Личные'}<input type="text" inputmode="numeric" autocomplete="off" data-limit="${key}" value="${h(draft.limits[key])}"></label>`
            ).join('')}</div>
            <p>Ноль запрещает создание новых новелл этого типа. Существующие останутся на месте. Новеллы в корзине не учитываются.</p>`;
    }

    function renderHome() {
        return `<label class="prefs-note"><span>Объявление <small data-length></small></span>
            <textarea rows="2" maxlength="600" placeholder="Текст над рекомендациями" autocomplete="off"></textarea></label>
            <div class="prefs-editor"></div>`;
    }
    function highlight(key) {
        for (const b of panel(key).querySelectorAll('[data-option]')) b.setAttribute('aria-pressed', b.dataset.option === draft[key]);
        if (key === 'login') {
            const part = panel(key);
            part.dataset.theme = draft.login;
            part.querySelector('.prefs-cycle strong').textContent = loginThemes[draft.login];
        } else if (key === 'roles') {
            panel(key).querySelector('.prefs-cycle strong').textContent = themes[draft.roles];
            for (const el of panel(key).querySelectorAll('[data-role]')) el.textContent = ROLE_THEMES[draft.roles][el.dataset.role];
        }
    }
    function render(key) {
        const part = panel(key);
        part.innerHTML = { home: renderHome, layout: renderLayouts, roles: renderRoles, login: renderLogin, limits: renderLimits }[key]();
        if (!parts.find(([id]) => id === key)[3]) part.querySelectorAll('input,button:not([data-login-preview])').forEach(el => el.disabled = true);
        if (key === 'home') {
            get('textarea').value = draft.home.announcement;
            get('[data-length]').textContent = draft.home.announcement.length + ' / 600';
            editor?.destroy();
            editor = setupHomePicks(get('.prefs-editor'), catalog, draft.home, saved.home, activeShelf, key => {
                activeShelf = key;
                feedback = '';
                update();
            });
        } else highlight(key);
    }

    async function setting(key) {
        const result = await apiRequest('getSetting', { key }, true);
        if (!result.success) throw new Error(result.error);
        return result.value;
    }
    async function read(key) {
        if (key === 'login') return await setting('loginTheme') === 'quiet' ? 'quiet' : 'river';
        if (key === 'roles') {
            const theme = await setting('roleTheme');
            return themeKeys.includes(theme) ? theme : 'default';
        }
        if (key === 'layout') return await setting('novelDetailsLayout') === 'fixed' ? 'fixed' : 'adaptive';
        if (key === 'limits') {
            const [personal, community] = await Promise.all([setting('global_limit_personal'), setting('global_limit_community')]);
            return { personal: String(personal ?? 10), community: String(community ?? 50) };
        }
        const result = await apiRequest('getHomeEditorialForEdit', {}, true);
        if (!result.success || !result.editorial?.shelves || !Array.isArray(result.novels)) throw new Error(result.error);
        catalog = result;
        return result.editorial;
    }
    async function load(key) {
        const part = panel(key);
        delete errors[key];
        part.innerHTML = '<div class="prefs-wait" role="status" aria-label="Загрузка"><i></i><i></i><i></i></div>';
        try {
            const value = await read(key);
            if (!root.isConnected) return;
            saved[key] = value;
            draft[key] = structuredClone(value);
            render(key);
        } catch (error) {
            errors[key] = true;
            part.innerHTML = '<div class="prefs-wait"><p>Не удалось загрузить раздел.</p><button type="button" data-retry>Повторить</button></div>';
        }
        update();
    }

    async function write(key) {
        const value = draft[key];
        const [action, data] = {
            home: ['saveHomeEditorial', { editorial: value }],
            layout: ['setNovelDetailsLayout', { layout: value }],
            roles: ['setRoleTheme', { theme: value }],
            login: ['setLoginTheme', { theme: value }],
            limits: ['setGlobalLimits', { personalLimit: value.personal, communityLimit: value.community }]
        }[key];
        const result = await apiPostRequest(action, data);
        if (!result.success) throw new Error(result.error || 'Не удалось сохранить изменения.');
        if (key === 'layout') {
            STATE.novelDetailsLayout = value;
            document.documentElement.dataset.novelDetailsLayout = value;
        } else if (key === 'login') {
            STATE.loginTheme = value;
        } else if (key === 'roles') {
            STATE.currentRoleTheme = value;
            document.getElementById('admin-tab-users')?.dispatchEvent(new Event('admin-role-theme-changed'));
        } else if (key === 'home') {
            if (!result.revision) throw new Error('Обновите сервер и проверьте сохранение подборок.');
            value.revision = result.revision;
            value.announcement = value.announcement.trim();
            catalog.today = result.today;
            get('textarea').value = value.announcement;
            get('[data-length]').textContent = value.announcement.length + ' / 600';
        } else if (key === 'limits') {
            for (const field of Object.keys(value)) value[field] = String(Number(value[field]));
            render('limits');
        }
        saved[key] = structuredClone(draft[key]);
        if (key === 'home') editor.markSaved(saved.home);
        clearCache();
    }
    async function save() {
        if (busy || !validLimits()) return;
        busy = true;
        feedback = '';
        get('.prefs-grid').inert = true;
        update();
        try {
            for (const [key,title,,canEdit] of parts) {
                if (!canEdit || !changed(key)) continue;
                try { await write(key); }
                catch (error) {
                    section = key;
                    feedback = title + ' — ' + error.message;
                    return;
                }
            }
            showToast('Изменения сохранены', 'success');
        } finally {
            get('.prefs-grid').inert = false;
            busy = false;
            update();
        }
    }
    root.addEventListener('input', event => {
        const el = event.target;
        if (el.closest('.prefs-editor')) return;
        if (el.matches('textarea')) {
            draft.home.announcement = el.value;
            get('[data-length]').textContent = el.value.length + ' / 600';
        } else if (el.dataset.limit) {
            draft.limits[el.dataset.limit] = el.value;
            el.setAttribute('aria-invalid', !/^\d+$/.test(el.value) || !Number.isSafeInteger(Number(el.value)));
        }
        feedback = '';
        update();
    });
    root.addEventListener('click', event => {
        const b = event.target.closest('button');
        if (!b || b.disabled || busy || b.closest('.prefs-editor')) return;
        const { part, option } = b.dataset;
        if (part) section = part;
        else if (b.hasAttribute('data-retry')) void load(section);
        else if (b.hasAttribute('data-save')) return void save();
        else if (b.hasAttribute('data-revert')) {
            for (const [key] of parts) {
                if (!changed(key)) continue;
                draft[key] = structuredClone(saved[key]);
                render(key);
            }
            feedback = '';
            get('[data-part="' + section + '"]').focus({ preventScroll: true });
        } else if (b.hasAttribute('data-login-preview')) {
            return openLoginPreview(draft.login);
        } else if (b.dataset.cycle) {
            const keys = section === 'login' ? Object.keys(loginThemes) : themeKeys;
            const i = keys.indexOf(draft[section]);
            draft[section] = keys[(i + Number(b.dataset.cycle) + keys.length) % keys.length];
            feedback = '';
            highlight(section);
        } else if (option) {
            draft[section] = option;
            feedback = '';
            highlight(section);
        }
        update();
    });
    const tab = document.getElementById('admin-nav-settings');
    const nav = tab?.closest('.admin-tabs');
    if (nav) {
        const resize = new ResizeObserver(() => {
            if (!root.isConnected) return resize.disconnect();
            if (root.hidden) return;
            const right = tab.getBoundingClientRect().right - nav.getBoundingClientRect().right;
            if (right > 0) nav.scrollLeft += right + 8;
        });
        resize.observe(nav);
    }
    update();
    for (const [key] of parts) void load(key);
}

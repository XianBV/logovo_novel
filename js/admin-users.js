// The list and the editor share a single selection. No account data in the URL.
const adminUserDirectoryViews = new Map();
function setupAdminUserDirectory(root) {
    const manager = isPermissionManager();
    const canSearch = hasUserPermission('search_users');
    const account = String(STATE.currentUser.user_id);
    const state = adminUserDirectoryViews.get(account) || {
        term: '',
        role: -1,
        scope: 0,
        offset: 0,
        sort: 'id',
        drafts: new Map()
    };
    adminUserDirectoryViews.set(account, state);
    if (!canSearch) state.term = '';
    if (!manager && state.scope === 1) state.scope = 0;
    const get = (s) => root.querySelector(s);
    root.innerHTML = '<div class="user-space"></div>';
    const stage = get('.user-space');
    setupAdminOverviewHints(root, 'admin-users-hint');
    const I = (name, cls = '') => renderUiIcon(name).replace('class="ui-icon"', `class="ui-icon i ${cls}"`);
    const h = (value) => catalogAttribute(String(value ?? ''));
    const roleKeys = ['reader', 'creator', 'moderator', 'admin', 'owner'];
    const titles = roleKeys.map((r) => h(getDisplayRoleName(r)));
    const short = roleKeys.map((r) => h(r === 'admin' ? 'Админ' : ROLE_THEMES.default[r]));
    const scopes = ['Все', 'Особые права', 'Заблокированы'];
    const scopeKeys = ['all', 'special', 'blocked'];
    let page = 'list',
        src = '',
        chosen,
        confirm = '',
        details = false,
        mine = false,
        opened = new Set(),
        editQ = '';
    let query = '',
        differences = false,
        pair = [1, 2],
        highlight = -1,
        narrow = false,
        menuIndex = 0;
    let ticket = 0,
        searchTimer,
        saving = false,
        records = [],
        roleCounts = null,
        loaded = false,
        compareTop = 0;
    let db = [],
        order = [],
        recordsByKey = {};
    const draft = () => state.drafts.get(chosen.id);
    const editable = (u) => manager && u.role !== 4 && u.id !== account;
    const canBlock = (u) =>
        u.id !== account &&
        u.role !== 4 &&
        (manager || u.role !== 3) &&
        hasUserPermission(u.blocked ? 'unblock_user' : 'block_user');
    const avatar = (u) => renderNovelPermissionAvatar(u.rawName, u.avatar);
    const back = (label) =>
        `<button class="icon return" data-a="back" aria-label="${h(label)}" ${adminHint(label)}>${I('arrow-left')}</button>`;
    const pageTop = () => document.body.scrollTop;
    const scrollToTop = (value) => {
        if (!root.hidden && root.isConnected) document.body.scrollTop = value;
    };
    const focusTo = (selector) => get(selector)?.focus({ preventScroll: true });
    function userRecord(row) {
        const id = String(row.user_id);
        const role = id === '0' ? 4 : Math.max(0, roleKeys.indexOf(row.role));
        const rawName = String(row.username || 'Без имени');
        const when = Date.parse(row.last_active);
        const age = Date.now() - when;
        const last = !Number.isFinite(when)
            ? '—'
            : age < 300000
              ? 'Недавно'
              : age < 3600000
                ? Math.floor(age / 60000) + ' мин назад'
                : formatDate(row.last_active);
        return {
            id,
            role,
            rawName,
            name: h(rawName),
            avatar: row.avatar_url,
            email: h(row.email || 'Не указана'),
            tg: h(row.telegram_id),
            date: row.created_at ? h(formatDate(row.created_at)) : '—',
            last: h(last),
            blocked: !!row.is_banned,
            limits: { personal: String(row.custom_limit_personal ?? ''), community: String(row.custom_limit_community ?? '') },
            rights: manager ? row.overrides || {} : {}
        };
    }
    const brief = [
        'Чтение и личная библиотека',
        'Свои новеллы и главы',
        'Проверка заявок',
        'Каталог и аккаунты',
        'Полный контроль сайта'
    ];
    const desc = [
        'Читает, ведёт полки и предлагает дополнения к каталогу.',
        'Создаёт новеллы, ведёт свои проекты и собирает команду.',
        'Рассматривает заявки. Для создания новелл нужно отдельное разрешение.',
        'Управляет каталогом, заявками и блокировками. Роли назначает владелец.',
        'Управляет всеми ролями и персональными правами. Доступ защищён.'
    ];
    const extra = [
        ['account', 'Личные функции', 'Менять свой профиль и способы входа', 'signed-in'],
        ['shelf', 'Личные функции', 'Вести полки и сохранять прогресс', 'signed-in'],
        ['notify', 'Личные функции', 'Настраивать уведомления и подписки', 'signed-in'],
        ['calendar', 'Команды переводов', 'Вести календарь переводов', 'team'],
        ['publication', 'Админ-панель', 'Открывать календарь публикаций', 'admin'],
        ...[
            'Назначать роли',
            'Настраивать личные разрешения',
            'Удалять аккаунты навсегда',
            'Менять общие лимиты новелл',
            'Управлять подборками на главной',
            'Отправлять авторов в корзину и возвращать их',
            'Удалять теги навсегда',
            'Подключать Google Диск',
            'Смотреть и обновлять сводку Supabase'
        ].map((name, j) => ['fixed' + j, 'Только владелец', name, 'owner'])
    ];
    const first = ['shelf', 'create_novel', 'view_submissions', 'moderate_novels', 'block_user', 'fixed0'];
    const groups = [
        'Главные возможности',
        'Личные функции',
        'Новеллы',
        'Главы',
        'Команды переводов',
        'Заявки и теги',
        'Авторы',
        'Глоссарий',
        'Админ-панель',
        'Пользователи',
        'Корзина',
        'Настройки',
        'Логотип сайта',
        'Только владелец',
        'Будущие функции'
    ];
    const annotation = {
        'Главные возможности':
            'Роль даёт набор прав на сайте. Личные разрешения отдельного человека в таблицу не входят.',
        Главы: '«Свои» — свои проекты. «Команда» включает свои книги и участие с правом редактировать или переводить. Публикация требует доступа к созданию или редактированию главы.',
        'Команды переводов':
            'Командой управляют создатель конкретной новеллы и администрация. Календарь переводов учитывает собственные и командные проекты.',
        Пользователи: 'Нельзя блокировать себя и владельца. Заблокировать администратора может только владелец.',
        Корзина: 'Окончательное удаление своей книги или главы для создателя доступно после перемещения в корзину.',
        'Только владелец': 'Эти возможности нельзя выдать в личных разрешениях.',
        'Будущие функции': 'Функции ещё не запущены. Показаны предварительные настройки.'
    };
    const compactLabel = {
        create_novel: 'Создание новелл',
        review_tag_submissions: 'Проверка тегов',
        submit_tag: 'Предложение тегов',
        edit_author_profile: 'Профили авторов',
        moderate_novels: 'Управлять чужими новеллами',
        fixed0: 'Назначать роли'
    };
    const label = (p) => (p[0] === 'shelf' ? 'Вести личную библиотеку' : p[2]);
    function baseline([k, , , kind], role, rights = {}) {
        if (kind === 'team') return 'Команда';
        if (role === 4) return true;
        const linked = {
            open_author_series_editor: 'edit_author_series',
            open_author_profile_editor: 'edit_author_profile',
            review_glossary_submissions: 'manage_common_glossary'
        }[k];
        if (linked && Object.hasOwn(rights, linked) && !(role === 2 && k === 'review_glossary_submissions'))
            return rights[linked];
        if (kind === 'signed-in') return true;
        if (kind === 'creator') return role === 1 || role === 3;
        if (kind === 'moderator') return role === 2 || role === 3;
        if (kind === 'owner' || kind === 'owner-only') return false;
        if (role === 3) return true;
        if (kind !== 'project') return false;
        if (['read_chapter', 'read_novel'].includes(k)) return 'Доступные';
        if (
            [
                'create_chapter',
                'edit_chapter',
                'delete_chapter',
                'bulk_delete_chapters',
                'edit_novel',
                'publish_chapter',
                'schedule_chapter'
            ].includes(k)
        )
            return 'Команда';
        return 'Свои';
    }
    const describe = (v) =>
        v === true
            ? 'разрешено'
            : v === false
              ? 'запрещено'
              : v === 'Доступные'
                ? 'зависит от доступа к книге'
                : v === 'Свои'
                  ? 'в своих новеллах'
                  : 'в своих и командных проектах';
    const count = (o) => Object.keys(o).length;
    const includes = (a, q) =>
        a.toLowerCase().replaceAll('ё', 'е').includes(q.trim().toLowerCase().replaceAll('ё', 'е'));
    function field(hint, filled) {
        return `<div class="find">${I('search')}<input type="text" aria-label="${hint}" placeholder="${hint}" maxlength="120" autocomplete="off"><button data-a="clear" aria-label="Очистить поиск" ${filled ? '' : 'disabled'}>${I('close')}</button></div>`;
    }
    const none = (msg) =>
        `<div class="empty" role="status">${I('search')}<h3>${msg}</h3><button class="box" data-a="reset">Сбросить фильтры</button></div>`;

    // The server supplies all configurable actions. Keep non-delegable actions separate.
    function readCatalog(catalog) {
        db = Object.entries(catalog)
            .filter(([k, v]) => /^[a-z_]+$/.test(k) && Array.isArray(v))
            .map(([k, [group, name, preset]]) => [k, h(group), h(name), preset]);
        recordsByKey = Object.fromEntries([...db, ...extra].map((p) => [p[0], p]));
        order = [
            ...first.map((k) => recordsByKey[k]).filter(Boolean),
            ...[...db, ...extra].filter((p) => !first.includes(p[0]))
        ];
        for (const [, name] of db) if (!groups.includes(name)) groups.push(name);
    }
    function fitSearch() {
        const input = get('.directorytools input');
        if (input) input.placeholder = input.clientWidth < 165 ? 'Поиск' : input.getAttribute('aria-label');
    }
    function restoreSelection() {
        if (!state.restore) return;
        const row = get(`[data-a=user][data-id="${state.restore.id}"]`);
        scrollToTop(row ? state.restore.top : 0);
        const target = row || get('.directorytools input') || get('[data-a=menu]');
        target.focus({ preventScroll: true });
        delete state.restore;
    }
    function directory() {
        page = 'list';
        stage.innerHTML = `<div class="directorytools">${canSearch ? field('Ник, почта или ID', state.term) : ''}
 <div class="picker"><button class="box" data-a="menu" aria-haspopup="menu" aria-expanded="false" aria-controls="users-filter">${I('sliders')}<span>${state.scope ? scopes[state.scope] : 'Фильтр'}</span>${I('chevron-down')}</button>
 <div id="users-filter" hidden role="menu" aria-label="Показать пользователей">${scopes.map((name, i) => (i === 1 && !manager ? '' : `<button role="menuitemradio" data-a="scope" data-id="${i}" aria-checked="${i === state.scope}">${name}${state.scope === i ? I('check') : ''}</button>`)).join('')}</div></div>
 <button type="button" data-a="compare" class="icon compare-info" aria-label="Сравнить роли" ${adminHint('Сравнить роли')}>${I('info')}</button>
 <div class="roles" role="group" aria-label="Отбор по роли">${[-1, 0, 1, 2, 3, 4].map((i) => `<button class="${i < 0 ? 'all' : 'r' + i}" data-a="filter" data-id="${i}" aria-pressed="${i === state.role}"><span class="long">${i < 0 ? 'Все роли' : titles[i]}</span><span class="short">${i < 0 ? 'Все роли' : short[i]}</span><span class="num"></span></button>`).join('')}</div></div>
 <div class="users labels"><button data-a="sort" aria-label="Сортировать по ${state.sort === 'name' ? 'ID' : 'имени'}" ${adminHint(state.sort === 'name' ? 'Сортировать по ID' : 'Сортировать по имени')}>Пользователь <span>по ${state.sort === 'name' ? 'имени' : 'ID'}</span>${I('sort')}</button><span>Роль</span>${manager ? '<span>Личные разрешения</span>' : ''}<span class="seen">Активность</span><span></span></div>
 <div class="results"></div>`;
        stage.classList.toggle('limited', !manager);
        if (canSearch) get('input').value = state.term;
        fitSearch();
        drawCounts();
        if (loaded) results();
        else load();
    }
    function drawCounts() {
        get('.compare-info').disabled = !db.length;
        const total = roleCounts?.reduce((sum, n) => sum + n, 0);
        get('.roles')
            .querySelectorAll('button')
            .forEach((b, j) => {
                b.setAttribute('aria-pressed', String(state.role === j - 1));
                b.querySelector('.num').textContent = roleCounts ? (j ? roleCounts[j - 1] : total) : '';
            });
    }
    let total = 0;
    function results() {
        const box = get('.results');
        box.removeAttribute('aria-busy');
        if (!records.length) {
            box.innerHTML =
                state.term || state.scope || state.role !== -1
                    ? none('Нет подходящих пользователей')
                    : '<div class="empty" role="status">Пользователей пока нет.</div>';
            return;
        }
        const pageNumber = state.offset / 40;
        const pages = Math.ceil(total / 40);
        const start = Math.max(0, Math.min(pages - 5, pageNumber - 2));
        box.innerHTML =
            records
                .map((u) => {
                    const edits = Object.entries(u.rights),
                        [key, value] = edits[0] || [];
                    const summary = key
                        ? `<b class="${value ? 'positive' : 'negative'}">${I(value ? 'plus' : 'lock')} ${compactLabel[key] || recordsByKey[key]?.[2] || h(key)}</b>${edits.length > 1 ? '<small>ещё ' + (edits.length - 1) + '</small>' : ''}`
                        : '<span class="noextra" aria-label="По роли">—</span>';
                    return `<button data-a="user" data-id="${u.id}" class="users"><span class="member">${avatar(u)}<span><b>${u.name}</b><small>ID ${u.id}${u.blocked ? ' · <span class="negative">Блокировка</span>' : ''}</small></span></span>
 <span class="tag r${u.role}">${titles[u.role]}</span>${manager ? `<span class="special ${key ? '' : 'plain'}">${summary}</span>` : ''}
 <span class="seen quiet">${u.last}</span>${I('chevron-down', 'go')}</button>`;
                })
                .join('') +
            `<div class="line apart foot"><span role="status">${state.offset + 1}–${state.offset + records.length} из ${total}</span>
 ${state.role >= 0 || state.scope || state.term ? '<button class="link" data-a="reset">Сбросить</button>' : ''}
 ${
     pages > 1
         ? `<div class="line">${Array.from({ length: Math.min(5, pages) }, (_, j) => j + start)
               .map(
                   (j) =>
                       `<button data-a="page" data-id="${j}" aria-label="Страница ${j + 1}" ${pageNumber === j ? 'aria-current="page"' : ''}>${j + 1}</button>`
               )
               .join('')}</div>`
         : ''
 }</div>`;
    }
    async function load(delay = 0) {
        const id = ++ticket;
        loaded = false;
        clearTimeout(searchTimer);
        const box = get('.results');
        // Keep the wave moving through consecutive keystrokes and the delayed request.
        if (!box.hasAttribute('aria-busy')) {
            box.setAttribute('aria-busy', 'true');
            box.innerHTML = `<div class="empty" role="status" aria-label="Загрузка пользователей">
                <span class="users-wave" aria-hidden="true"><span></span><span></span><span></span></span>
            </div>`;
        }
        if (delay) {
            searchTimer = setTimeout(() => load(), delay);
            return;
        }
        const text = state.term.trim();
        const params = {
            directory: 1,
            access_view: 1,
            offset: state.offset,
            sort_by: state.sort,
            user_filter: scopeKeys[state.scope],
            role_filter: roleKeys[state.role] || '',
            ...(!roleCounts ? { totals: 1 } : {}),
            ...(text ? { query: text } : {})
        };
        try {
            const result = await apiRequest(text ? 'searchUsers' : 'getAllUsers', params, true);
            if (id !== ticket || !box.isConnected) return;
            if (!result?.success || !Array.isArray(result.users))
                throw new Error(result?.error || 'Не удалось загрузить пользователей.');
            if (!roleCounts) {
                if (!result.permissions || result.roleCounts?.length !== 5)
                    throw new Error('Для работы с правами требуется обновлённый сервер.');
                readCatalog(result.permissions);
                roleCounts = result.roleCounts;
            }
            drawCounts();
            total = result.filteredTotal ?? roleCounts[state.role] ?? roleCounts.reduce((sum, n) => sum + n, 0);
            records = result.users.filter((row) => /^\d+$/.test(row.user_id)).map(userRecord);
            if (!records.length && state.offset) {
                state.offset = 0;
                roleCounts = null;
                return load();
            }
            loaded = true;
            results();
            restoreSelection();
        } catch (err) {
            if (id !== ticket || !box.isConnected) return;
            box.removeAttribute('aria-busy');
            box.innerHTML = `<div class="empty" role="alert">${h(err.message)}<button class="box" data-a="retry">Повторить</button></div>`;
        }
    }
    function comparison() {
        const personal = src === 'member' && editable(chosen);
        narrow = root.clientWidth <= 710;
        stage.innerHTML = `<div class="comparison-head">
 <div class="comparison-title" tabindex="-1" role="group" aria-labelledby="users-title">${back(src === 'member' ? 'Вернуться к карточке пользователя' : 'К списку пользователей')}<div>
 <h1 id="users-title">${personal ? 'Выбор роли' : 'Сравнение ролей'}</h1>
 <p class="topcopy">${personal ? 'Для ' + chosen.name + '. Перед сохранением увидишь изменения доступа.' : 'Права по умолчанию без учёта личных настроек и доступа к книгам.'}</p></div></div>
 <div class="tools">${field('Найти возможность', query)}<div class="switch" role="group" aria-label="Сравнение"><button data-a="diff" data-id="0" aria-pressed="${!differences}">Все возможности</button><button data-a="diff" data-id="1" aria-pressed="${differences}">Только различия</button></div></div>
 </div><div class="booklet" role="region" aria-label="Сводка прав по ролям"><div class="plans covers"></div><div id="users-lines"></div></div>`;
        get('input').value = query;
        plans();
    }
    function plans() {
        const cols = narrow ? pair : [0, 1, 2, 3, 4],
            personal = src === 'member' && editable(chosen);
        get('.covers').innerHTML =
            `<div class="key"><strong>Возможности</strong><span>${I('check', 'yes')}Доступно</span><span><b class="dash">—</b>Нет доступа</span><span>${I('book-open')}Условия в книге</span></div>` +
            cols
                .map((r, j) => {
                    const current = personal && r === draft().role;
                    const act = personal
                        ? r === 4
                            ? 'Защищена'
                            : current
                              ? 'Выбрана'
                              : 'Выбрать'
                        : 'К списку · ' + roleCounts[r];
                    return `<div class="cap r${r} ${(personal ? current : r === highlight) ? 'mark' : ''}"><strong>${titles[r]}</strong><small>${brief[r]}</small>
 <button class="choose" data-a="pick" data-id="${r}" ${personal && (r === 4 || current) ? 'disabled' : ''} aria-label="${act} · ${titles[r]}" aria-pressed="${personal ? current : highlight === r}">${act}</button>
 <button class="role-cycle" data-a="cycle" data-id="${j}" aria-label="Сменить роль в столбце ${j + 1}">${I('undo')}Другая роль</button></div>`;
                })
                .join('');
        const data = order.filter(
            (p) =>
                includes([label(p), p[1], first.includes(p[0]) ? groups[0] : ''].join(' '), query) &&
                (!differences || new Set(cols.map((i) => baseline(p, i))).size > 1)
        );
        get('#users-lines').innerHTML =
            groups
                .map((name, j) => {
                    const items = data.filter((p) => (first.includes(p[0]) ? groups[0] : p[1]) === name);
                    if (!items.length) return '';
                    return (
                        `<div class="section">${name}</div>` +
                        items
                            .map(
                                (p) =>
                                    `<div class="plans feature"><span>${label(p)}</span>${cols
                                        .map((i) => {
                                            const v = baseline(p, i);
                                            return `<span role="img" aria-label="${titles[i]} — ${describe(v)}" class="r${i} ${(personal ? draft().role : highlight) === i ? 'mark' : ''}">${v === true ? I('check', 'yes') : v === false ? '<b class="dash">—</b>' : `<span class="cond">${I('book-open')}${v}</span>`}</span>`;
                                        })
                                        .join('')}</div>`
                            )
                            .join('') +
                        (annotation[name] && j !== 0 ? `<div class="note">${annotation[name]}</div>` : '')
                    );
                })
                .join('') || none('Таких возможностей нет');
    }
    function diffFor(u) {
        const d = draft();
        const effective = (p, person) => {
            const base = baseline(p, person.role, person.rights);
            const value = person.rights[p[0]] ?? base;
            if (
                p[0] === 'delete_common_glossary' &&
                !(person.rights.manage_common_glossary ?? baseline(recordsByKey.manage_common_glossary, person.role))
            )
                return false;
            // Personal grants cannot substitute for membership of a project.
            if (p[3] === 'project' && value === true && p[0] !== 'view_scheduled_chapters') return base;
            return value;
        };
        const changes = order
            .filter((p) => p[1] !== 'Будущие функции')
            .map((p) => {
                const before = effective(p, u),
                    after = effective(p, d);
                return [p, before, after];
            })
            .filter(([, a, b]) => a !== b);
        return {
            added: changes.filter(([, a, b]) => b === true || a === false),
            lost: changes.filter(([, a, b]) => b === false || a === true)
        };
    }
    function member() {
        const u = chosen,
            d = draft(),
            readOnly = !editable(u);
        const dirty = accessEdited();
        const { added, lost } = diffFor(u);
        const changes = (title, rows, cl) =>
            rows.length
                ? `<p class="${cl}">${title} · ${rows.length}</p><ul>${(details ? rows : rows.slice(0, 4)).map(([p, a, b]) => `<li>${label(p)}${typeof b === 'string' ? ' — ' + describe(b) : typeof a === 'string' ? ' (раньше — ' + describe(a) + ')' : ''}</li>`).join('')}</ul>`
                : '';
        stage.innerHTML = `<div class="memberbody"><div class="line apart hero" tabindex="-1" role="group" aria-labelledby="users-title">${back('К списку пользователей')}<div class="member">${avatar(u)}<div><h1 id="users-title">${u.name}</h1><small>ID ${u.id} · <span class="${u.blocked ? 'negative' : ''}">${u.blocked ? 'Заблокирован' : 'Активен'}</span></small></div></div>
 <a class="link" data-profile href="?page=creator&amp;id=${u.id}">${I('id-card')}Профиль</a></div>
 <div class="fact"><span><small>Почта</small>${u.email}</span><span><small>Telegram ID</small>${u.tg || 'Не привязан'}</span><span><small>Регистрация</small>${u.date}</span><span><small>Активность</small>${u.last}</span></div>


 <div class="current r${d.role}"><div><h2>${titles[d.role]}</h2><p class="quiet">${desc[d.role]}</p></div>
 <button class="box" data-a="compare">${I('stacked-cards')}${readOnly ? 'Сравнить роли' : 'Сменить роль'}</button></div>
 ${
     dirty
         ? `<div class="summary" aria-live="polite"><h3>${u.role !== d.role ? titles[u.role] + ' → ' + titles[d.role] : 'Изменения доступа'}</h3>
 ${added.length || lost.length ? changes('Получит', added, 'positive') + changes('Потеряет', lost, 'negative') : '<p>Изменятся личные настройки.</p>'}
 ${Math.max(added.length, lost.length) > 4 ? `<button data-a="details" aria-expanded="${details}" class="link">${details ? 'Свернуть' : 'Все изменения'} ${I('chevron-down')}</button>` : ''}${u.role !== d.role && count(d.rights) ? '<p>Личные настройки сохранят приоритет над новой ролью.</p>' : ''}
 </div>`
         : ''
 }
 ${
     readOnly
         ? ''
         : `<details class="user-limits" ${d.expanded || limitsEdited() ? 'open' : ''}>
 <summary>${I('chevron-down')}Лимиты новелл<small></small></summary>
 <div class="user-limit-fields">${['personal','community'].map((key,i) =>
    `<label>${i?'Общие':'Личные'}<input type="text" data-limit="${key}" value="${h(d.limits[key])}" autocomplete="off" inputmode="numeric" placeholder="По умолчанию"></label>`).join('')}</div>
 <p class="quiet">Пустое поле оставляет общий лимит. Ноль запрещает создание. Лимиты не дают права создавать новеллы.</p>
 <p class="negative" role="alert" hidden>Введите целое число от 0 до 2 147 483 647 или очистите поле.</p>
 </details>
 <div class="line apart subhead"><h2>Личные разрешения</h2><button class="link" data-a="restore" ${count(d.rights) ? '' : 'disabled'}>${I('undo')}Вернуть по роли</button></div>
 <div class="tools">${field('Поиск разрешений', editQ)}<div class="switch"><button data-a="mine" data-id="0" aria-pressed="${!mine}">Все · ${db.length}</button><button data-a="mine" data-id="1" aria-pressed="${mine}">Исключения · ${count(d.rights)}</button></div></div>
 <div id="users-permissions"></div>`
 }</div>${readOnly && !canBlock(u) ? '' : '<div class="dock"></div>'}`;
        get('[data-profile]').addEventListener('click', handleLinkClick);
        if (get('.dock')) updateDock();
        if (!readOnly) {
            const limits = get('.user-limits');
            limits.ontoggle = () => { if (limits.isConnected) d.expanded = limits.open; };
            get('.find input').value = editQ;
            permissions();
        }
    }
    function permissions() {
        const d = draft();
        get('#users-permissions').innerHTML =
            groups
                .map((name, i) => {
                    const items = db.filter(
                        (p) =>
                            p[1] === name &&
                            (!mine || Object.hasOwn(d.rights, p[0])) &&
                            includes(name + ' ' + p[2], editQ)
                    );
                    if (!items.length) return '';
                    const open = opened.has(i);
                    return (
                        `<button class="fold" data-a="fold" data-id="${i}" aria-expanded="${open}">${name}<span class="quiet">${items.length}</span>${I('chevron-down')}</button>` +
                        (open
                            ? items
                                  .map((p) => {
                                      const k = p[0],
                                          value = d.rights[k];
                                      return `<div class="permission"><div>${p[2]}<small>По умолчанию — ${describe(baseline(p, d.role, d.rights))}${name === 'Будущие функции' ? ' · Пока не запущено' : ''}</small></div>
 <div class="set" role="group" aria-label="${p[2]}">${['По роли', 'Разрешить', 'Запретить'].map((t, j) => `<button data-a="set" data-id="${j}" data-key="${k}" class="${['', 'allow', 'deny'][j]}" aria-pressed="${value === [undefined, true, false][j]}">${t}</button>`).join('')}</div></div>`;
                                  })
                                  .join('')
                            : '')
                    );
                })
                .join('') || none(mine ? 'Исключений не найдено' : 'Нет подходящих прав');
    }
    function updateDock() {
        const d = draft();
        const fields = [...stage.querySelectorAll('[data-limit]')];
        for (const input of fields) {
            const valid = input.value === '' || (/^\d+$/.test(input.value) && Number(input.value) <= 2147483647);
            input.setAttribute('aria-invalid', !valid);
        }
        const invalid = !!get('.user-limits [aria-invalid=true]');
        if (fields.length) {
            get('.user-limits [role=alert]').hidden = !invalid;
            get('.user-limits small').textContent = invalid ? 'Проверьте значения' :
                Object.values(d.limits).every(v => !v) ? 'По умолчанию' :
                'Личные — ' + (d.limits.personal || 'по умолчанию') + ' · Общие — ' + (d.limits.community || 'по умолчанию');
        }
        get('.dock').innerHTML = edited() ? `<div class="line apart"><button class="link" data-a="discard">Отменить</button>
            <button class="save" data-a="save" aria-label="Сохранить изменения" ${invalid ? 'disabled' : ''}>${I('check')}Сохранить</button></div>` : security();
    }
    function security() {
        const u = chosen,
            action = u.blocked ? 'Разблокировать' : 'Заблокировать';
        if (!confirm)
            return `<div class="line apart">${canBlock(u) ? `<button class="moderate" data-a="block">${I(u.blocked ? 'undo' : 'lock')}${action}</button>` : ''}${editable(u) ? `<button class="moderate erase" data-a="remove">${I('trash')}Удалить<span class="long">навсегда</span></button>` : ''}</div>`;
        const remove = confirm === 'remove';
        return `<div class="warn"><div class="line apart"><h3>${remove ? 'Удалить' : action} аккаунт «${u.name}»?</h3><button class="icon" data-a="cancel" aria-label="Закрыть">${I('close')}</button></div><p>${remove ? 'Личные данные и прогресс будут удалены, новеллы перейдут владельцу сайта. Отменить удаление нельзя.' : u.blocked ? 'Пользователь снова сможет войти.' : 'Пользователь выйдет из аккаунта и не сможет войти до разблокировки.'}</p>
 ${remove ? `<label>Для подтверждения введи ID ${u.id}<input class="verify" autocomplete="off"></label>` : ''}
 <div class="savebar"><button data-a="cancel" class="box">Отмена</button><button class="box alert" data-a="confirm" ${remove ? 'disabled' : ''}>${remove ? 'Удалить навсегда' : action}</button></div></div>`;
    }

    function allGroups() {
        return new Set(groups.keys());
    }
    function openMember(u) {
        chosen = u;
        page = 'member';
        confirm = '';
        details = false;
        editQ = '';
        if (!state.drafts.has(u.id) || !editable(u)) state.drafts.set(u.id, { role: u.role, rights: { ...u.rights }, limits: { ...u.limits } });
        mine = count(draft().rights) > 0;
        opened = mine ? allGroups() : new Set([2]);
        member();
    }
    function showDirectory(restore = true) {
        directory();
        if (!restore) scrollToTop(0);
        else if (loaded) restoreSelection();
    }
    function resetList() {
        state.scope = 0;
        state.role = -1;
        state.offset = 0;
        state.term = '';
        loaded = false;
        delete state.restore;
    }
    function goBack() {
        if (page === 'compare') {
            page = src;
            if (page === 'member') member();
            else directory();
            scrollToTop(compareTop);
            focusTo('[data-a=compare]');
        } else {
            if (!edited()) state.drafts.delete(chosen.id);
            confirm = '';
            showDirectory();
        }
    }
    function accessEdited() {
        return chosen.role !== draft().role || db.some(([k]) => chosen.rights[k] !== draft().rights[k]);
    }
    function limitsEdited() {
        return Object.keys(chosen.limits).some(key => chosen.limits[key] !== draft().limits[key]);
    }
    function edited() { return accessEdited() || limitsEdited(); }
    function menu(open, focus = false, index) {
        const button = get('[data-a=menu]'),
            box = get('#users-filter');
        if (!button) return;
        button.setAttribute('aria-expanded', String(open));
        box.hidden = !open;
        document.removeEventListener('pointerdown', outside);
        if (open) {
            document.addEventListener('pointerdown', outside);
            const choices = [...box.querySelectorAll('button')];
            const n = choices.length;
            menuIndex =
                index === undefined
                    ? choices.findIndex((item) => item.getAttribute('aria-checked') === 'true')
                    : (index + n) % n;
            box.classList.toggle(
                'above',
                innerHeight - button.getBoundingClientRect().bottom < box.offsetHeight + 10 &&
                    button.getBoundingClientRect().top > box.offsetHeight + 80
            );
            choices[menuIndex].focus({ preventScroll: true });
        } else if (focus) button.focus({ preventScroll: true });
    }
    function outside(e) {
        if (!root.isConnected) {
            document.removeEventListener('pointerdown', outside);
            return;
        }
        if (!get('.picker')?.contains(e.target)) menu(false);
    }
    root.addEventListener('focusout', (e) => {
        if (e.target.closest('.picker') && !get('.picker')?.contains(e.relatedTarget)) menu(false);
    });
    root.addEventListener('keydown', (e) => {
        if (saving) return;
        if (e.target.closest('.picker')) {
            const open = !get('#users-filter').hidden;
            if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
                e.preventDefault();
                menu(
                    true,
                    false,
                    e.key === 'Home'
                        ? 0
                        : e.key === 'End'
                          ? -1
                          : open
                            ? menuIndex + (e.key === 'ArrowDown' ? 1 : -1)
                            : undefined
                );
                return;
            }
            if (open && e.key === 'Escape') {
                e.preventDefault();
                menu(false, true);
                return;
            }
        }
        if (e.key === 'Enter' && page === 'list' && e.target.matches('.find input')) {
            load();
            return;
        }
        if (e.key !== 'Escape' || !get('#admin-users-hint').hidden) return;
        if (confirm) get('[data-a=cancel]')?.click();
        else if (e.target.matches('.find input') && e.target.value) get('[data-a=clear]').click();
        else get('[data-a=back]')?.click();
    });
    root.addEventListener('input', (e) => {
        if (e.target.matches('[data-limit]') && editable(chosen)) {
            confirm = '';
            draft().limits[e.target.dataset.limit] = e.target.value;
            updateDock();
            return;
        }
        if (e.target.matches('.verify')) {
            get('[data-a=confirm]').disabled = e.target.value.trim() !== chosen.id;
            return;
        }
        if (!e.target.matches('.find input')) return;
        const v = e.target.value;
        get('[data-a=clear]').disabled = !v;
        if (page === 'list') {
            state.term = v;
            state.offset = 0;
            load(v ? 250 : 0);
        } else if (page === 'member') {
            editQ = v;
            opened = v.trim() || mine ? allGroups() : new Set([2]);
            permissions();
        } else {
            query = v;
            plans();
        }
    });
    // Role and exception updates use separate API calls. Keep the successful part
    // as the new baseline so a retry only sends the remaining changes.
    function refreshEditor() {
        const y = get('.subhead').getBoundingClientRect().top;
        const offset = pageTop();
        member();
        if (y < 0) scrollToTop(offset + get('.subhead').getBoundingClientRect().top - y);
    }
    async function commit(action) {
        const u = chosen,
            d = draft();
        const post = async (name, data = {}) => {
            const result = await apiPostRequest(name, { user_id: u.id, ...data });
            if (!result?.success) throw new Error(result?.error || 'Не удалось сохранить изменения.');
            loaded = false;
            return result;
        };
        let changedAccess = false;
        saving = true;
        stage.inert = true;
        const actionButton = get(action === 'save' ? '[data-a=save]' : '[data-a=confirm]');
        const previousLabel = actionButton?.innerHTML;
        if (actionButton) actionButton.textContent = action === 'save' ? 'Сохраняем…' : 'Подождите…';
        stage.setAttribute('aria-busy', 'true');
        try {
            if (action === 'save' && editable(u)) {
                if (u.role !== d.role) {
                    await post('updateUserRole', { new_role: roleKeys[d.role] });
                    roleCounts[u.role]--;
                    roleCounts[d.role]++;
                    u.role = d.role;
                    changedAccess = true;
                }
                if (accessEdited()) {
                    const result = await post('setUserPermissionOverrides', { overrides: { ...d.rights } });
                    u.rights = result.overrides;
                    changedAccess = true;
                }
                if (limitsEdited()) {
                    const patch = {};
                    for (const key of Object.keys(d.limits)) {
                        if (u.limits[key] !== d.limits[key]) patch[key] = d.limits[key] || null;
                    }
                    await post('setUserNovelLimits', patch);
                    u.limits = { ...d.limits };
                }
                state.drafts.set(u.id, { role: u.role, rights: { ...u.rights }, limits: { ...u.limits }, expanded: d.expanded });
                details = false;
                refreshEditor();
                showToast('Изменения сохранены', 'success');
            } else if (action === 'block' && canBlock(u)) {
                await post(u.blocked ? 'unblockUser' : 'blockUser');
                u.blocked = !u.blocked;
                confirm = '';
                member();
                showToast(u.blocked ? 'Аккаунт заблокирован' : 'Блокировка снята', 'success');
            } else if (action === 'remove' && editable(u) && get('.verify')?.value.trim() === u.id) {
                await post('deleteUser');
                state.drafts.delete(u.id);
                delete state.restore;
                confirm = '';
                roleCounts = null;
                showDirectory(false);
                showToast('Аккаунт удалён', 'success');
            }
        } catch (err) {
            const message = (changedAccess ? 'Часть изменений сохранена. ' : '') + err.message;
            showToast(message, 'error');
            if (changedAccess) refreshEditor();
        } finally {
            saving = false;
            stage.inert = false;
            if (actionButton?.isConnected) actionButton.innerHTML = previousLabel;
            stage.removeAttribute('aria-busy');
            if (page === 'member') {
                if (actionButton?.isConnected) actionButton.focus({ preventScroll: true });
                else if (action === 'save') focusTo('.find input');
                else focusTo('[data-a=block]');
            }
        }
    }
    root.addEventListener('click', async (e) => {
        if (saving) return;
        const b = e.target.closest('button[data-a]');
        if (!b || b.disabled) return;
        const { a, id, key } = b.dataset,
            i = Number(id),
            top = b.getBoundingClientRect().top;
        let focus =
            `[data-a="${a}"]` + (id === undefined ? '' : `[data-id="${id}"]`) + (key ? `[data-key="${key}"]` : '');
        if (confirm && !['confirm', 'cancel'].includes(a)) confirm = '';
        switch (a) {
            case 'clear': {
                const input = get('.find input');
                input.value = '';
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.focus({ preventScroll: true });
                return;
            }
            case 'menu':
                menu(get('#users-filter').hidden, true);
                return;
            case 'scope':
                menu(false);
                state.scope = i;
                state.offset = 0;
                loaded = false;
                directory();
                focusTo('[data-a=menu]');
                return;
            case 'filter':
                state.role = state.role === i ? -1 : i;
                state.offset = 0;
                drawCounts();
                load();
                return;
            case 'page':
                state.offset = i * 40;
                scrollToTop(0);
                focusTo('[data-a=sort]');
                load();
                return;
            case 'sort':
                state.sort = state.sort === 'name' ? 'id' : 'name';
                state.offset = 0;
                loaded = false;
                directory();
                focusTo(focus);
                return;
            case 'retry':
                load();
                return;
            case 'reset':
                if (page === 'list') {
                    resetList();
                    directory();
                } else if (page === 'compare') {
                    query = '';
                    differences = false;
                    comparison();
                } else {
                    mine = false;
                    editQ = '';
                    opened = new Set([2]);
                    member();
                }
                focusTo('.find input');
                return;
            case 'user': {
                const u = records.find((row) => row.id === id);
                if (!u) return;
                state.restore = { id, top: pageTop() };
                openMember(u);
                scrollToTop(0);
                focusTo('.hero');
                return;
            }
            case 'back':
                goBack();
                return;
            case 'compare': {
                if (!db.length) return;
                clearTimeout(searchTimer);
                compareTop = pageTop();
                src = page;
                page = 'compare';
                differences = false;
                query = '';
                highlight = src === 'list' ? state.role : -1;
                const start = src === 'member' ? draft().role : state.role >= 0 ? state.role : 1;
                pair = [start, start === 2 ? 1 : 2];
                comparison();
                scrollToTop(0);
                focusTo('.comparison-title');
                return;
            }
            case 'diff':
                differences = !!i;
                comparison();
                focusTo(focus);
                return;
            case 'cycle': {
                let r = (pair[i] + 1) % 5;
                if (r === pair[1 - i]) r = (r + 1) % 5;
                pair[i] = r;
                plans();
                focusTo(focus);
                return;
            }
            case 'pick':
                if (src === 'member' && editable(chosen)) {
                    if (i === 4) return;
                    draft().role = i;
                    details = false;
                    page = 'member';
                    member();
                    scrollToTop(0);
                    focusTo(edited() ? '[data-a=save]' : '[data-a=compare]');
                    return;
                }
                resetList();
                state.role = i;
                showDirectory(false);
                focusTo(`[data-a=filter][data-id="${i}"]`);
                return;
            case 'details':
                details = !details;
                break;
            case 'cancel':
                focus = '[data-a=' + confirm + ']';
                confirm = '';
                break;
            case 'block':
            case 'remove':
                confirm = a;
                focus = a === 'remove' ? '.verify' : '[data-a=cancel]';
                break;
            case 'confirm':
                await commit(confirm);
                return;
            case 'save':
                await commit('save');
                return;
            case 'mine':
                mine = !!i;
                opened = mine || editQ ? allGroups() : new Set([2]);
                break;
            case 'fold':
                if (opened.has(i)) opened.delete(i);
                else opened.add(i);
                break;
            case 'set':
                if (!i) delete draft().rights[key];
                else draft().rights[key] = i === 1;
                if (!i && mine) focus = '[data-a=mine][data-id="1"]';
                break;
            case 'restore':
                draft().rights = {};
                mine = false;
                opened = new Set([2]);
                focus = '[data-a=save]';
                break;
            case 'discard':
                state.drafts.delete(chosen.id);
                openMember(chosen);
                scrollToTop(0);
                focusTo('[data-a=compare]');
                return;
            default:
                return;
        }
        member();
        const next = get(focus);
        if (next) {
            next.focus({ preventScroll: true });
            if (a === 'fold' || a === 'mine' || (a === 'set' && next.dataset.key))
                scrollToTop(pageTop() + next.getBoundingClientRect().top - top);
        }
        if (confirm) get('.dock').scrollIntoView({ block: 'nearest' });
    });
    const resize = new ResizeObserver(() => {
        if (root.hidden || !root.isConnected) return;
        if (page === 'list') fitSearch();
        const tab = document.getElementById('admin-nav-users');
        const nav = tab?.closest('.admin-tabs');
        if (nav && nav.scrollWidth > nav.clientWidth) {
            const a = tab.getBoundingClientRect(),
                b = nav.getBoundingClientRect();
            if (a.left < b.left || a.right > b.right) nav.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
        }
        if (page === 'compare' && !root.hidden && root.clientWidth <= 710 !== narrow) {
            narrow = !narrow;
            plans();
        }
    });
    resize.observe(root);
    root.addEventListener('admin-role-theme-changed', () => {
        roleKeys.forEach((role, i) => { titles[i] = h(getDisplayRoleName(role)); });
        if (page === 'list') directory();
        else if (page === 'member') member();
        else plans();
    });
    directory();
}

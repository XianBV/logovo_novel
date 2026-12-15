const adminMonthFormat = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' });
const adminDayFormat = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const adminTimeFormat = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });

function adminDateKey(date) {
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
}

function adminCalendarEvents(plans, novels, rows, now = new Date()) {
    return rows.map(row => ({
        row, date: new Date(row.publish_at || row.created_at),
        kind: row.publish_at && new Date(row.publish_at) > now ? 'scheduled' : 'published'
    })).concat(adminTranslationEvents(plans, novels, now))
        .filter(entry => Number.isFinite(entry.date.getTime()))
        .sort((a, b) => a.date - b.date);
}

function adminErrorMarkup(novel) {
    return `<li><a href="?page=edit-novel&amp;id=${encodeURIComponent(novel.novel_id)}" onclick="handleLinkClick(event)">
        <span><strong>${escapeHtml(novel.title)}</strong><small>Создание новеллы не завершилось</small></span>
        <span class="admin-forward" aria-hidden="true">↗</span>
    </a></li>`;
}

function adminRecentMarkup(dashboard) {
    const since = Date.now() - 7 * 86400000;
    const entries = [
        ...(dashboard?.recentNovels || []).map(novel => ({
            title: novel.title, date: novel.created_at, label: 'Новелла',
            href: `?page=novel-details&amp;id=${encodeURIComponent(novel.access_type === 'public' ? novel.novel_id : novel.slug || novel.novel_id)}`
        })),
        ...(dashboard?.recentChapters || []).map(chapter => ({
            title: chapter.chapter_title || `Глава ${chapter.chapter_number}`, date: chapter.created_at,
            label: [`Глава ${chapter.chapter_number ?? '—'}`, chapter.novel?.title].filter(Boolean).join(' · '),
            href: `?page=edit-chapter&amp;id=${encodeURIComponent(chapter.chapter_id)}`
        }))
    ].filter(entry => new Date(entry.date).getTime() >= since)
        .sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 10);
    return entries.length ? `<ul>${entries.map(entry => `<li><a href="${entry.href}" onclick="handleLinkClick(event)">
        <span><strong>${escapeHtml(entry.title)}</strong><small>${escapeHtml(entry.label)}</small></span>
        <small>${adminDayFormat.format(new Date(entry.date))}</small>
    </a></li>`).join('')}</ul>` : `<p class="admin-overview-empty">${dashboard ? 'За последние 7 дней ничего не добавлено.' : 'Не удалось загрузить записи.'}</p>`;
}

const adminActivityMetrics = [
    ['novels', 'Новеллы', 'Новые новеллы'], ['chapters', 'Главы', 'Вышло глав'], ['users', 'Аккаунты', 'Новые аккаунты']
];

function adminWeeklyActivity(stats) {
    const number = new Intl.NumberFormat('ru');
    const metrics = adminActivityMetrics.map(([key, label, description]) => {
        const value = stats?.last7Days?.[key];
        return `<div data-series="${key}"><dt ${adminHint(description)}><i aria-hidden="true"></i>${label}</dt><dd>${Number.isSafeInteger(value) ? number.format(value) : '—'}</dd></div>`;
    }).join('');
    return `<dl aria-label="Изменения за последние 7 дней" class="admin-library-metrics is-compact admin-week-metrics">${metrics}</dl>`;
}

const adminHintDelay = 600;

function adminHintValue(label, lines = []) {
    return encodeURIComponent(JSON.stringify({ label, lines }));
}

function adminHint(label, lines = []) {
    return `data-overview-hint="${adminHintValue(label, lines)}"`;
}

function setupAdminOverviewHints(root, hintId = 'admin-overview-hint', {
    hoverDelay = adminHintDelay, focusDelay = 0, closeOnLeave = false, portal = root,
    anchorSelector = '[data-overview-hint]', readHint = target => JSON.parse(decodeURIComponent(target.getAttribute('data-overview-hint')))
} = {}) {
    if (!root) return;
    const tip = document.createElement('div');
    tip.className = 'admin-overview-tooltip';
    tip.id = hintId;
    tip.setAttribute('role', 'tooltip');
    tip.hidden = true;
    portal.append(tip);
    let anchor, openTimer, closeTimer, description;
    const find = node => node instanceof Element ? node.closest(anchorSelector) : null;
    function hide() {
        clearTimeout(openTimer);
        clearTimeout(closeTimer);
        if (anchor && description !== undefined) {
            if (description === null) anchor.removeAttribute('aria-describedby');
            else anchor.setAttribute('aria-describedby', description);
        }
        description = undefined;
        tip.hidden = true;
        anchor = null;
        document.removeEventListener('keydown', escape);
        window.removeEventListener('resize', hide);
        window.removeEventListener('scroll', hide, true);
    }
    function escape(event) {
        if (event.key === 'Escape') hide();
    }
    function closeSoon() {
        clearTimeout(openTimer);
        clearTimeout(closeTimer);
        closeTimer = setTimeout(hide, 140);
    }
    const menuIsOpen = target => closeOnLeave &&
        target.matches('details[open] > summary, [aria-controls][aria-expanded="true"]');
    function show(target, delay) {
        if (menuIsOpen(target)) return;
        if (target === anchor && !tip.hidden) {
            clearTimeout(closeTimer);
            return;
        }
        hide();
        anchor = target;
        document.addEventListener('keydown', escape);
        openTimer = setTimeout(() => {
            if (!target.isConnected || !target.getClientRects().length ||
                menuIsOpen(target)) return hide();
            const { label, lines = [] } = readHint(target);
            if (!label) return hide();
            const heading = document.createElement('strong');
            heading.textContent = label;
            tip.replaceChildren(heading);
            for (const [text, value, color] of lines) {
                const row = document.createElement('span');
                row.className = 'admin-overview-tooltip-row';
                if (color) row.dataset.marker = color;
                const caption = document.createElement('span');
                caption.textContent = text;
                row.append(caption);
                if (value != null) {
                    const number = document.createElement('b');
                    number.textContent = value;
                    row.append(number);
                }
                tip.append(row);
            }
            const rect = target.getBoundingClientRect();
            tip.hidden = false;
            const { width, height } = tip.getBoundingClientRect();
            const center = rect.left + rect.width / 2;
            const roomAbove = rect.top - 8;
            const roomBelow = innerHeight - rect.bottom - 8;
            const above = roomAbove >= height || roomAbove >= roomBelow;
            const left = Math.max(8, Math.min(innerWidth - width - 8, center - width / 2));
            tip.style.left = `${left}px`;
            const top = above ? rect.top - height - 5 : rect.bottom + 5;
            tip.style.top = `${Math.max(8, Math.min(innerHeight - height - 8, top))}px`;
            tip.style.setProperty('--hint-notch', `${Math.max(10, Math.min(width - 10, center - left))}px`);
            tip.toggleAttribute('data-above', above);
            description = target.getAttribute('aria-describedby');
            target.setAttribute('aria-describedby', [description, tip.id].filter(Boolean).join(' '));
            window.addEventListener('resize', hide);
            window.addEventListener('scroll', hide, true);
        }, delay);
    }
    root.addEventListener('pointerover', event => {
        const target = find(event.target);
        if (event.pointerType !== 'touch' && target && target !== find(event.relatedTarget)) show(target, hoverDelay);
    });
    root.addEventListener('pointerout', event => {
        if (find(event.target) !== anchor || !anchor || anchor.contains(event.relatedTarget)) return;
        if (closeOnLeave) hide(); else closeSoon();
    });
    if (!closeOnLeave) {
        tip.addEventListener('pointerenter', () => clearTimeout(closeTimer));
        tip.addEventListener('pointerleave', event => {
            if (!anchor?.contains(event.relatedTarget)) closeSoon();
        });
    }
    root.addEventListener('focusin', event => {
        const target = find(event.target);
        if (target?.matches(':focus-visible')) show(target, focusDelay);
    });
    root.addEventListener('focusout', event => {
        if (anchor && find(event.target) === anchor) hide();
    });
    root.addEventListener('click', event => {
        const target = find(event.target);
        if (target?.matches('[data-chart-day]')) show(target, 0);
        else hide();
    });
}

function adminWeekChart(days) {
    const keys = adminActivityMetrics.filter(([key]) => days?.length === 7 && days.every(day => Number.isSafeInteger(day[key])));
    if (!keys.length) return '<p class="admin-week-chart-note">Нет данных для графика.</p>';
    const maximum = Math.max(...days.flatMap(day => keys.map(([key]) => day[key])));
    const step = Math.max(1, Math.ceil(maximum / 2));
    const x = index => 35 + 39 * index;
    const y = value => Math.round((73 - value * 58 / (2 * step)) * 10) / 10;
    const weekday = new Intl.DateTimeFormat('ru', { weekday: 'short', timeZone: 'UTC' });
    const dateFormat = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', timeZone: 'UTC' });
    const dateLabel = day => dateFormat.format(new Date(day + 'T00:00:00Z'));
    const titles = days.map(day => `${dateLabel(day.day)}: ${keys.map(([key, , description]) => `${description}: ${day[key]}`).join(', ')}`);
    const scale = [0, step, 2 * step].map(value =>
        `<line x1="31" x2="274" y1="${y(value)}" y2="${y(value)}"/><text x="27" y="${y(value) + 3}" text-anchor="end">${value}</text>`).join('');
    const ticks = days.map((day, index) => `<text x="${x(index)}" y="91" text-anchor="middle">${weekday.format(new Date(day.day + 'T00:00:00Z'))}</text>`).join('');
    const series = keys.map(([key]) => `<g data-series="${key}"><polyline points="${days.map((day, index) => `${x(index)},${y(day[key])}`).join(' ')}"/>${days.map((day, index) =>
        day[key] ? `<circle cx="${x(index)}" cy="${y(day[key])}" r="2.5"/>` : '').join('')}</g>`).join('');
    return `<figure class="admin-week-chart">
        <svg viewBox="0 0 280 98" role="group" aria-label="График активности по дням">
            <g class="admin-week-scale">${scale}${ticks}</g>${series}
            ${days.map((day, index) => `<rect data-chart-day tabindex="0" role="img" aria-label="${escapeHtml(titles[index])}"
                ${adminHint(dateLabel(day.day), keys.map(([key, label]) => [label, day[key], key]))}
                fill="transparent" x="${x(index) - 19.5}" y="7" width="39" height="88"/>`).join('')}
        </svg>
    </figure>`;
}

function renderAdminStatistics(showDrive) {
    return `<div class="admin-statistics">
        ${renderAdminLibraryStatistics()}
        <section class="admin-overview-card admin-resource-card" data-admin-resources>
            <div class="admin-runtime-header">
                <div class="admin-stat-heading">
                    <h3>Ресурсы</h3>
                    <p class="admin-resource-feedback" role="status" data-resource-feedback>На момент последней проверки</p>
                </div>
                <button type="button" class="admin-overview-shortcut" data-refresh-resources>${renderUiIcon('refresh')} Обновить</button>
            </div>
            <div class="admin-resource-list">
                <section class="admin-resource">
                    <h4>База данных</h4>
                    <div class="admin-resource-content">
                        <div data-resource-database></div>
                    </div>
                </section>
                <section class="admin-resource">
                    <h4>Почта</h4>
                    <div class="admin-resource-content" data-resource-mail></div>
                </section>
                ${showDrive ? `<section class="admin-resource" data-admin-drive-detail tabindex="-1" aria-label="Google Диск">
                    <h4>Google Диск</h4>
                    <div class="admin-resource-content">
                        <div class="admin-resource-drive-access">
                            <p class="admin-resource-primary" data-drive-detail-status>Проверяем подключение…</p>
                            <div class="admin-drive-actions">
                                <button type="button" class="admin-overview-shortcut" data-drive-renew hidden></button>
                            </div>
                        </div>
                        <p data-drive-message role="status" hidden></p>
                        <div data-resource-drive></div>
                        <dl data-drive-detail-rows></dl>
                    </div>
                </section>` : ''}
            </div>
        </section>
        ${(STATE.currentUser?.role === 'owner' || String(STATE.currentUser?.user_id) === '0') ? renderAdminSupabaseUsage() : ''}
    </div>`;
}

function adminResourceDate(value) {
    return new Date(value).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}

function adminResourceSize(bytes) {
    if (!Number.isSafeInteger(bytes) || bytes < 0) return null;
    const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
    let unit = 0;
    while (bytes >= 1000 && unit < units.length - 1) {
        bytes /= 1000;
        unit++;
    }
    return `${bytes.toLocaleString('ru-RU', { maximumFractionDigits: unit === 0 ? 0 : 2 })} ${units[unit]}`;
}

function adminDatabaseSizeGauge(bytes, size) {
    const freeLimitBytes = 500_000_000;
    const ratio = bytes / freeLimitBytes;
    const percent = formatAdminSupabaseUsagePercent(bytes, freeLimitBytes);
    return `<div class="admin-database-gauge">
        <p class="admin-resource-primary"><strong>${escapeHtml(size)} из 0,5 ГБ</strong> <span>текущий размер всех баз проекта</span></p>
        <small class="admin-usage-percent">${escapeHtml(percent)}</small>
        <span class="admin-usage-track${ratio >= 1 ? ' is-full' : ''}" style="--usage-fill:${Math.min(1, ratio) * 100}%" aria-hidden="true"></span>
        <p class="admin-resource-period">Для квоты Free Supabase учитывает средний размер баз всей организации за расчётный период.</p>
    </div>`;
}

function adminResourceRows(rows) {
    return rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(String(value))}</dd></div>`).join('');
}

function adminResourceCacheKey(kind) {
    const user = STATE.currentUser;
    return user?.user_id == null ? null : `novel_lair_admin_${kind}_v1_${user.user_id}_${user.role}`;
}

function readAdminResourceCache(key) {
    try {
        const value = key && JSON.parse(localStorage.getItem(key));
        return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
        return {};
    }
}

function saveAdminResourceCache(key, value) {
    try {
        if (key) localStorage.setItem(key, JSON.stringify(value));
    } catch { /* Показатели остаются доступны до закрытия вкладки. */ }
}

function setupAdminResourceStats(root, refreshDrive, overviewDatabase) {
    const panel = root.querySelector('[data-admin-resources]');
    const button = panel.querySelector('[data-refresh-resources]');
    const feedback = panel.querySelector('[data-resource-feedback]');
    const database = panel.querySelector('[data-resource-database]');
    const mail = panel.querySelector('[data-resource-mail]');
    const drive = panel.querySelector('[data-resource-drive]');
    const details = rows => `<dl>${adminResourceRows(rows)}</dl>`;
    const headline = (value, label = '', warning = false) => `<p class="admin-resource-primary${warning ? ' is-warning' : ''}">
        <strong>${escapeHtml(value)}</strong>${label ? `<span>${escapeHtml(label)}</span>` : ''}</p>`;
    const key = adminResourceCacheKey('resource_snapshot');
    let snapshot = readAdminResourceCache(key);
    const sources = ['database', 'mail', ...(drive ? ['drive'] : [])];
    let lastOverviewAttempt = 0;
    if (overviewDatabase) overviewDatabase.hidden = false;
    const captured = (entry, failed) => {
        if (!Number.isFinite(entry?.at)) return '';
        const prefix = failed ? 'Показан замер от ' : 'Замер от ';
        return `<p class="admin-resource-period">${prefix}${adminResourceDate(entry.at)}</p>`;
    };
    function draw(failures = new Set()) {
        const db = snapshot.database?.value;
        const dbRows = [];
        const dbSize = adminResourceSize(db?.bytes);
        const total = adminResourceSize(db?.clusterBytes);
        const disk = adminResourceSize(db?.diskBytes);
        const diskFree = adminResourceSize(db?.diskFreeBytes);
        if (total && dbSize) dbRows.push(['Рабочая база отдельно', dbSize]);
        if (disk && diskFree) dbRows.push(['Свободно на диске проекта', `${diskFree} из ${disk}`]);
        if (Number.isSafeInteger(db?.openConnections) && db.openConnections >= 0 &&
            Number.isSafeInteger(db?.maxConnections) && db.maxConnections > 0) {
            dbRows.push(['Открыто подключений к PostgreSQL', `${db.openConnections.toLocaleString('ru-RU')} из ${db.maxConnections.toLocaleString('ru-RU')}`]);
        }
        const dbSummary = total ? adminDatabaseSizeGauge(db.clusterBytes, total)
            : dbSize ? headline(dbSize, 'рабочая база') + '<p class="admin-resource-period">Суммарный размер баз пока недоступен.</p>'
                : headline(failures.has('database') ? 'Не удалось получить размер базы' : 'Замера пока нет', '', failures.has('database'));
        database.innerHTML = dbSummary + details(dbRows) + captured(snapshot.database, failures.has('database'));

        if (overviewDatabase) {
            const compact = [];
            if (dbSize) compact.push(['Размер', dbSize]);
            if (disk && diskFree) compact.push(['Свободно на диске', `${diskFree} из ${disk}`]);
            overviewDatabase.innerHTML = '<h4>База данных</h4>' + (compact.length
                ? details(compact) + captured(snapshot.database, failures.has('database'))
                : `<p>${failures.has('database') ? 'Не удалось получить замер базы.' : 'Замера базы пока нет.'}</p>`);
        }

        const mailData = snapshot.mail?.value;
        const mailStates = {
            ready: 'Отправка доступна', configured: 'Отправка настроена',
            'not-configured': 'Отправка ещё не настроена', 'quota-exhausted': 'Дневная квота исчерпана'
        };
        const mailStatus = mailStates[mailData?.state] || (failures.has('mail') ? 'Не удалось проверить почту.' : 'Квоту пока не проверяли.');
        const hasQuota = Number.isSafeInteger(mailData?.remaining) && mailData.remaining >= 0;
        const mailWarning = failures.has('mail') || ['not-configured', 'quota-exhausted'].includes(mailData?.state);
        mail.innerHTML = hasQuota
            ? headline(mailData.remaining.toLocaleString('ru-RU'), 'получателей до лимита', mailWarning) + `<p class="admin-resource-period">${mailStatus}. Квота на 24 часа.</p>`
            : headline(mailStatus, '', mailWarning);
        if (!hasQuota && mailData?.state === 'configured') {
            mail.innerHTML += '<p class="admin-resource-period">Сервис не передаёт остаток квоты.</p>';
        }
        mail.innerHTML += captured(snapshot.mail, failures.has('mail'));

        if (drive) {
            const storage = snapshot.drive?.value;
            const driveSize = adminResourceSize(storage?.driveBytes);
            const accountSize = adminResourceSize(storage?.accountBytes);
            const limit = adminResourceSize(storage?.limitBytes);
            const rows = [];
            if (driveSize) rows.push(['Занято на Диске', driveSize]);
            if (accountSize) rows.push(['Занято в аккаунте', limit ? `${accountSize} из ${limit}` : accountSize]);
            drive.innerHTML = rows.length ? details(rows) + captured(snapshot.drive, failures.has('drive'))
                : `<p>${failures.has('drive') ? 'Не удалось проверить хранилище.' : 'Хранилище пока не проверяли.'}</p>`;
        }
    }
    async function load(checkAccess = true) {
        if (button.disabled) return;
        button.disabled = true;
        feedback.textContent = 'Проверяем ресурсы…';
        const checkDrive = checkAccess ? refreshDrive?.() : null;
        try {
            const result = await apiRequest('getAdminResources', {}, true);
            if (!result.success) throw new Error();
            if (!root.isConnected) return;
            const failures = new Set();
            const at = Date.now();
            const saved = readAdminResourceCache(key);
            for (const source of sources) {
                if (saved[source]?.at > (snapshot[source]?.at || 0)) snapshot[source] = saved[source];
                const value = result[source];
                if (!value || value.state === 'unavailable' ||
                    (source === 'database' && !Number.isSafeInteger(value.bytes)) ||
                    (source === 'drive' && !Number.isSafeInteger(value.driveBytes) && !Number.isSafeInteger(value.accountBytes))) {
                    failures.add(source);
                    continue;
                }
                snapshot[source] = { at, value };
            }
            saveAdminResourceCache(key, snapshot);
            draw(failures);
            await checkDrive;
            if (root.isConnected) feedback.textContent = failures.size === sources.length ? 'Проверить ресурсы не удалось.'
                : failures.size ? 'Обновлена часть показателей.' : 'Данные обновлены.';
        } catch {
            if (root.isConnected) {
                feedback.textContent = 'Не удалось загрузить показатели. Попробуйте обновить.';
                draw(new Set(sources));
            }
        } finally {
            await checkDrive;
            button.disabled = false;
        }
    }
    draw();
    button.addEventListener('click', () => void load());
    overviewDatabase?.addEventListener('admin-overview-open', () => {
        const now = Date.now();
        if (now - (snapshot.database?.at || 0) < 15 * 60000 || now - lastOverviewAttempt < 60000) return;
        lastOverviewAttempt = now;
        if (!snapshot.database) overviewDatabase.innerHTML = '<p>Проверяем размер базы…</p>';
        void load(false);
    });
}

function adminAttentionEntries(errors = [], submissions = []) {
    return [
        ...errors.map(novel => ({
            id: novel.novel_id, title: novel.title, date: novel.created_at,
            kind: 'error', label: 'Создание новеллы не завершилось'
        })),
        ...submissions.map(submission => ({
            id: submission.submission_id, title: submission.title || 'Заявка',
            date: submission.payload?.messages?.at(-1)?.at || submission.created_at,
            kind: 'submission',
            label: submission.payload?.messages?.at(-1)?.action === 'reply' ? 'Есть ответ на уточнение' : 'Заявка на проверку'
        }))
    ].sort((a, b) => (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0)
        || a.kind.localeCompare(b.kind) || String(a.id).localeCompare(String(b.id), 'ru', { numeric: true }))
        .slice(0, 5);
}

function adminAttentionMarkup(entry) {
    const content = `<span><strong>${escapeHtml(entry.title)}</strong><small>${entry.label}${entry.date ? ` · ${adminDayFormat.format(new Date(entry.date))}` : ''}</small></span>
        <span class="admin-forward" aria-hidden="true">↗</span>`;
    return entry.kind === 'submission'
        ? `<li><button type="button" class="admin-queue-entry" data-admin-jump="submissions" data-admin-entry="${catalogAttribute(entry.id)}">${content}</button></li>`
        : `<li><a href="?page=edit-novel&amp;id=${encodeURIComponent(entry.id)}" onclick="handleLinkClick(event)">${content}</a></li>`;
}

function renderAdminOverview(dashboard, submissions, panels = { calendar: true, submissions: true, errors: true, statistics: true }) {
    const errors = dashboard?.errorNovels || [];
    const attention = adminAttentionEntries(errors, submissions || []);
    return `<div class="admin-overview">
        <div class="${panels.calendar ? 'admin-console' : ''}">
            ${panels.calendar ? '<section class="admin-calendar admin-overview-card" data-admin-calendar></section>' : ''}
            <div class="admin-console-side">
                <section class="admin-overview-card admin-attention-card">
                    <h3>${renderUiIcon('warning')} Требует внимания</h3>
                    ${panels.submissions || panels.errors ? `<div class="admin-queue">${panels.submissions ? `<button type="button" class="admin-overview-shortcut" data-admin-jump="submissions">
                        ${renderUiIcon('comment')} Заявки <span>${submissions?.length ?? '—'}</span>
                    </button>` : ''}
                    ${panels.errors ? `<button type="button" class="admin-overview-shortcut" data-admin-jump="errors">${renderUiIcon('error-bug')} Ошибки</button>` : ''}</div>` : ''}
                    <div class="admin-queue-list">
                        ${attention.length ? `<ul>${attention.map(adminAttentionMarkup).join('')}</ul>`
                            : `<p class="admin-overview-empty">${dashboard ? 'Новых задач нет.' : 'Не удалось загрузить задачи.'}</p>`}
                    </div>
                </section>
                ${panels.errors ? '<section class="admin-overview-card admin-drive-resource" data-admin-drive-resource tabindex="-1" aria-label="Google Диск"></section>' : ''}
            </div>
        </div>
        <div class="admin-overview-columns">
            <section class="admin-overview-card admin-statistics-card">
                <header class="admin-week-card-head">
                    <h3>${renderUiIcon('chart-bars')} Краткая статистика</h3>
                    ${panels.statistics ? `<button type="button" class="admin-week-card-link" data-admin-jump="library-stats"
                        aria-label="Открыть подробную статистику" ${adminHint('Подробная статистика', [['Библиотека и ресурсы сайта']])}>${renderUiIcon('arrow-left')}</button>` : ''}
                    <small class="admin-week-period">7 дней</small>
                </header>
                ${adminWeeklyActivity(dashboard?.stats)}
                ${adminWeekChart(dashboard?.stats?.activityDays)}
            </section>
                <section class="admin-overview-card admin-recent-card">
                    <h3>${renderUiIcon('clock')} Недавно добавлено <small>7 дней</small></h3>
                    <div class="admin-recent">${adminRecentMarkup(dashboard)}</div>
                </section>
        </div>
    </div>`;
}

function setupAdminBookHologram(canvas) {
    const context = canvas.getContext('2d');
    if (!context) return;

    const initialYaw = -.32;
    const initialPitch = .34;
    let yaw = initialYaw;
    let pitch = initialPitch;
    let pointer;
    let following = false;
    let aimYaw = initialYaw;
    let aimPitch = initialPitch;
    let frame = 0;
    let previousTime = 0;
    let resumeAt = 0;
    let displayTime = 0;
    let floatOffset = 0;
    const field = canvas.closest('.admin-hologram') || canvas;
    const strokes = [];

    for (const side of [-1, 1]) {
        for (const layer of [0, 1, 2, 3]) {
            const cover = layer === 3;
            const width = cover ? 47 : 44;
            const height = cover ? 26 : 24;
            const z = -layer * 2.4;
            strokes.push({
                opacity: layer === 0 || cover ? .95 : .37,
                points: [
                    [0, -height, z], [side * 16, -height - 2, z + 4], [side * width, -height, z + 7],
                    [side * width, height, z + 7], [side * 16, height - 2, z + 4], [0, height, z], [0, -height, z]
                ]
            });
        }
        for (const y of [-13, -6, 1, 8, 15]) {
            strokes.push({ opacity: .48, points: [[side * 8, y, 2], [side * 19, y - 1.8, 5], [side * 36, y - 1, 7]] });
        }
        for (const y of [-24, 24]) {
            strokes.push({ opacity: .62, points: [[side * 44, y, 7], [side * 44, y, 1], [side * 47, y, -.2]] });
        }
    }

    function draw() {
        const cosYaw = Math.cos(yaw);
        const sinYaw = Math.sin(yaw);
        const cosPitch = Math.cos(pitch);
        const sinPitch = Math.sin(pitch);
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.strokeStyle = getComputedStyle(canvas).getPropertyValue('--admin-accent').trim() || '#506ee5';
        context.lineWidth = 1.55;
        context.lineJoin = 'round';
        context.lineCap = 'round';
        for (const { points, opacity } of strokes) {
            context.beginPath();
            context.globalAlpha = opacity;
            points.forEach(([x, y, z], index) => {
                const rotatedX = x * cosYaw + z * sinYaw;
                const depth = -x * sinYaw + z * cosYaw;
                const rotatedY = y * cosPitch - depth * sinPitch;
                const rotatedZ = y * sinPitch + depth * cosPitch;
                const scale = 215 / (125 - rotatedZ);
                const px = canvas.width / 2 + rotatedX * scale;
                const py = canvas.height / 2 + rotatedY * scale + floatOffset;
                if (index === 0) context.moveTo(px, py);
                else context.lineTo(px, py);
            });
            context.stroke();
        }
    }

    function rotate(deltaX, deltaY) {
        yaw = Math.max(initialYaw - .65, Math.min(initialYaw + .65, yaw + deltaX));
        pitch = Math.max(initialPitch - .3, Math.min(initialPitch + .3, pitch + deltaY));
        draw();
    }

    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    function animate(time) {
        if (!canvas.isConnected) {
            visibility.disconnect();
            return;
        }
        const delta = previousTime ? Math.min(time - previousTime, 40) : 0;
        previousTime = time;
        if (following && !reducedMotion.matches) {
            const blend = 1 - Math.exp(-delta / 160);
            yaw += (aimYaw - yaw) * blend;
            pitch += (aimPitch - pitch) * blend;
            floatOffset *= 1 - blend;
            draw();
        } else if (!reducedMotion.matches && !following && pointer === undefined && !canvas.matches(':focus-visible') && time >= resumeAt) {
            displayTime += delta;
            const targetYaw = initialYaw + Math.sin(displayTime * .00045) * .33;
            const targetPitch = initialPitch + Math.sin(displayTime * .00031) * .055;
            const blend = 1 - Math.exp(-delta / 600);
            const difference = Math.atan2(Math.sin(targetYaw - yaw), Math.cos(targetYaw - yaw));
            yaw += difference * blend;
            pitch += (targetPitch - pitch) * blend;
            floatOffset += (Math.sin(displayTime * .0007) * 3 - floatOffset) * blend;
            draw();
        }
        frame = requestAnimationFrame(animate);
    }
    const visibility = new IntersectionObserver(([entry]) => {
        cancelAnimationFrame(frame);
        previousTime = 0;
        if (!canvas.isConnected) visibility.disconnect();
        else if (entry.isIntersecting) frame = requestAnimationFrame(animate);
    });
    visibility.observe(canvas);
    function followPointer(event) {
        const bounds = field.getBoundingClientRect();
        const x = Math.max(-1, Math.min(1, (event.clientX - bounds.left) / bounds.width * 2 - 1));
        const y = Math.max(-1, Math.min(1, (event.clientY - bounds.top) / bounds.height * 2 - 1));
        aimYaw = initialYaw + x * .55;
        aimPitch = initialPitch - y * .25;
        following = true;
        if (reducedMotion.matches) {
            yaw = aimYaw;
            pitch = aimPitch;
            floatOffset = 0;
            draw();
        }
    }
    field.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse' && pointer === undefined) followPointer(event);
    });
    field.addEventListener('pointerleave', event => {
        if (event.pointerType === 'mouse' && pointer === undefined) {
            following = false;
            resumeAt = 0;
        }
    });
    field.addEventListener('pointerdown', event => {
        if (event.pointerType === 'mouse' || pointer !== undefined || event.button !== 0) return;
        pointer = event.pointerId;
        canvas.setPointerCapture(pointer);
        followPointer(event);
    });
    field.addEventListener('pointermove', event => {
        if (event.pointerId === pointer || event.pointerType === 'mouse' && pointer === undefined) followPointer(event);
    });
    function releasePointer(event) {
        if (event.pointerId !== pointer) return;
        pointer = undefined;
        following = false;
        resumeAt = 0;
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    }
    field.addEventListener('pointerup', releasePointer);
    field.addEventListener('pointercancel', releasePointer);
    canvas.addEventListener('lostpointercapture', releasePointer);
    canvas.addEventListener('keydown', event => {
        const turns = { ArrowLeft: [-.16, 0], ArrowRight: [.16, 0], ArrowUp: [0, -.16], ArrowDown: [0, .16] };
        if (Object.hasOwn(turns, event.key)) rotate(...turns[event.key]);
        else if (event.key === 'Home') {
            yaw = initialYaw;
            pitch = initialPitch;
            draw();
        } else return;
        following = false;
        resumeAt = performance.now() + 1500;
        event.preventDefault();
    });
    draw();
}

function renderTranslationCalendarPage() {
    const container = document.getElementById('page-content-container');
    container.innerHTML = `<section class="admin-page translation-calendar-page">
        <div class="translation-calendar-page-heading">
            <a href="?page=profile&amp;tab=created" onclick="handleLinkClick(event)">${renderUiIcon('arrow-left')} Профиль</a>
            <h1>Календарь перевода</h1>
        </div>
        <section class="admin-calendar admin-overview-card" data-admin-calendar></section>
    </section>`;
    setupAdminCalendar(container.querySelector('[data-admin-calendar]'));
}

function setupAdminCalendar(root) {
    let today = new Date();
    const planStorageKey = `admin-translation-plans:${STATE.currentUser.user_id}`;
    let plans = {};
    let context = { plans, novels: [], shared: false, storageKey: planStorageKey };
    let loaded = false;
    let month = new Date(today.getFullYear(), today.getMonth(), 1);
    let selected = adminDateKey(today);
    let requestId = 0;
    let events = new Map();
    let refreshTimer;
    root.innerHTML = `
        <div class="admin-calendar-hero">
            <h3>Календарь перевода</h3>
            <div class="admin-hologram">
                <canvas width="260" height="144" tabindex="0" role="img" data-admin-book
                    aria-label="Голограмма книги. Следует за курсором; на сенсорном экране управляется касанием. Поворот также доступен клавишами со стрелками."
                    ${adminHint('Голограмма книги', [['Двигайте указатель над книгой или коснитесь её']])}></canvas>
            </div>
        </div>
        <div class="admin-calendar-body">
            <div class="admin-calendar-month">
                <div class="admin-calendar-head">
                    <button type="button" data-month-step="-1" aria-label="Предыдущий месяц">‹</button>
                    <strong data-calendar-month></strong>
                    <button type="button" data-month-step="1" aria-label="Следующий месяц">›</button>
                    <button type="button" data-calendar-today>Сегодня</button>
                    <button type="button" data-calendar-plan aria-label="Настроить график перевода" aria-haspopup="dialog" ${adminHint('Настроить график перевода')}>${renderUiIcon('sliders')}</button>
                </div>
                <div class="admin-calendar-grid" data-calendar-grid></div>
                <div class="admin-calendar-legend">
                    <span><i data-event-kind="deadline"></i> По графику</span>
                    <span><i data-event-kind="scheduled"></i> Отложено</span>
                    <span><i data-event-kind="published"></i> Опубликовано</span>
                </div>
            </div>
            <div class="admin-calendar-day">
                <h4 data-calendar-selected></h4>
                <div class="admin-calendar-agenda" data-calendar-agenda aria-live="polite"></div>
            </div>
        </div>`;
    setupAdminBookHologram(root.querySelector('[data-admin-book]'));
    const grid = root.querySelector('[data-calendar-grid]');
    const agenda = root.querySelector('[data-calendar-agenda]');
    const dayHeading = root.querySelector('[data-calendar-selected]');
    const classifications = { published: 'Опубликовано', scheduled: 'Отложено' };

    function drawDays() {
        const year = month.getFullYear();
        const index = month.getMonth();
        const lead = (month.getDay() + 6) % 7;
        const days = new Date(year, index + 1, 0).getDate();
        grid.innerHTML = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(day => `<span class="admin-calendar-weekday">${day}</span>`).join('')
            + Array.from({ length: 42 }, (_, cell) => {
                const day = cell - lead + 1;
                if (day < 1 || day > days) return '<span aria-hidden="true"></span>';
                const date = new Date(year, index, day);
                const key = adminDateKey(date);
                const entries = events.get(key) || [];
                const kinds = new Set(entries.map(entry => entry.kind));
                const labels = { deadline: 'По графику', ...classifications };
                const hint = entries.length ? adminHint(adminDayFormat.format(date),
                    [...kinds].map(kind => [labels[kind], entries.filter(entry => entry.kind === kind).length, kind])) : '';
                return `<button type="button" data-calendar-day="${key}" ${hint} aria-label="${adminDayFormat.format(date)}${entries.length ? `, глав: ${entries.length}` : ''}"
                    aria-pressed="${key === selected}"${key === adminDateKey(today) ? ' aria-current="date"' : ''}>
                    ${day}<span class="admin-calendar-markers" aria-hidden="true">${[...kinds].map(kind => `<i data-event-kind="${kind}"></i>`).join('')}</span>
                </button>`;
            }).join('');
    }

    function drawAgenda() {
        updateDayHeading();
        const entries = events.get(selected) || [];
        agenda.innerHTML = entries.length ? `<ul>${entries.map(({ row, date, due, kind, overdue }) => {
            const note = plans[row.novel_id]?.note;
            const title = row.href ? (row.next_chapter_number ? `Глава ${row.next_chapter_number}` : 'Следующий выпуск')
                : row.chapter_title || `Глава ${row.chapter_number}`;
            const status = row.href
                ? (overdue ? `Просрочено · ${adminDayFormat.format(due)}, ${adminTimeFormat.format(due)}` : `По графику · ${adminTimeFormat.format(due)}`)
                : `${classifications[kind]} · ${adminTimeFormat.format(date)}`;
            const href = row.href || `?page=edit-chapter&amp;id=${encodeURIComponent(row.chapter_id)}`;
            return `<li${overdue ? ' class="is-overdue"' : ''}><a href="${href}" onclick="handleLinkClick(event)">
                <span><strong>${escapeHtml(title)}</strong><small>${escapeHtml(row.novel?.title || '')}</small>
                ${note ? `<small class="admin-plan-note">${escapeHtml(note)}</small>` : ''}</span>
                ${status ? `<small>${escapeHtml(status)}</small>` : ''}
            </a></li>`;
        }).join('')}</ul>` : '<p class="admin-overview-empty">На этот день записей нет.</p>';
    }

    function updateDayHeading() {
        const day = Number(selected.split('-').at(-1));
        dayHeading.textContent = adminDayFormat.format(new Date(month.getFullYear(), month.getMonth(), day));
    }

    async function loadMonth() {
        clearTimeout(refreshTimer);
        today = new Date();
        const id = ++requestId;
        const end = new Date(month.getFullYear(), month.getMonth() + 1, 1);
        root.querySelector('[data-calendar-month]').textContent = adminMonthFormat.format(month);
        events = new Map();
        drawDays();
        updateDayHeading();
        grid.inert = true;
        agenda.innerHTML = '<p class="admin-overview-empty">Загружаем расписание…</p>';
        try {
            const result = await apiRequest('getTranslationCalendar', { start: month.toISOString(), end: end.toISOString() }, true);
            if (!root.isConnected || requestId !== id) return;
            if (!result.success) throw new Error(result.error);
            const local = readAdminTranslationPlans(planStorageKey);
            plans = {};
            for (const novel of result.novels) {
                if (result.plans[novel.novel_id]) plans[novel.novel_id] = result.plans[novel.novel_id];
                else if (local[novel.novel_id]) plans[novel.novel_id] = local[novel.novel_id];
            }
            context = { plans, novels: result.novels, shared: result.shared, storageKey: planStorageKey };
            loaded = true;
            const allEvents = adminCalendarEvents(plans, result.novels, result.events || [], today);
            const ordered = allEvents.filter(entry => entry.date >= month && entry.date < end);
            for (const entry of ordered) {
                const key = adminDateKey(entry.date);
                if (!events.has(key)) events.set(key, []);
                events.get(key).push(entry);
            }
            drawDays();
            drawAgenda();
            // Refresh once when a visible deadline/publication changes state, not by polling the database.
            const transitions = allEvents
                .filter(event => event.kind !== 'published' && event.date > today).map(event => +event.date);
            transitions.push(+adminPlanDate(today, 1));
            refreshTimer = setTimeout(() => {
                if (root.isConnected) void loadMonth();
            }, Math.min(2147483647, Math.max(1000, Math.min(...transitions) - Date.now() + 1000)));
        } catch {
            if (requestId === id) agenda.innerHTML = '<p class="admin-overview-empty">Не удалось загрузить расписание.</p>';
        } finally {
            if (requestId === id) grid.inert = false;
        }
    }

    root.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.hasAttribute('data-calendar-plan')) {
            if (!loaded) return;
            openAdminTranslationPlans(button, context, updated => {
                plans = updated;
                void loadMonth();
            });
        } else if (button.hasAttribute('data-calendar-today')) {
            month = new Date(today.getFullYear(), today.getMonth(), 1);
            selected = adminDateKey(today);
            void loadMonth();
        } else if (button.dataset.monthStep) {
            month = new Date(month.getFullYear(), month.getMonth() + Number(button.dataset.monthStep), 1);
            selected = adminDateKey(month);
            void loadMonth();
        } else if (button.dataset.calendarDay) {
            selected = button.dataset.calendarDay;
            root.querySelector('[data-calendar-day][aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
            button.setAttribute('aria-pressed', 'true');
            drawAgenda();
        }
    });
    void loadMonth();
}

function adminRuntimeIncidentTitle(code) {
    const names = {
        GOOGLE_REAUTH_REQUIRED: 'Google Диск требует повторного подключения',
        GOOGLE_TOKEN_FAILED: 'Google не выдал токен доступа', GOOGLE_API_FAILED: 'Сбой запроса к Google',
        CHAPTER_FILE_MISSING: 'У главы отсутствует файл', DATABASE_REQUEST_FAILED: 'Сбой запроса к базе данных',
        DATABASE_UNAVAILABLE: 'База данных не отвечает', RENDER_FAILED: 'Ошибка в интерфейсе',
        NETWORK_FAILED: 'Браузер потерял связь с сервером', REQUEST_TIMED_OUT: 'Истекло время ожидания ответа',
        INVALID_RESPONSE: 'Браузер получил некорректный ответ'
    };
    return Object.hasOwn(names, code) ? names[code] : 'Ошибка при выполнении запроса';
}

function adminRuntimeIncidentMarkup(incident) {
    const services = { google: 'Google', database: 'База данных', api: 'API сайта', browser: 'Браузер' };
    const date = new Date(incident.detected_at);
    const fields = [
        ['Номер сбоя', incident.id], ['Операция', incident.operation], ['Код', incident.code],
        ['HTTP сайта', incident.status || null], ['HTTP внешнего сервиса', incident.upstream_status],
        ['Новелла / глава', incident.subject], ['Место в коде', incident.location]
    ];
    const source = services[incident.source] || 'Сайт';
     const context = [incident.subject, source].filter(Boolean).join(' · ');
     const heading = adminRuntimeIncidentTitle(incident.code);
     return `<li><details class="admin-runtime-incident" data-error-report data-incident-id="${escapeHtml(String(incident.id || ''))}">
         <summary>
             <span class="admin-error-row-copy"><strong data-error-headline>${heading}</strong>
                 <small data-error-context>${escapeHtml(context)}</small></span>
             <time datetime="${date.toISOString()}" data-error-time>
                 <span>${adminDayFormat.format(date)}</span>
                 <span>${date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</span>
             </time>
             ${renderUiIcon('chevron-down')}
         </summary>
         <div class="admin-error-details">
             <dl>${fields.filter(([, value]) => value != null && value !== '').map(([label, value]) =>
                 `<dt>${label}</dt><dd>${escapeHtml(String(value))}</dd>`).join('')}</dl>
             <button type="button" class="admin-error-button" data-copy-error>${renderUiIcon('copy')} Скопировать сбой</button>
             <textarea class="admin-error-copy-fallback" aria-label="Текст сбоя для копирования" readonly hidden rows="5"></textarea>
         </div>
     </details></li>`;
}

function formatDriveCountdown(remaining) {
    const minutes = Math.floor(remaining / 60000);
    if (minutes < 1) return 'меньше минуты';
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const parts = [days && `${days} дн.`, hours && `${hours} ч.`];
    if (!days && minutes % 60) parts.push(`${minutes % 60} мин.`);
    return parts.filter(Boolean).join(' ');
}

function setupAdminDriveConnection(warning, resource, detail) {
    const url = new URL(window.location.href);
    const callback = url.searchParams.get('drive');
    if (callback) {
        url.searchParams.delete('drive');
        const route = readPageRoute(url.searchParams);
        history.replaceState({ ...history.state, ...route }, '', url);
    }
    warning.innerHTML = `<div class="admin-drive-notice">${renderUiIcon('warning')}<p role="status" data-drive-warning-text></p></div>
        ${resource || detail ? '<button type="button" class="admin-overview-shortcut" data-drive-open>К подключению</button>' : ''}`;
    if (resource) resource.innerHTML = `<h3>${renderUiIcon('link')} Google Диск <small class="admin-drive-state" data-drive-state hidden></small></h3>
        <div class="admin-drive-summary">
        <p data-drive-status aria-live="polite"></p><p class="admin-drive-checked" data-drive-checked hidden></p><p data-drive-message role="status" hidden></p>
        <div class="admin-drive-actions"><button type="button" class="admin-overview-shortcut" data-drive-renew hidden></button>
        <a class="admin-overview-shortcut" data-drive-local href="http://127.0.0.1:3000/?page=admin&amp;section=stats&amp;resource=drive" hidden>Открыть локальную админку</a>
        </div></div><div class="admin-overview-database" data-overview-database hidden></div>`;
    const notice = warning.querySelector('[data-drive-warning-text]');
    const text = resource?.querySelector('[data-drive-status]');
    const state = resource?.querySelector('[data-drive-state]');
    const checked = resource?.querySelector('[data-drive-checked]');
    const message = resource?.querySelector('[data-drive-message]');
    const renewButtons = [resource, detail].map(root => root?.querySelector('[data-drive-renew]')).filter(Boolean);
    const localLink = resource?.querySelector('[data-drive-local]');
    const detailStatus = detail?.querySelector('[data-drive-detail-status]');
    const detailRows = detail?.querySelector('[data-drive-detail-rows]');
    const statusKey = adminResourceCacheKey('drive_status');
    const checkInterval = 60 * 60000;
    const cachedStatus = readAdminResourceCache(statusKey);
    let data = callback ? null : cachedStatus.data;
    let pending;
    let checkedAt = !callback && Number.isFinite(cachedStatus.at) && cachedStatus.at <= Date.now() ? cachedStatus.at : 0;
    let statusError = '';
    function showStatus(status, summary = status) {
        if (text && text.textContent !== summary) text.textContent = summary;
        if (detailStatus && detailStatus.textContent !== status) detailStatus.textContent = status;
    }
    function update() {
        if (!data) return;
        const healthy = data.state === 'connected';
        const remaining = Number.isFinite(data.expiresAt) ? data.expiresAt - Date.now() : null;
        const states = {
            reconnect: 'Нужно восстановить доступ к Google Диску.',
            'not-connected': 'Диск ещё не подключён.',
            unavailable: 'Диск сейчас не отвечает. Проверьте подключение позже.'
        };
        const alert = !healthy ? (states[data.state] || states.unavailable)
            : remaining !== null && remaining <= 86400000 ? (remaining <= 0
                ? 'Срок разрешения для Google Диска подошёл к концу.' : 'Доступ к Google Диску пора продлить.') : '';
        if (notice.textContent !== alert) notice.textContent = alert;
        warning.hidden = !alert;
        const status = statusError || (!healthy ? states[data.state] || states.unavailable
            : remaining !== null && remaining <= 0 ? 'Срок разрешения подошёл к концу.'
                : alert ? 'Диск подключён, доступ пора продлить.' : 'Диск подключён.');
        const available = healthy && (remaining === null || remaining > 0);
        if (state) {
            state.hidden = Boolean(statusError);
            state.toggleAttribute('data-ready', available);
            state.textContent = available ? 'Подключён' : data.state === 'not-connected' ? 'Не подключён'
                : data.state === 'unavailable' ? 'Недоступен' : 'Истёк доступ';
        }
        if (checked) {
            checked.hidden = !checkedAt || Boolean(statusError);
            checked.textContent = checkedAt ? `Проверено ${adminResourceDate(checkedAt)}` : '';
        }
        const summary = !statusError && available
            ? remaining > 0 ? `${data.estimatedExpiry ? 'Ожидаемое окончание' : 'Доступ до'}: ${adminResourceDate(data.expiresAt)} · осталось ${formatDriveCountdown(remaining)}`
                : 'Папка библиотеки доступна.' : status;
        showStatus(status, summary);
        if (detailStatus) detailStatus.dataset.driveTone = alert || statusError ? 'warning' : 'ready';
        for (const renew of renewButtons) {
            renew.textContent = healthy ? 'Продлить доступ' : data.state === 'not-connected' ? 'Подключить Диск' : 'Восстановить доступ';
            renew.hidden = !data.canReconnect;
        }
        if (localLink) {
            localLink.hidden = !data.canManage || data.canReconnect || (IS_LOCAL_SITE && window.location.port === '3000');
        }
        if (detailRows) {
            const modes = { testing: 'Тестовый', production: 'Рабочий', personal: 'Личный' };
            const rows = [['Режим Google OAuth', modes[data.mode] || 'Неизвестен']];
            if (Number.isFinite(data.confirmedAt)) rows.push(['Доступ подтверждён', adminResourceDate(data.confirmedAt)]);
            if (remaining !== null) {
                rows.push([data.estimatedExpiry ? 'Ожидаемое окончание' : 'Окончание доступа', adminResourceDate(data.expiresAt)]);
                if (healthy && remaining > 0) rows.push(['До окончания', formatDriveCountdown(remaining)]);
            } else if (healthy && data.mode === 'testing') rows.push(['Окончание доступа', 'Дата неизвестна']);
            detailRows.innerHTML = adminResourceRows(rows);
        }
    }
    function load() {
        if (pending) return pending;
        checkedAt = Date.now();
        if (!data) showStatus('Проверяем подключение…');
        pending = apiRequest('getAdminDriveConnection', {}, true).then(result => {
            if (!warning.isConnected) return;
            if (!result.success) throw new Error(result.error);
            data = result;
            saveAdminResourceCache(statusKey, { data, at: checkedAt });
            statusError = '';
            update();
        }).catch(error => {
            statusError = error.status === 400 || error.status === 404
                ? (IS_LOCAL_SITE ? 'Эта версия API ещё не поддерживает проверку. Перезапустите локальный сервер сайта.' : 'Проверка подключения появится после обновления API.')
                : 'Не удалось проверить подключение к Диску.';
            if (state) state.hidden = true;
            if (checked) checked.hidden = true;
            showStatus(statusError);
            if (detailStatus) detailStatus.dataset.driveTone = 'warning';
        }).finally(() => { pending = null; });
        return pending;
    }
    if (message && (callback === 'connected' || callback === 'failed')) {
        message.textContent = callback === 'connected' ? 'Доступ к папке библиотеки обновлён.' : 'Обновление не завершено. Прежние настройки сохранены.';
        message.hidden = false;
    }
    for (const renew of renewButtons) {
        renew.addEventListener('click', async () => {
            const feedback = renew.closest('section').querySelector('[data-drive-message]');
            feedback.hidden = true;
            renewButtons.forEach(button => { button.disabled = true; });
            try {
                await requestGoogleDriveReconnect();
            } catch {
                feedback.textContent = 'Не удалось открыть подключение Google. Попробуйте ещё раз.';
                feedback.hidden = false;
                renewButtons.forEach(button => { button.disabled = false; });
            }
        });
    }
    const timer = setInterval(() => {
        if (!warning.isConnected) clearInterval(timer);
        else if (!document.hidden && Date.now() - checkedAt >= checkInterval) void load();
        else if (data && !pending) update();
    }, 30000);
    if (data?.success) update();
    if (!data?.success || Date.now() - checkedAt >= checkInterval) void load();
    return load;
}

function setupAdminErrors(root) {
     root.innerHTML = `<div class="admin-error-journal">
         <section class="admin-error-section" aria-labelledby="admin-error-site-title">
             <header class="admin-error-header">
                 <h3 id="admin-error-site-title">${renderUiIcon('error-bug')} Сбои сайта</h3>
                 <button type="button" class="admin-error-button" data-refresh-errors>${renderUiIcon('refresh')} Обновить</button>
             </header>
             <div class="admin-error-output" data-runtime-incident-list></div>
         </section>
         <section class="admin-error-section" aria-labelledby="admin-error-novel-title">
             <header class="admin-error-header"><h3 id="admin-error-novel-title">${renderUiIcon('file-text')} Создание новелл</h3></header>
             <div class="admin-error-output" data-admin-errors></div>
         </section>
         <p class="visually-hidden" data-error-feedback role="status"></p>
     </div>`;
     const output = root.querySelector('[data-admin-errors]');
     const reading = root.querySelector('[data-runtime-incident-list]');
     const refresh = root.querySelector('[data-refresh-errors]');
     const feedback = root.querySelector('[data-error-feedback]');
     const state = (title, detail, icon = 'check') => `<div class="admin-error-state">
         ${renderUiIcon(icon)}<strong>${title}</strong>${detail ? `<span>${detail}</span>` : ''}</div>`;
     const loading = state('Загружаем…', '', 'refresh');
     reading.innerHTML = loading;
     output.innerHTML = loading;
     let currentOffset = 0;
     const incidentParam = new URLSearchParams(location.search).get('incident');
     let linkedIncident = /^[a-f0-9]{16}$/.test(incidentParam || '') ? incidentParam : null;
 
     function novelEntry(novel) {
         return `<li class="admin-error-novel" data-error-report>
             <a href="?page=edit-novel&amp;id=${encodeURIComponent(novel.novel_id)}" onclick="handleLinkClick(event)">
                 <span class="admin-error-row-copy"><strong data-error-headline>${escapeHtml(novel.title || 'Без названия')}</strong>
                     <small data-error-context>Создание новеллы не завершилось</small></span>
                 <span class="admin-error-novel-link">В редактор <span aria-hidden="true">↗</span></span>
             </a>
             <button type="button" class="admin-error-button admin-error-copy-novel" data-copy-error aria-label="Скопировать сведения о незавершённой новелле">${renderUiIcon('copy')}</button>
             <textarea class="admin-error-copy-fallback" aria-label="Сведения о новелле для копирования" readonly hidden rows="3"></textarea>
         </li>`;
     }
 
     async function load(offset) {
         if (refresh.disabled) return;
         output.setAttribute('aria-busy', 'true');
         if (!offset) reading.setAttribute('aria-busy', 'true');
         refresh.disabled = true;
         try {
             const result = await apiRequest('getAdminErrors', { offset, ...(!offset && linkedIncident ? { incident: linkedIncident } : {}) }, true);
             if (!root.isConnected) return;
             if (!result.success || !Array.isArray(result.items)) throw new Error('Invalid error journal response');
             if (!offset) {
                 const entries = result.incidents;
                 if (Array.isArray(entries)) {
                     const rows = entries.filter(item => Number.isFinite(Date.parse(item?.detected_at)));
                     reading.innerHTML = rows.length ? `<ul class="admin-error-list">${rows.map(adminRuntimeIncidentMarkup).join('')}</ul>` :
                         state('Сбоев пока нет', 'Здесь появятся зарегистрированные сбои сайта.');
                     if (linkedIncident) {
                         const target = reading.querySelector(`[data-incident-id="${linkedIncident}"]`);
                         if (target) {
                             target.open = true;
                             requestAnimationFrame(() => { if (target.isConnected && !root.hidden) target.scrollIntoView({ block: 'nearest' }); });
                         } else reading.insertAdjacentHTML('afterbegin', '<p class="admin-library-explanation">Этой записи больше нет в журнале.</p>');
                         linkedIncident = null;
                     }
                 } else {
                     const hint = entries === undefined
                         ? (IS_LOCAL_SITE ? 'Перезапусти локальный сервер и обнови раздел.' : 'Эта версия API ещё не поддерживает журнал.')
                         : 'Попробуй обновить раздел.';
                     reading.innerHTML = state('Журнал недоступен', hint, 'warning');
                 }
             }
             output.innerHTML = result.items.length ? `<ul class="admin-error-list">${result.items.map(novelEntry).join('')}</ul>` :
                 state('Ошибок создания новелл нет', '');
             if (offset || result.hasMore) output.insertAdjacentHTML('beforeend', `<nav class="admin-error-pages" aria-label="Страницы ошибок создания">
                 ${offset ? `<button type="button" class="admin-error-button" data-error-offset="${Math.max(0, offset - 20)}">Назад</button>` : ''}
                 <span>Страница ${Math.floor(offset / 20) + 1}</span>
                 ${result.hasMore ? `<button type="button" class="admin-error-button" data-error-offset="${offset + 20}">Дальше</button>` : ''}
             </nav>`);
             currentOffset = offset;
             feedback.textContent = 'Журнал обновлён.';
         } catch {
             if (!root.isConnected) return;
             if (!offset) reading.innerHTML = state('Не удалось загрузить сбои', 'Нажми «Обновить», чтобы повторить.', 'warning');
             output.innerHTML = state('Не удалось загрузить ошибки создания', '', 'warning') +
                 `<div class="admin-error-pages"><button type="button" class="admin-error-button" data-error-offset="${offset || currentOffset}">Повторить</button></div>`;
             feedback.textContent = 'Не удалось обновить журнал.';
         } finally {
             reading.removeAttribute('aria-busy');
             output.removeAttribute('aria-busy');
             refresh.disabled = false;
         }
     }
 
     root.addEventListener('click', async event => {
         const pager = event.target.closest('[data-error-offset]');
         if (pager) { void load(Number(pager.dataset.errorOffset)); return; }
         const copy = event.target.closest('[data-copy-error]');
         if (!copy) return;
         const report = copy.closest('[data-error-report]');
         const get = key => report.querySelector('[' + key + ']')?.textContent.trim();
         const displayedTime = report.querySelector('[data-error-time]');
         const fields = Array.from(report.querySelectorAll('dl dt'), label => `${label.textContent}: ${label.nextElementSibling.textContent}`);
         const text = [get('data-error-headline'), get('data-error-context'),
             displayedTime ? 'Время: ' + displayedTime.getAttribute('datetime') : '', ...fields].filter(Boolean).join('\n');
         try {
             await navigator.clipboard.writeText(text);
             feedback.textContent = 'Скопировано.';
             showToast('Скопировано', 'success');
         } catch {
             const textarea = report.querySelector('textarea');
             textarea.value = text;
             textarea.hidden = false;
             textarea.focus();
             textarea.select();
             feedback.textContent = 'Текст выделен для копирования.';
         }
     });
     refresh.addEventListener('click', () => void load(0));
     void load(0);
 }

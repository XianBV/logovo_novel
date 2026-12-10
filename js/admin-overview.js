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
            label: chapter.novel?.title || 'Глава',
            href: `?page=edit-chapter&amp;id=${encodeURIComponent(chapter.chapter_id)}`
        }))
    ].filter(entry => new Date(entry.date).getTime() >= since)
        .sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 10);
    return entries.length ? `<ul>${entries.map(entry => `<li><a href="${entry.href}" onclick="handleLinkClick(event)">
        <span><strong>${escapeHtml(entry.title)}</strong><small>${escapeHtml(entry.label)}</small></span>
        <small>${adminDayFormat.format(new Date(entry.date))}</small>
    </a></li>`).join('')}</ul>` : `<p class="admin-overview-empty">${dashboard ? 'За последние 7 дней ничего не добавлено.' : 'Не удалось загрузить записи.'}</p>`;
}

function adminLibraryMetrics(stats, compact = false) {
    const number = new Intl.NumberFormat('ru');
    const metrics = [['novels', 'Новелл', 'Добавлено'], ['chapters', 'Глав', 'Вышло'], ['users', 'Пользователей', 'Регистраций']];
    if (!compact) metrics.push(['tags', 'Тегов']);
    return `<dl class="admin-library-metrics${compact ? ' is-compact' : ''}">${metrics
        .map(([key, label, activity]) => {
            const total = stats?.[key];
            const added = compact ? stats?.last7Days?.[key] : null;
            const change = Number.isSafeInteger(added) && added >= 0
                ? `<small class="admin-metric-activity${added > 0 ? ' has-activity' : ''}">${activity} <span>${number.format(added)}</span></small>` : '';
            return `<div><dt>${label}</dt><dd>${total == null ? '—' : number.format(total)}${change}</dd></div>`;
        }).join('')}</dl>`;
}

function renderAdminStatistics(stats, showDrive) {
    return `<div class="admin-statistics">
        <section class="admin-overview-card">
            <h3>${renderUiIcon('chart-bars')} Статистика библиотеки</h3>
            ${adminLibraryMetrics(stats)}
        </section>
        <section class="admin-overview-card" data-admin-resources>
            <div class="admin-runtime-header">
                <h3>Ресурсы</h3>
                <button type="button" class="admin-overview-shortcut" data-refresh-resources>${renderUiIcon('refresh')} Обновить</button>
            </div>
            <p class="admin-resource-feedback" role="status" data-resource-feedback></p>
            <div class="admin-resource-grid${showDrive ? '' : ' is-pair'}">
                <section class="admin-resource">
                    <h4>База данных</h4>
                    <div data-resource-database></div>
                </section>
                <section class="admin-resource">
                    <h4>Почта</h4>
                    <div data-resource-mail></div>
                </section>
                ${showDrive ? `<section class="admin-resource" data-admin-drive-detail tabindex="-1" aria-label="Google Диск">
                    <h4>Google Диск</h4>
                    <p data-drive-detail-status></p>
                    <dl data-drive-detail-rows></dl>
                    <div data-resource-drive></div>
                    <div class="admin-drive-actions">
                        <button type="button" class="admin-overview-shortcut" data-drive-renew hidden></button>
                    </div>
                    <p data-drive-message role="status" hidden></p>
                </section>` : ''}
            </div>
        </section>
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

function adminResourceRows(rows) {
    return rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(String(value))}</dd></div>`).join('');
}

function setupAdminResourceStats(root, refreshDrive) {
    const panel = root.querySelector('[data-admin-resources]');
    const button = panel.querySelector('[data-refresh-resources]');
    const feedback = panel.querySelector('[data-resource-feedback]');
    const database = panel.querySelector('[data-resource-database]');
    const mail = panel.querySelector('[data-resource-mail]');
    const drive = panel.querySelector('[data-resource-drive]');
    const details = rows => `<dl>${adminResourceRows(rows)}</dl>`;
    let loaded = false;
    async function load(manual = false) {
        if (button.disabled || (loaded && !manual)) return;
        button.disabled = true;
        feedback.textContent = 'Проверяем ресурсы…';
        const checkDrive = manual ? refreshDrive?.() : null;
        try {
            const result = await apiRequest('getAdminResources', {}, true);
            if (!result.success) throw new Error();
            if (!root.isConnected) return;
            database.innerHTML = result.database?.state === 'connected'
                ? '<p>Подключение работает</p>' + details([['Размер базы', adminResourceSize(result.database.bytes) || 'Нет данных о размере']])
                : '<p>Не удалось проверить базу.</p>';
            const mailStates = {
                ready: 'Отправка доступна', configured: 'Отправка настроена',
                'not-configured': 'Отправка ещё не настроена', 'quota-exhausted': 'Дневная квота исчерпана',
                unavailable: 'Не удалось проверить отправку.'
            };
            const mailState = result.mail?.state;
            mail.innerHTML = `<p>${mailStates[mailState] || mailStates.unavailable}</p>`;
            if (Number.isSafeInteger(result.mail?.remaining) && result.mail.remaining >= 0) {
                mail.innerHTML += details([['Остаток дневной квоты, получателей', result.mail.remaining.toLocaleString('ru-RU')]]);
            } else if (mailState === 'configured') {
                mail.innerHTML += '<p>Сервис не передаёт остаток квоты.</p>';
            }
            if (drive) {
                const storage = result.drive;
                const driveSize = adminResourceSize(storage?.driveBytes);
                const accountSize = adminResourceSize(storage?.accountBytes);
                const limit = adminResourceSize(storage?.limitBytes);
                const rows = [];
                if (driveSize) rows.push(['Занято на Диске', driveSize]);
                if (accountSize) rows.push(['Занято во всём аккаунте', limit ? `${accountSize} из ${limit}` : accountSize]);
                drive.innerHTML = rows.length ? details(rows) : '<p>Нет данных о хранилище.</p>';
            }
            await checkDrive;
            if (root.isConnected) feedback.textContent = manual ? 'Данные обновлены.' : '';
        } catch {
            if (root.isConnected) feedback.textContent = 'Не удалось загрузить показатели. Попробуйте обновить.';
        } finally {
            await checkDrive;
            loaded = true;
            button.disabled = false;
        }
    }
    root.addEventListener('admin-statistics-visible', () => void load());
    button.addEventListener('click', () => void load(true));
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
                <section class="admin-overview-card">
                    <h3>${renderUiIcon('clock')} Недавно добавлено <small>7 дней</small></h3>
                    <div class="admin-recent">${adminRecentMarkup(dashboard)}</div>
                </section>
            </div>
        </div>
        <div class="admin-overview-columns${panels.errors ? '' : ' is-single'}">
            <section class="admin-overview-card admin-statistics-card">
                <h3>${renderUiIcon('chart-bars')} Краткая статистика${Object.values(dashboard?.stats?.last7Days || {}).some(Number.isSafeInteger) ? '<small>За 7 дней</small>' : ''}</h3>
                ${adminLibraryMetrics(dashboard?.stats, true)}
                ${panels.statistics ? '<div class="admin-queue"><button type="button" class="admin-overview-shortcut" data-admin-jump="library-stats">Статистика ↗</button></div>' : ''}
            </section>
            ${panels.errors ? '<section class="admin-overview-card admin-drive-resource" data-admin-drive-resource tabindex="-1" aria-label="Google Диск"></section>' : ''}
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
            <div><h3>Календарь перевода</h3><p data-calendar-next></p></div>
            <div class="admin-hologram">
                <canvas width="260" height="144" tabindex="0" role="img" data-admin-book
                    aria-label="Голограмма книги. Следует за курсором; на сенсорном экране управляется касанием. Поворот также доступен клавишами со стрелками."
                    title="Двигайте указатель над книгой или коснитесь её"></canvas>
            </div>
        </div>
        <div class="admin-calendar-body">
            <div class="admin-calendar-month">
                <div class="admin-calendar-head">
                    <button type="button" data-month-step="-1" aria-label="Предыдущий месяц">‹</button>
                    <strong data-calendar-month></strong>
                    <button type="button" data-month-step="1" aria-label="Следующий месяц">›</button>
                    <button type="button" data-calendar-today>Сегодня</button>
                    <button type="button" data-calendar-plan aria-label="Настроить график перевода" aria-haspopup="dialog" title="Настроить график перевода">${renderUiIcon('sliders')}</button>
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
    const next = root.querySelector('[data-calendar-next]');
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
                return `<button type="button" data-calendar-day="${key}" aria-label="${adminDayFormat.format(date)}${entries.length ? `, глав: ${entries.length}` : ''}"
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
        next.textContent = '';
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
            const upcoming = ordered.find(event => event.kind !== 'published' && event.date >= adminPlanDate(today));
            next.textContent = !result.novels.length ? 'Здесь будут твои переводы и проекты, к которым тебе дали доступ.'
                : upcoming ? `${upcoming.overdue ? 'Ожидает публикации' : 'Ближайшая выкладка'} · ${adminDayFormat.format(upcoming.due || upcoming.date)} в ${adminTimeFormat.format(upcoming.due || upcoming.date)}`
                    : 'В этом месяце будущих выкладок нет';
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

function adminRuntimeIncidentMarkup(incident) {
    const names = {
        GOOGLE_REAUTH_REQUIRED: 'Google Диск требует повторного подключения',
        GOOGLE_TOKEN_FAILED: 'Google не выдал токен доступа', GOOGLE_API_FAILED: 'Сбой запроса к Google',
        CHAPTER_FILE_MISSING: 'У главы отсутствует файл', DATABASE_REQUEST_FAILED: 'Сбой запроса к базе данных',
        DATABASE_UNAVAILABLE: 'База данных не отвечает', RENDER_FAILED: 'Ошибка в интерфейсе',
        NETWORK_FAILED: 'Браузер потерял связь с сервером', REQUEST_TIMED_OUT: 'Истекло время ожидания ответа',
        INVALID_RESPONSE: 'Браузер получил некорректный ответ'
    };
    const services = { google: 'Google', database: 'База данных', api: 'API сайта', browser: 'Браузер' };
    const date = new Date(incident.detected_at);
    const fields = [
        ['Номер сбоя', incident.id], ['Операция', incident.operation], ['Код', incident.code],
        ['HTTP сайта', incident.status || null], ['HTTP внешнего сервиса', incident.upstream_status],
        ['Новелла / глава', incident.subject], ['Место в коде', incident.location]
    ];
    return `<li><details class="admin-runtime-incident"><summary>
        <span><strong>${names[incident.code] || 'Ошибка при выполнении запроса'}</strong>
        <small>${services[incident.source] || 'Сайт'} · ${escapeHtml(incident.operation || '')}</small></span>
        <time datetime="${date.toISOString()}">${date.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}</time>
        ${renderUiIcon('chevron-down')}</summary>
        <dl>${fields.filter(([, value]) => value != null).map(([label, value]) =>
            `<dt>${label}</dt><dd>${escapeHtml(String(value))}</dd>`).join('')}</dl></details></li>`;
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
    if (resource) resource.innerHTML = `<h3>${renderUiIcon('link')} Google Диск</h3>
        <div class="admin-drive-summary">
        <p data-drive-status></p><p data-drive-message role="status" hidden></p>
        <div class="admin-drive-actions"><button type="button" class="admin-overview-shortcut" data-drive-renew hidden></button>
        <a class="admin-overview-shortcut" data-drive-local href="http://127.0.0.1:3000/?page=admin&amp;section=stats&amp;resource=drive" hidden>Открыть локальную админку</a>
        </div></div>`;
    const notice = warning.querySelector('[data-drive-warning-text]');
    const text = resource?.querySelector('[data-drive-status]');
    const message = resource?.querySelector('[data-drive-message]');
    const renewButtons = [resource, detail].map(root => root?.querySelector('[data-drive-renew]')).filter(Boolean);
    const localLink = resource?.querySelector('[data-drive-local]');
    const detailStatus = detail?.querySelector('[data-drive-detail-status]');
    const detailRows = detail?.querySelector('[data-drive-detail-rows]');
    let data;
    let pending;
    let checkedAt = 0;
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
            : remaining !== null && remaining <= 0 ? 'Срок разрешения подошёл к концу.' : 'Диск подключён.');
        const summary = !statusError && healthy && remaining > 0
            ? `До окончания ${formatDriveCountdown(remaining)}` : status;
        showStatus(status, summary);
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
            statusError = '';
            update();
        }).catch(error => {
            statusError = error.status === 400 || error.status === 404
                ? (IS_LOCAL_SITE ? 'Эта версия API ещё не поддерживает проверку. Перезапустите локальный сервер сайта.' : 'Проверка подключения появится после обновления API.')
                : 'Не удалось проверить подключение к Диску.';
            showStatus(statusError);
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
        else if (!document.hidden && Date.now() - checkedAt >= 5 * 60000) void load();
        else if (data && !pending) update();
    }, 30000);
    void load();
    return load;
}

function setupAdminErrors(root) {
    root.innerHTML = `<section class="admin-overview-card" data-admin-reading-errors>
        <div class="admin-runtime-header"><h3>Сбои сайта</h3>
            <button type="button" class="admin-overview-shortcut" data-refresh-errors>${renderUiIcon('refresh')} Обновить</button></div>
        <div data-runtime-incident-list aria-live="polite"></div></section>
        <div class="admin-overview-card" data-admin-errors></div>`;
    const output = root.querySelector('[data-admin-errors]');
    const reading = root.querySelector('[data-runtime-incident-list]');
    const refresh = root.querySelector('[data-refresh-errors]');
    async function load(offset) {
        output.setAttribute('aria-busy', 'true');
        refresh.disabled = true;
        try {
            const result = await apiRequest('getAdminErrors', { offset }, true);
            if (!root.isConnected) return;
            if (!result.success) throw new Error(result.error);
            if (!offset) {
                const entries = result.incidents;
                const rows = Array.isArray(entries) ? entries.filter(item => Number.isFinite(Date.parse(item.detected_at))) : [];
                const message = entries === undefined ? (IS_LOCAL_SITE ? 'Локальный сервер запущен со старым API. Перезапустите сервер сайта, затем обновите страницу.' : 'Эта версия API ещё не поддерживает журнал сбоев.') :
                    entries === null ? 'Не удалось открыть журнал. Проверьте подключение и миграции API.' : 'Сбоев пока нет.';
                reading.innerHTML = rows.length ? `<ul>${rows.map(adminRuntimeIncidentMarkup).join('')}</ul>` : `<p class="admin-overview-empty">${message}</p>`;
            }
            output.innerHTML = `<h3>Создание новелл</h3>${result.items.length ? `<ul>${result.items.map(adminErrorMarkup).join('')}</ul>` : '<p class="admin-overview-empty">Ошибок создания новелл нет.</p>'}
                ${offset || result.hasMore ? `<div class="admin-queue">
                    ${offset ? `<button type="button" class="admin-overview-shortcut" data-error-offset="${offset - 20}">Назад</button>` : ''}
                    ${result.hasMore ? `<button type="button" class="admin-overview-shortcut" data-error-offset="${offset + 20}">Дальше</button>` : ''}
                </div>` : ''}`;
        } catch {
            if (!offset) reading.innerHTML = '<p class="admin-overview-empty">Не удалось загрузить журнал. Попробуйте обновить.</p>';
            output.innerHTML = '<p class="admin-overview-empty">Не удалось загрузить ошибки.</p>';
        } finally {
            output.removeAttribute('aria-busy');
            refresh.disabled = false;
        }
    }
    output.addEventListener('click', event => {
        const button = event.target.closest('[data-error-offset]');
        if (button && !output.hasAttribute('aria-busy')) void load(Number(button.dataset.errorOffset));
    });
    refresh.addEventListener('click', () => void load(0));
    void load(0);
}

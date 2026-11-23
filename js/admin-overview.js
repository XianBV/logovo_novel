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

function adminAttentionEntries(errors = [], submissions = []) {
    return [
        ...errors.map(novel => ({
            id: novel.novel_id, title: novel.title, date: novel.created_at,
            kind: 'error', label: 'Создание новеллы не завершилось'
        })),
        ...submissions.map(submission => ({
            id: submission.submission_id, title: submission.title || 'Заявка',
            date: submission.created_at, kind: 'submission', label: 'Заявка на проверку'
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
        <h2>Обзор</h2>
        <div class="${panels.calendar ? 'admin-console' : ''}">
            ${panels.calendar ? '<section class="admin-calendar admin-overview-card" data-admin-calendar></section>' : ''}
            <div class="admin-console-side">
                <section class="admin-overview-card admin-attention-card">
                    <h3>${renderUiIcon('warning')} Требует внимания</h3>
                    ${panels.submissions || panels.errors ? `<div class="admin-queue">${panels.submissions ? `<button type="button" class="admin-overview-shortcut" data-admin-jump="submissions">
                        ${renderUiIcon('comment')} Заявки <span>${submissions?.length ?? '—'}</span>
                    </button>` : ''}
                    ${panels.errors ? '<button type="button" class="admin-overview-shortcut" data-admin-jump="errors">Все ошибки ↗</button>' : ''}</div>` : ''}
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
        <div class="admin-overview-columns">
            <section class="admin-overview-card admin-statistics-card">
                <h3>${renderUiIcon('library')} Краткая статистика${Object.values(dashboard?.stats?.last7Days || {}).some(Number.isSafeInteger) ? '<small>За 7 дней</small>' : ''}</h3>
                ${adminLibraryMetrics(dashboard?.stats, true)}
                ${panels.statistics ? '<div class="admin-queue"><button type="button" class="admin-overview-shortcut" data-admin-jump="library-stats">Статистика ↗</button></div>' : ''}
            </section>
            <section class="admin-overview-card">
                <h3>${renderUiIcon('archive')} Ресурсы</h3>
                <dl class="admin-resource-list">
                    <div><dt>База данных</dt><dd>—</dd></div>
                    <div><dt>Google Диск</dt><dd>—</dd></div>
                    <div><dt>Лимит писем</dt><dd>—</dd></div>
                </dl>
                <p class="admin-overview-empty">Показатели пока не подключены.</p>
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

function setupAdminErrors(root) {
    root.innerHTML = '<h2>Ошибки</h2><div class="admin-overview-card" data-admin-errors></div>';
    const output = root.querySelector('[data-admin-errors]');
    async function load(offset) {
        output.setAttribute('aria-busy', 'true');
        try {
            const result = await apiRequest('getAdminErrors', { offset }, true);
            if (!root.isConnected) return;
            if (!result.success) throw new Error(result.error);
            output.innerHTML = `${result.items.length ? `<ul>${result.items.map(adminErrorMarkup).join('')}</ul>` : '<p class="admin-overview-empty">Активных ошибок нет.</p>'}
                ${offset || result.hasMore ? `<div class="admin-queue">
                    ${offset ? `<button type="button" class="admin-overview-shortcut" data-error-offset="${offset - 20}">Назад</button>` : ''}
                    ${result.hasMore ? `<button type="button" class="admin-overview-shortcut" data-error-offset="${offset + 20}">Дальше</button>` : ''}
                </div>` : ''}`;
        } catch {
            output.innerHTML = '<p class="admin-overview-empty">Не удалось загрузить ошибки.</p>';
        } finally {
            output.removeAttribute('aria-busy');
        }
    }
    output.addEventListener('click', event => {
        const button = event.target.closest('[data-error-offset]');
        if (button && !output.hasAttribute('aria-busy')) void load(Number(button.dataset.errorOffset));
    });
    void load(0);
}

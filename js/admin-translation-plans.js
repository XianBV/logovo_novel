const ADMIN_PLAN_WEEKDAYS = [['1', 'Пн'], ['2', 'Вт'], ['3', 'Ср'], ['4', 'Чт'], ['5', 'Пт'], ['6', 'Сб'], ['0', 'Вс']];

function adminPlanDate(date, days = 0) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function adminPlanDateInput(date, timeZone) {
    if (timeZone) {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
            .formatToParts(date).map(part => [part.type, part.value]));
        return `${parts.year}-${parts.month}-${parts.day}`;
    }
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function adminPlanRelease(rule, anchor) {
    if (rule.mode === 'off' || !anchor && !rule.firstDate) return null;
    if (rule.mode === 'weekday' && !rule.weekdays?.some(day => /^[0-6]$/.test(day))) return null;
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time || '') ? rule.time : '00:00';
    const [hours, minutes] = time.split(':').map(Number);
    let formatter;
    try {
        if (rule.timeZone) formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: rule.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        });
    } catch { return null; }
    const parts = date => Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]));
    let date;
    if (anchor) {
        if (!Number.isFinite(anchor.getTime())) return null;
        if (formatter) {
            const p = parts(anchor);
            date = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)));
        } else date = adminPlanDate(anchor);
        const increment = rule.mode === 'interval' ? Number(rule.interval) : 1;
        if (formatter) date.setUTCDate(date.getUTCDate() + increment);
        else date.setDate(date.getDate() + increment);
    } else date = new Date(`${rule.firstDate}T00:00:00${formatter ? 'Z' : ''}`);
    if (!Number.isFinite(date.getTime())) return null;
    if (rule.mode === 'weekday') {
        // An explicit first release date is used as entered; recurrence starts after publication.
        for (let i = 0; anchor && i < 7; i++) {
            if (rule.weekdays?.includes(String(formatter ? date.getUTCDay() : date.getDay()))) break;
            if (formatter) date.setUTCDate(date.getUTCDate() + 1);
            else date.setDate(date.getDate() + 1);
        }
    }
    if (formatter) {
        date.setUTCHours(hours, minutes, 0, 0);
        const wallTime = +date;
        for (let i = 0; i < 3; i++) {
            const p = parts(date);
            const shown = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
            const correction = wallTime - shown;
            if (!correction) break;
            date = new Date(+date + correction);
        }
    } else date.setHours(hours, minutes, 0, 0);
    return date;
}

function readAdminTranslationPlans(key) {
    try {
        const value = JSON.parse(localStorage.getItem(key) || '{}');
        return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
        return {};
    }
}

function adminPlanAnchor(novel) {
    return Object.hasOwn(novel, 'last_published_number') ? novel.last_published_at : novel.last_scheduled_at || novel.last_added_at;
}

function adminTranslationEvents(plans, novels, now = new Date()) {
    const today = adminPlanDate(now);
    return novels.flatMap(novel => {
        const rule = plans[novel.novel_id];
        if (!rule) return [];
        const hasPublishedInfo = Object.hasOwn(novel, 'last_published_number');
        // A queued chapter doesn't fulfil a deadline until it is actually published.
        if (!hasPublishedInfo && novel.last_scheduled_at && new Date(novel.last_scheduled_at) > now) return [];
        const lastNumber = Number((hasPublishedInfo ? novel.last_published_number : novel.last_chapter_number) ?? 0);
        const total = Number(novel.original_chapter_count || 0);
        // A fractional chapter doesn't tell us whether its final part has been released.
        if (total > 0 && Number.isInteger(lastNumber) && lastNumber >= total) return [];
        const anchor = adminPlanAnchor(novel);
        const release = adminPlanRelease(rule, anchor ? new Date(anchor) : null);
        if (!release || !Number.isFinite(release.getTime())) return [];
        const overdue = release < now;
        const novelReference = ['private', 'link_only'].includes(novel.access_type) && novel.slug ? novel.slug : novel.novel_id;
        const row = {
            novel, novel_id: novel.novel_id,
            next_chapter_number: Number.isInteger(lastNumber) ? lastNumber + 1 : null,
            href: `?page=manage-chapters&amp;id=${encodeURIComponent(novelReference)}`
        };
        const event = { row, date: release, due: release, kind: 'deadline', overdue };
        // Keep the missed date in history, with the same outstanding release visible today.
        return overdue && release < today ? [event, { ...event, date: today, reminder: true }] : [event];
    });
}

function adminPlanSummary(rule) {
    if (rule?.mode === 'interval') return `Раз в ${rule.interval} дн.`;
    if (rule?.mode === 'weekday') {
        return ADMIN_PLAN_WEEKDAYS.filter(([value]) => rule.weekdays?.includes(value)).map(([, label]) => label).join(', ');
    }
    return rule?.note ? 'Есть заметка' : '';
}

function openAdminTranslationPlans(trigger, context, onSave) {
    const { plans, novels, shared, storageKey } = context;
    const novelById = new Map(novels.map(novel => [String(novel.novel_id), novel]));
    const dialog = document.createElement('dialog');
    dialog.className = 'admin-plan-dialog';
    dialog.setAttribute('aria-labelledby', 'admin-plan-title');
    dialog.innerHTML = `
        <header class="admin-plan-header">
            <span class="admin-plan-heading-icon">${renderUiIcon('sliders')}</span>
            <h3 id="admin-plan-title">График перевода</h3>
            <button type="button" class="admin-plan-icon" data-close aria-label="Закрыть">${renderUiIcon('close')}</button>
        </header>
        <div class="admin-plan-layout">
            <section class="admin-plan-catalog" aria-label="Выбор новеллы">
                <form class="admin-plan-search" role="search">
                    ${renderUiIcon('search')}
                    <input type="search" name="q" maxlength="120" placeholder="Найти новеллу" aria-label="Найти новеллу" autofocus>
                </form>
                <div class="admin-plan-list" data-plan-list></div>
                <footer class="admin-plan-pagination" data-plan-pagination hidden>
                    <button type="button" class="admin-plan-icon" data-plan-prev aria-label="Предыдущая страница">‹</button>
                    <span data-plan-page></span>
                    <button type="button" class="admin-plan-icon" data-plan-next aria-label="Следующая страница">›</button>
                </footer>
            </section>
            <div class="admin-plan-detail">
                <div class="admin-plan-empty" data-plan-empty>${renderUiIcon('book-open')}<p>Выбери новеллу</p></div>
                <form data-plan-form hidden>
                    <div class="admin-plan-form-content">
                        <button type="button" class="admin-plan-back" data-plan-back>${renderUiIcon('arrow-left')} Новеллы</button>
                        <h4 data-plan-novel-title tabindex="-1"></h4>
                        <fieldset class="admin-plan-modes">
                            <legend>Ритм выкладки</legend>
                            <label><input type="radio" name="mode" value="interval"><span>Через интервал</span></label>
                            <label><input type="radio" name="mode" value="weekday"><span>По дням недели</span></label>
                            <label><input type="radio" name="mode" value="off" checked><span>Без графика</span></label>
                        </fieldset>
                        <div class="admin-plan-number" data-plan-interval>
                            <label for="admin-plan-interval">Дней между выпусками</label>
                            <div class="calendar-number-control">
                                <button type="button" data-number-step="-1" aria-label="Уменьшить интервал">−</button>
                                <input type="number" id="admin-plan-interval" name="interval" class="form-input" min="1" max="90" value="7" required>
                                <button type="button" data-number-step="1" aria-label="Увеличить интервал">+</button>
                            </div>
                        </div>
                        <fieldset class="admin-plan-weekdays" data-plan-weekdays>
                            <legend>Дни выпуска</legend>
                            ${ADMIN_PLAN_WEEKDAYS.map(([value, label]) => `<label><input type="checkbox" name="weekday" value="${value}"><span>${label}</span></label>`).join('')}
                        </fieldset>
                        <div class="admin-plan-fields" data-plan-dates>
                            <div class="admin-plan-start" data-date-picker>
                                <button type="button" class="admin-plan-date-toggle" aria-expanded="false" aria-controls="admin-plan-date-calendar" data-date-toggle>
                                    Дата первого выпуска <span data-date-label>Не задана</span>${renderUiIcon('chevron-down')}
                                </button>
                                <input type="hidden" name="firstDate">
                                <div id="admin-plan-date-calendar" class="admin-date-calendar" data-date-calendar hidden></div>
                            </div>
                            <label class="admin-plan-time"><span>Время выкладки <small data-plan-zone></small></span>
                                <input type="time" name="time" class="form-input" value="18:00" required>
                            </label>
                        </div>
                        <label class="admin-plan-note-field">Заметка к новелле
                            <textarea name="note" class="form-input" maxlength="300" rows="2"></textarea>
                        </label>
                    </div>
                    <footer class="admin-plan-actions"><p role="status" data-plan-status></p><button type="submit" class="btn btn-primary btn-sm">Сохранить</button></footer>
                </form>
            </div>
        </div>
        <button type="button" class="admin-plan-resize" data-window-resize aria-label="Изменить размер окна. Используйте стрелки или перетаскивание">${renderUiIcon('sliders')}</button>`;
    trigger.closest('[data-admin-calendar]').append(dialog);
    const form = dialog.querySelector('[data-plan-form]');
    const search = dialog.querySelector('form[role="search"]');
    const searchInput = search.elements.q;
    const list = dialog.querySelector('[data-plan-list]');
    const pagination = dialog.querySelector('[data-plan-pagination]');
    const status = dialog.querySelector('[data-plan-status]');
    const prev = dialog.querySelector('[data-plan-prev]');
    const next = dialog.querySelector('[data-plan-next]');
    const title = form.querySelector('[data-plan-novel-title]');
    const weekdays = Array.from(form.querySelectorAll('[name="weekday"]'));
    const drafts = new Map();
    let selected;
    let offset = 0;
    let query = '';
    let pageSize = 30;
    let searchTimer;
    let saving = false;
    const localMessage = shared ? '' : 'Графики пока сохраняются в этом браузере.';
    const datePicker = setupTranslationDatePicker(form.querySelector('[data-date-picker]'));
    const windowControls = setupTranslationWindow(dialog);

    function updateFields() {
        const mode = form.elements.mode.value;
        form.querySelector('[data-plan-interval]').hidden = mode !== 'interval';
        form.elements.interval.disabled = mode !== 'interval';
        form.querySelector('[data-plan-weekdays]').hidden = mode !== 'weekday';
        form.querySelector('[data-plan-dates]').hidden = mode === 'off';
        form.elements.firstDate.disabled = mode === 'off';
        windowControls.updateSteppers();
    }

    function readFields() {
        return {
            title: selected.title,
            mode: form.elements.mode.value,
            interval: form.elements.interval.value,
            weekdays: weekdays.filter(input => input.checked).map(input => input.value),
            note: form.elements.note.value,
            firstDate: form.elements.firstDate.value,
            time: form.elements.time.value,
            timeZone: plans[selected.id]?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone
        };
    }

    function selectNovel(id, novelTitle) {
        if (selected && selected.id !== id) drafts.set(selected.id, readFields());
        if (selected?.id !== id) {
            selected = { id, title: novelTitle };
            const rule = drafts.get(id) || plans[id];
            title.textContent = selected.title;
            form.elements.mode.value = rule?.mode || 'off';
            form.elements.interval.value = rule?.interval ?? 7;
            form.elements.firstDate.value = rule?.firstDate || '';
            form.elements.time.value = rule?.time || (rule ? '00:00' : '18:00');
            const zone = rule?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
            const zoneLabel = new Intl.DateTimeFormat('ru', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(new Date())
                .find(part => part.type === 'timeZoneName')?.value;
            form.querySelector('[data-plan-zone]').textContent = zoneLabel || zone;
            form.elements.note.value = rule?.note || '';
            form.querySelector('[data-plan-dates]').hidden = (rule?.mode || 'off') === 'off';
            const novel = novelById.get(id);
            form.querySelector('[data-date-picker]').hidden = !!adminPlanAnchor(novel);
            datePicker.update();
            weekdays.forEach(input => { input.checked = rule?.weekdays?.includes(input.value) || false; });
            status.textContent = localMessage;
            updateFields();
            form.querySelector('.admin-plan-form-content').scrollTop = 0;
        }
        dialog.classList.add('is-editing');
        dialog.querySelector('[data-plan-empty]').hidden = true;
        form.hidden = false;
        for (const button of list.querySelectorAll('[data-plan-novel]')) {
            button.setAttribute('aria-pressed', String(button.dataset.planNovel === id));
        }
        title.focus({ preventScroll: true });
    }

    function renderResults() {
        const needle = query.toLocaleLowerCase('ru');
        const matches = novels.filter(novel => novel.title.toLocaleLowerCase('ru').includes(needle));
        const configured = matches.filter(novel => plans[novel.novel_id] && (plans[novel.novel_id].mode !== 'off' || plans[novel.novel_id].note));
        const other = matches.filter(novel => !configured.includes(novel));
        const group = (heading, rows) => rows.length ? `
            <div class="admin-plan-group"><h4>${heading}</h4>
            ${rows.map(novel => {
                const id = String(novel.novel_id);
                const cover = getAuthorWebUrl(novel.cover_url);
                return `<button type="button" data-plan-novel="${catalogAttribute(id)}" aria-pressed="${selected?.id === id}">
                    <span class="admin-plan-cover" aria-hidden="true">${renderUiIcon('book-open')}${cover ? `<img src="${catalogAttribute(cover)}" alt="" loading="lazy" onerror="this.hidden=true">` : ''}</span>
                    <span><strong>${escapeHtml(novel.title)}</strong>
                    ${plans[id] ? `<small>${escapeHtml(adminPlanSummary(plans[id]))}</small>` : ''}</span>
                </button>`;
            }).join('')}
            </div>` : '';
        list.innerHTML = group('Настроенные', configured) + group(query ? 'Результаты поиска' : 'Мои переводы', other.slice(offset, offset + pageSize))
            + (!matches.length ? `<p role="status">${novels.length ? 'Новеллы не найдены.' : 'Здесь появятся твои переводы и новеллы, к которым тебе дали доступ.'}</p>` : '');
        pagination.hidden = other.length <= pageSize;
        prev.disabled = offset === 0;
        next.disabled = offset + pageSize >= other.length;
        dialog.querySelector('[data-plan-page]').textContent = Math.floor(offset / pageSize) + 1;
    }

    function loadNovels(newOffset) {
        offset = newOffset;
        renderResults();
        list.scrollTop = 0;
    }

    function searchNovels() {
        query = searchInput.value.trim();
        clearTimeout(searchTimer);
        void loadNovels(0);
    }

    search.addEventListener('submit', event => {
        event.preventDefault();
        searchNovels();
    });
    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(searchNovels, 220);
    });
    prev.addEventListener('click', () => { void loadNovels(Math.max(0, offset - pageSize)); });
    next.addEventListener('click', () => { void loadNovels(offset + pageSize); });
    list.addEventListener('click', event => {
        const button = event.target.closest('[data-plan-novel]');
        if (button) selectNovel(button.dataset.planNovel, button.querySelector('strong').textContent);
    });
    form.addEventListener('change', event => {
        if (event.target.name === 'mode') updateFields();
    });
    dialog.querySelector('[data-plan-back]').addEventListener('click', () => {
        dialog.classList.remove('is-editing');
        searchInput.focus();
    });
    dialog.querySelector('[data-close]').addEventListener('click', () => { if (!saving) dialog.close(); });
    let backdropPressed = false;
    dialog.addEventListener('pointerdown', event => {
        const bounds = dialog.getBoundingClientRect();
        backdropPressed = event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom);
    });
    dialog.addEventListener('pointerup', event => {
        if (backdropPressed && event.target === dialog && !saving) dialog.close();
        backdropPressed = false;
    });
    dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
    dialog.addEventListener('close', () => {
        clearTimeout(searchTimer);
        dialog.remove();
        trigger.focus();
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!selected || saving) return;
        const id = selected.id;
        const rule = readFields();
        const { mode } = rule;
        rule.note = rule.note.trim();
        if (mode === 'weekday' && !rule.weekdays.length) {
            status.textContent = 'Выбери хотя бы один день недели.';
            weekdays[0].focus();
            return;
        }
        const updated = { ...plans };
        rule.interval = Number(rule.interval);
        if (mode !== 'off' && !rule.firstDate && !adminPlanAnchor(novelById.get(id))) {
            rule.firstDate = adminPlanDateInput(adminPlanRelease(rule, new Date()), rule.timeZone);
        }
        saving = true;
        dialog.querySelectorAll('button, input, textarea').forEach(element => { element.disabled = true; });
        status.textContent = 'Сохраняю…';
        try {
            if (shared) {
                const response = await apiPostRequest('saveTranslationPlan', { novel_id: id, revision: plans[id]?.revision ?? 0, rule });
                if (!response.success) throw new Error(response.error);
                updated[id] = response.plan;
            } else {
                if (mode === 'off' && !rule.note) delete updated[id];
                else updated[id] = rule;
                localStorage.setItem(storageKey, JSON.stringify(updated));
            }
            onSave(updated);
            dialog.close();
        } catch (error) {
            status.textContent = error.message || 'Не удалось сохранить график.';
        } finally {
            saving = false;
            dialog.querySelectorAll('button, input, textarea').forEach(element => { element.disabled = false; });
            updateFields();
            renderResults();
        }
    });
    dialog.showModal();
    renderResults();
}

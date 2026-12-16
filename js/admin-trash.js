// Корзина. Даты группируем в часовом поясе браузера, главы — по ID новеллы внутри дня.
function setupAdminTrash(root) {
    const h = value => catalogAttribute(String(value ?? ''));
    const icon = renderUiIcon;
    const q = selector => root.querySelector(selector);
    const canAuthors = isPermissionManager() && hasUserPermission('view_admin_authors');
    const filters = [['all', 'Все'], ['novel', 'Новеллы'], ['chapter', 'Главы']];
    if (canAuthors) filters.push(['author', 'Авторы']);
    const count = (n, ...forms) => n + ' ' + getNounEnding(n, ...forms);
    const records = n => count(n, 'запись', 'записи', 'записей');
    const normalize = s => String(s ?? '').trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
    const button = (cmd, text, cls = '', attrs = '') =>
        '<button type="button" class="' + cls + '" data-bin="' + cmd + '" ' + attrs + '>' + text + '</button>';
    const label = name => 'aria-label="' + h(name) + '"';
    const clock = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
    const dateFormat = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
    const dateLabel = date => date ? dateFormat.format(date) +
        (date.getFullYear() === new Date().getFullYear() ? '' : ' ' + date.getFullYear()) : 'Без даты';
    const dayOf = date => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const drafts = new Map();
    const chapters = new Map();
    const folded = new Set();
    let selection;
    let scope = 'all', items = [], groups = [], revision, loading = false, busy = false;
    let opener, active, mode, warnings = [], loadErrors = [], loaded = false;
    root.classList.add('trash-space');
    root.innerHTML = `
        <div class="bin-tools">
          <div class="bin-search">${icon('search')}
            <input type="text" autocomplete="off" aria-label="Поиск в корзине">
            ${button('clear', icon('close'), 'bin-icon', 'hidden aria-label="Очистить поиск"')}
          </div>
          ${hasUserPermission('empty_trash') ? button('purge', icon('trash') + '<span>Очистить…</span>', 'bin-purge',
             'disabled aria-label="Очистить новеллы и главы" ' + adminHint('Очистить новеллы и главы')) : ''}
        </div>
        <div class="bin-filters" role="group" aria-label="Вид записи">${filters.map(([key, name]) =>
            button('filter', name + '<small></small>', '', 'data-type="' + key + '"')).join('')}</div>
        <div class="bin-feedback" role="status"></div>
        <div class="bin-body"></div>
        <dialog aria-labelledby="bin-title"></dialog>`;
    setupAdminOverviewHints(root, 'admin-trash-tip');
    const input = q('input'), body = q('.bin-body'), dialog = q('dialog'), purge = q('.bin-purge');
    const feedback = q('.bin-feedback');
    function fit() {
        input.placeholder = input.clientWidth < 245 ? 'Найти в корзине' :
            canAuthors ? 'Новелла, глава или автор' : 'Новелла или глава';
        const tab = document.getElementById('admin-nav-trash');
        const nav = tab?.closest('.admin-tabs');
        if (root.hidden || !nav || nav.scrollWidth <= nav.clientWidth) return;
        const rect = tab.getBoundingClientRect(), bounds = nav.getBoundingClientRect();
        if (rect.left < bounds.left || rect.right > bounds.right)
            nav.scrollLeft += rect.left - bounds.left - (bounds.width - rect.width) / 2;
    }
    const observer = new ResizeObserver(() => root.isConnected ? fit() : observer.disconnect());
    observer.observe(input);
    fit();

    function normalizeItem(raw) {
        const type = raw.item_type;
        const stamp = raw.deleted_at ? Date.parse(raw.deleted_at) : NaN;
        const date = Number.isFinite(stamp) ? new Date(stamp) : null;
        const title = type === 'chapter' ? raw.novel_title || (raw.novel_id ? 'Новелла № ' + raw.novel_id : 'Глава') : raw.title;
        const number = raw.chapter_number;
        const volume = raw.volume_name && raw.volume_name !== 'Основной том' ? raw.volume_name : '';
        const chapter = number != null ? [volume, 'Глава ' + number, raw.chapter_title].filter(Boolean).join(' · ') : raw.title;
        return {
            ...raw, type, name: title, chapter, number, volume, date, day: date ? dayOf(date) : 'unknown',
            time: date ? clock.format(date) : '',
            search: normalize([title, chapter, raw.title, raw.item_id, raw.novel_id].join(' ')),
            key: type === 'chapter' && raw.novel_id != null ? 'book-' + raw.novel_id : type + '-' + raw.item_id,
            restore: type === 'author' ? canAuthors : hasUserPermission('restore_from_trash') && raw.can_restore !== false,
            erase: type !== 'author' && (raw.can_delete ?? hasUserPermission('permanently_delete_' + type))
        };
    }
    async function authors() {
        const result = [];
        if (canAuthors) {
            for (let offset = 0; ; offset += 30) {
                const res = await apiRequest('getAdminContentList', { kind: 'authors', author_trash: 'true', offset }, true);
                if (!res.success || !Array.isArray(res.items)) throw new Error(res.error);
                for (const author of res.items) result.push({
                    item_type: 'author', item_id: author.author_id, title: author.name,
                    deleted_at: author.archived_at, transferred: Boolean(author.archived_transfer)
                });
                if (!res.hasMore || !res.items.length) break;
            }
        }
        return result;
    }
    async function publications() {
        const res = await apiRequest('getTrash', {}, true);
        if (!res.success || !Array.isArray(res.items)) throw new Error(res.error);
        revision = res.revision;
        return res.items.filter(e => ['novel', 'chapter'].includes(e.item_type));
    }
    async function load() {
        if (loading) return;
        delete root.dataset.authorTrashDirty;
        loading = true;
        revision = null;
        body.setAttribute('aria-busy', 'true');
        render();
        const results = await Promise.allSettled([publications(), authors()]);
        if (!root.isConnected) return;
        items = [];
        loadErrors = [];
        for (const [index, result] of results.entries()) {
            if (result.status === 'fulfilled') items = items.concat(result.value);
            else loadErrors.push(index ? 'Не удалось загрузить авторов.' : 'Не удалось загрузить новеллы и главы.');
        }
        items = items.map(normalizeItem).sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
        loading = false;
        loaded = true;
        body.removeAttribute('aria-busy');
        render();
        if (root.dataset.authorTrashDirty && !root.hidden) void load();
    }
    function cover(item) {
        const initial = h(Array.from(item.name || '?')[0]);
        if (item.type === 'author') return '<div class="bin-portrait" aria-hidden="true"><span>' + initial + '</span></div>';
        let url = '';
        try {
            const src = new URL(item.cover_url, location.origin);
            if (item.cover_url && ['http:', 'https:'].includes(src.protocol)) url = src.href;
        } catch {}
        return '<div class="bin-art" aria-hidden="true">' + renderNovelCover({ ...item, title: item.name }, url) + '</div>';
    }
    function meta(rows) {
        const first = rows[0];
        if (first.type === 'novel') return 'Новелла';
        if (first.type === 'author') return 'Автор';
        if (rows.length === 1) return first.number == null ? 'Глава' : 'Глава ' + first.number;
        const nums = rows.map(r => Number(r.number)).sort((a,b) => a-b);
        if (rows.every(e => e.volume === first.volume) && nums.every((n,i) => Number.isInteger(n) && n === nums[0] + i))
            return 'Главы ' + nums[0] + '–' + nums.at(-1);
        return count(rows.length, 'глава', 'главы', 'глав');
    }
    function article(rows) {
        const e = rows[0], index = groups.push(rows) - 1;
        const attrs = 'data-group="' + index + '"';
        const chapter = e.type === 'chapter', total = chapter ? chapters.get(e.key).length : 0;
        let title = e.name, info = e.transferred ? 'Новеллы перенесены' : '';
        let caption = h(meta(rows)) + (e.time ? ' · <time>' + e.time + '</time>' : '');
        if (chapter) {
            title = meta(rows);
            if (rows.length === 1 && e.chapter_title) title += '. ' + e.chapter_title;
            else if (e.number == null && rows.length === 1 && e.title) title = e.title;
            info = [e.name, rows.every(r => r.volume === e.volume) && e.volume].filter(Boolean).join(' · ');
            const start = rows.at(-1).time;
            const period = start && start !== e.time ? start + '–' + e.time : e.time;
            caption = icon('file-text') + (rows.length > 1 ? 'Удалены' : 'Удалена') +
                (period ? ' · <time>' + period + '</time>' : '');
        }
        let controls = '';
        if (total > 1) {
            const choose = total > rows.length ? 'За все дни · ' + count(total, 'глава', 'главы', 'глав') : 'Выбрать главы';
            controls = button('choose', icon('list') + (e.restore || e.erase ? choose : 'Посмотреть главы'), 'bin-link', attrs);
        } else {
            if (e.restore) controls += button('restore', icon('undo') + 'Восстановить', 'bin-link',
                attrs + ' ' + label('Восстановить · ' + e.name + (e.type === 'chapter' ? ' · ' + e.chapter : '')));
            if (e.erase) controls += button('erase', icon('trash'), 'bin-icon bin-erase',
                attrs + ' ' + label('Удалить навсегда · ' + e.name + (chapter ? ' · ' + e.chapter : '')) + ' ' + adminHint('Удалить навсегда'));
        }
        return `<article>${cover(e)}<div class="bin-name">
            <div class="bin-meta">${caption}</div>
            <h3>${h(title)}</h3>
            ${info ? '<p>' + h(info) + '</p>' : ''}
            ${e.novel_in_trash ? '<p>Новелла тоже в корзине</p>' : ''}
            ${controls ? '<div class="bin-ops">' + controls + '</div>' : ''}
        </div></article>`;
    }
    function dayBlock(day, map, now, yesterday) {
        const today = day === dayOf(now), prev = day === dayOf(yesterday);
        const date = day === 'unknown' ? null : new Date(day);
        const title = today ? 'Сегодня' : prev ? 'Вчера' : date ? dateFormat.format(date) : 'Без даты';
        const sub = today || prev ? dateFormat.format(date) : date ? date.getFullYear() + ' г.' : '';
        const rows = [...map.values()];
        const hide = folded.has(day);
        const caption = '<span>' + title + '</span>' + icon('chevron-down') + (sub ? '<small>' + sub + '</small>' : '');
        return `<section class="bin-day${today ? ' bin-today' : ''}">
            <h2>${button('fold', caption, '', 'data-day="' + day + '" aria-expanded="' + !hide + '"')}</h2>
            ${hide ? '<div class="bin-hidden">' + records(rows.reduce((n,r) => n + r.length, 0)) + '</div>' :
                '<div class="bin-spread">' + rows.map(article).join('') + '</div>'}
        </section>`;
    }
    function render() {
        const term = normalize(input.value);
        const found = items.filter(e => e.search.includes(term));
        const visible = found.filter(e => scope === 'all' || e.type === scope);
        q('[data-bin=clear]').hidden = !input.value;
        if (purge) {
            purge.hidden = scope !== 'all' || Boolean(term);
            purge.disabled = loading || busy || !revision || !items.some(e => e.type !== 'author');
        }
        for (const el of root.querySelectorAll('[data-bin=filter]')) {
            const type = el.dataset.type;
            el.setAttribute('aria-pressed', String(scope === type));
            el.querySelector('small').textContent = loaded ? found.filter(e => type === 'all' || e.type === type).length : '';
        }
        feedback.innerHTML = warnings.map(text => '<span>' + h(text) + '</span>').join('') +
            (loadErrors.length && !loading ? '<span>' + h(loadErrors.join(' ')) + '</span>' + button('reload', 'Повторить', 'bin-link') : '');
        if (loading && !loaded) {
            body.innerHTML = '<div class="bin-empty" role="status" aria-label="Загрузка корзины"><div class="bin-wave" aria-hidden="true"><i></i><i></i><i></i></div></div>';
            return;
        }
        groups = [];
        chapters.clear();
        if (!visible.length) {
            const filtered = term || scope !== 'all';
            const message = filtered ? 'Ничего не найдено' : loadErrors.length ? 'Корзина загружена не полностью' : 'В корзине пусто';
            body.innerHTML = '<div class="bin-empty" role="status">' + icon(filtered ? 'search' : loadErrors.length ? 'refresh' : 'check-circle') +
                '<h3>' + message + '</h3>' + (filtered ? button('reset', 'Сбросить фильтры', 'bin-link') : '') + '</div>';
            return;
        }
        const days = new Map();
        for (const e of visible) {
            if (e.type === 'chapter') {
                if (!chapters.has(e.key)) chapters.set(e.key, []);
                chapters.get(e.key).push(e);
            }
            if (!days.has(e.day)) days.set(e.day, new Map());
            const day = days.get(e.day);
            if (!day.has(e.key)) day.set(e.key, []);
            day.get(e.key).push(e);
        }
        const now = new Date(), yesterday = new Date(now);
        yesterday.setDate(now.getDate() - 1);
        body.innerHTML = [...days].map(([day, map]) => dayBlock(day, map, now, yesterday)).join('');
    }

    function close(discard = false) {
        if (busy) return;
        if (discard && selection) drafts.delete(selection.key);
        selection = null;
        dialog.close();
        if (opener?.isConnected) opener.focus({ preventScroll: true });
    }
    let outside = false;
    const backdrop = event => {
        const r = dialog.getBoundingClientRect();
        return event.target === dialog && (event.clientX < r.left || event.clientX > r.right ||
            event.clientY < r.top || event.clientY > r.bottom);
    };
    dialog.onpointerdown = e => { outside = backdrop(e); };
    dialog.addEventListener('click', e => { if (outside && backdrop(e)) close(); });
    dialog.oncancel = e => { e.preventDefault(); close(); };
    function startSelection(rows) {
        const first = rows[0];
        // В выбор попадают только результаты текущего поиска. Открытый день всегда первый.
        const all = [...rows, ...chapters.get(first.key).filter(e => e.day !== first.day)];
        const byDay = new Map();
        for (const e of all) {
            if (!byDay.has(e.day)) byDay.set(e.day, []);
            byDay.get(e.day).push(e);
        }
        const key = first.key + '/' + first.day;
        const selected = drafts.get(key) ?? new Set(rows.map(choiceKey));
        selection = { key, selected, days: [...byDay.values()], all };
        promptFor('choose', all);
    }
    const choiceKey = e => e.item_id + '/' + e.deleted_at;
    const isChosen = e => selection.selected.has(choiceKey(e));
    const chosen = () => active.filter(isChosen);
    function syncChoices() {
        const n = chosen().length;
        for (const el of dialog.querySelectorAll('[data-select-day]')) {
            const rows = selection.days[el.dataset.selectDay];
            const checked = rows.filter(isChosen).length;
            el.checked = checked === rows.length;
            el.indeterminate = checked > 0 && !el.checked;
            el.closest('label').querySelector('small').textContent = checked + ' из ' + rows.length;
        }
        for (const el of dialog.querySelectorAll('footer [data-bin]')) el.disabled = !n;
        const confirm = dialog.querySelector('[data-bin=apply]');
        if (confirm) confirm.textContent = 'Восстановить · ' + n;
    }
    dialog.onchange = e => {
        const target = e.target;
        if (!target.matches('[data-choice],[data-select-day]')) return;
        const day = target.dataset.selectDay;
        const rows = day == null ? [active[target.dataset.choice]] : selection.days[day];
        for (const row of rows) {
            if (target.checked) selection.selected.add(choiceKey(row));
            else selection.selected.delete(choiceKey(row));
        }
        if (day != null) {
            for (const input of target.closest('section').querySelectorAll('[data-choice]')) input.checked = target.checked;
        }
        drafts.set(selection.key, selection.selected);
        syncChoices();
    };
    function choiceList(canSelect) {
        const checkbox = attrs => canSelect ? '<span class="bin-check"><input type="checkbox" ' + attrs + '>' +
            icon('check') + '</span>' : '';
        const indices = new Map(active.map((e,i) => [e,i]));
        return selection.days.map((rows, day) => {
            const date = dateLabel(rows[0].date);
            const toggle = checkbox('data-select-day="' + day + '" ' + label('Все главы за день · ' + date));
            const list = [...rows].sort((a,b) => a.volume_order - b.volume_order || a.number - b.number);
            const lines = list.map(e => {
                const check = checkbox('data-choice="' + indices.get(e) + '" ' + (isChosen(e) ? 'checked' : ''));
                const number = [e.volume, e.number == null ? e.title : 'Глава ' + e.number].filter(Boolean).join(' · ');
                return '<label class="bin-choice">' + check + '<span class="bin-line"><strong>' + h(number) + '</strong>' +
                    (e.chapter_title ? '<span>' + h(e.chapter_title) + '</span>' : '') +
                    '</span><time>' + e.time + '</time></label>';
            }).join('');
            return '<section><label class="bin-date">' + toggle + h(date) + '<small></small></label>' + lines + '</section>';
        }).join('');
    }
    function promptFor(cmd, rows) {
        mode = cmd;
        active = rows;
        const first = rows[0], chapter = first.type === 'chapter', author = first.type === 'author';
        let title, content, controls = '';
        if (cmd === 'choose') {
            title = first.name;
            content = (first.novel_in_trash ? '<p>Новелла в корзине. Для чтения потребуется вернуть и её.</p>' : '') +
                '<div class="bin-choices">' + choiceList(first.restore || first.erase) + '</div>';
            if (first.erase) controls += button('delete-selection', 'Удалить…', 'bin-erase');
            if (first.restore) controls += button('apply', 'Восстановить', 'bin-main');
        } else {
            const purgeAll = cmd === 'purge', restore = cmd === 'restore';
            let what = first.name, note;
            if (purgeAll) {
                const n = rows.filter(e => e.type === 'novel').length, c = rows.length - n;
                what = [n && count(n,'новелла','новеллы','новелл'), c && count(c,'глава','главы','глав')].filter(Boolean).join(' и ');
                title = 'Очистить новеллы и главы?';
                note = 'Все новеллы и главы в корзине будут удалены навсегда. Авторы останутся в корзине.';
            } else if (restore) {
                title = author ? 'Восстановить автора?' : chapter ? 'Восстановить главу?' : 'Восстановить новеллу?';
                note = author ? 'Карточка вернётся в раздел «Авторы».' +
                    (first.transferred ? ' Перенесённые новеллы останутся у нового автора.' : '') :
                    chapter ? (first.novel_in_trash ? 'Чтобы открыть главу, потребуется также восстановить новеллу.' :
                        'Глава вернётся в оглавление этой новеллы.') :
                    'Новелла вернётся в каталог. Отдельно удалённые главы останутся в корзине.';
            } else if (cmd === 'record-only') {
                title = 'Убрать только запись главы?';
                note = 'Google Диск не видит файл. Он мог быть удалён или остаться на Диске без доступа сайта. Удалится только запись из корзины сайта, без возможности восстановления. На Диске ничего не изменится.';
            } else {
                title = 'Удалить навсегда?';
                note = chapter ? 'Вернуть выбранные главы через корзину уже не получится.' :
                    'Новелла и все её главы будут удалены. Восстановить их через сайт уже не получится.';
            }
            content = '<p>' + note + '</p><div class="bin-summary"><strong>' + h(what) + '</strong>' +
                (chapter && !purgeAll ? rows.map(e => '<div>' + h(e.chapter) +
                    '<small>' + dateLabel(e.date) + (e.time ? ' · ' + e.time : '') + '</small></div>').join('') : '') + '</div>';
            controls = button('cancel', 'Отмена') + button('apply', restore ? 'Восстановить' : cmd === 'record-only' ? 'Убрать только запись' : 'Удалить навсегда',
                restore ? 'bin-main' : 'bin-danger');
        }
        dialog.classList.toggle('bin-picker', cmd === 'choose');
        const intro = cmd === 'choose' ? '<div class="bin-kicker">Удалённые главы · ' + rows.length + '</div>' : '';
        dialog.innerHTML = '<div class="bin-head"><div>' + intro + '<h2 id="bin-title">' + h(title) + '</h2></div>' +
            button('close', icon('close'), 'bin-icon', label('Закрыть')) + '</div>' +
            '<div class="bin-message">' + content + '</div><footer>' + controls + '</footer>';
        if (cmd === 'choose') syncChoices();
        if (!dialog.open) dialog.showModal();
        q('[data-bin=close]').focus({ preventScroll: true });
    }
    function request(e, restore, recordOnly = false) {
        if (e.type === 'author') return apiPostRequest('restoreAuthor', { author_id: e.item_id });
        const expectedDeletedAt = e.deleted_at ?? null;
        if (restore) return apiPostRequest('restoreFromTrash', {
            itemType: e.type, itemId: e.item_id, expectedDeletedAt
        });
        return e.type === 'chapter' ?
            apiPostRequest('permanentDeleteChapter', { chapterId: e.item_id, expectedDeletedAt, ...(recordOnly && { deleteRecordOnly: true }) }) :
            apiPostRequest('permanentDeleteNovel', { novelId: e.item_id, expectedDeletedAt });
    }
    async function apply() {
        const rows = mode === 'choose' ? chosen() : active;
        if (!rows?.length || !dialog.open || busy || loading) return;
        const restore = mode === 'restore' || mode === 'choose';
        const all = mode === 'purge';
        const recordOnly = mode === 'record-only';
        let unavailable = null;
        const index = [...body.querySelectorAll('button')].indexOf(opener);
        const top = body.scrollTop;
        busy = true;
        warnings = [];
        let done = 0;
        dialog.querySelectorAll('button,input').forEach(el => el.disabled = true);
        dialog.setAttribute('aria-busy', 'true');
        const progress = document.createElement('span');
        progress.setAttribute('role','status');
        dialog.querySelector('footer').replaceChildren(progress);
        progress.textContent = restore ? 'Восстанавливаем…' : 'Удаляем…';
        try {
            if (all) {
                const result = await apiPostRequest('emptyTrash', { revision });
                done = Number(result.deleted_count) || 0;
                if (!result.success) warnings.push(result.error || 'Не удалось очистить корзину.');
            } else {
                // Обновления оглавления одной книги выполняются последовательно.
                for (const [i,e] of rows.entries()) {
                    if (rows.length > 1) progress.textContent = (restore ? 'Восстанавливаем' : 'Удаляем') + ' · ' + (i+1) + ' из ' + rows.length;
                    const result = await request(e, restore, recordOnly).catch(error => {
                        if (error.code === 'CHAPTER_DRIVE_FILE_UNAVAILABLE') return {success:false,code:error.code,error:error.message};
                        throw error;
                    });
                    if (!result.success) {
                        if (!restore && !recordOnly && rows.length === 1 && e.type === 'chapter' &&
                            e.deleted_at && result.code === 'CHAPTER_DRIVE_FILE_UNAVAILABLE') {
                            unavailable = e;
                            break;
                        }
                        warnings.push((rows.length > 1 ? e.chapter + ' · ' : '') + (result.error || 'Действие не выполнено.'));
                        break;
                    }
                    done++;
                    if (e.type === 'chapter') {
                        for (const selected of drafts.values()) selected.delete(choiceKey(e));
                    }
                    if (result.warning) warnings.push(result.warning);
                }
            }
        } catch (error) {
            warnings.push(error.message || 'Не удалось подтвердить результат. Проверьте корзину.');
        } finally {
            if (unavailable && root.isConnected) {
                busy = false;
                dialog.removeAttribute('aria-busy');
                promptFor('record-only', [unavailable]);
                return;
            }
            clearCache();
            if (rows[0].type === 'author') {
                const authorsTab = document.getElementById('admin-tab-authors');
                if (authorsTab) authorsTab.dataset.authorDirectoryDirty = 'true';
            }
            if (!root.isConnected) return;
            if (done) showToast((restore ? 'Восстановлено' : 'Удалено навсегда') + ' · ' + done, 'success');
            if (warnings.length && rows.length > 1 && !all) warnings.unshift('Обработано ' + done + ' из ' + rows.length + '.');
            progress.textContent = 'Обновляем корзину…';
            try { await load(); } finally {
                busy = false;
                selection = null;
                dialog.removeAttribute('aria-busy');
                dialog.close();
                if (purge) purge.disabled = !revision || !items.some(e => e.type !== 'author');
                body.scrollTop = top;
                const targets = body.querySelectorAll('button');
                const next = targets[Math.min(index, targets.length - 1)] || input;
                next.focus({ preventScroll: true });
            }
        }
    }
    function resetScroll() {
        folded.clear();
        render();
        body.scrollTop = 0;
    }
    input.oninput = resetScroll;
    input.onkeydown = e => {
        if (e.key === 'Escape' && input.value) q('[data-bin=clear]').click();
    };
    root.addEventListener('click', e => {
        const b = e.target.closest('[data-bin]');
        if (!b || busy || b.disabled) return;
        const { bin, type, day, group } = b.dataset;
        if (bin === 'filter') {
            scope = type;
            resetScroll();
        } else if (bin === 'clear' || bin === 'reset') {
            if (bin === 'reset') scope = 'all';
            input.value = '';
            resetScroll();
            input.focus({ preventScroll: true });
        } else if (bin === 'fold') {
            const key = day === 'unknown' ? day : Number(day);
            const y = b.getBoundingClientRect().top;
            if (folded.has(key)) folded.delete(key);
            else folded.add(key);
            render();
            const target = q('[data-day="' + day + '"]');
            body.scrollTop += target.getBoundingClientRect().top - y;
            target.focus({ preventScroll: true });
        } else if (bin === 'reload') void load();
        else if (bin === 'cancel' && mode === 'erase' && selection) {
            promptFor('choose', selection.all);
            dialog.querySelector('.bin-message').scrollTop = selection.top;
            q('[data-bin=delete-selection]').focus({ preventScroll: true });
        }
        else if (bin === 'close' || bin === 'cancel') close(bin === 'close' && mode === 'choose');
        else if (bin === 'apply') void apply();
        else if (bin === 'delete-selection') {
            selection.top = dialog.querySelector('.bin-message').scrollTop;
            if (chosen().length) promptFor('erase', chosen());
        } else if (!loading && ['choose', 'restore', 'erase', 'purge'].includes(bin)) {
            const rows = bin === 'purge' ? items.filter(item => item.type !== 'author') : groups[group];
            if (!rows?.length) return;
            opener = b;
            if (bin === 'choose') startSelection(rows);
            else promptFor(bin, rows);
        }
    });
    root.addEventListener('refresh-admin-trash', () => { if (!busy) void load(); });
    void load();
}

// Порядок чтения сохраняется для стрелок. На карте разворачиваем только порядок томов.
function chapterManagerVolumes(chapters, useVolumes) {
    const groups = new Map();
    for (const chapter of chapters) {
        const name = useVolumes ? chapter.volume_name || 'Без тома' : '';
        if (!groups.has(name)) groups.set(name, { name, order: Number(chapter.volume_order) || 0, items: [] });
        groups.get(name).items.push(chapter);
    }
    for (const group of groups.values()) {
        group.items.sort((a, b) => Number(a.chapter_number) - Number(b.chapter_number));
    }
    return [...groups.values()].sort((a, b) => a.order - b.order ||
        a.items[0].chapter_number - b.items[0].chapter_number);
}

// Проверяем сквозную нумерацию, включая видимые отложенные главы.
// Даже при опечатке вроде 2000000 храним один диапазон, а не миллионы ячеек.
function chapterNumberGaps(chapters) {
    const numbers = chapters.map(ch => Number(ch.chapter_number)).filter(n =>
        Number.isFinite(n) && n > 0 && n <= Number.MAX_SAFE_INTEGER).sort((a, b) => a - b);
    const gaps = [];
    let next = 1;
    for (const n of numbers) {
        if (n < next || !Number.isInteger(n)) continue;
        if (n > next) gaps.push({ start: next, end: n - 1 });
        next = n + 1;
    }
    const last = Math.floor(numbers.at(-1) || 0);
    if (last >= next) gaps.push({ start: next, end: last });
    return gaps;
}

function chapterSelectionRange(visible, anchor, index) {
    // Тома показаны в обратном порядке, но диапазон всегда идёт в порядке чтения.
    if (!visible.includes(anchor)) return [index];
    const from = Math.min(anchor, index), to = Math.max(anchor, index);
    return visible.filter(i => i >= from && i <= to);
}

// При запуске, переходе и запросе новеллы сохраняем один и тот же скелетон.
function showChapterManagerSkeleton(container) {
    const existing = container.querySelector('.chapter-manager-page:has(> .cm-skeleton)');
    if (existing) return existing;
    const root = document.createElement('section');
    root.className = 'page-content chapter-manager-page';
    const saved = history.state?.chapterDesk;
    const rows = saved?.list || saved?.query?.trim();
    const items = rows
        ? '<div class="cm-rows">' + '<button disabled class="cm-tile"><i></i><i></i></button>'.repeat(9) + '</div>'
        : '<div class="cm-grid">' + '<button disabled class="cm-tile"></button>'.repeat(48) + '</div>';
    root.innerHTML = `<span role="status" class="visually-hidden">Загружаем главы…</span>
        <div class="cm-skeleton" inert aria-hidden="true">
            <div class="cm-head">
                <div><div class="cm-muted"><i></i></div><h1><i></i></h1></div>
                <button disabled class="btn btn-primary"><span class="cm-add-full"></span><span class="cm-add-short"></span></button>
            </div>
            <div class="cm-tools">
                <div class="cm-find"><i></i><input type="search" disabled></div>
                <button disabled><i></i></button>
                <div class="cm-modes"><button disabled><i></i></button><button disabled><i></i></button></div>
            </div>
            <div class="cm-layout">
                <div class="cm-books"><div class="cm-book">
                    <button disabled class="cm-volume"><i></i></button>${items}
                </div></div>
                <div class="cm-detail">
                    <div class="cm-bar"><i></i><button disabled></button></div>
                    <h2><i></i></h2>
                    <dl>${'<dt><i></i></dt><dd><i></i></dd>'.repeat(3)}</dl>
                    <footer><button disabled class="btn btn-primary"></button><i></i></footer>
                </div>
            </div>
        </div>`;
    container.replaceChildren(root);
    return root;
}

async function renderChapterManagerPage(novelReference) {
    STATE.chapterManagerCleanup?.();
    const container = document.getElementById('page-content-container');
    if (!container) return;
    const root = showChapterManagerSkeleton(container);
    try {
        const response = await apiRequest('getNovel', { id: novelReference }, true);
        if (!root.isConnected) return;
        if (!response.success || !response.novel) throw new Error(response.error || 'Новелла не найдена');
        const novel = response.novel;
        const fallback = checkUserPermission('edit', novel);
        const access = {
            art: novel.can_change_reader_artwork === true,
            add: novel.can_add_chapters ?? fallback,
            edit: novel.can_edit_chapters ?? fallback,
            remove: novel.can_delete_chapters ?? fallback,
            bulk: novel.can_bulk_delete_chapters ?? fallback
        };
        if (!Object.values(access).some(Boolean)) throw new Error('У вас нет прав на управление главами этой новеллы');
        setupChapterManager(root, novel, access);
    } catch (error) {
        root.innerHTML = renderCatalogErrorNav(novelReference) + '<div class="cm-empty" role="alert"><h2>Не удалось открыть управление главами</h2><p>' +
            escapeHtml(error.message) + '</p><button class="btn btn-secondary">Повторить</button></div>';
        root.querySelector('.cm-empty button').onclick = () => renderChapterManagerPage(novelReference);
    }
}

function setupChapterManager(root, novel, access) {
    const h = catalogAttribute, icon = renderUiIcon;
    const get = selector => root.querySelector(selector);
    const reference = novelDetailsReference(novel);
    const volumes = chapterManagerVolumes(novel.chapters || [], novel.has_volumes);
    const chapters = volumes.flatMap(v => v.items);
    const indexOf = new Map(chapters.map((ch, i) => [ch, i]));
    const gaps = chapterNumberGaps(chapters);
    const original = Number(novel.original_chapter_count) || 0;
    const total = original ? chapters.length + ' из ' + formatNumber(original)
        : chapters.length + ' ' + getNounEnding(chapters.length, 'глава', 'главы', 'глав');
    const saved = history.state?.chapterDesk;
    const restored = chapters.findIndex(ch => ch.chapter_id === saved?.id);
    let current = restored >= 0 ? restored : chapters.length - 1;
    let list = Boolean(saved?.list), batch = false, anchor = null, confirming = false, busy = false;
    let visible = [];
    const selected = new Set();
    const folded = new Set(saved?.folded || []);
    const normalize = s => String(s || '').toLocaleLowerCase('ru').replaceAll('ё','е').trim();
    const title = ch => ch.chapter_title || 'Глава ' + ch.chapter_number;
    const stamp = (date, time = false) => date ? new Date(date).toLocaleString('ru-RU', {
        day: 'numeric', month: 'long', year: 'numeric', ...(time ? {hour: '2-digit', minute: '2-digit'} : {})
    }) : '—';
    const scheduled = ch => ch.is_future !== false && Date.parse(ch.publish_at) > Date.now();
    const action = (id, glyph, text, cls = '') =>
        `<button type="button" data-act="${id}" class="${cls}">${icon(glyph)}${text}</button>`;
    const ctrl = (id, glyph, label, disabled = false) =>
        `<button type="button" data-act="${id}" aria-label="${label}" data-description="${label}" ${disabled?'disabled':''}>${icon(glyph)}</button>`;

    const drafts = new Map();
    root.innerHTML = `<header class="cm-head">
        <div><div class="cm-muted">Управление главами · ${total}</div>
        <h1><a href="?page=novel-details&amp;id=${encodeURIComponent(reference)}" onclick="handleLinkClick(event)">${h(novel.title)}</a></h1></div>
        ${access.add ? `<button type="button" data-act="add" class="btn btn-primary" aria-label="Добавить главу">
            ${icon('plus')}<span class="cm-add-full">Добавить главу</span><span class="cm-add-short">Глава</span></button>` : ''}
    </header>`;
    if (!chapters.length) {
        root.insertAdjacentHTML('beforeend', `<div class="cm-empty"><h2>${novel.can_read_chapters === false
            ? 'Список глав недоступен' : 'Глав пока нет'}</h2>
            ${access.art ? action('art','image','Рисунок для новеллы') : ''}</div>`);
        get('[data-act=art]')?.addEventListener('click', e => openChapterArtwork(root, novel, null, drafts, e.currentTarget));
        get('[data-act="add"]')?.addEventListener('click', () => openEditor(false));
        return;
    }
    root.insertAdjacentHTML('beforeend', `
        <div class="cm-tools">
            <label class="cm-find">${icon('search')}<input type="search" autocomplete="off" aria-label="Поиск глав" placeholder="Номер или название"></label>
            ${access.bulk ? action('batch','check','<span>Выбрать</span>') : ''}
            <div class="cm-modes" role="group" aria-label="Вид глав">${action('map','grid','Карта')}${action('list','list','Список')}</div>
        </div>
        ${gaps.length ? `<details class="cm-gaps"><summary>${icon('warning')}Возможные пропуски · ${gaps.map(g => g.end - g.start + 1).reduce((a,b)=>a+b,0)}${icon('chevron-down')}</summary>
            <p>Свободные целые номера среди доступных глав. Дробные номера учитываются отдельно.</p>
            <div>${gaps.map(({start,end}) => {
                const label = start === end ? start : start + '–' + end;
                return access.add ? `<button data-gap="${start}" aria-label="Добавить главу ${start}" data-description="Добавить главу ${start}">${icon('plus')}${label}</button>` : `<span>${label}</span>`;
            }).join('')}</div></details>` : ''}
        <div class="cm-layout">
            <div class="cm-books" role="region" aria-label="Главы"></div>
            <section class="cm-detail" aria-label="Выбранная глава" aria-live="polite"></section>
        </div>
        <div class="cm-empty" role="status" hidden>Главы не найдены${action('reset','close','Сбросить поиск')}</div>`);
    const search = get('.cm-find input'), books = get('.cm-books'), detail = get('.cm-detail');
    search.value = saved?.query || '';
    initTooltips();

    function remember() {
        history.replaceState({...history.state, chapterDesk: {
            id: chapters[current]?.chapter_id, query: search.value, list, folded: [...folded], top: books.scrollTop
        }}, '');
    }

    function openEditor(edit, suggestedNumber) {
        if (chapters.length) remember();
        const params = edit ? { novel: reference, chapter: chapters[current].chapter_number }
            : { novelId: novel.novel_id, suggestedNumber };
        navigateTo(edit ? 'edit-chapter' : 'add-chapter', { ...params, returnTo: 'manage-chapters' });
    }

    function tile(ch, rows) {
        const i = indexOf.get(ch), number = h(ch.chapter_number), label = h(title(ch));
        const future = scheduled(ch);
        const description = 'Глава ' + number + (ch.chapter_title ? ' · ' + label : '') +
            (isChapterPublicationHeld(ch) ? ' · Черновик' : future ? ' · Выход ' + stamp(ch.publish_at,true) : '');
        const clock = future ? `<span class="cm-clock">${icon('clock')}</span>` : '';
        return `<button class="cm-tile" data-index="${i}" aria-label="${description}"
            ${!rows || future ? `data-description="${description}"` : ''}
            aria-pressed="${batch ? selected.has(i) : current === i}">
            <span>${number}</span>${rows ? `<span>${label}</span><small>${formatNumber(ch.word_count || 0)} сл.</small>` : ''}${clock}
        </button>`;
    }

    function renderBooks() {
        hideDescriptionTooltip();
        const query = normalize(search.value);
        const numeric = /^\d+([.,]\d+)?$/.test(query);
        const rows = list || Boolean(query);
        visible = [];
        const html = [...volumes].reverse().map((v, group) => {
            const items = v.items.filter(ch => !query || (numeric
                ? Number(ch.chapter_number) === Number(query.replace(',', '.'))
                : normalize(title(ch)).includes(query)));
            if (!items.length) return '';
            const collapsed = !query && folded.has(v.name);
            if (!collapsed) visible.push(...items.map(ch => indexOf.get(ch)));
            const range = h(items[0].chapter_number) + (items.length > 1 ? '–' + h(items.at(-1).chapter_number) : '');
            const heading = !v.name ? '' : query
                ? `<div class="cm-match">${h(v.name)} · ${items.length}</div>`
                : `<button class="cm-volume" data-volume="${group}" aria-expanded="${!collapsed}">
                    ${icon('chevron-down')}<span>${h(v.name)}</span><small>${range}</small></button>`;
            return `<div class="cm-book">${heading}${collapsed ? '' :
                `<div class="${rows ? 'cm-rows' : 'cm-grid'}">${items.map(ch => tile(ch,rows)).join('')}</div>`}</div>`;
        }).join('');
        books.innerHTML = html;
        get('.cm-layout').hidden = !html;
        get('.cm-empty').hidden = Boolean(html);
        get('[data-act=map]').setAttribute('aria-pressed', String(!rows));
        get('[data-act=list]').setAttribute('aria-pressed', String(Boolean(rows)));
        if (query && visible.length && !visible.includes(current)) current = visible[0];
        refresh();
    }

    function refresh() {
        const multi = get('[data-act=batch]');
        if (multi) {
            multi.setAttribute('aria-pressed', String(batch));
            multi.querySelector('span').textContent = batch ? 'Готово' : 'Выбрать';
        }
        books.classList.toggle('cm-batch', batch);
        for (const el of books.querySelectorAll('[data-index]')) {
            const i = Number(el.dataset.index);
            const pressed = String(batch ? selected.has(i) : i === current);
            if (el.getAttribute('aria-pressed') !== pressed) el.setAttribute('aria-pressed', pressed);
        }
        const primary = 'btn btn-primary';
        const indices = batch ? [...selected].sort((a,b)=>a-b) : [current];
        const numbers = indices.map(i=>chapters[i].chapter_number).join(', ');
        if (confirming) {
            detail.innerHTML = `<div class="cm-bar"><strong>В корзину · ${indices.length}</strong>${ctrl('cancel','close','Закрыть')}</div>
                <h2>Переместить в корзину?</h2><p class="cm-numbers">№ ${h(numbers)}</p>
                <footer>${action('cancel','arrow-left','Отмена')}${action('confirm','trash','В корзину','cm-danger')}</footer>`;
        } else if (batch) {
            const words = indices.reduce((n,i) => n + Number(chapters[i].word_count || 0),0);
            detail.innerHTML = `<strong>Выбрано глав · ${selected.size}</strong>
                <h2 class="cm-numbers">${selected.size ? '№ ' + h(numbers) : 'Отметьте главы'}</h2>
                <p class="cm-muted">${selected.size ? 'Слов · ' + formatNumber(words) : 'С Shift можно выбрать диапазон.'}</p>
                <div class="cm-select">${action('all','check','Выбрать видимые')}${action('clear','close','Снять выбор')}</div>
                ${indices.length ? `<footer>${indices.length===1 && access.edit ? action('edit','edit','Редактировать',primary) : ''}
                    ${action('trash','trash','В корзину','cm-danger')}</footer>` : ''}`;
        } else {
            const ch = chapters[current], future = scheduled(ch);
            detail.innerHTML = `<div class="cm-bar"><strong>Глава ${h(ch.chapter_number)}</strong>
                <div>${ctrl('prev','chevron-down','Предыдущая глава',current===0)}
                ${ctrl('next','chevron-down','Следующая глава',current===chapters.length-1)}</div></div>
                <h2>${h(title(ch))}</h2>
                ${isChapterPublicationHeld(ch) ? `<div class="cm-scheduled">${icon('clock')}<span>Черновик · без даты выхода</span></div>` : future ? `<div class="cm-scheduled">${icon('clock')}<span>Запланирована<br><time datetime="${h(ch.publish_at)}">${stamp(ch.publish_at,true)}</time></span></div>` : ''}
                <dl>${novel.has_volumes ? `<dt>Том</dt><dd>${h(ch.volume_name || 'Без тома')}</dd>` : ''}
                <dt>Слов</dt><dd>${formatNumber(ch.word_count || 0)}</dd>
                <dt>Обновлено</dt><dd>${stamp(ch.updated_at || ch.created_at)}</dd>
                ${access.art ? '<dt class="cm-art-label">Рисунок</dt><dd class="cm-art-link">' + action('art','image','Настроить') + '</dd>' : ''}</dl>
                ${access.edit || access.remove ? `<footer>${access.edit ? action('edit','edit','Редактировать',primary) : ''}
                ${access.remove ? ctrl('trash','trash','Переместить в корзину') : ''}</footer>` : ''}`;
        }
    }

    function reveal() {
        const el = get('[data-index="'+current+'"]');
        if (!el) return;
        const rect = el.getBoundingClientRect(), box = books.getBoundingClientRect();
        if (rect.top < box.top || rect.bottom > box.bottom) books.scrollTop += rect.top - box.top - box.height/2;
    }

    async function remove() {
        if (!confirming || busy || !(batch ? access.bulk : access.remove)) return;
        const ids = (batch ? [...selected] : [current]).map(i => String(chapters[i].chapter_id));
        if (!ids.length) return;
        busy = true;
        showLoading(true, {title: 'Перемещение в корзину'});
        try {
            const response = batch
                ? await apiPostRequest('deleteChaptersBulk', {novel_id: novel.novel_id, chapter_ids: ids})
                : await apiPostRequest('deleteChapter', {chapter_id: ids[0]});
            if (!response.success) throw new Error(response.error || 'Не удалось переместить главы');
            clearCache();
            if (!root.isConnected) return;
            showToast(ids.length===1 ? 'Глава перемещена в корзину' : 'В корзину перемещено глав · ' + (response.deleted_count ?? ids.length), 'success');
            if (ids.includes(String(chapters[current].chapter_id))) search.value = '';
            remember();
            await renderChapterManagerPage(reference);
        } catch (error) {
            showToast(error.message,'error');
        } finally {
            busy = false;
            showLoading(false);
        }
    }

    function cancel() {
        if (confirming) {
            confirming = false;
            refresh();
            get('[data-act=trash]')?.focus({preventScroll:true});
        } else if (batch) {
            batch = false;
            selected.clear();
            anchor = null;
            refresh();
            get('[data-act=batch]').focus({preventScroll:true});
        }
    }
    root.addEventListener('keydown', event => {
        if (!busy && event.key === 'Escape' && (confirming || batch)) {
            event.preventDefault();
            cancel();
        }
    });
    search.addEventListener('input', () => {
        confirming = false;
        anchor = null;
        books.scrollTop = 0;
        renderBooks();
    });
    root.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button || busy) return;
        hideDescriptionTooltip();
        const { act, gap, index, volume } = button.dataset;
        if (act === 'art' && access.art) return openChapterArtwork(root, novel, chapters[current], drafts, button);
        if (act === 'confirm') return void remove();
        if (act === 'cancel') return cancel();
        confirming = false;
        if ((act === 'add' || gap) && access.add) return openEditor(false, gap);
        if (act === 'edit' && access.edit) {
            if (batch) current = [...selected][0];
            return openEditor(true);
        }
        if (index != null) {
            const i = Number(index);
            if (!batch) current = i;
            else {
                if (event.shiftKey) {
                    chapterSelectionRange(visible, anchor, i).forEach(j=>selected.add(j));
                } else if (selected.has(i)) selected.delete(i);
                else selected.add(i);
                anchor = i;
            }
        } else if (volume != null) {
            const v = volumes[volumes.length-1-Number(volume)];
            if (folded.has(v.name)) folded.delete(v.name); else folded.add(v.name);
            renderBooks();
            get('[data-volume="'+volume+'"]')?.focus({preventScroll:true});
            return;
        } else if (act === 'list' || act === 'map' || act === 'reset') {
            if (act !== 'reset') list = act === 'list';
            search.value = '';
            folded.clear();
            if (list) volumes.filter(v=>!v.items.includes(chapters[current])).forEach(v=>folded.add(v.name));
            renderBooks();
            reveal();
            if (act === 'reset') search.focus();
            return;
        } else if (act === 'prev' || act === 'next') {
            current += act === 'next' ? 1 : -1;
            const rebuild = search.value || !get('[data-index="'+current+'"]');
            search.value = '';
            folded.delete(chapters[current].volume_name || 'Без тома');
            if (rebuild) renderBooks();
            else refresh();
            reveal();
            const next = get('[data-act="'+act+'"]');
            (next.disabled ? get('[data-index="'+current+'"]') : next).focus({preventScroll:true});
            return;
        } else if (act === 'batch') {
            if (batch) return cancel();
            batch = true;
        } else if (act === 'all') visible.forEach(i=>selected.add(i));
        else if (act === 'clear') { selected.clear(); anchor = null; }
        else if (act === 'trash') confirming = true;
        refresh();
        if (confirming) get('[data-act=cancel]').focus({preventScroll:true});
        else if (act === 'all' || act === 'clear') get('[data-act="'+act+'"]').focus({preventScroll:true});
    });
    renderBooks();
    if (saved) books.scrollTop = saved.top;
    else reveal();

    // Если страница остаётся открытой в момент выхода, часы должны исчезнуть.
    let timer;
    function waitForRelease() {
        const releases = chapters.filter(ch => scheduled(ch) && !isChapterPublicationHeld(ch)).map(ch => Date.parse(ch.publish_at));
        if (!releases.length) return;
        const delay = Math.min(...releases) - Date.now();
        timer = setTimeout(() => {
            if (!root.isConnected) return;
            if (!busy) {
                const focus = document.activeElement;
                const index = focus?.dataset.index;
                const act = focus?.dataset.act;
                renderBooks();
                if (index != null) get('[data-index="'+index+'"]')?.focus({preventScroll:true});
                else if (act && !focus.isConnected) get('[data-act="'+act+'"]')?.focus({preventScroll:true});
            }
            waitForRelease();
        }, Math.min(delay + 50, 2147483647));
    }
    waitForRelease();
    STATE.chapterManagerCleanup = () => {
        clearTimeout(timer);
        hideDescriptionTooltip();
        STATE.chapterManagerCleanup = null;
    };
}

function openChapterArtwork(root, novel, chapter, drafts, trigger) {
    const box = document.createElement('dialog');
    const h = catalogAttribute;
    const number = chapter ? 'Глава ' + chapter.chapter_number : '';
    box.className = 'cm-art-dialog';
    box.setAttribute('aria-labelledby','cm-art-title');
    box.innerHTML = `<header><h2 id="cm-art-title">Рисунок у заголовка</h2>
        <button data-close aria-label="Закрыть">${renderUiIcon('close')}</button></header>
        <div class="cm-art-choices" role="group" aria-label="Где применить рисунок" ${chapter ? '' : 'hidden'}>
            <button data-scope="chapter">${h(number)}</button><button data-scope="novel">Вся новелла</button>
        </div>
        <div class="cm-art-preview"><div class="rd-art" hidden></div>
            <span>${h(chapter?.chapter_title || number || novel.title)}</span></div>
        <div class="cm-art-choices" role="group" aria-label="Рисунок">
            <button data-art="peaks">Горы</button><button data-art="lake">Озеро</button>
            <button data-art="none">Без рисунка</button>
            <button data-art="file">${renderUiIcon('image')} Свой</button>
        </div>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp">
        <p role="status"></p>
        <footer><button data-art="inherit" ${chapter ? '' : 'hidden'}>Как в новелле</button>
            <button data-save class="btn btn-primary">Сохранить</button></footer>`;
    root.append(box);
    const q = selector => box.querySelector(selector);
    const message = q('[role=status]'), input = q('input'), submit = q('[data-save]');
    const art = q('.rd-art');
    const key = s => s === 'novel' ? 'novel' : chapter.chapter_id;
    const target = {novel_id:novel.novel_id, ...(chapter && {chapter_id:chapter.chapter_id})};
    let scope = chapter ? 'chapter' : 'novel';
    let saved, busy = false;
    function refresh() {
        const selected = drafts.get(key(scope)) ?? saved?.[scope];
        box.querySelectorAll('button:not([data-close])').forEach(b => b.disabled = busy || !saved);
        box.querySelectorAll('[data-scope]').forEach(b => b.setAttribute('aria-pressed', b.dataset.scope === scope));
        box.querySelectorAll('[data-art]').forEach(b => {
            b.setAttribute('aria-pressed', b.dataset.art === (selected?.startsWith('data:') ? 'file' : selected));
        });
        q('[data-art=inherit]').hidden = scope !== 'chapter';
        submit.textContent = saved ? 'Сохранить' : busy ? 'Загрузка…' : 'Повторить';
        submit.disabled = busy || Boolean(saved && selected === saved[scope]);
        if (!saved) return;
        art.hidden = false;
        showReaderArtwork(art, selected === 'inherit' ? saved.novel : selected);
        message.textContent = scope === 'novel'
            ? 'На компьютере рисунок появится во всех главах без своего оформления.'
            : 'Рисунок увидят читатели этой главы на компьютере.';
    }
    async function load() {
        busy = true;
        refresh();
        message.textContent = 'Загружаем оформление…';
        try {
            const result = await apiRequest('getReaderArtwork', {...target, scope}, true);
            if (!result.success) throw new Error(result.error);
            saved = result;
        } catch (error) {
            message.textContent = error.message || 'Не удалось загрузить оформление.';
        }
        busy = false;
        refresh();
    }
    function choose(value) {
        if (value === saved[scope]) drafts.delete(key(scope));
        else drafts.set(key(scope), value);
        refresh();
    }
    async function save() {
        const value = drafts.get(key(scope));
        busy = true;
        refresh();
        message.textContent = 'Сохраняем…';
        try {
            const result = await apiPostRequest('saveReaderArtwork', {...target, scope, artwork:value});
            if (!result.success) throw new Error(result.error);
            saved[scope] = value;
            if (drafts.get(key(scope)) === value) drafts.delete(key(scope));
            clearCache();
            busy = false;
            refresh();
            message.textContent = scope === 'chapter' ? 'Оформление главы сохранено.' : 'Оформление новеллы сохранено.';
        } catch (error) {
            busy = false;
            refresh();
            message.textContent = error.message || 'Не удалось сохранить рисунок.';
        }
    }
    box.addEventListener('close', () => {
        box.remove();
        (trigger.isConnected ? trigger : root.querySelector('[data-act=art]'))?.focus({preventScroll:true});
    });
    box.addEventListener('click', event => {
        event.stopPropagation();
        if (event.target === box) {
            const r = box.getBoundingClientRect();
            if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) box.close();
            return;
        }
        const b = event.target.closest('button');
        if (!b) return;
        if (b.hasAttribute('data-close')) return box.close();
        if (busy) return;
        if (b === submit) return saved ? save() : load();
        if (b.dataset.scope) { scope = b.dataset.scope; refresh(); }
        else if (b.dataset.art === 'file') input.click();
        else choose(b.dataset.art);
    });
    box.showModal();
    input.addEventListener('change', async () => {
        const file = input.files[0];
        input.value = '';
        if (!file || busy) return;
        if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 5*1024*1024) {
            message.textContent = 'Выберите PNG, JPEG или WebP до 5 МБ.';
            return;
        }
        busy = true;
        refresh();
        message.textContent = 'Подготавливаем рисунок…';
        let image;
        try {
            image = await createImageBitmap(file);
            const canvas = document.createElement('canvas');
            canvas.width = Math.min(1200,image.width);
            canvas.height = Math.min(600,Math.max(1,Math.round(image.height * canvas.width / image.width)));
            const scale = Math.max(canvas.width/image.width,canvas.height/image.height);
            canvas.getContext('2d').drawImage(image,0,(canvas.height-image.height*scale)/2,image.width*scale,image.height*scale);
            const value = canvas.toDataURL('image/webp',.88);
            if (!value.startsWith('data:image/webp;base64,') || value.length > 1024*1024) throw new Error();
            busy = false;
            if (box.open) choose(value);
        } catch {
            busy = false;
            refresh();
            message.textContent = 'Не удалось открыть изображение. Попробуйте другой файл.';
        } finally {
            image?.close();
        }
    });
    load();
}

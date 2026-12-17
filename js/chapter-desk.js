// The preference is local to this browser. Both layouts share a single editor and form.
function chapterDeskLayout() {
    try { return localStorage.getItem('chapter-desk-layout') === 'margin' ? 'margin' : 'clean'; }
    catch { return 'clean'; }
}

function showChapterDeskLoading(container) {
    container.style.display = 'block';
    if (!container.querySelector('.desk-loading')) {
        container.innerHTML = `<div class="chapter-form-page desk-loading" data-layout="${chapterDeskLayout()}"
                role="status" aria-label="Загрузка редактора главы" aria-busy="true">
            <div class="chapter-editor-topbar"><i></i><i></i></div>
            <div class="chapter-editor-card">
                <div class="chapter-editor-toolbar-shell"><div class="chapter-editor-toolbar"><i></i></div></div>
                <div class="chapter-editor-workspace">
                    <div class="chapter-editor-input-pane">
                        <div class="desk-meta"><i></i></div><i class="desk-heading"></i>
                        <div class="desk-lines">${[96,84,58,91,69,42,84,74].map((w,i) =>
                            `<i style="width:${w}%;--delay:${i * 95}ms"></i>`).join('')}</div>
                    </div>
                    <div class="desk-side"><i></i><i></i><i></i></div>
                </div>
            </div>
        </div>`;
    }
    return container.querySelector('.desk-loading');
}

function chapterDeskButton(id, icon, label, text = '') {
    return `<button type="button" id="${id}" aria-label="${label}" data-description="${label}">
        ${renderUiIcon(icon)}${text ? `<span>${text}</span>` : ''}</button>`;
}

function chapterDeskHeader(title, isEdit) {
    return `<div class="chapter-editor-topbar">
        ${chapterDeskButton('desk-back', 'arrow-left', 'Вернуться без отправки главы')}
        <strong class="desk-novel">${escapeHtml(title)}</strong>
        ${chapterDeskButton('desk-layout', 'sliders', 'Вид редактора', 'Чистый лист')}
        ${chapterDeskButton('chapter-preview-toggle', 'book-open', 'Как у читателя', 'Как у читателя')}
        ${chapterDeskButton('desk-when', 'clock', 'Публикация', 'Сразу')}
        <button type="submit" class="chapter-editor-action-btn chapter-editor-action-btn-primary"
            form="chapter-form">${isEdit ? 'Сохранить' : 'Опубликовать'}</button>
    </div>`;
}

function chapterDeskMetadata(chapter, next, lastVolume, volumes) {
    return `<div class="desk-meta">
        <label>Глава <input type="text" id="chapter-number" name="chapter_number" aria-label="Номер главы"
            inputmode="decimal" required autocomplete="off" aria-describedby="chapter-number-hint" value="${catalogAttribute(chapter?.chapter_number ?? next)}"
            placeholder="№" data-description="Подойдут оба варианта — 12,5 и 12.5"></label>
        <div class="desk-volume">
            <label for="volume-name">Том</label>
            <input type="text" id="volume-name" name="volume_name" autocomplete="off"
                value="${catalogAttribute(chapter?.volume_name ?? lastVolume)}" placeholder="Без тома">
            ${volumes.length ? `<button type="button" aria-label="Выбрать том" aria-expanded="false" aria-controls="desk-volumes">${renderUiIcon('chevron-down')}</button>
            <div class="desk-menu" id="desk-volumes" hidden>${['', ...volumes].map(vol =>
                `<button type="button" data-value="${catalogAttribute(vol)}">${escapeHtml(vol || 'Без тома')}</button>`).join('')}</div>` : ''}
        </div>
    </div>
    <span id="chapter-number-hint" role="status"></span>
    <textarea id="chapter-title" name="chapter_title" rows="1" required aria-label="Название главы"
        placeholder="Название главы">${escapeHtml(chapter?.chapter_title || '')}</textarea>`;
}

function chapterDeskSide(publishAt, held) {
    return `<aside class="desk-side" id="desk-side" aria-label="Публикация и пояснения">
        <div class="desk-side-head"><strong>Публикация</strong>${chapterDeskButton('desk-close','close','Закрыть')}</div>
        <div class="desk-time" role="group" aria-label="Дата публикации">
            <button type="button" data-time="now">${held ? 'Черновик' : 'Сразу'}</button>
            <button type="button" data-time="later">${renderUiIcon('clock')}По времени</button>
        </div>
        <div class="desk-date">
            <label for="chapter-publish-at">Дата и время</label>
            <input type="datetime-local" id="chapter-publish-at" name="publish_at" value="${publishAt}">
            <div><button type="button" data-day="0">Сегодня</button><button type="button" data-day="1">Завтра</button></div>
        </div>
        ${held ? `<input type="hidden" name="publication_hold" value="1">
            <label class="desk-release"><input type="checkbox" name="release_held"> Опубликовать сразу</label>` : ''}
        <div class="desk-chapters">
            <button type="button" id="desk-previous" aria-expanded="false"><span></span>${renderUiIcon('chevron-down')}</button>
            <div class="desk-prev-title"></div>
            <div class="desk-ending" aria-live="polite" hidden></div>
            <strong class="desk-current"></strong><div class="desk-current-title"></div>
        </div>
        <div class="desk-notes" hidden><strong>Пояснения</strong><div></div></div>
    </aside>`;
}

function chapterDeskTools() {
    const tool = (key, label, html) => `<button type="button" class="editor-tool-btn"
        data-editor-action="${key}" aria-label="${label}" data-description="${label}">${html}</button>`;
    return `<div class="chapter-editor-toolbar" role="toolbar" aria-label="Инструменты редактора">
        <div class="chapter-editor-toolbar-group">
            ${chapterDeskButton('desk-undo','undo','Отменить (Ctrl+Z)')}
            ${chapterDeskButton('desk-redo','redo','Повторить (Ctrl+Y)')}
        </div>
        <div class="chapter-editor-toolbar-group">
            <div class="desk-size">
                <button type="button" id="chapter-selection-size-select" value="${CHAPTER_BASE_PX}" aria-label="Размер текста" data-description="Размер текста в пикселях" aria-expanded="false" aria-controls="desk-sizes"><span>${CHAPTER_BASE_PX}</span>${renderUiIcon('chevron-down')}</button>
                <div class="desk-menu" id="desk-sizes" hidden>${[12,14,16,18,20,24,28,32].map(n =>
                    `<button type="button" data-value="${n}">${n}</button>`).join('')}</div>
            </div>
            <label class="editor-color-tool" data-description="Цвет текста">
                <span>А</span><input type="color" id="chapter-selection-color" value="#7a7a7a" aria-label="Цвет текста">
            </label>
            ${chapterDeskButton('chapter-selection-format-reset','refresh','Сбросить оформление выделения')}
        </div>
        <div class="chapter-editor-toolbar-group">
            ${tool('bold','Жирный (Ctrl+B)','<b>Ж</b>')}
            ${tool('italic','Курсив (Ctrl+I)','<i>К</i>')}
            ${tool('underline','Подчёркнутый (Ctrl+U)','<u>Ч</u>')}
            ${tool('strike','Зачёркнутый','<s>З</s>')}
            ${tool('quote','Цитата','<b>«»</b>')}
            ${tool('divider','Линия-разделитель','<span class="desk-rule"></span>')}
        </div>
        <div class="chapter-editor-toolbar-group">
            ${renderGlossaryTool('editor-tool-btn')}
            ${chapterDeskButton('chapter-image-insert','image','Вставить иллюстрацию')}
            <input type="file" id="chapter-image-file" hidden accept="image/jpeg,image/png,image/webp,image/gif">
            ${chapterDeskButton('chapter-find-toggle','search','Поиск и замена (Ctrl+F)')}
            ${chapterDeskButton('chapter-fullscreen-toggle','file-text','Режим фокусировки (Ctrl+Shift+E)')}
        </div>
    </div>`;
}

function setupChapterDesk(form, novel, chapterId) {
    initTooltips();
    const root = form.closest('.chapter-form-page');
    const get = selector => root.querySelector(selector);
    const controller = new AbortController();
    const { signal } = controller;
    const editor = get('#chapter-content-editor');
    const number = get('#chapter-number');
    const title = get('#chapter-title');
    const panel = get('.desk-side');
    const layout = get('#desk-layout');
    const when = get('#desk-when');
    const submit = get('[type=submit]');
    const release = get('[name=release_held]');
    const date = get('#chapter-publish-at');
    const originalPublication = date.value;
    const previous = get('#desk-previous');
    const ending = get('.desk-ending');
    const chapters = (novel.chapters || []).filter(ch => String(ch.chapter_id) !== String(chapterId))
        .sort((a,b) => Number(b.chapter_number) - Number(a.chapter_number));
    const label = (button, text, hint = text) => {
        button.querySelector('span').textContent = text;
        button.setAttribute('aria-label', hint);
        button.dataset.description = hint;
    };
    const closePanel = (restore = false) => {
        panel.classList.remove('is-open');
        when.setAttribute('aria-expanded', 'false');
        if (restore) when.focus({ preventScroll:true });
    };
    const openPanel = () => {
        panel.classList.add('is-open');
        when.setAttribute('aria-expanded','true');
    };
    const setLayout = value => {
        root.dataset.layout = value;
        const margin = value === 'margin';
        label(layout, margin ? 'На полях' : 'Чистый лист',
            margin ? 'Переключить на «Чистый лист»' : 'Переключить на «На полях»');
        layout.setAttribute('aria-pressed', String(margin));
        closePanel();
    };
    setLayout(chapterDeskLayout());
    layout.onclick = () => {
        const line = editor.getBoundingClientRect().top;
        const y = Math.min(innerHeight / 2, 200);
        const point = line < 0 && document.caretRangeFromPoint?.(editor.getBoundingClientRect().left + 10, y);
        const anchor = point && editor.contains(point.startContainer) ? point : null;
        const before = anchor?.getBoundingClientRect().top;
        setLayout(root.dataset.layout === 'margin' ? 'clean' : 'margin');
        if (anchor) window.scrollBy(0, anchor.getBoundingClientRect().top - before);
        try { localStorage.setItem('chapter-desk-layout', root.dataset.layout); } catch {}
    };
    get('#desk-back').onclick = returnFromChapterEditor;
    when.setAttribute('aria-controls',panel.id);
    when.onclick = () => {
        if (panel.classList.contains('is-open')) return closePanel();
        openPanel();
        get('#desk-close').focus({preventScroll:true});
    };
    get('#desk-close').onclick = () => closePanel(true);

    let lastDate = date.value;
    const syncTime = (timed = Boolean(date.value)) => {
        get('.desk-date').hidden = !timed;
        date.required = timed;
        if (release) release.parentElement.hidden = timed;
        get('[data-time=now]').setAttribute('aria-pressed', String(!timed));
        get('[data-time=later]').setAttribute('aria-pressed', String(timed));
        const held = release && !release.checked && !timed;
        const summary = timed && date.value ? new Date(date.value).toLocaleString('ru-RU',
            {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}) : timed ? 'По времени' : held ? 'Черновик' : 'Сразу';
        label(when, summary, 'Публикация · ' + summary);
        submit.textContent = chapterId ? 'Сохранить' : timed ? 'Запланировать' : 'Опубликовать';
        date.setCustomValidity(timed && date.value && (date.value !== date.defaultValue || !chapterId)
            && new Date(date.value) <= new Date() ? 'Выберите время в будущем' : '');
    };
    function chooseDate(day) {
        const value = new Date();
        value.setDate(value.getDate() + day);
        const [h,m] = (date.value.slice(11) || '19:00').split(':');
        value.setHours(Number(h), Number(m), 0, 0);
        date.value = formatChapterDateTimeLocal(value.toISOString());
        date.dispatchEvent(new Event('input',{bubbles:true}));
    }
    get('[data-time=now]').onclick = () => {
        lastDate = date.value || lastDate;
        date.value = '';
        date.dispatchEvent(new Event('input',{bubbles:true}));
        syncTime(false);
    };
    get('[data-time=later]').onclick = () => {
        if (date.value) return;
        if (!lastDate) return chooseDate(1);
        date.value = lastDate;
        date.dispatchEvent(new Event('input',{bubbles:true}));
    };
    root.querySelectorAll('[data-day]').forEach(b => b.onclick = () => chooseDate(Number(b.dataset.day)));
    date.oninput = () => syncTime(true);
    date.oninvalid = () => { if (!panel.getClientRects().length) openPanel(); };
    if (release) release.onchange = () => syncTime();
    submit.addEventListener('click', () => syncTime(date.required));
    // Keep the original timestamp (including seconds) when only the text was edited.
    form.addEventListener('formdata', event => {
        if (chapterId && !release && date.value === originalPublication) event.formData.delete('publish_at');
    });
    form.addEventListener('keydown',event=>{
        if (event.key !== 'Enter' || event.isComposing) return;
        if (event.target === number || event.target === get('#volume-name') || event.target === title) {
            event.preventDefault();
            (event.target === title ? editor : title).focus();
        } else if (event.target === date) {
            event.preventDefault();
            if (date.reportValidity() && panel.classList.contains('is-open')) closePanel(true);
        }
    });
    syncTime();

    let active;
    const hideMenu = (focus = false) => {
        if (!active) return;
        active.menu.hidden = true;
        active.trigger.setAttribute('aria-expanded','false');
        if (focus) active.trigger.focus({preventScroll:true});
        active = null;
    };
    function attachMenu(parent, input, select) {
        const trigger = parent.querySelector('button');
        const menu = parent.querySelector('.desk-menu');
        const items = Array.from(menu.children);
        const open = () => {
            hideMenu();
            closePanel();
            active = {menu,trigger,parent};
            menu.hidden = false;
            trigger.setAttribute('aria-expanded','true');
            for (const item of items) item.setAttribute('aria-pressed', String(item.dataset.value === input.value));
            (items.find(item => item.dataset.value === input.value) || items[0]).focus({preventScroll:true});
            document.activeElement.scrollIntoView({block:'nearest'});
        };
        trigger.onclick = () => menu.hidden ? open() : hideMenu(true);
        for (const item of items) item.onclick = () => {
            hideMenu(true);
            select(item.dataset.value);
        };
        parent.addEventListener('keydown', e => {
            if (e.target === input && input !== trigger) return;
            if (e.key === 'Tab') return hideMenu(true);
            if (!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return;
            e.preventDefault();
            if (menu.hidden) return open();
            const i = items.indexOf(e.target);
            items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length-1 :
                (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
        });
    }
    const size = get('#chapter-selection-size-select');
    attachMenu(get('.desk-size'),size,value=>{
        size.value = value;
        size.querySelector('span').textContent = value;
        size.dispatchEvent(new Event('change'));
    });
    const color = get('#chapter-selection-color');
    color.addEventListener('input',()=>color.parentElement.style.setProperty('--ink-sample',color.value));
    const volume = get('#volume-name');
    if (get('#desk-volumes')) attachMenu(get('.desk-volume'),volume,value=>{
        volume.value = value;
        volume.dispatchEvent(new Event('input',{bubbles:true}));
        volume.focus();
    });
    const outside = e => {
        if (!active?.parent.contains(e.target)) hideMenu();
        if (!panel.contains(e.target) && !when.contains(e.target) && e.target !== submit) closePanel();
    };
    document.addEventListener('pointerdown',outside,{signal});
    document.addEventListener('focusin',outside,{signal});
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        if (active) hideMenu(true);
        else if (panel.classList.contains('is-open')) closePanel(true);
        else return;
        e.preventDefault();
    },{capture:true,signal});

    let prev;
    const syncChapter = () => {
        get('.desk-current').textContent = 'Глава ' + (number.value || '…');
        get('.desk-current-title').textContent = title.value || 'Без названия';
        const currentNumber = normalizeChapterNumber(number.value);
        const match = chapters.find(ch => Number(ch.chapter_number) < currentNumber);
        previous.hidden = !match;
        get('.desk-prev-title').textContent = match?.chapter_title || '';
        if (match === prev) return;
        prev = match;
        previous.querySelector('span').textContent = match ? 'Глава ' + match.chapter_number : '';
        previous.setAttribute('aria-expanded','false');
        ending.hidden = true;
        ending.textContent = '';
    };
    previous.onclick = async () => {
        ending.hidden = !ending.hidden;
        previous.setAttribute('aria-expanded',String(!ending.hidden));
        if (ending.hidden || !prev) return;
        const selected = prev;
        ending.textContent = 'Загружаем отрывок…';
        try {
            const result = await apiRequest('getChapterForEdit',{novel:novel.novel_id,chapter:selected.chapter_number},true);
            if (signal.aborted || selected !== prev) return;
            const content = result.chapter?.content?.trim() || '';
            ending.textContent = result.success ? (content.length > 560 ? '…' + content.slice(-560).replace(/^\S*\s/,'') : content || 'В главе нет текста.')
                : result.error || 'Отрывок недоступен.';
        } catch {
            if (selected === prev) ending.textContent = 'Не удалось загрузить отрывок. Откройте его ещё раз.';
        }
    };
    let markers = [];
    const syncNotes = () => {
        const nodes = Array.from(editor.querySelectorAll('[data-glossary-term]'));
        if (nodes.length === markers.length && nodes.every((el,i)=>el === markers[i] && el.textContent === get('.desk-notes>div').children[i]?.textContent)) return;
        markers = nodes;
        get('.desk-notes').hidden = !nodes.length;
        get('.desk-notes>div').replaceChildren(...nodes.map(node => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = node.textContent;
            button.onclick = () => {
                closePanel();
                window.getSelection()?.removeAllRanges();
                node.scrollIntoView({block:'center'});
                node.click();
            };
            return button;
        }));
    };
    title.addEventListener('input',syncChapter);
    number.addEventListener('input',syncChapter);
    editor.addEventListener('input',syncNotes);
    form.addEventListener('desk-restored',()=>{syncTime();syncChapter();syncNotes();});
    form.addEventListener('desk-history',syncNotes);
    syncChapter();
    syncNotes();
    return () => controller.abort();
}

// Личные параметры читалки. Старые ширины и шрифты остаются доступны.
function loadReaderOptions(reset = false) {
    let saved;
    try { if (!reset) saved = JSON.parse(localStorage.getItem('reading-settings')); } catch { /* Браузер без хранилища. */ }
    const width = { narrow: 600, medium: 800, wide: 1000, full: 1200 }[saved?.textWidth];
    const limit = (value, min, max, fallback) => Number(value) >= min && Number(value) <= max ? Number(value) : fallback;
    return {
        fontSize: saved?.fontSize == null ? null : limit(saved.fontSize, 12, 32, null),
        lineHeight: limit(saved?.lineHeight, 1.3, 2.2, 1.7),
        width: limit(saved?.width ?? width, 460, 1200, 660),
        fontFamily: ['default','serif','sans-serif','monospace'].includes(saved?.fontFamily) ? saved.fontFamily : 'default',
        tone: ['light','dark','paper'].includes(saved?.tone) ? saved.tone : null,
        indent: saved?.indent === true
    };
}

function readerAutomaticFontSize(width) {
    if (width <= 320) return 14;
    if (width <= 400) return 17;
    if (width <= 500) return 18;
    return 19;
}

function readerChapterUrl(chapter, number) {
    return '?page=chapter-read&amp;novel=' + encodeURIComponent(getChapterNovelReference(chapter)) +
        '&amp;chapter=' + encodeURIComponent(number) + (chapter.managerPreview ? '&amp;preview=1' : '');
}

function readerContents(chapter) {
    const chapters = chapter.allChapters || [];
    if (!chapters.length) return '<p class="rd-blank" role="status">Оглавление пока недоступно</p>';
    let volume = '';
    return chapters.map(ch => {
        const heading = ch.volume_name && ch.volume_name !== volume ?
            '<h3>' + escapeHtml(ch.volume_name) + '</h3>' : '';
        volume = ch.volume_name;
        const here = String(ch.chapter_id) === String(chapter.chapter_id);
        const read = ch.isRead ? '<span aria-label="Прочитано">' + renderUiIcon('check') + '</span>' : '';
        return heading + `<a href="${readerChapterUrl(chapter, ch.chapter_number)}"
            ${here ? 'aria-current="page" data-read="close"' : 'onclick="handleLinkClick(event)"'}>
            <span>${escapeHtml(String(ch.chapter_number))}</span>
            <span>${escapeHtml(ch.chapter_title || 'Без названия')}</span>
            ${here ? '<small>Читаю</small>' : read}</a>`;
    }).join('');
}

function readerPreferences() {
    const choices = (name, label, values) => `<div class="rd-options" role="group" aria-label="${label}">
        ${Object.entries(values).map(([id, text]) =>
            `<button type="button" data-option="${name}" value="${id}">${text}</button>`).join('')}</div>`;
    const slider = (key, title, min, max, step, cls = '') =>
        `<label class="rd-range ${cls}">${title}<output></output>
            <input type="range" aria-label="${title}" data-slider="${key}" min="${min}" max="${max}" step="${step}"></label>`;
    return `<div class="rd-options-head"><h2>Чтение</h2><span data-progress></span>
        <button data-read="close" aria-label="Закрыть">${renderUiIcon('close')}</button></div>
        ${choices('tone', 'Тема', {light:'Светлая',paper:'Бумага',dark:'Тёмная'})}
        ${choices('fontFamily', 'Шрифт', {default:'Lora','sans-serif':'Golos',serif:'Georgia',monospace:'Моно'})}
        ${slider('fontSize','Размер букв',12,32,1)}
        ${slider('lineHeight','Межстрочный интервал',1.3,2.2,.05)}
        ${slider('width','Ширина текста',460,1200,10,'rd-wide')}
        <label class="rd-indent">Красная строка<input type="checkbox" data-indent></label>
        <div class="rd-actions"><button data-read="auto">Автопрокрутка</button>
        <button data-read="reset">Сбросить настройки</button></div>`;
}

function setupChapterReader(root, chapter, { back, description, content }) {
    const icon = renderUiIcon;
    const q = s => root.querySelector(s);
    const all = s => root.querySelectorAll(s);
    const chapterNumber = 'Глава ' + chapter.chapter_number;
    const title = chapter.chapter_title?.trim();
    const withTitle = title && title.toLowerCase() !== chapterNumber.toLowerCase();
    const button = (name, label, face) => `<button type="button" data-read="${name}" aria-label="${label}"
        ${name === 'theme' ? '' : 'aria-haspopup="dialog" aria-expanded="false"'}>${face}</button>`;
    const navLink = (prev, full) => {
        const number = prev ? chapter.prevChapterNumber : chapter.nextChapterNumber;
        const name = prev ? 'Предыдущая' : 'Следующая';
        if (number == null) return full ? '<span></span>' : '';
        return `<a class="rd-${prev ? 'prev' : 'next'}" aria-label="${name} глава"
            href="${readerChapterUrl(chapter, number)}" onclick="handleLinkClick(event)">${icon('chevron-down')}${full ? name : ''}</a>`;
    };
    root.innerHTML = `<article class="rd-column">
            <div class="rd-back-header">${back}</div>
            <header class="rd-front"><div class="rd-art" aria-hidden="true"></div>
                ${withTitle ? '<p>' + escapeHtml(chapterNumber) + '</p>' : ''}
                <h1>${escapeHtml(withTitle ? title : chapterNumber)}</h1>
            </header>
            <div class="chapter-text" id="chapter-text">${content}</div>
            <nav class="rd-end" aria-label="В конце главы">${navLink(true,true)}${description}${navLink(false,true)}</nav>
        </article>
        <nav class="rd-controls" aria-label="Управление чтением">
            ${navLink(true,false)}
            ${button('toc','Оглавление',icon('list')+'<span>'+escapeHtml(chapterNumber)+'</span>')}
            ${navLink(false,false)}
            ${button('prefs','Настройки чтения','Аа')}${button('theme','Сменить тему','')}
        </nav>
        <dialog class="rd-preferences" aria-label="Настройки чтения">${readerPreferences()}</dialog>
        <dialog class="rd-toc" aria-label="Оглавление"><div class="rd-toc-inner">
            <header><div class="rd-toc-title"><a href="?page=novel-details&amp;id=${encodeURIComponent(getChapterNovelReference(chapter))}&amp;fromChapter=${encodeURIComponent(chapter.chapter_id)}" onclick="handleLinkClick(event)" aria-label="К текущей главе на странице новеллы">${icon('arrow-left')}</a>
                <h2>${escapeHtml(chapter.novel_title || 'Новелла')}</h2><button data-read="close" aria-label="Закрыть">${icon('close')}</button></div>
            </header>
            <nav aria-label="Главы"></nav></div>
        </dialog>`;
    const controller = new AbortController();
    const { signal } = controller;
    const prefs = q('.rd-preferences'), toc = q('.rd-toc');
    const panel = q('.rd-controls'), backHeader = q('.rd-back-header'), article = q('.rd-column'), endNav = q('.rd-end');
    const options = loadReaderOptions();
    const scroller = document.body;
    const scrollTarget = scroller === document.scrollingElement ? window : scroller;
    const compact = matchMedia('(max-width: 810px), (max-height: 380px)');
    let timer, opener, lastY = 0;
    const settingsTone = () => options.tone || document.documentElement.dataset.mode || 'light';
    const stop = () => { clearInterval(timer); timer = null; };
    function progress() {
        const range = scroller.scrollHeight - scroller.clientHeight;
        const fraction = range > 0 ? Math.min(1,Math.max(0,scroller.scrollTop / range)) : 1;
        q('[data-progress]').textContent = Math.round(fraction * 100) + '% главы';
    }
    function apply(save) {
        const families = { default:'var(--font-reading)', serif:'Georgia, serif', 'sans-serif':'var(--font-body)', monospace:'monospace' };
        // При смене набора удерживаем тот же абзац и его положение в окне.
        const anchor = save && scroller.scrollTop > 0 && [...article.querySelectorAll('#chapter-text p')]
            .find(p => p.getBoundingClientRect().bottom > 50);
        const oldTop = anchor && anchor.getBoundingClientRect().top;
        root.dataset.tone = settingsTone();
        root.style.setProperty('--rd-face', families[options.fontFamily]);
        const fontSize = options.fontSize ?? readerAutomaticFontSize(window.innerWidth);
        root.style.setProperty('--rd-size', fontSize + 'px');
        root.style.setProperty('--rd-leading', options.lineHeight);
        root.style.setProperty('--rd-width', options.width + 'px');
        root.classList.toggle('rd-indented', options.indent);
        q('[data-read=theme]').innerHTML = icon(settingsTone() === 'dark' ? 'sun' : 'moon');
        all('[data-option]').forEach(b => b.setAttribute('aria-pressed', b.value ===
            (b.dataset.option === 'tone' ? settingsTone() : options[b.dataset.option])));
        all('[data-slider]').forEach(input => {
            const key = input.dataset.slider;
            input.value = key === 'fontSize' ? fontSize : options[key];
            input.previousElementSibling.textContent = key === 'lineHeight' ?
                options[key].toLocaleString('ru-RU') : key === 'fontSize' ?
                    fontSize + ' px' + (options.fontSize === null ? ' · авто' : '') : options[key] + ' px';
        });
        q('[data-indent]').checked = options.indent;
        if (anchor) scroller.scrollTop += anchor.getBoundingClientRect().top - oldTop;
        if (prefs.open) progress();
        if (save) {
            try { localStorage.setItem('reading-settings', JSON.stringify(options)); }
            catch { /* Настройки применены до закрытия главы. */ }
            globalThis.personalDisplay?.reading(options);
        }
    }
    function renderToc() {
        q('.rd-toc nav').innerHTML = readerContents(chapter);
        toc.scrollTop = 0;
        const row = q('.rd-toc [aria-current]');
        if (row) toc.scrollTop = row.getBoundingClientRect().top - (toc.clientHeight + q('.rd-toc header').offsetHeight) / 2;
    }
    function open(dialog, trigger) {
        hideDescriptionTooltip();
        opener = trigger;
        opener.setAttribute('aria-expanded', 'true');
        if (dialog === prefs) progress();
        dialog.showModal();
        if (dialog === toc) renderToc();
    }
    for (const dialog of [prefs,toc]) {
        dialog.addEventListener('close', () => {
            opener?.setAttribute('aria-expanded','false');
            if (opener?.isConnected) opener.focus({preventScroll:true});
        }, {signal});
        dialog.addEventListener('click', e => {
            if (e.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) dialog.close();
        });
    }
    function quiet(value) {
        panel.classList.toggle('rd-quiet', value);
        backHeader.classList.toggle('rd-quiet', value);
        if (value) hideDescriptionTooltip();
    }
    function positionPanel() {
        if (!compact.matches) {
            root.classList.remove('rd-end-visible');
            root.style.removeProperty('--rd-panel-bottom');
            return;
        }
        const top = endNav.getBoundingClientRect().top;
        const offset = Math.max(0, window.innerHeight - top + 8);
        root.style.setProperty('--rd-panel-bottom', offset + 'px');
        root.classList.toggle('rd-end-visible', offset > 12);
    }
    prefs.addEventListener('input', e => {
        const field = e.target.dataset.slider;
        if (field) options[field] = Number(e.target.value);
        else if (e.target.matches('[data-indent]')) options.indent = e.target.checked;
        else return;
        apply(true);
    });
    root.addEventListener('click', e => {
        const b = e.target.closest('[data-read],[data-option]');
        if (!b) {
            if (!prefs.open && !toc.open && !e.target.closest('button,a,dialog,.rd-controls,input,summary') &&
                !window.getSelection()?.toString()) {
                if (timer) stop();
                else quiet(!panel.classList.contains('rd-quiet'));
            }
            return;
        }
        stop();
        if (b.dataset.option) {
            options[b.dataset.option] = b.value;
            apply(true);
            return;
        }
        switch (b.dataset.read) {
            case 'toc': open(toc,b); break;
            case 'prefs': open(prefs,b); break;
            case 'close': e.preventDefault(); b.closest('dialog').close(); break;
            case 'theme':
                options.tone = settingsTone() === 'dark' ? 'light' : 'dark';
                apply(true);
                break;
            case 'reset':
                Object.assign(options, loadReaderOptions(true));
                apply(true);
                break;
            case 'auto':
                prefs.close();
                quiet(true);
                timer = setInterval(() => {
                    if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1) return stop();
                    scroller.scrollTop++;
                }, 50);
                break;
        }
    });
    scrollTarget.addEventListener('scroll', () => {
        positionPanel();
        const y = Math.max(0,scroller.scrollTop);
        if (compact.matches && !prefs.open && !toc.open && (Math.abs(y - lastY) > 36 || y < 2)) {
            quiet(y > 36 && y > lastY);
            lastY = y;
        }
    }, {signal,passive:true});
    window.addEventListener('resize', () => { if (options.fontSize === null) apply(false); positionPanel(); }, {signal,passive:true});
    for (const event of ['wheel','touchstart']) scrollTarget.addEventListener(event,stop,{signal,passive:true});
    document.addEventListener('keydown', e => {
        stop();
        if (e.key === 'Escape' || e.key === 'Tab') quiet(false);
    },{signal});
    document.addEventListener('visibilitychange',stop,{signal});
    compact.addEventListener('change', () => quiet(false), {signal});
    apply(false);
    positionPanel();
    initTooltips();
    STATE.readerCleanup = () => {
        stop();
        controller.abort();
        hideDescriptionTooltip();
        for (const dialog of [prefs,toc]) if (dialog.open) dialog.close();
        STATE.readerCleanup = null;
    };
    showReaderArtwork(q('.rd-art'), chapter.reader_artwork ?? 'peaks');
}

function showReaderArtwork(art, value) {
    art.dataset.image = ['peaks', 'lake', 'none'].includes(value) ? value : 'peaks';
}

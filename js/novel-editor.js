function showNovelEditorStartup(container) {
    if (container.querySelector('.novel-editor-startup')) return;

    const template = document.getElementById('novel-editor-startup-template');
    const startup = template.content.firstElementChild.cloneNode(true);
    container.replaceChildren(startup);

    const text = startup.querySelector('.novel-editor-typing');
    let message = startup.querySelector('[role="status"] .visually-hidden').textContent;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        text.textContent = message;
        return;
    }

    const keys = new Map();
    const shiftedKeys = new Map();
    for (const key of startup.querySelectorAll('.novel-editor-key-row > span')) {
        keys.set(key.dataset.key ?? key.textContent, key);
        if (key.dataset.shiftKey) shiftedKeys.set(key.dataset.shiftKey, key);
    }
    const waitingMessages = ['Рыбка ищет поля...', 'Ловим запятые...', 'Где же пробел?..', 'Соль на клавишах...'];
    const shift = keys.get('Shift');
    const backspace = keys.get('Backspace');
    const keyHoldDuration = 30;
    let index = 0;
    let releaseAt = 0;
    let nextStroke = performance.now() + 60;
    let pressedKey;
    let erasing = false;

    function startErasing() {
        if (!startup.isConnected) return;
        erasing = true;
        nextStroke = performance.now();
        requestAnimationFrame(typeFrame);
    }

    function typeFrame(time) {
        if (!startup.isConnected) return;

        if (pressedKey && time >= releaseAt) {
            pressedKey.classList.remove('is-pressed');
            shift?.classList.remove('is-pressed');
            pressedKey = null;
        }
        if (time >= nextStroke && (erasing || index < message.length)) {
            if (erasing) {
                index--;
                pressedKey = backspace;
            } else {
                const character = message[index++];
                pressedKey = keys.get(character.toUpperCase()) || shiftedKeys.get(character);
                const holdingShift = (character.toUpperCase() !== character.toLowerCase()
                    && character === character.toUpperCase()) || shiftedKeys.has(character);
                if (holdingShift && pressedKey) shift?.classList.add('is-pressed');
            }
            pressedKey?.classList.add('is-pressed');
            text.textContent = message.slice(0, index);
            releaseAt = time + keyHoldDuration;
            nextStroke = time + (erasing ? 48 : 60);

            if (erasing && index === 0) {
                const choices = waitingMessages.filter(phrase => phrase !== message);
                message = choices[Math.floor(Math.random() * choices.length)];
                erasing = false;
                nextStroke = time + 180;
            }
        }
        if (erasing || index < message.length || pressedKey) {
            requestAnimationFrame(typeFrame);
        } else {
            setTimeout(startErasing, 3000);
        }
    }

    requestAnimationFrame(typeFrame);
}

async function renderNovelFormPage(novelId = null) {
    const container = document.getElementById('page-content-container');
    if (!container) return;

    const isEdit = Boolean(novelId);
    let novel = {};
    if (isEdit) {
        showNovelEditorStartup(container);
        try {
            const response = await apiRequest('getNovel', { id: novelId }, true);
            if (!response.success || !response.novel) throw new Error(response.error || 'Новелла не найдена');
            novel = response.novel;
            if (!canOpenNovelEditor(novel)) {
                showToast('У вас нет доступа к редактору этой новеллы', 'warning');
                navigateTo('novel-details', { id: novelId });
                return;
            }
        } catch (error) {
            showToast(error.message, 'error');
            goBackInHistory();
            return;
        }
    }

    const canEdit = !isEdit || (novel.can_edit ?? checkUserPermission('edit', novel));
    const canManage = isEdit && (novel.can_manage_access ?? checkUserPermission('edit', novel));
    const canChangeVisibility = canEdit && (!isEdit || (novel.can_change_visibility ?? canManage));
    const canDelete = isEdit && (novel.can_delete_novel ?? canManage);
    const user = STATE.currentUser;
    const canChoosePersonal = !isEdit && user && user.role !== 'owner' && String(user.user_id) !== '0';
    const team = isEdit && {
        canView: novel.can_view_novel_permissions ?? canManage,
        canGrant: novel.can_grant_novel_permissions ?? canManage,
        canRevoke: novel.can_revoke_novel_permissions ?? canManage
    };
    const hasTeamSettings = team && (team.canView || team.canGrant || team.canRevoke);
    const sections = canEdit ? [
        ['details', 'Карточка', 'id-card', renderNovelEditorDetails(novel)],
        ['properties', 'Параметры', 'sliders', renderNovelEditorProperties(novel, isEdit)]
    ] : [];
    if (canChangeVisibility || hasTeamSettings) {
        sections.push(['access', 'Доступы', 'lock', renderNovelEditorAccess(novel, {
            canChangeVisibility, canChoosePersonal, isEdit, team: hasTeamSettings ? team : null
        })]);
    }

    const breadcrumbs = getBreadcrumbs(isEdit ? 'edit-novel' : 'add-novel', { id: novelId, title: novel.title || 'Новелла' });
    const workspace = `
        ${sections.length ? `<div class="novel-editor-tabs" role="tablist" aria-label="Разделы редактора">
            ${sections.map(([id, title, icon], index) => `<button type="button" role="tab" id="novel-editor-tab-${id}"
                aria-controls="novel-editor-panel-${id}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}">
                ${renderUiIcon(icon)}<span>${title}</span>
            </button>`).join('')}
        </div>` : ''}
        <div class="novel-editor-body">
            ${sections.map(([id, , , markup], index) => `<section id="novel-editor-panel-${id}" role="tabpanel"
                aria-labelledby="novel-editor-tab-${id}" class="novel-editor-panel" ${index === 0 ? '' : 'hidden'}>
                ${markup}
            </section>`).join('')}
            <footer class="novel-editor-actions">
                <div class="novel-editor-action-buttons">
                    ${canDelete ? `<button type="button" class="btn btn-ghost novel-editor-trash"
                        onclick="handleDeleteNovel(${Number(novel.novel_id)})">
                        ${renderUiIcon('trash')} Удалить
                    </button>` : ''}
                    <button type="button" class="btn btn-ghost" onclick="goBackInHistory()">${canEdit || canDelete ? 'Отмена' : 'Назад'}</button>
                    ${canEdit ? `<button type="submit" class="btn btn-primary">${isEdit ? 'Сохранить' : 'Создать новеллу'}</button>` : ''}
                </div>
            </footer>
        </div>`;

    container.innerHTML = `<article class="page-content novel-editor-page"${isEdit ? ' data-existing-novel' : ''}>
        <header class="novel-editor-heading">
            ${breadcrumbs}
            <h1 class="visually-hidden">${isEdit ? (canEdit ? 'Редактор новеллы' : 'Настройки новеллы') : 'Новая новелла'}</h1>
        </header>
        ${canEdit ? `<form id="novel-form" class="novel-editor-workspace" autocomplete="off" novalidate>
            <input type="hidden" name="novel_id" value="${catalogAttribute(novel.novel_id ?? novelId ?? '')}">
            ${workspace}
        </form>` : `<div class="novel-editor-workspace">${workspace}</div>`}
    </article>`;

    if (canEdit) {
        setupNovelForm();
        void setupNovelEditorDescription(container);
        setupNovelEditorTags(container);
        setupNovelEditorCover();
        if (canChoosePersonal) setupNovelEditorPersonalChoice();
        if (isEdit && canChangeVisibility) setupNovelEditorVisibility(container, novel);
        setupAuthorAutocomplete();
        setupAltTitlesInput();
    }
    if (sections.length) setupNovelEditorTabs(container, hasTeamSettings ? setupNovelPermissions(novel.novel_id) : null);
}

function renderNovelEditorDetails(novel) {
    return `<div class="novel-editor-fields">
        <div class="form-group">
            <label for="novel-title">Название <span class="required" aria-hidden="true">*</span></label>
            <input type="text" id="novel-title" name="title" class="form-input" required value="${catalogAttribute(novel.title)}">
        </div>
        <div class="form-group">
            <label for="novel-author-search">Автор <span class="required" aria-hidden="true">*</span></label>
            <input type="text" id="novel-author-search" class="form-input" required value="${catalogAttribute(novel.author)}"
                autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore="true" data-bwignore="true">
            <input type="hidden" id="novel-author-value" name="author" value="${catalogAttribute(novel.author)}">
        </div>
        <div class="form-group">
            <label for="alt-title-input">Альтернативные названия</label>
            <div class="novel-editor-field-action">
                <input type="text" id="alt-title-input" class="form-input" placeholder="Добавить название">
                <button type="button" class="btn btn-secondary" onclick="addAltTitleTag()" aria-label="Добавить альтернативное название">+</button>
            </div>
            <div id="alt-titles-container" class="tags-container"></div>
            <input type="hidden" id="novel-alt-titles" name="alt_titles" value="${catalogAttribute(getNovelAlternateTitles(novel.alt_titles).join(' | '))}">
        </div>
        <div class="form-group novel-editor-description" data-novel-reference="${catalogAttribute(novel.slug || novel.novel_id || '')}" data-language="${catalogAttribute(novel.language || '')}">
            <div class="novel-editor-description-header">
                <label for="novel-description">Описание</label>
                <div class="novel-editor-description-modes" role="group" aria-label="Режим описания">
                    <button type="button" data-description-mode="text" aria-pressed="true">Текст</button>
                    <button type="button" data-description-mode="preview" aria-pressed="false">Предпросмотр</button>
                </div>
            </div>
            <input type="hidden" name="description" value="${catalogAttribute(novel.description)}">
            <div class="novel-editor-description-surface" data-description-source>
                <div class="novel-editor-description-toolbar" role="group" aria-label="Форматирование описания" hidden>
                    <div class="novel-editor-description-tools">
                        <button type="button" class="ql-undo" aria-label="Отменить правку описания" title="Отменить (Ctrl+Z)" disabled>${renderUiIcon('undo')}</button>
                        <button type="button" class="ql-redo" aria-label="Повторить правку описания" title="Повторить (Ctrl+Shift+Z)" disabled>${renderUiIcon('redo')}</button>
                    </div>
                    <div class="novel-editor-description-tools">
                        <button type="button" class="ql-bold" aria-label="Полужирный" title="Полужирный"><strong>B</strong></button>
                        <button type="button" class="ql-italic" aria-label="Курсив" title="Курсив"><em>I</em></button>
                        <button type="button" class="ql-descriptionDivider" aria-label="Разделитель" title="Разделитель"><span aria-hidden="true"></span></button>
                    </div>
                    <button type="button" class="novel-description-term-tool" data-description-term aria-haspopup="dialog" aria-controls="novel-description-terms">${renderUiIcon('dictionary')}<span>Глоссарий</span></button>
                </div>
                <dialog class="editor-glossary-dialog" id="novel-description-terms" aria-labelledby="editor-glossary-title" data-description-terms>
                    <div class="editor-glossary-head"><h2 id="editor-glossary-title">Выбор термина</h2>
                        <button type="button" class="editor-icon-button" data-close-picker aria-label="Закрыть">${renderUiIcon('close')}</button></div>
                    <p data-description-selection></p>
                    <div data-term-lookup>
                        <div class="editor-term-search">${renderUiIcon('search')}
                            <input type="search" placeholder="Найти термин" aria-label="Найти термин" autocomplete="off">
                            <button type="button" class="editor-icon-button" data-clear-search aria-label="Очистить поиск" hidden>${renderUiIcon('close')}</button>
                        </div>
                        <div class="term-picker-book">
                            <div class="novel-description-term-results" data-term-results aria-label="Найденные статьи"></div>
                            <section class="term-picker-article" data-term-article hidden>
                                <h3 data-article-title></h3><small data-article-source></small><p data-article-definition></p>
                                <button type="button" class="btn btn-primary btn-sm" data-bind-term>Привязать к слову</button>
                            </section>
                        </div>
                        <p data-term-status role="status"></p>
                        <button type="button" class="btn btn-ghost btn-sm" data-retry-terms hidden>Повторить загрузку</button>
                        <button type="button" class="btn btn-ghost btn-sm" data-remove-term hidden>Убрать привязку</button>
                        <div class="editor-term-actions"><button type="button" class="btn btn-secondary" data-new-term>Добавить термин</button>
                            </div>
                    </div>
                    <div data-term-compose hidden>
                        <label>Куда добавить<span class="term-target-select"><select class="form-input" data-term-target>
                            <option value="novel">В глоссарий новеллы</option>
                            <option value="common">В общий глоссарий</option></select>${renderUiIcon('chevron-down')}</span></label>
                        <small data-target-note></small>
                        <label>Название<input class="form-input" maxlength="160" autocomplete="off" data-new-name></label>
                        <label>Пояснение<textarea class="form-textarea" maxlength="3000" rows="3" data-new-definition></textarea></label>
                        <p data-compose-status role="status"></p><div data-similar></div>
                        <div class="editor-term-actions"><button type="button" class="btn btn-ghost" data-term-back>К поиску</button>
                            <button type="button" class="btn btn-primary" data-send-term></button></div>
                    </div>
                </dialog>
                <div data-rich-description hidden></div>
                <textarea id="novel-description" class="form-textarea" rows="9" placeholder="Описание сюжета" readonly>${escapeHtml(window.NovelDescription.novelDescriptionText(novel.description))}</textarea>
            </div>
            <p class="novel-editor-description-status" data-description-status role="status" hidden></p>
            <div class="novel-editor-description-preview" data-editor-description-preview role="region" aria-label="Предпросмотр описания" hidden></div>
        </div>
        <div class="form-group">
            <label for="novel-links">Дополнительные ссылки</label>
            <textarea id="novel-links" name="additional_links" class="form-textarea" rows="2"
                placeholder="Например, ссылка на оригинал">${escapeHtml(novel.additional_links || '')}</textarea>
        </div>
        ${renderNovelEditorCover(novel)}
    </div>`;
}

let novelDescriptionEngine;

function loadNovelDescriptionEngine() {
    novelDescriptionEngine ??= new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'vendor/quill-2.0.3.js';
        script.onload = () => {
            const Quill = window.Quill;
            if (!Quill) {
                reject(new Error('Quill не инициализировался'));
                return;
            }
            class DescriptionDivider extends Quill.import('blots/block/embed') {
                static blotName = 'descriptionDivider';
                static tagName = 'HR';
                static value() { return true; }
            }
            class DescriptionTerm extends Quill.import('blots/inline') {
                static blotName = 'descriptionTerm';
                static tagName = 'SPAN';
                static className = 'novel-description-term';
                static create(id) {
                    const node = super.create();
                    node.dataset.glossaryTerm = id;
                    return node;
                }
                static formats(node) { return window.NovelDescription.descriptionTermReference(node.dataset.glossaryTerm) || undefined; }
            }
            Quill.register({ 'formats/descriptionDivider': DescriptionDivider, 'formats/descriptionTerm': DescriptionTerm });
            resolve(Quill);
        };
        script.onerror = () => reject(new Error('Quill не загрузился'));
        document.head.appendChild(script);
    }).catch(error => {
        novelDescriptionEngine = null;
        throw error;
    });
    return novelDescriptionEngine;
}

async function setupNovelEditorDescription(container) {
    const editor = container.querySelector('.novel-editor-description');
    const field = editor.querySelector('#novel-description');
    const stored = editor.querySelector('[name="description"]');
    const source = editor.querySelector('[data-description-source]');
    const preview = editor.querySelector('[data-editor-description-preview]');
    const modes = editor.querySelectorAll('[data-description-mode]');
    const toolbar = editor.querySelector('.novel-editor-description-toolbar');
    const target = editor.querySelector('[data-rich-description]');
    const status = editor.querySelector('[data-description-status]');
    const { readNovelDescription, renderNovelDescription, writeNovelDescription } = window.NovelDescription;

    for (const mode of modes) {
        mode.addEventListener('click', () => {
            if (mode.getAttribute('aria-pressed') === 'true') return;
            const showingPreview = mode.dataset.descriptionMode === 'preview';
            if (showingPreview) {
                preview.style.minHeight = `${source.getBoundingClientRect().height}px`;
                preview.innerHTML = renderNovelDescription(stored.value) || '<p>Описание пока не добавлено.</p>';
                resolveDescriptionRequests(preview);
            }
            source.hidden = showingPreview;
            preview.hidden = !showingPreview;
            for (const button of modes) button.setAttribute('aria-pressed', String(button === mode));
        });
    }

    try {
        const Quill = await loadNovelDescriptionEngine();
        if (!editor.isConnected) return;
        const format = (quill, name, value) => runNovelDescriptionEdit(quill, () => quill.format(name, value, 'user'));
        const quill = new Quill(target, {
            placeholder: 'Описание сюжета',
            formats: ['bold', 'italic', 'descriptionDivider', 'descriptionTerm'],
            modules: {
                history: { delay: 600, userOnly: true },
                toolbar: {
                    container: toolbar,
                    handlers: {
                        bold(value) { format(this.quill, 'bold', value); },
                        italic(value) { format(this.quill, 'italic', value); },
                        descriptionDivider() {
                            const selection = this.quill.getSelection(true);
                            if (!selection) return;
                            const offset = selection.index + selection.length;
                            runNovelDescriptionEdit(this.quill, () => {
                                this.quill.insertEmbed(offset, 'descriptionDivider', true, 'user');
                                this.quill.setSelection(offset + 1, 0, 'silent');
                            });
                        },
                        undo() { this.quill.history.undo(); },
                        redo() { this.quill.history.redo(); }
                    }
                }
            }
        });
        quill.root.setAttribute('role', 'textbox');
        quill.root.setAttribute('aria-label', 'Описание');
        quill.root.setAttribute('aria-multiline', 'true');
        quill.setContents({ ops: readNovelDescription(stored.value) }, 'silent');
        quill.history.clear();
        const undo = toolbar.querySelector('.ql-undo');
        const redo = toolbar.querySelector('.ql-redo');
        const updateHistoryButtons = () => {
            undo.disabled = quill.history.stack.undo.length === 0;
            redo.disabled = quill.history.stack.redo.length === 0;
        };
        quill.on('text-change', () => {
            stored.value = writeNovelDescription(quill.getContents().ops);
            updateHistoryButtons();
        });
        quill.root.addEventListener('keydown', event => {
            if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.isComposing) return;
            const key = event.key.toLowerCase();
            const z = event.code === 'KeyZ' || key === 'z' || key === 'я';
            const y = event.code === 'KeyY' || key === 'y';
            if (!z && !y) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (y || event.shiftKey) quill.history.redo();
            else quill.history.undo();
        }, true);
        setupNovelDescriptionTerms(editor, quill);
        setupDescriptionGlossaryLinks(preview, editor.dataset.novelReference);
        editor.querySelector('label').addEventListener('click', () => {
            if (!source.hidden) quill.focus();
        });
        const fieldHadFocus = document.activeElement === field;
        toolbar.hidden = false;
        target.hidden = false;
        field.hidden = true;
        if (fieldHadFocus && !source.hidden) quill.focus();
    } catch (error) {
        console.error('Редактор описания:', error);
        if (editor.isConnected) {
            status.textContent = 'Редактор описания не загрузился. Обновите страницу, чтобы повторить.';
            status.hidden = false;
        }
    }
}

function runNovelDescriptionEdit(quill, edit) {
    quill.history.cutoff();
    edit();
    quill.history.cutoff();
}

function setupNovelDescriptionTerms(editor, quill) {
    const trigger = editor.querySelector('[data-description-term]');
    const picker = editor.querySelector('[data-description-terms]');
    const search = picker.querySelector('input');
    const results = picker.querySelector('[data-term-results]');
    const status = picker.querySelector('[data-term-status]');
    const find = selector => picker.querySelector(selector);
    const selectionLabel = find('[data-description-selection]');
    const remove = find('[data-remove-term]');
    const clear = find('[data-clear-search]');
    const lookup = find('[data-term-lookup]');
    const compose = find('[data-term-compose]');
    const target = find('[data-term-target]');
    const title = find('[data-new-name]');
    const definition = find('[data-new-definition]');
    const send = find('[data-send-term]');
    const feedback = find('[data-compose-status]');
    const similar = find('[data-similar]');
    const novel = editor.dataset.novelReference;
    const direct = hasUserPermission('manage_common_glossary');
    const canUseCommon = direct || hasUserPermission('submit_glossary', Boolean(STATE.currentUser?.user_id != null));
    const addTerm = find('[data-new-term]');
    target.options[1].disabled = !canUseCommon;
    let selection = null;
    let terms = [];
    let localAllowed = false;
    let lookupVersion = 0;
    let failed = [];
    let chosen;
    let busy = false;
    let draftId;
    let confirmed = [];

    quill.on('editor-change', (event, range) => {
        if (!picker.open && event === 'selection-change' && range) selection = { ...range };
    });
    const apply = value => {
        if (selection?.length) runNovelDescriptionEdit(quill, () =>
            quill.formatText(selection.index, selection.length, 'descriptionTerm', value, 'user'));
        picker.close();
    };
    const renderTerms = () => {
        clear.hidden = !search.value;
        const key = glossarySearchKey(search.value);
        const matches = terms.map(term => ({ term, rank: key ? glossaryMatchRank(term, key) : 0 }))
            .filter(item => item.rank >= 0 && item.rank < 3).sort((a,b) => a.rank - b.rank);
        chosen = matches.find(({ term }) => term.ref === chosen?.ref)?.term || matches[0]?.term;
        results.innerHTML = matches.map(({term}) => `<button type="button" data-term-id="${catalogAttribute(term.ref)}" aria-pressed="${term.ref === chosen?.ref}">
            <span class="description-term-result-title">${renderGlossaryTermHeading(term)}</span>
            <small>${term.local ? 'В новелле' : 'Общий'}</small></button>`).join('');
        showArticle();
        find('[data-retry-terms]').hidden = !failed.length;
        status.textContent = [matches.length ? '' : (key ? 'Совпадений нет.' : 'Терминов пока нет.'), ...failed].filter(Boolean).join(' ');
    };
    function showArticle() {
        find('[data-term-article]').hidden = !chosen;
        if (!chosen) return;
        find('[data-article-title]').textContent = chosen.term;
        find('[data-article-source]').textContent = [chosen.local ? 'Глоссарий новеллы' : 'Общий глоссарий', chosen.original_language].filter(Boolean).join(' · ');
        find('[data-article-definition]').textContent = chosen.definition;
        find('[data-bind-term]').hidden = !selection?.length;
    }
    function updateTarget() {
        const proposed = target.value === 'common' && !direct;
        send.textContent = proposed ? 'Отправить заявку' : (selection?.length ? 'Создать и привязать' : 'Создать термин');
        const notes = [];
        if (!novel) notes.push('Глоссарий новеллы появится после первого сохранения.');
        if (proposed) notes.push(selection?.length
            ? 'После одобрения слово в сохранённом описании получит пояснение автоматически.'
            : 'Решение придёт в уведомления на сайте.');
        find('[data-target-note]').textContent = notes.join(' ');
    }
    const resetDuplicates = () => { confirmed = []; similar.replaceChildren(); };
    trigger.addEventListener('mousedown', event => event.preventDefault());
    trigger.addEventListener('click', openPicker);
    find('[data-retry-terms]').onclick = () => openPicker(true);
    async function openPicker(retry) {
        if (picker.open && retry !== true) return;
        const selected = selection?.length ? quill.getText(selection.index, selection.length).trim().replace(/\s+/g,' ') : '';
        selectionLabel.textContent = selected ? `Пояснение для «${selected}»` : 'Чтобы привязать пояснение, выделите слово в описании.';
        remove.hidden = !selection?.length || !quill.getContents(selection.index, selection.length).ops.some(op => op.attributes?.descriptionTerm);
        lookup.hidden = false;
        compose.hidden = true;
        if (retry !== true) search.value = selected;
        find('[data-retry-terms]').hidden = true;
        clear.hidden = !search.value;
        results.replaceChildren();
        status.textContent = 'Ищем термины…';
        const version = ++lookupVersion;
        terms = []; failed = []; chosen = null; showArticle(); localAllowed = false;
        addTerm.hidden = !canUseCommon;
        if (!picker.open) picker.showModal();
        search.focus(); search.select();
        const load = async (local) => {
            try {
                const response = local ? await apiRequest('getNovelGlossary', { id: novel }, true) : await apiRequest('getCommonGlossary', {}, true);
                if (version !== lookupVersion) return;
                if (!response.success) throw new Error(response.error || 'Ошибка загрузки');
                if (local) {
                    localAllowed = response.can_add_terms;
                    target.options[0].disabled = !localAllowed;
                    addTerm.hidden = !localAllowed && !canUseCommon;
                }
                terms.push(...response.terms.map(term => ({ ...term, local, ref: local ? 'novel:' + term.term_id : String(term.term_id) })));
            } catch (error) {
                if (version !== lookupVersion) return;
                const reconnect = local && error.message?.includes('повторного подключения');
                failed.push(reconnect ? 'Глоссарий новеллы недоступен до повторного подключения Google Диска владельцем сайта.'
                    : (local ? 'Не удалось загрузить глоссарий новеллы.' : 'Не удалось загрузить общий глоссарий.'));
            }
            renderTerms();
        };
        await Promise.all([load(false), ...(novel ? [load(true)] : [])]);
    }
    picker.addEventListener('click', event => { if (!busy) closeDialogOnBackdrop(event); });
    picker.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    picker.addEventListener('close', () => {
        lookupVersion++;
        if (selection) quill.setSelection(selection.index, selection.length, 'silent');
    });
    find('[data-close-picker]').onclick = () => { if (!busy) picker.close(); };
    clear.onclick = () => { search.value = ''; renderTerms(); search.focus(); };
    search.oninput = renderTerms;
    picker.addEventListener('keydown', event => {
        if (event.isComposing || event.key !== 'Enter' || !event.target.matches('input')) return;
        event.preventDefault();
        if (event.target === search && results.childElementCount === 1) results.firstElementChild.click();
    });
    results.onclick = event => {
        const button = event.target.closest('[data-term-id]');
        if (!button) return;
        chosen = terms.find(term => term.ref === button.dataset.termId);
        for (const entry of results.children) entry.setAttribute('aria-pressed', String(entry === button));
        showArticle();
    };
    find('[data-bind-term]').onclick = () => { if (chosen && selection?.length) apply(chosen.ref); };
    remove.onclick = () => apply(false);
    addTerm.onclick = () => {
        lookup.hidden = true; compose.hidden = false;
        target.options[0].disabled = !localAllowed;
        target.value = localAllowed ? 'novel' : 'common';
        draftId = crypto.randomUUID();
        title.value = search.value.trim(); definition.value = ''; feedback.textContent = '';
        resetDuplicates(); updateTarget(); title.focus();
    };
    target.onchange = () => { resetDuplicates(); updateTarget(); };
    title.oninput = () => { resetDuplicates(); updateTarget(); };
    find('[data-term-back]').onclick = () => { compose.hidden = true; lookup.hidden = false; search.focus(); };
    send.onclick = async () => {
        if (busy) return;
        if (!title.value.trim() || !definition.value.trim()) {
            feedback.textContent = 'Заполните название и пояснение.';
            (title.value.trim() ? definition : title).focus(); return;
        }
        busy = true;
        const controls = [...compose.querySelectorAll('input,select,textarea,button')];
        controls.forEach(control => { control.disabled = true; });
        const local = target.value === 'novel';
        const proposed = !local && !direct;
        feedback.textContent = proposed ? 'Отправляем заявку…' : 'Сохраняем термин…';
        try {
            const action = local ? 'addNovelGlossaryTerm' : proposed ? 'submitGlossaryRequest' : 'saveCommonGlossaryTerm';
            const data = { term: title.value.trim(), definition: definition.value.trim(),
                original_language: editor.closest('form')?.querySelector('[name="language"]')?.value || editor.dataset.language || '' };
            const response = await apiPostRequest(action, { ...data, ...(local ? { id: novel, term_id: draftId } :
                proposed ? { request_id: draftId } : { confirmed_duplicate_ids: confirmed }) });
            if (!response.success) {
                if (response.duplicates) {
                    confirmed = response.duplicates.map(term => String(term.term_id));
                    similar.innerHTML = response.duplicates.map(term => `<button type="button" class="btn btn-ghost btn-sm" data-existing="${catalogAttribute(term.term_id)}">${escapeHtml(term.term)} · ${escapeHtml(term.definition)}</button>`).join('');
                    send.textContent = 'Создать другое значение';
                }
                throw new Error(response.error);
            }
            apply(local ? 'novel:' + response.term.term_id : proposed ? 'request:' + response.request_id : String(response.term_id));
            showToast(proposed ? 'Заявка отправлена' : 'Термин сохранён', 'success');
        } catch (error) { feedback.textContent = error.message; }
        finally { busy = false; controls.forEach(control => { control.disabled = false; }); }
    };
    similar.onclick = event => { const button = event.target.closest('[data-existing]'); if (button) apply(button.dataset.existing); };
}

function renderNovelEditorOptions(values, current) {
    const value = String(current ?? '');
    const options = [...new Set([...(values || []), value].filter(Boolean))];
    return `<option value="">Выберите…</option>${options.map(option =>
        `<option value="${catalogAttribute(option)}"${option === value ? ' selected' : ''}>${escapeHtml(option)}</option>`).join('')}`;
}

function novelEditorSearchKey(value) {
    return String(value ?? '').normalize('NFC').toLocaleLowerCase('ru').replaceAll('ё', 'е').trim().replace(/\s+/g, ' ');
}

function renderNovelEditorTag(tag, checked = false) {
    return `<label class="novel-editor-tag-item" data-description="${catalogAttribute(tag.description)}">
        <input type="checkbox" value="${catalogAttribute(tag.name)}" ${checked ? 'checked' : ''}
            ${tag.description ? `aria-description="${catalogAttribute(tag.description)}"` : ''}>
        <span><span class="novel-editor-tag-check">${renderUiIcon('check')}</span>${escapeHtml(tag.name)}</span>
    </label>`;
}

function renderNovelEditorProperties(novel, isEdit) {
    const config = STATE.config;
    const languages = config.languages || config.LANGUAGES;
    const statuses = config.statusOptions || config.STATUS_OPTIONS;
    const select = (id, name, label, values) => `<div class="form-group">
        <label for="${id}">${label}</label>
        <span class="novel-editor-select">
            <select id="${id}" name="${name}" class="form-select">${renderNovelEditorOptions(values, novel[name])}</select>
            ${renderUiIcon('chevron-down')}
        </span>
    </div>`;
    const number = (id, name, label, value, min = 0) => `<div class="form-group">
        <label for="${id}">${label}</label>
        <input type="number" id="${id}" name="${name}" value="${catalogAttribute(value)}" min="${min}" step="1" inputmode="numeric" class="form-input">
    </div>`;
    const selectedTags = new Set((novel.tags || []).map(tag => tag.name));
    const tags = new Map(STATE.tags.map(tag => [tag.name, tag]));
    const canAddTag = hasUserPermission('create_tag');
    const canSubmitTag = hasUserPermission('submit_tag', Boolean(STATE.currentUser));
    for (const name of selectedTags) {
        if (!tags.has(name)) tags.set(name, { name });
    }
    return `<fieldset class="novel-editor-property-group">
        <legend>Оригинал и перевод</legend>
        <div class="novel-editor-field-grid">
            ${select('original-language', 'language', 'Язык оригинала', languages)}
            ${number('novel-year', 'year', 'Год', isEdit ? novel.year : new Date().getFullYear(), 1)}
            ${select('original-status', 'original_status', 'Статус оригинала', statuses)}
            ${select('translation-status', 'translation_status', 'Статус перевода', statuses)}
            ${number('original-chapter-count', 'original_chapter_count', 'Глав в оригинале', novel.original_chapter_count)}
            ${number('original-word-count', 'original_word_count', 'Слов в оригинале', novel.original_word_count)}
        </div>
    </fieldset>
    <fieldset class="novel-editor-property-group">
        <legend>Содержание</legend>
        <div class="novel-editor-field-grid">
            ${select('era', 'era', 'Эра', config.eras || config.ERAS)}
            ${select('perspective', 'perspective', 'Перспектива', config.perspectives || config.PERSPECTIVES)}
            ${select('orientation', 'orientation', 'Тип отношений', config.orientations || config.ORIENTATIONS)}
        </div>
        <div class="form-group novel-editor-tags">
            <div class="novel-editor-tags-heading">
                <label for="tags-input">Теги</label>
                <span data-editor-tag-count>Выбрано: ${selectedTags.size}</span>
            </div>
            <div class="novel-editor-tag-search">
                ${renderUiIcon('search')}
                <input type="search" id="tags-input" class="form-input" placeholder="Найти тег" maxlength="80" autocomplete="off">
            </div>
            <div id="tags-container" class="novel-editor-tag-map" role="group" aria-label="Теги новеллы">
                ${Array.from(tags.values(), tag => renderNovelEditorTag(tag, selectedTags.has(tag.name))).join('')}
            </div>
            <div class="novel-editor-tag-feedback">
                <p data-editor-tag-empty class="novel-editor-tag-empty" role="status" ${tags.size ? 'hidden' : ''}>Теги не найдены.</p>
                ${canAddTag || canSubmitTag ? `<button type="button" class="btn btn-secondary btn-sm" data-editor-tag-action="${canAddTag ? 'addTag' : 'createTagSubmission'}" hidden>
                    <span aria-hidden="true">+</span> ${canAddTag ? 'Создать тег' : 'Предложить тег'}
                </button>` : ''}
            </div>
            <p class="novel-editor-tag-status" data-editor-tag-status role="status"></p>
        </div>
    </fieldset>`;
}

function setupNovelEditorTags(container) {
    if (!document.getElementById('custom-tooltip')) initTooltips();
    const input = container.querySelector('#tags-input');
    const map = container.querySelector('#tags-container');
    const count = container.querySelector('[data-editor-tag-count]');
    const empty = container.querySelector('[data-editor-tag-empty]');
    const status = container.querySelector('[data-editor-tag-status]');
    const action = container.querySelector('[data-editor-tag-action]');
    const submitted = new Set();
    let busy = false;
    function syncTags() {
        const query = novelEditorSearchKey(input.value);
        let matches = 0;
        let exactMatch = false;
        for (const item of map.querySelectorAll('.novel-editor-tag-item')) {
            const name = novelEditorSearchKey(item.querySelector('input').value);
            item.hidden = !name.includes(query);
            if (!item.hidden) matches++;
            if (name === query) exactMatch = true;
        }
        empty.hidden = matches > 0;
        if (action) {
            action.hidden = !query || exactMatch || submitted.has(query);
            action.disabled = busy;
        }
        count.textContent = `Выбрано: ${map.querySelectorAll('input:checked').length}`;
    }
    input.addEventListener('input', () => {
        status.textContent = '';
        syncTags();
        document.getElementById('custom-tooltip')?.classList.remove('show');
    });
    map.addEventListener('change', syncTags);
    action?.addEventListener('click', async () => {
        const name = input.value.trim().replace(/\s+/g, ' ');
        if (!name || busy) return;
        busy = true;
        action.disabled = true;
        const creating = action.dataset.editorTagAction === 'addTag';
        status.textContent = creating ? 'Создаём тег…' : 'Отправляем заявку…';
        try {
            const response = await apiPostRequest(action.dataset.editorTagAction, { name });
            if (!response.success) throw new Error(response.error);
            if (creating) {
                const tag = { id: response.tag_id, name: response.name || name };
                STATE.tags = [...STATE.tags, tag].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
                const next = Array.from(map.querySelectorAll('label')).find(item =>
                    item.querySelector('input').value.localeCompare(tag.name, 'ru') > 0);
                if (next) next.insertAdjacentHTML('beforebegin', renderNovelEditorTag(tag, true));
                else map.insertAdjacentHTML('beforeend', renderNovelEditorTag(tag, true));
                clearCache();
                status.textContent = `«${tag.name}» создан и отмечен.`;
            } else {
                submitted.add(novelEditorSearchKey(name));
                status.textContent = 'Заявка на тег отправлена.';
            }
        } catch (error) {
            status.textContent = error.message || 'Не удалось обработать тег.';
        } finally {
            busy = false;
            syncTags();
        }
    });
}

function renderNovelEditorCover(novel) {
    return `<section class="novel-editor-card-cover" aria-labelledby="novel-editor-cover-heading">
        <h2 id="novel-editor-cover-heading">Обложка</h2>
        <div class="novel-editor-cover-layout">
            <div class="novel-editor-cover-preview">
                <div class="novel-editor-cover-frame">
                    <img id="cover-preview-image" alt="Предпросмотр обложки" hidden>
                    <div data-cover-placeholder>${renderUiIcon('image')}<span>Без обложки</span></div>
                </div>
                <button type="button" class="btn btn-ghost btn-sm" id="reset-cover-choice" aria-label="Сбросить выбор обложки" hidden>Сбросить</button>
            </div>
            <div class="novel-editor-fields">
                <fieldset class="novel-editor-cover-source">
                    <legend class="visually-hidden">Источник обложки</legend>
                    <div class="novel-editor-segmented">
                        <label><input type="radio" name="cover-type" value="url" checked><span>${renderUiIcon('link')} Ссылка</span></label>
                        <label><input type="radio" name="cover-type" value="file"><span>${renderUiIcon('image')} Файл</span></label>
                    </div>
                </fieldset>
                <div class="form-group" data-cover-source="url">
                    <label for="cover-url">Ссылка на изображение</label>
                    <input type="url" id="cover-url" name="cover_url" class="form-input" placeholder="https://" value="${catalogAttribute(novel.cover_url)}">
                </div>
                <div class="form-group" data-cover-source="file" hidden>
                    <label for="cover-file">Файл обложки</label>
                    <input type="file" id="cover-file" accept="image/*" class="form-input" disabled>
                    <small class="form-help">Изображение до 10 МБ</small>
                </div>
                <p class="novel-editor-cover-status form-help" role="status" data-cover-status></p>
            </div>
        </div>
    </section>`;
}

function renderNovelAccessOptions(name, choices, selected) {
    return `<div class="novel-access-options">${choices.map(({ value, label, description, icon }) => `
        <label class="novel-access-choice">
            <input type="radio" name="${name}" value="${value}" aria-label="${label}" aria-describedby="${name}-${value}"
                ${value === selected ? 'checked' : ''}>
            <span class="novel-access-option">
                <span class="novel-access-icon">${renderUiIcon(icon)}</span>
                <span class="novel-access-copy">
                    <strong>${label}</strong>
                    <small id="${name}-${value}">${description}</small>
                </span>
                <span class="novel-access-check">${renderUiIcon('check')}</span>
            </span>
        </label>`).join('')}
    </div>`;
}

function renderNovelEditorAccess(novel, { canChangeVisibility, canChoosePersonal, isEdit, team }) {
    const choices = [
        { value: 'public', label: 'Публичная', description: 'Видна в каталоге и доступна читателям.', icon: 'globe' },
        { value: 'link_only', label: 'По ссылке', description: 'Открывается по прямой ссылке.', icon: 'link' },
        { value: 'private', label: 'Приватная', description: 'Доступна владельцу проекта и пользователям с разрешением.', icon: 'lock' }
    ];
    return `${canChangeVisibility ? `<section class="novel-editor-visibility">
        <fieldset id="access-type">
            <legend>Видимость новеллы</legend>
            ${renderNovelAccessOptions('access_type', choices, novel.access_type || 'public')}
        </fieldset>
        ${isEdit ? '<p class="novel-visibility-status" data-visibility-status role="status">Выбор сохраняется сразу.</p>' : ''}
        ${canChoosePersonal ? `<label class="novel-editor-personal">
            <input type="checkbox" id="is-personal-novel" name="is_personal" aria-labelledby="personal-novel-label"
                aria-describedby="personal-novel-description">
            <span><strong id="personal-novel-label">Личная новелла</strong>
                <small id="personal-novel-description">Приватная новелла в отдельной папке на Диске сайта.</small></span>
        </label>` : ''}
    </section>` : ''}
    ${team ? renderNovelPermissions(novel.novel_id, team) : ''}`;
}

function setupNovelEditorVisibility(container, novel) {
    const fieldset = container.querySelector('#access-type');
    const choices = fieldset.querySelector('input').form.elements.namedItem('access_type');
    const status = container.querySelector('[data-visibility-status]');
    let saved = choices.value;

    fieldset.addEventListener('change', async event => {
        const value = event.target.value;
        if (value === saved || fieldset.disabled) return;
        fieldset.disabled = true;
        status.dataset.state = 'pending';
        status.textContent = 'Сохраняем видимость…';
        try {
            const response = await apiPostRequest('setNovelVisibility', { novel_id: novel.novel_id, access_type: value });
            if (!response.success) throw new Error(response.error || 'Не удалось сохранить видимость.');
            saved = value;
            status.dataset.state = 'saved';
            status.textContent = 'Видимость сохранена.';
            clearCache();
            if (STATE.initialDataScope === 'full') STATE.initialDataScope = 'session';
        } catch (error) {
            choices.value = saved;
            status.dataset.state = 'error';
            status.textContent = error.message;
        } finally {
            fieldset.disabled = false;
        }
    });
}

function setupNovelEditorPersonalChoice() {
    const personal = document.getElementById('is-personal-novel');
    const visibility = document.getElementById('access-type');
    const choices = personal.form.elements.namedItem('access_type');
    let previousVisibility = choices.value;
    personal.addEventListener('change', () => {
        if (personal.checked) previousVisibility = choices.value;
        choices.value = personal.checked ? 'private' : previousVisibility;
        visibility.disabled = personal.checked;
    });
}

function setupNovelEditorTabs(container, loadAccess) {
    const tablist = container.querySelector('.novel-editor-tabs');
    const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
    tablist.addEventListener('click', event => {
        const tab = event.target.closest('[role="tab"]');
        if (tab) activateNovelEditorTab(tab);
    });
    tablist.addEventListener('keydown', event => {
        const index = tabs.indexOf(event.target);
        if (index < 0) return;
        const target = {
            ArrowLeft: (index - 1 + tabs.length) % tabs.length,
            ArrowRight: (index + 1) % tabs.length,
            Home: 0,
            End: tabs.length - 1
        }[event.key];
        if (target === undefined) return;
        event.preventDefault();
        activateNovelEditorTab(tabs[target]);
        tabs[target].focus({ preventScroll: true });
    });
    if (loadAccess) {
        const panel = container.querySelector('#novel-editor-panel-access');
        panel.addEventListener('novel-editor-open', loadAccess);
        if (!panel.hidden) void loadAccess();
    }
}

function activateNovelEditorTab(tab) {
    if (tab.getAttribute('aria-selected') === 'true') return;
    const tabs = tab.parentElement.querySelectorAll('[role="tab"]');
    for (const item of tabs) {
        const active = item === tab;
        item.setAttribute('aria-selected', String(active));
        item.tabIndex = active ? 0 : -1;
        const panel = document.getElementById(item.getAttribute('aria-controls'));
        panel.hidden = !active;
        if (active) panel.dispatchEvent(new Event('novel-editor-open'));
    }
}

function validateNovelEditorForm(form) {
    const previousError = form.querySelector('.novel-editor-field-error');
    if (previousError) clearNovelEditorError(previousError);
    const invalid = Array.from(form.elements).find(field => field.willValidate && !field.validity.valid);
    if (!invalid) return true;
    const panel = invalid.closest('[role="tabpanel"]');
    if (panel?.hidden) activateNovelEditorTab(document.getElementById(panel.getAttribute('aria-labelledby')));
    const error = document.createElement('p');
    error.id = 'novel-editor-field-error';
    error.className = 'novel-editor-field-error';
    error.textContent = invalid.validationMessage;
    invalid.after(error);
    invalid.setAttribute('aria-invalid', 'true');
    invalid.setAttribute('aria-describedby', error.id);
    invalid.focus();
    return false;
}

function clearNovelEditorError(error) {
    const field = error.previousElementSibling;
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
    error.remove();
}

function setupNovelEditorCover() {
    const url = document.getElementById('cover-url');
    const file = document.getElementById('cover-file');
    const form = url.form;
    const image = document.getElementById('cover-preview-image');
    const placeholder = form.querySelector('[data-cover-placeholder]');
    const status = form.querySelector('[data-cover-status]');
    const reset = document.getElementById('reset-cover-choice');
    const initialUrl = url.value;
    let previewTimer;
    let objectUrl;

    function refreshPreview() {
        clearTimeout(previewTimer);
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = null;
        const useFile = form.elements['cover-type'].value === 'file';
        const chosen = file.files[0];
        url.disabled = useFile;
        file.disabled = !useFile;
        form.querySelector('[data-cover-source="url"]').hidden = useFile;
        form.querySelector('[data-cover-source="file"]').hidden = !useFile;
        reset.hidden = !useFile && url.value === initialUrl && !chosen;
        status.textContent = '';
        image.hidden = true;
        placeholder.hidden = false;
        image.removeAttribute('src');
        const address = (useFile ? initialUrl : url.value).trim();
        if (useFile && chosen) {
            objectUrl = URL.createObjectURL(chosen);
            image.src = objectUrl;
        } else if (/^https?:\/\//i.test(address) && (!url.validity.typeMismatch || useFile)) {
            image.src = address;
        }
    }

    image.addEventListener('load', () => {
        image.hidden = false;
        placeholder.hidden = true;
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = null;
    });
    image.addEventListener('error', () => {
        if (!image.hasAttribute('src')) return;
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = null;
        status.textContent = 'Не удалось открыть изображение для предпросмотра.';
    });
    url.addEventListener('input', () => {
        clearTimeout(previewTimer);
        previewTimer = setTimeout(refreshPreview, 400);
    });
    file.addEventListener('change', () => {
        const chosen = file.files[0];
        if (chosen && (!chosen.type.startsWith('image/') || chosen.size > 10 * 1024 * 1024)) {
            file.value = '';
            refreshPreview();
            status.textContent = 'Выберите изображение размером до 10 МБ.';
            return;
        }
        refreshPreview();
    });
    for (const radio of form.elements['cover-type']) radio.addEventListener('change', refreshPreview);
    reset.addEventListener('click', () => {
        url.value = initialUrl;
        file.value = '';
        form.elements['cover-type'].value = 'url';
        refreshPreview();
        url.focus();
    });
    refreshPreview();
}

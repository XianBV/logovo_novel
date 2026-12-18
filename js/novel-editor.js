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
    const waitingMessages = ['Ищем поля...', 'Ловим запятые...', 'Где же пробел?..', 'Соль на клавишах...'];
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
    const publicationIntent = isEdit && canChangeVisibility ? new URLSearchParams(location.search).get('publication') : null;
    const directPublish = user?.can_bypass_novel_publication === true || String(user?.user_id) === '0' || user?.role === 'owner';
    const team = isEdit && {
        canView: novel.can_view_novel_permissions ?? canManage,
        canGrant: novel.can_grant_novel_permissions ?? canManage,
        canRevoke: novel.can_revoke_novel_permissions ?? canManage
    };
    const hasTeamSettings = team && (team.canView || team.canGrant || team.canRevoke);
    const sections = canEdit ? [
        ['details', 'Карточка', 'novel-card', renderNovelEditorDetails(novel)],
        ['properties', 'Параметры', 'sliders', renderNovelEditorProperties(novel, isEdit)]
    ] : [];
    if (canChangeVisibility || hasTeamSettings) {
        sections.push(['access', 'Доступы', 'lock', renderNovelEditorAccess(novel, {
            canChangeVisibility, canChoosePersonal, isEdit, directPublish, team: hasTeamSettings ? team : null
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
                aria-labelledby="novel-editor-tab-${id}" tabindex="-1" class="novel-editor-panel" ${index === 0 ? '' : 'hidden'}>
                ${markup}
            </section>`).join('')}
            ${sections.length > 1 ? `<nav class="novel-editor-bottom-nav" aria-label="Переход к разделу редактора">
                ${sections.map(([id, title], index) => `<button type="button" data-novel-editor-jump="${id}"
                    aria-controls="novel-editor-panel-${id}"${index === 0 ? ' aria-current="true"' : ''}>${title}</button>`).join('')}
            </nav>` : ''}
            <footer class="novel-editor-actions">
                <div class="novel-editor-action-buttons">
                    ${canDelete ? `<button type="button" class="btn btn-ghost novel-editor-trash" aria-label="Удалить новеллу"
                        onclick="handleDeleteNovel(${Number(novel.novel_id)})">
                        ${renderUiIcon('trash')} <span class="novel-editor-trash-label">Удалить</span>
                    </button>` : ''}
                    ${canEdit ? '<span class="novel-editor-draft-status" role="status" data-novel-draft-status></span>' : ''}
                    <button type="button" class="btn btn-ghost novel-editor-cancel" onclick="goBackInHistory()">${canEdit || canDelete ? 'Отмена' : 'Назад'}</button>
                    ${canEdit ? `<button type="submit" class="btn btn-primary">${isEdit ? 'Сохранить' : directPublish ? 'Создать новеллу' : 'Сохранить и отправить'}</button>` : ''}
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
        const form = container.querySelector('#novel-form');
        setupNovelEditorDraft(form, user?.user_id, isEdit, novel);
        setupNovelEditorNumbers(form);
        setupNovelForm();
        void setupNovelEditorDescription(container);
        setupNovelEditorTags(container);
        if (canChoosePersonal) setupNovelEditorPersonalChoice();
        if (isEdit && canChangeVisibility) setupNovelEditorVisibility(container, novel);
        setupAuthorAutocomplete();
        setupAltTitlesInput();
    }
    if (sections.length) setupNovelEditorTabs(container, hasTeamSettings ? setupNovelPermissions(novel.novel_id) : null);
    if (publicationIntent) {
        const accessTab = container.querySelector('#novel-editor-tab-access');
        if (accessTab) activateNovelEditorTab(accessTab);
    }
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
                    ${renderGlossaryTool('novel-description-term-tool')}
                </div>
                <div class="phrase-workspace">
                    <div data-rich-description hidden></div>
                    ${renderPhrasePicker()}
                </div>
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
        ${renderNovelEditorCover()}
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
            stored.dispatchEvent(new Event('input', { bubbles: true }));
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

// Соседние фрагменты одного пояснения могут отличаться курсивом и полужирным.
function descriptionTermAtCursor(ops, cursor) {
    let offset = 0;
    let span;
    for (const op of ops) {
        const length = typeof op.insert === 'string' ? op.insert.length : 1;
        const ref = op.attributes?.descriptionTerm;
        if (span && ref !== span.ref) {
            if (cursor > span.index && cursor <= offset) return span;
            span = null;
        }
        if (ref) {
            span ??= { index: offset, length: 0, ref };
            span.length += length;
        }
        offset += length;
    }
    return span && cursor > span.index && cursor <= offset ? span : null;
}

function descriptionTermMatches(terms, query, current) {
    const key = glossarySearchKey(query);
    return terms.map(term => ({ term, rank: term.ref === current ? -2 : key ? glossaryMatchRank(term, key) : 0 }))
        .filter(({ rank }) => rank !== -1 && rank < 3)
        .sort((a, b) => a.rank - b.rank || Number(b.term.local) - Number(a.term.local)
            || a.term.term.localeCompare(b.term.term, 'ru'));
}

function renderGlossaryTool(className) {
    return `<button type="button" class="${className}" data-description-term data-glossary-hint aria-expanded="false"
        aria-controls="novel-description-terms" aria-label="Глоссарий">${renderUiIcon('glossary-az')}</button>`;
}

function renderPhrasePicker() {
    return `<aside class="editor-glossary-panel" id="novel-description-terms" aria-label="Глоссарий" data-description-terms hidden>
        <header class="editor-glossary-head">
            <div><small>Глоссарий</small><h2 id="editor-glossary-title" data-description-selection></h2></div>
            <button type="button" class="editor-icon-button" data-close-picker aria-label="Закрыть">${renderUiIcon('close')}</button>
        </header>
        <div data-term-lookup>
            <div class="phrase-sources" role="group" aria-label="Источник пояснения">
                <button type="button" data-source="mine">Своё</button>
                <button type="button" data-source="novel">Новелла</button>
                <button type="button" data-source="common">Общий</button>
            </div>
            <section data-library hidden>
                <div data-term-search>
                    <div class="editor-term-search">${renderUiIcon('search')}
                        <input type="search" placeholder="Название, оригинал или другое имя" aria-label="Найти термин" autocomplete="off">
                        <button type="button" class="editor-icon-button" data-clear-search aria-label="Очистить поиск" hidden>${renderUiIcon('close')}</button>
                    </div>
                    <div class="novel-description-term-results" data-term-results aria-label="Найденные статьи"></div>
                    <p data-term-status role="status"></p>
                    <button type="button" class="btn btn-ghost btn-sm" data-retry-terms hidden>Повторить загрузку</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-new-term hidden>Новый термин</button>
                </div>
                <section class="term-picker-article" data-term-article hidden>
                    <div><strong data-article-title></strong><button class="btn btn-ghost btn-sm" type="button" data-change-term>Сменить</button></div>
                    <p data-article-definition></p>
                </section>
            </section>
            <label data-note-field><span data-note-label></span>
                <textarea class="form-textarea" data-phrase-note maxlength="540" rows="3" placeholder="Что важно понять в этой сцене?"></textarea>
            </label>
            <p data-note-error role="alert"></p>
            <div class="editor-term-actions">
                <button type="button" class="btn btn-ghost btn-sm" data-remove-term hidden>Убрать привязку</button>
                <button type="button" class="btn btn-primary btn-sm" data-bind-term>Применить</button>
            </div>
        </div>
        <div data-term-compose hidden>
            <small data-target-note></small>
            <label>Название<input class="form-input" maxlength="160" autocomplete="off" data-new-name></label>
            <div data-category-field class="glossary-language-field">
                <label for="phrase-category">Категория</label>
                <div class="glossary-language-picker">
                    <input id="phrase-category" data-category class="form-input" maxlength="80" placeholder="Выберите категорию" role="combobox" aria-autocomplete="list" aria-controls="phrase-categories" aria-expanded="false">
                    <button type="button" tabindex="-1" aria-label="Показать категории">${renderUiIcon('chevron-down')}</button>
                    <ul id="phrase-categories" role="listbox" aria-label="Категории новеллы" hidden></ul>
                </div>
            </div>
            <label>Пояснение<textarea class="form-textarea" maxlength="3000" rows="4" data-new-definition></textarea></label>
            <p data-compose-status role="status"></p><div data-similar></div>
            <div class="editor-term-actions"><button type="button" class="btn btn-ghost btn-sm" data-term-back>К поиску</button>
                <button type="button" class="btn btn-primary btn-sm" data-send-term></button></div>
        </div>
    </aside>`;
}

function setupNovelDescriptionTerms(editor, quill) {
    let selection;
    quill.on('editor-change', (event, range) => {
        if (event === 'selection-change' && range) selection = { ...range };
    });
    setupPhrasePicker(editor, editor.dataset.novelReference, mark => {
        const blot = mark && window.Quill.find(mark);
        // A click at the first glyph can place the caret in the previous word.
        selection = blot ? { index: quill.getIndex(blot) + 1, length: 0 } : quill.getSelection() || selection;
        if (!selection) return {};
        const span = !selection.length && descriptionTermAtCursor(quill.getContents().ops, selection.index);
        if (span) selection = { index: span.index, length: span.length };
        const { index, length } = selection;
        const text = quill.getText(index, length).trim();
        if (/\n/.test(text)) return { error: 'Выделите фразу в одном абзаце.' };
        const runs = length ? quill.getContents(index, length).ops : [];
        if (runs.some(op => typeof op.insert !== 'string')) return { error: 'Выберите текст без разделителя.' };
        const ref = runs[0]?.attributes?.descriptionTerm;
        if (runs.some(op => op.attributes?.descriptionTerm !== ref)) return { error: 'Выделите только одну фразу без соседних пояснений.' };
        const range = document.createRange();
        if (text) {
            const [first, left] = quill.getLeaf(index);
            const [last, right] = quill.getLeaf(index + length);
            range.setStart(first.domNode, left);
            range.setEnd(last.domNode, right);
        }
        return {
            text, ref, key: index, range: text ? range : null,
            apply: value => runNovelDescriptionEdit(quill, () => quill.formatText(index, length, 'descriptionTerm', value, 'user')),
            restore: () => { quill.setSelection(index, length, 'silent'); quill.scrollSelectionIntoView?.(); }
        };
    });
}

// Only the selection and undo implementation differ between Quill and the chapter editor.
function setupPhrasePicker(editor, novel, capture) {
    const trigger = editor.querySelector('[data-description-term]');
    const picker = editor.querySelector('[data-description-terms]');
    const find = selector => picker.querySelector(selector);
    const lookup = find('[data-term-lookup]');
    const compose = find('[data-term-compose]');
    const search = find('input[type=search]');
    const results = find('[data-term-results]');
    const status = find('[data-term-status]');
    const clear = find('[data-clear-search]');
    const remove = find('[data-remove-term]');
    const add = find('[data-new-term]');
    const bind = find('[data-bind-term]');
    const note = find('[data-phrase-note]');
    const title = find('[data-new-name]');
    const definition = find('[data-new-definition]');
    const category = find('[data-category]');
    const send = find('[data-send-term]');
    const feedback = find('[data-compose-status]');
    const similar = find('[data-similar]');
    const tabs = [...picker.querySelectorAll('[data-source]')];
    const direct = hasUserPermission('manage_common_glossary');
    const canUseCommon = direct || hasUserPermission('submit_glossary', Boolean(STATE.currentUser?.user_id != null));
    const drafts = new Map();
    const sources = new Map();
    let selection, key, draft, source, chosen, busy = false, confirmed = [], version = 0;
    setupGlossarySuggestions(category, () => novelTermCategories(sources.get('novel')?.terms || []));
    const selectArticle = (term, loading = false) => {
        chosen = term;
        find('[data-term-article]').hidden = !term && !loading;
        find('[data-term-search]').hidden = Boolean(term) || loading;
        find('[data-change-term]').hidden = loading;
        find('[data-article-title]').textContent = loading ? 'Загружаем пояснение…' : term?.term || '';
        find('[data-article-definition]').textContent = term?.definition || '';
        bind.disabled = source !== 'mine' && !term;
        find('[data-note-field]').hidden = !selection.text || (bind.disabled && !loading);
        find('[data-note-error]').textContent = '';
        if (term) draft[source].ref = term.ref;
    };
    function renderResults() {
        clear.hidden = !search.value;
        const entries = sources.get(source);
        const matches = descriptionTermMatches(entries?.terms || [], search.value, draft[source].ref);
        results.innerHTML = matches.slice(0, 60).map(({term}) => `<button type="button" data-term-id="${catalogAttribute(term.ref)}">
            <span class="description-term-result-title">${renderGlossaryTermHeading(term)}</span>
            <small>${escapeHtml([term.category, term.definition].filter(Boolean).join(' · '))}</small></button>`).join('');
        results.scrollTop = 0;
        status.textContent = entries?.error || (!entries ? 'Загружаем глоссарий…' : matches.length > 60 ? 'Первые 60 совпадений. Уточните запрос.' :
            matches.length ? '' : search.value.trim() ? 'Совпадений нет.' : 'В глоссарии пока нет терминов.');
        find('[data-retry-terms]').hidden = !entries?.error;
        add.hidden = !entries?.canAdd;
        add.textContent = source === 'common' && !direct ? 'Предложить термин' : 'Новый термин';
    }
    async function changeSource(next, focus = true) {
        const request = ++version;
        draft.source = source = next;
        const mine = next === 'mine';
        const local = next === 'novel';
        for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.source === next));
        find('[data-library]').hidden = mine;
        find('[data-note-label]').textContent = mine ? 'От переводчика · только здесь' : 'К этой сцене · необязательно';
        if (mine) {
            selectArticle(null);
            if (focus) note.focus({ preventScroll: true });
            return;
        }
        const state = draft[next];
        search.value = state.query;
        const focusOrigin = document.activeElement;
        if (!sources.has(next)) {
            const linked = state.ref && (local ? state.ref.startsWith('novel:') : /^\d+$/.test(state.ref));
            selectArticle(null, Boolean(linked));
            if (!linked) {
                renderResults();
                if (focus) { search.focus(); search.select(); }
            }
            let entries;
            try {
                const response = local ? await apiRequest('getNovelGlossary', { id: novel }, true) : await apiRequest('getCommonGlossary', {}, true);
                if (!response.success) throw new Error(response.error);
                entries = {
                    terms: response.terms.map(term => ({ ...term, local, ref: local ? 'novel:' + term.term_id : String(term.term_id) })),
                    language: response.novel?.language,
                    canAdd: local ? response.can_add_terms : canUseCommon
                };
            } catch (error) {
                entries = { error: error.message || 'Не удалось загрузить глоссарий.' };
            }
            if (request !== version || picker.hidden) return;
            sources.set(next, entries);
        }
        const term = sources.get(next)?.terms?.find(item => item.ref === state.ref);
        selectArticle(term);
        if (!term) renderResults();
        if (focus && document.activeElement === focusOrigin) {
            if (term && selection.text) note.focus({ preventScroll: true });
            else if (!term && document.activeElement !== search) { search.focus({ preventScroll: true }); search.select(); }
        }
    }
    const surface = editor.querySelector('.ql-editor, .chapter-editor-surface');
    trigger.dataset.description = 'Глоссарий';
    function moveReadingLine(shift) {
        if (!shift) return;
        let scroller = picker.parentElement;
        while (scroller && scroller !== document.scrollingElement) {
            if (scroller.scrollHeight > scroller.clientHeight && /^(auto|scroll|overlay)$/.test(getComputedStyle(scroller).overflowY)) break;
            scroller = scroller.parentElement;
        }
        (scroller || window).scrollBy({ top: shift, behavior: 'instant' });
    }
    // Keep the same line in view when a long chapter reflows into two columns.
    function setPanelVisible(visible) {
        const range = selection?.range;
        const chapter = surface.classList.contains('chapter-editor-surface');
        const line = chapter && range && surface.contains(range.startContainer) ? range.getBoundingClientRect() : null;
        picker.hidden = !visible;
        trigger.setAttribute('aria-expanded', String(visible));
        if (window.CSS?.highlights && window.Highlight) {
            CSS.highlights.delete('glossary-phrase');
            if (visible && range) CSS.highlights.set('glossary-phrase', new Highlight(range));
        }
        if (line?.height) moveReadingLine(range.getBoundingClientRect().top - line.top);
        if (visible && !chapter && range) {
            const rect = range.getBoundingClientRect();
            const bounds = surface.getBoundingClientRect();
            if (rect.top < bounds.top || rect.bottom > bounds.bottom) surface.scrollTop += rect.top - bounds.top - 24;
        }
    }
    function closePanel(restore = true) {
        if (picker.hidden) return;
        version++;
        setPanelVisible(false);
        sources.clear();
        if (restore) {
            if (selection.restore) selection.restore();
            else trigger.focus({ preventScroll: true });
        }
    }
    function openPanel(focus, mark = null) {
        if (busy) return;
        const next = capture(mark);
        if (mark && next.ref !== mark.dataset.glossaryTerm) return;
        if (next.error) {
            closePanel(false);
            if (focus) showToast(next.error, 'warning');
            return;
        }
        const original = window.NovelDescription.readPhraseReference(next.ref);
        const ref = original?.ref || '';
        const text = next.text || '';
        const nextKey = JSON.stringify([next.key, text, next.ref]);
        selection = next;
        if (!picker.hidden && key === nextKey) return;
        key = nextKey;
        draft = drafts.get(key) || {
            source: ref.startsWith('novel:') ? 'novel' : ref || !text ? 'common' : 'mine',
            novel: { query: text, ref: ref.startsWith('novel:') ? ref : '' },
            common: { query: text, ref: ref.startsWith('novel:') ? '' : ref }, note: original?.note || ''
        };
        drafts.set(key, draft);
        tabs[0].disabled = !text;
        tabs[1].disabled = !novel;
        remove.hidden = !selection.ref;
        bind.hidden = !text;
        note.value = draft.note;
        find('[data-description-selection]').textContent = text || 'Выделите слово или фразу в тексте';
        lookup.hidden = false;
        compose.hidden = true;
        picker.scrollTop = 0;
        setPanelVisible(true);
        changeSource(draft.source, focus);
        if (ref.startsWith('request:')) find('[data-note-error]').textContent = 'Статья на рассмотрении. Можно выбрать другую или убрать привязку.';
        if ((focus || mark) && !surface.classList.contains('chapter-editor-surface')) picker.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        if (selection.range && surface.classList.contains('chapter-editor-surface') && getComputedStyle(picker).bottom !== 'auto') {
            const overlap = selection.range.getBoundingClientRect().bottom - picker.getBoundingClientRect().top + 14;
            if (overlap > 0) moveReadingLine(overlap);
        }
    }
    trigger.addEventListener('mousedown', event => event.preventDefault());
    trigger.addEventListener('click', () => {
        if (picker.hidden) openPanel(true);
        else if (!busy) closePanel();
    });
    // Follow another selection without stealing focus from the text or losing a draft.
    const followSelection = () => {
        if (!picker.hidden && surface.contains(document.activeElement)) openPanel(false);
    };
    let pendingSelection;
    surface.addEventListener('pointerup', () => {
        if (!picker.hidden) pendingSelection = requestAnimationFrame(followSelection);
    });
    surface.addEventListener('click', event => {
        const mark = event.target.closest('.novel-description-term[data-glossary-term]');
        if (!mark || event.defaultPrevented || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
        const selected = window.getSelection();
        if (!selected.isCollapsed && surface.contains(selected.anchorNode)) return;
        cancelAnimationFrame(pendingSelection);
        openPanel(false, mark);
    });
    surface.addEventListener('keyup', event => {
        if (['Shift', 'Home', 'End'].includes(event.key) || event.key.startsWith('Arrow')) followSelection();
    });
    surface.addEventListener('input', () => closePanel(false));
    editor.addEventListener('click', event => {
        if (event.target.closest('[data-description-mode], #chapter-preview-toggle, [data-editor-action], .novel-editor-description-tools')) closePanel(false);
    }, true);
    editor.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || event.defaultPrevented || picker.hidden) return;
        event.preventDefault();
        event.stopPropagation();
        if (!busy) closePanel();
    });
    picker.addEventListener('input', event => event.stopPropagation());
    picker.addEventListener('keydown', event => {
        if (event.key === 'Escape') return;
        event.stopPropagation();
        if (event.isComposing || event.defaultPrevented || event.key !== 'Enter' || !event.target.matches('input')) return;
        event.preventDefault();
        if (event.target === search && results.childElementCount === 1) results.firstElementChild.click();
    });
    find('[data-close-picker]').onclick = () => { if (!busy) closePanel(); };
    for (const tab of tabs) tab.onclick = () => changeSource(tab.dataset.source);
    note.oninput = () => { draft.note = note.value; find('[data-note-error]').textContent = ''; };
    find('[data-retry-terms]').onclick = () => { sources.delete(source); changeSource(source); };
    clear.onclick = () => { search.value = ''; search.oninput(); search.focus(); };
    search.oninput = () => {
        draft[source].ref = '';
        draft[source].query = search.value;
        renderResults();
    };
    results.onclick = event => {
        const button = event.target.closest('[data-term-id]');
        if (!button) return;
        selectArticle(sources.get(source).terms.find(term => term.ref === button.dataset.termId));
        if (selection.text) note.focus();
    };
    find('[data-change-term]').onclick = () => {
        draft[source].ref = '';
        selectArticle(null);
        renderResults();
        search.focus(); search.select();
    };
    function apply(ref) {
        if (selection.text) selection.apply(ref === false ? false : window.NovelDescription.phraseReference(ref, note.value));
        drafts.delete(key);
        closePanel();
    }
    bind.onclick = () => {
        if (source === 'mine' && !note.value.trim()) {
            find('[data-note-error]').textContent = 'Напишите пояснение к фразе.';
            note.focus();
        } else if (source === 'mine' || chosen) apply(chosen?.ref || '');
    };
    remove.onclick = () => apply(false);
    function resetDuplicates() {
        confirmed = [];
        similar.replaceChildren();
        send.textContent = source === 'common' && !direct ? 'Отправить заявку' : selection.text ? 'Создать и привязать' : 'Создать термин';
    }
    add.onclick = () => {
        lookup.hidden = true; compose.hidden = false;
        const local = source === 'novel';
        const entry = draft[source].newTerm ??= { id: crypto.randomUUID(), name: (search.value.trim() || selection.text || '').slice(0, 160), text: '', category: '' };
        title.value = entry.name;
        definition.value = entry.text;
        category.value = entry.category;
        find('[data-category-field]').hidden = !local;
        find('[data-target-note]').textContent = local ? 'В глоссарий новеллы' : direct ? 'В общий глоссарий' : 'Пояснение появится после одобрения заявки.';
        feedback.textContent = '';
        resetDuplicates();
        title.focus(); title.select();
    };
    compose.oninput = () => {
        Object.assign(draft[source].newTerm, { name: title.value, text: definition.value, category: category.value });
        resetDuplicates();
    };
    find('[data-term-back]').onclick = () => { compose.hidden = true; lookup.hidden = false; search.focus(); };
    send.onclick = async () => {
        if (busy) return;
        if (!title.value.trim() || !definition.value.trim()) {
            feedback.textContent = 'Заполните название и пояснение.';
            (title.value.trim() ? definition : title).focus(); return;
        }
        busy = true;
        const controls = [...compose.querySelectorAll('input,textarea,button')];
        controls.forEach(control => { control.disabled = true; });
        const local = source === 'novel';
        const proposed = !local && !direct;
        const draftId = draft[source].newTerm.id;
        const pendingVersion = version;
        feedback.textContent = proposed ? 'Отправляем заявку…' : 'Сохраняем термин…';
        try {
            const action = local ? 'addNovelGlossaryTerm' : proposed ? 'submitGlossaryRequest' : 'saveCommonGlossaryTerm';
            const data = { term: title.value.trim(), definition: definition.value.trim(),
                original_language: editor.closest('form')?.querySelector('[name="language"]')?.value || editor.dataset.language || sources.get(source)?.language || '' };
            const response = await apiPostRequest(action, { ...data, ...(local ? { id: novel, term_id: draftId, category: category.value.trim() } :
                proposed ? { request_id: draftId } : { confirmed_duplicate_ids: confirmed }) });
            if (pendingVersion !== version || !editor.isConnected) {
                if (response.success) drafts.delete(key);
                showToast(response.success ? 'Термин отправлен без привязки. Выделение изменилось.' : response.error, 'warning');
                return;
            }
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

function setupNovelEditorNumbers(form) {
    const year = form.elements.namedItem('year');
    const notify = input => input.dispatchEvent(new Event('input', { bubbles: true }));
    let firstPointerClick = false;

    function step(input, direction) {
        const previous = input.value;
        if (input === year) {
            const current = Number(input.value) || Number(input.defaultValue) || new Date().getFullYear();
            input.value = String(Math.min(9999, Math.max(1, current + direction)));
        } else if (direction > 0) input.stepUp();
        else input.stepDown();
        if (input.value !== previous) notify(input);
    }

    year.addEventListener('pointerdown', event => {
        firstPointerClick = event.button === 0 && document.activeElement !== year;
    });
    year.addEventListener('pointercancel', () => { firstPointerClick = false; });
    year.addEventListener('focus', () => year.select());
    year.addEventListener('click', () => {
        if (firstPointerClick) year.select();
        firstPointerClick = false;
    });
    year.addEventListener('input', () => {
        const position = year.selectionStart;
        const clean = year.value.replace(/[^0-9]/g, '').slice(0, 4);
        if (clean !== year.value) {
            const nextPosition = year.value.slice(0, position).replace(/[^0-9]/g, '').length;
            year.value = clean;
            year.setSelectionRange(nextPosition, nextPosition);
        }
    });
    year.addEventListener('blur', () => {
        firstPointerClick = false;
        if (!year.value && year.hasAttribute('data-default-year')) {
            year.value = year.defaultValue;
            notify(year);
        }
    });
    year.addEventListener('keydown', event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        step(year, event.key === 'ArrowUp' ? 1 : -1);
    });

    for (const button of form.querySelectorAll('[data-number-step]')) {
        // Keep the caret in the field when stepping with the mouse.
        button.addEventListener('mousedown', event => event.preventDefault());
        button.addEventListener('click', () => step(button.closest('.novel-editor-number').querySelector('input'),
            Number(button.dataset.numberStep)));
    }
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
    const number = (id, name, label, value, isYear = false) => `<div class="form-group">
        <label for="${id}">${label}</label>
        <div class="novel-editor-number">
            <input id="${id}" name="${name}" value="${catalogAttribute(value ?? '')}" inputmode="numeric" class="form-input"
                ${isYear ? `type="text" maxlength="4" pattern="[1-9][0-9]{0,3}"${isEdit ? '' : ' data-default-year'}` : 'type="number" min="0" step="1"'}>
            <span class="novel-editor-number-steps">
                <button type="button" tabindex="-1" data-number-step="1" aria-label="${label}: увеличить" aria-controls="${id}">${renderUiIcon('chevron-down')}</button>
                <button type="button" tabindex="-1" data-number-step="-1" aria-label="${label}: уменьшить" aria-controls="${id}">${renderUiIcon('chevron-down')}</button>
            </span>
        </div>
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
            ${number('novel-year', 'year', 'Год', isEdit ? novel.year : new Date().getFullYear(), true)}
            ${select('original-status', 'original_status', 'Статус оригинала', statuses)}
            ${select('translation-status', 'translation_status', 'Статус перевода', statuses)}
            ${number('original-chapter-count', 'original_chapter_count', 'Глав в оригинале', novel.original_chapter_count)}
            ${number('original-word-count', 'original_word_count', 'Слов в оригинале', novel.original_word_count)}
        </div>
    </fieldset>
    <fieldset class="novel-editor-property-group">
        <legend>Содержание</legend>
        <label class="novel-adult-opt"><input type="checkbox" name="adult_content" ${novel.adult_content === true ? 'checked' : ''}> <span>18+ · Предупреждение о содержании</span></label>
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
        hideDescriptionTooltip();
    });
    map.addEventListener('change', syncTags);
    syncTags();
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
                map.dispatchEvent(new Event('change', { bubbles: true }));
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

function renderNovelEditorCover() {
    return `<section class="novel-editor-card-cover" aria-labelledby="novel-editor-cover-heading">
        <div class="cover-set-heading">
            <h2 id="novel-editor-cover-heading">Обложки</h2>
            <button type="button" class="btn btn-ghost btn-sm" id="reset-cover-choice" hidden>Сбросить</button>
        </div>
        <div class="novel-editor-cover-layout">
            <div class="novel-editor-cover-frame">
                <img id="cover-preview-image" alt="Предпросмотр обложки" hidden>
                <div data-cover-placeholder></div>
            </div>
            <div class="cover-set-body">
                <div class="cover-set-actions">
                    <input type="file" id="cover-file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden>
                    <button type="button" class="btn btn-secondary btn-sm" data-pick-covers>${renderUiIcon('plus')} Добавить файлы</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-cover-link aria-expanded="false" aria-controls="cover-link-field">${renderUiIcon('link')} По ссылке</button>
                </div>
                <div id="cover-link-field" hidden>
                    <input type="url" id="cover-url" name="cover_url" class="form-input" aria-label="Ссылка на обложку" placeholder="https://">
                    <button type="button" class="btn btn-secondary btn-sm" data-add-link aria-label="Добавить обложку по ссылке">${renderUiIcon('plus')}</button>
                </div>
                <div class="cover-set-strip" role="group" aria-label="Выбор обложки"></div>
                <div class="cover-set-actions" data-cover-selection hidden>
                    <span data-main-label>${renderUiIcon('check')} Основная</span>
                    <button type="button" class="btn btn-ghost btn-sm" data-make-main>Сделать основной</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-remove-cover>Убрать</button>
                </div>
                <small class="form-help">До 12 обложек по 10 МБ. В каталоге видна только основная.</small>
                <p class="form-help" role="status" data-cover-status></p>
            </div>
        </div>
    </section>`;
}

let activeNovelDraftKey = null;
let reloadNovelDraftUrl = globalThis.performance?.getEntriesByType?.('navigation')?.[0]?.type === 'reload'
    ? location.pathname + location.search : null;

function setupNovelEditorDraft(form, userId, isEdit, novel) {
    const id = form.elements.namedItem('novel_id').value || 'new';
    const key = userId == null ? null : `novel-editor:draft:v1:${userId}:${id}`;
    const button = form.querySelector('button[type="submit"]');
    const status = form.querySelector('[data-novel-draft-status]');
    const controls = Array.from(form.querySelectorAll('input, textarea, select')).filter(field =>
        field.id !== 'novel-description' && field.type !== 'file' &&
        (field.closest('#novel-editor-panel-details, #novel-editor-panel-properties') &&
         (field.name || ['alt-title-input', 'novel-author-search'].includes(field.id) || field.closest('#tags-container')) ||
         !isEdit && ['access_type', 'is_personal'].includes(field.name)));
    const controlKey = field => JSON.stringify([field.id || field.name,
        field.matches('input[type="radio"], #tags-container input') ? field.value : null]);
    const isCheck = field => field.matches('input[type="radio"], input[type="checkbox"]');
    const read = field => isCheck(field) ? field.checked : field.value;
    const initial = new Map(controls.map(field => [controlKey(field), read(field)]));
    const description = form.elements.namedItem('description');
    const canonical = value => window.NovelDescription.writeNovelDescription(window.NovelDescription.readNovelDescription(value));
    const initialDescription = canonical(description.value);
    let restored, closed = false;
    const route = readPageRoute(new URLSearchParams(location.search));
    const mayRestore = activeNovelDraftKey === key ||
        (reloadNovelDraftUrl === location.pathname + location.search && isNovelEditorPage(route.page));
    activeNovelDraftKey = key;
    reloadNovelDraftUrl = null;
    form.novelDraftRoute = { page: route.page, id: String(route.params.id || '') };
    try {
        if (key && mayRestore) restored = JSON.parse(sessionStorage.getItem(key));
        else if (key) sessionStorage.removeItem(key);
    } catch {}
    for (const field of controls) {
        const previous = restored?.fields?.[controlKey(field)];
        if (typeof previous !== typeof read(field)) continue;
        if (isCheck(field)) field.checked = previous;
        else field.value = previous;
    }
    const plain = form.querySelector('#novel-description');
    plain.value = window.NovelDescription.novelDescriptionText(description.value);
    const covers = setupNovelEditorCover(isEdit, novel, restored, refresh);
    function collect() {
        const fields = {};
        for (const field of controls) {
            const name = controlKey(field);
            if (name === controlKey(description) ? canonical(field.value) !== initialDescription :
                read(field) !== initial.get(name)) fields[name] = read(field);
        }
        // A newly created tag is not in the initial set of controls.
        for (const tag of form.querySelectorAll('#tags-container input:checked')) {
            const name = controlKey(tag);
            if (!initial.has(name)) fields[name] = true;
        }
        return { fields, covers: covers.draft() };
    }
    function refresh() {
        if (closed) return;
        const draft = collect();
        const changes = Object.keys(draft.fields);
        const dirty = changes.some(key => key !== controlKey(form.querySelector('#alt-title-input'))) || !!draft.covers;
        button.disabled = (isEdit && !dirty) || covers.blocked();
        try {
            if (key) {
                if (changes.length || draft.covers) sessionStorage.setItem(key, JSON.stringify(draft));
                else sessionStorage.removeItem(key);
            }
            status.textContent = covers.hasFiles() ? 'После перезагрузки выберите файлы заново.'
                : (changes.length || draft.covers) && key ? 'Черновик сохранится при перезагрузке' : '';
        } catch {
            status.textContent = 'Браузер не смог сохранить черновик.';
        }
    }
    form.addEventListener('input', refresh);
    form.addEventListener('change', refresh);
    form.addEventListener('click', () => queueMicrotask(refresh));
    form.canSubmitNovelDraft = () => !button.disabled;
    form.clearNovelDraft = () => {
        closed = true;
        if (activeNovelDraftKey === key) activeNovelDraftKey = null;
        try { if (key) sessionStorage.removeItem(key); } catch {}
    };
    refresh();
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

function renderNovelEditorAccess(novel, { canChangeVisibility, canChoosePersonal, isEdit, team, directPublish }) {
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
        ${isEdit ? '<p class="novel-visibility-status" data-visibility-status role="status">Выбор сохраняется сразу.</p><div class="novel-publication-state" data-publication-state hidden></div>'
            : directPublish ? '' : '<p class="form-help">После сохранения карточка уйдёт на проверку. До одобрения новеллу не увидят читатели. Приватный доступ сохранится и после проверки.</p>'}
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
    const box = container.querySelector('[data-publication-state]');
    const intent = new URLSearchParams(location.search).get('publication');
    let desired = ['public', 'link_only', 'private'].includes(intent) ? intent : (saved || 'private');
    let pub = null, canBypass = false, needsReview = false, busy = false, loaded = false, checking = false;
    const labels = { draft: 'Черновик', pending: 'На проверке', revise: 'На доработке', rejected: 'Отклонено', withdrawn: 'Отозвано', approved: 'Одобрено' };
    function drawPublication() {
        if (!box || !container.contains(box)) return;
        const selected = pub?.status === 'pending' ? pub.access_type : desired;
        box.hidden = !needsReview && !pub;
        if (box.hidden) return;
        box.innerHTML = `<p><strong>Проверка новеллы · ${labels[pub?.status] || 'Черновик'}</strong></p>
            ${pub?.reason ? `<p class="form-help">${escapeHtml(pub.reason)}</p>` : ''}
            ${needsReview ? `<p class="form-help">${pub?.status === 'pending'
                ? 'Отправленная версия не меняется. Чтобы передать новые правки, сначала отзови заявку.'
                : 'На проверку отправится последняя сохранённая карточка. Не забудь сначала сохранить правки.'}</p>
                <p class="form-help">Видимость после одобрения: ${escapeHtml(getAccessLabel(selected))}.</p>
                <button type="button" class="btn btn-secondary" data-publication-action${busy ? ' disabled' : ''}>${pub?.status === 'pending'
                    ? 'Отозвать заявку' : canBypass ? (desired === 'private' ? 'Оставить приватной' : 'Опубликовать сохранённую версию') : 'Отправить на проверку'}</button>` : ''}`;
    }
    async function loadPublication() {
        if (loaded || checking || novel.access_type !== 'private') return;
        checking = true;
        try {
            const result = await apiRequest('getNovelPublication', { novel_id: novel.novel_id }, true);
            if (!result?.success) {
                if (result?.code === 'PUBLICATION_SCHEMA_REQUIRED') status.textContent = result.error;
                return;
            }
            loaded = true;
            pub = result.publication;
            canBypass = result.can_bypass;
            needsReview = result.needs_review;
            if (!intent && ['public', 'link_only', 'private'].includes(pub?.access_type)) desired = pub.access_type;
            if (needsReview) {
                choices.value = pub?.status === 'pending' ? pub.access_type : desired;
                status.textContent = 'Читателям пока недоступна. Здесь можно выбрать будущую видимость.';
            }
            drawPublication();
        } catch { /* The access change endpoint still enforces the publication gate. */ }
        finally { checking = false; }
    }
    container.querySelector('#novel-editor-panel-access')?.addEventListener('novel-editor-open', loadPublication);
    box?.addEventListener('click', async event => {
        if (!event.target.closest('[data-publication-action]') || busy || !needsReview) return;
        const withdrawing = pub?.status === 'pending';
        busy = true;
        if (withdrawing) status.textContent = 'Отзываем заявку…';
        else status.textContent = canBypass ? 'Публикуем…' : 'Отправляем заявку…';
        drawPublication();
        try {
            const result = await apiPostRequest(withdrawing ? 'withdrawNovelPublication' : 'submitNovelPublication', {
                novel_id: novel.novel_id,
                ...(withdrawing ? {submission_id: pub.submission_id} : {access_type: desired})
            });
            if (!result?.success) throw new Error(result?.error || 'Не удалось изменить статус публикации.');
            pub = result.publication;
            if (pub?.status === 'approved') {
                saved = pub.access_type;
                choices.value = saved;
                needsReview = false;
            }
            status.dataset.state = 'saved';
            status.textContent = withdrawing ? 'Заявка отозвана.' : pub?.status === 'approved' ? (saved === 'private' ? 'Новелла остаётся приватной.' : 'Новелла опубликована.') : 'Заявка отправлена. Новелла пока скрыта от читателей.';
            clearCache();
            if (STATE.initialDataScope === 'full') STATE.initialDataScope = 'session';
        } catch (error) {
            status.dataset.state = 'error';
            status.textContent = error.message;
        } finally {
            busy = false;
            drawPublication();
            box.querySelector('[data-publication-action]')?.focus({preventScroll:true});
        }
    });

    fieldset.addEventListener('change', async event => {
        const value = event.target.value;
        if (fieldset.disabled || busy) return;
        if (needsReview) {
            if (pub?.status === 'pending') choices.value = pub.access_type;
            else desired = value;
            status.textContent = 'Фактический доступ не изменился: новелла пока скрыта.';
            drawPublication();
            return;
        }
        if (value === saved) return;
        fieldset.disabled = true;
        status.dataset.state = 'pending';
        status.textContent = 'Сохраняем видимость…';
        try {
            const response = await apiPostRequest('setNovelVisibility', { novel_id: novel.novel_id, access_type: value });
            if (!response.success) throw Object.assign(new Error(response.error || 'Не удалось сохранить видимость.'), {code:response.code});
            saved = value;
            status.dataset.state = 'saved';
            status.textContent = 'Видимость сохранена.';
            clearCache();
            if (STATE.initialDataScope === 'full') STATE.initialDataScope = 'session';
        } catch (error) {
            choices.value = saved;
            if (error.code === 'PUBLICATION_REVIEW_REQUIRED') {
                desired = value;
                needsReview = true;
                choices.value = value;
                status.textContent = 'Сначала нужно отправить сохранённую карточку на проверку.';
                drawPublication();
                void loadPublication();
            } else {
                status.dataset.state = 'error';
                status.textContent = error.message;
            }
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
    container.querySelector('.novel-editor-bottom-nav')?.addEventListener('click', event => {
        const shortcut = event.target.closest('[data-novel-editor-jump]');
        const tab = tabs.find(item => shortcut && item.getAttribute('aria-controls') === shortcut.getAttribute('aria-controls'));
        if (!tab) return;
        activateNovelEditorTab(tab);
        const panel = container.querySelector('#' + tab.getAttribute('aria-controls'));
        panel.focus({ preventScroll: true });
        panel.scrollIntoView({ block: 'start', inline: 'nearest' });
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
    const panelId = tab.getAttribute('aria-controls');
    tab.closest('.novel-editor-page').querySelectorAll('[data-novel-editor-jump]').forEach(button => {
        if (button.getAttribute('aria-controls') === panelId) button.setAttribute('aria-current', 'true');
        else button.removeAttribute('aria-current');
    });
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

function setupNovelEditorCover(isEdit, novel, restored, refresh) {
    const url = document.getElementById('cover-url');
    const file = document.getElementById('cover-file');
    const form = url.form;
    const find = selector => form.querySelector(selector);
    const image = find('#cover-preview-image');
    const previewFrame = image.parentElement;
    const placeholder = find('[data-cover-placeholder]');
    const status = find('[data-cover-status]');
    const reset = find('#reset-cover-choice');
    const strip = find('.cover-set-strip');
    const pick = find('[data-pick-covers]');
    const link = find('[data-cover-link]');
    const original = novelCoverUrls(novel);
    const initial = () => original.map(url => ({ url }));
    let items = initial(), selected = 0, busy = false;
    let previewTimer, previewTimeout, linkPreview = null, selectedImageFailed = false;
    const saved = restored?.covers;
    if (saved && JSON.stringify(saved.original) === JSON.stringify(original)) items = saved.items;

    const emptyCover = `${renderUiIcon('image')}<span>Без обложки</span>`;
    if (isEdit) {
        const fields = ['title', 'era', 'perspective', 'orientation'];
        function refreshBinding() {
            const novel = Object.fromEntries(fields.map(name => [name, form.elements.namedItem(name)?.value || '']));
            placeholder.innerHTML = novel.title.trim() ? renderNovelCoverPlaceholder(novel) : emptyCover;
        }
        for (const name of fields) {
            form.elements.namedItem(name)?.addEventListener(name === 'title' ? 'input' : 'change', refreshBinding);
        }
        refreshBinding();
    } else {
        placeholder.innerHTML = emptyCover;
    }

    function draft() {
        if (items.length === original.length && items.every((item, i) => item.url === original[i])) return null;
        return { original, items: items.map(({ base64, ...source }) => source) };
    }
    const missing = () => items.find(item => item.name && !item.base64);
    const source = item => item?.base64 || item?.url || item?.link;
    function syncCoverFrame() {
        const showingLink = linkPreview && !linkPreview.hidden;
        image.hidden = !!showingLink || !image.hasAttribute('src') || selectedImageFailed;
        placeholder.hidden = !!showingLink || !image.hidden;
    }
    function selectedCoverStatus() {
        const missingFile = missing();
        return missingFile ? 'Выберите заново файл «' + missingFile.name + '» или уберите его.'
            : selectedImageFailed ? 'Не удалось открыть изображение для предпросмотра.' : '';
    }
    function clearLinkPreview() {
        clearTimeout(previewTimer);
        clearTimeout(previewTimeout);
        if (linkPreview) {
            const previous = linkPreview;
            linkPreview = null;
            previous.removeAttribute('src');
            previous.remove();
        }
        syncCoverFrame();
    }
    function draw(focus = false) {
        clearLinkPreview();
        const src = source(items[selected]);
        if ((src || null) !== image.getAttribute('src')) {
            selectedImageFailed = false;
            if (src) image.src = src;
            else image.removeAttribute('src');
        }
        syncCoverFrame();
        reset.hidden = !draft() && !url.value;
        find('[data-cover-selection]').hidden = !items.length;
        find('[data-main-label]').hidden = selected !== 0;
        find('[data-make-main]').hidden = selected === 0;
        const buttons = items.map((item, i) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('aria-pressed', String(i === selected));
            button.setAttribute('aria-label', i ? 'Обложка ' + (i + 1) : 'Основная обложка');
            if (source(item)) {
                const thumb = new Image();
                thumb.src = source(item);
                thumb.alt = '';
                button.append(thumb);
            } else button.innerHTML = renderUiIcon('image');
            if (!i) button.insertAdjacentHTML('beforeend', renderUiIcon('check'));
            button.addEventListener('click', () => { selected = i; draw(true); });
            return button;
        });
        strip.replaceChildren(...buttons);
        const active = buttons[selected];
        if (focus) (active || pick).focus({ preventScroll: true });
        if (active) {
            const offset = active.getBoundingClientRect().left - strip.getBoundingClientRect().left;
            if (offset < 0 || offset + active.offsetWidth > strip.clientWidth) {
                strip.scrollLeft += offset - (strip.clientWidth - active.offsetWidth) / 2;
            }
        }
        status.textContent = selectedCoverStatus();
    }
    image.addEventListener('load', () => {
        if (!selectedImageFailed || !image.naturalWidth) return;
        selectedImageFailed = false;
        syncCoverFrame();
        if (!linkPreview) status.textContent = selectedCoverStatus();
    });
    image.addEventListener('error', () => {
        if (!image.hasAttribute('src') || !image.complete || image.naturalWidth) return;
        selectedImageFailed = true;
        syncCoverFrame();
        if (!linkPreview) status.textContent = selectedCoverStatus();
    });
    function coverLinkAddress() {
        const address = url.value.trim();
        if (!/^https?:\/\//i.test(address) || url.validity.typeMismatch) return '';
        try {
            const parsed = new URL(address);
            return parsed.username || parsed.password ? '' : address;
        } catch { return ''; }
    }
    function queueLinkPreview() {
        clearLinkPreview();
        status.textContent = selectedCoverStatus();
        const address = coverLinkAddress();
        if (!address || url.parentElement.hidden) return;
        previewTimer = setTimeout(() => {
            if (!form.isConnected || url.parentElement.hidden || coverLinkAddress() !== address) return;
            const candidate = new Image();
            linkPreview = candidate;
            candidate.alt = 'Предпросмотр обложки по ссылке';
            candidate.referrerPolicy = 'no-referrer';
            candidate.hidden = true;
            const current = () => linkPreview === candidate && form.isConnected &&
                !url.parentElement.hidden && coverLinkAddress() === address;
            const failed = () => {
                if (!current()) return;
                clearLinkPreview();
                status.textContent = 'Не удалось показать обложку по ссылке. Проверьте прямой адрес изображения.';
            };
            candidate.addEventListener('load', () => {
                if (!current()) return;
                clearTimeout(previewTimeout);
                candidate.hidden = false;
                syncCoverFrame();
                status.textContent = 'Предпросмотр по ссылке. Нажмите «+», чтобы добавить обложку.';
            }, { once: true });
            candidate.addEventListener('error', failed, { once: true });
            previewFrame.append(candidate);
            status.textContent = 'Загружаем предпросмотр…';
            previewTimeout = setTimeout(failed, 10000);
            candidate.src = address;
        }, 320);
    }
    function setLink(open) {
        find('#cover-link-field').hidden = !open;
        link.setAttribute('aria-expanded', String(open));
        if (!open) url.value = '';
    }
    link.addEventListener('click', () => {
        setLink(find('#cover-link-field').hidden);
        if (!url.parentElement.hidden) url.focus();
        draw();
    });
    function addLink() {
        const address = coverLinkAddress();
        if (!address) throw new Error('Проверьте ссылку на изображение.');
        if (items.some(item => (item.link || item.url) === address)) throw new Error('Эта обложка уже добавлена.');
        if (items.length >= 12) throw new Error('Можно добавить до 12 обложек.');
        selected = items.push({ link: address }) - 1;
        url.value = '';
        draw();
        refresh();
    }
    function acceptLink() {
        try { addLink(); } catch (error) { status.textContent = error.message; }
        url.focus();
    }
    find('[data-add-link]').addEventListener('click', acceptLink);
    url.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); acceptLink(); }
    });
    url.addEventListener('input', () => {
        reset.hidden = !draft() && !url.value;
        queueLinkPreview();
    });
    pick.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
        const files = [...file.files];
        file.value = '';
        if (!files.length || busy) return;
        clearLinkPreview();
        busy = pick.disabled = true;
        find('.novel-editor-card-cover').inert = true;
        refresh();
        status.textContent = 'Подготавливаем обложки…';
        try {
            const next = items.slice();
            let index = selected;
            for (const f of files) {
                const replace = next.findIndex(item => item.name === f.name && !item.base64);
                if (replace < 0 && next.length >= 12) throw new Error('Можно добавить до 12 обложек.');
                const base64 = await fileToBase64(f, 800, 0.85);
                if (next.some(item => item.base64 === base64)) throw new Error('Обложка «' + f.name + '» уже добавлена.');
                index = replace < 0 ? next.length : replace;
                next[index] = { name: f.name, base64 };
            }
            selected = items.length ? index : 0;
            items = next;
            draw();
        } catch (error) {
            status.textContent = error.message;
        } finally {
            busy = pick.disabled = false;
            find('.novel-editor-card-cover').inert = false;
            refresh();
        }
    });
    find('[data-make-main]').addEventListener('click', () => {
        items.unshift(...items.splice(selected, 1));
        selected = 0;
        draw(true);
    });
    find('[data-remove-cover]').addEventListener('click', () => {
        items.splice(selected, 1);
        selected = Math.max(0, Math.min(items.length - 1, selected));
        draw(true);
    });
    reset.addEventListener('click', () => {
        items = initial();
        selected = 0;
        setLink(false);
        draw();
        pick.focus();
    });
    form.prepareCovers = async () => {
        if (url.value.trim()) addLink();
        if (!draft()) return {};
        const covers = [];
        for (const [i, item] of items.entries()) {
            if (item.link && !item.base64) {
                updateProgress(20 + Math.floor(35 * i / items.length), 'Загружаем обложку ' + (i + 1) + '…');
                try { item.base64 = await fileToBase64(await loadCoverFromUrl(item.link), 800, 0.85); }
                catch (error) { selected = i; draw(); throw new Error('№ ' + (i + 1) + '. ' + error.message); }
            }
            covers.push(item.url ? { url: item.url } : { base64: item.base64 });
        }
        return { covers, original_cover_urls: original };
    };
    setLink(!!url.value);
    draw();
    if (url.value) queueLinkPreview();
    if (restored?.coverFile) status.textContent = 'Выберите файл обложки заново.';
    return { draft, blocked: () => busy || !!missing(), hasFiles: () => items.some(item => item.name) };
}

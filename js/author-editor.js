const authorProfileDrafts = new Map();

function openAuthorSettings({ author, authorNovels, seriesRoot, loadSeries, trigger, tab, canEditProfile, canEditSeries, canOpenProfile, canOpenSeries, onProfileSaved, onSeriesSaved, onArchive }) {
    const host = seriesRoot.closest('.author-page, .admin-author-record');
    const draftKey = `${STATE.currentUser?.user_id}:${author.id}`;
    const previous = host.querySelector('#author-settings');
    if (previous?.open) return;
    if (previous?.dataset.authorId === String(author.id) && previous.dataset.entryTab === tab) {
        previous.showModal();
        previous.dispatchEvent(new Event('author-settings-resume'));
        return;
    }
    previous?.remove();
    const attr = catalogAttribute;
    const avatar = getAuthorWebUrl(author.avatar_url);
    const dialog = document.createElement('dialog');
    dialog.className = 'author-settings';
    dialog.id = 'author-settings';
    dialog.dataset.entryTab = tab;
    dialog.dataset.authorId = String(author.id);
    dialog.setAttribute('aria-label', 'Настройки автора');
    const automaticSpelling = !author.pinyin_override ? author.pinyin || '' : '';
    let pinyinEdited = false;
    dialog.innerHTML = `
        <header class="author-settings-header">
            <div class="author-settings-tabs" role="tablist" aria-label="Настройки автора">
                <button type="button" id="author-settings-profile-tab" role="tab" aria-selected="true" aria-controls="author-settings-profile-panel" ${canOpenProfile ? '' : 'hidden'}>Профиль</button>
                <button type="button" id="author-settings-series-tab" role="tab" aria-selected="false" aria-controls="author-settings-series-panel" tabindex="-1" ${canOpenSeries ? '' : 'hidden'}>Серии</button>
            </div>
            <button type="button" class="profile-icon-action" data-close aria-label="Закрыть">${renderUiIcon('close')}</button>
        </header>
        <div id="author-settings-profile-panel" role="tabpanel" aria-labelledby="author-settings-profile-tab">
            <form class="author-settings-profile">
                <div class="author-profile-fields">
                <div class="author-edit-identity">
                    <div class="author-edit-photo">
                        <button type="button" class="author-avatar-picker" data-avatar-picker aria-label="Выбрать аватар">
                            <span class="author-avatar-picker-empty">${renderUiIcon('login')}</span>
                            <img data-avatar-preview ${avatar ? `src="${attr(avatar)}"` : 'hidden'} alt="">
                        </button>
                        <input id="author-edit-avatar" name="avatar" type="file" accept="image/jpeg,image/png,image/gif,image/webp" hidden>
                        ${avatar ? '<label class="author-remove-avatar"><input type="checkbox" name="remove_avatar"> Убрать фото</label>' : ''}
                    </div>
                    <div class="author-edit-identity-fields">
                        <div class="form-group"><label for="author-edit-name">Имя</label><input class="form-input" id="author-edit-name" name="name" maxlength="200" value="${attr(author.name)}" required></div>
                        <div class="form-group"><label for="author-edit-pinyin">Имя латиницей</label>
                            <input class="form-input" id="author-edit-pinyin" name="pinyin" maxlength="200" spellcheck="false" autocomplete="off" value="${attr(author.pinyin_override || automaticSpelling)}">
                        </div>
                    </div>
                </div>
                <fieldset class="author-alias-editor">
                    <legend>Другие имена</legend>
                    <div class="author-alias-rows" data-alias-rows></div>
                    <button class="author-alias-add" type="button" data-add-alias>${renderUiIcon('plus')}Добавить другое имя</button>
                </fieldset>
                <div class="form-group"><label for="author-edit-bio">Описание</label><textarea class="form-input" id="author-edit-bio" name="bio" maxlength="3000" rows="3">${escapeHtml(author.bio || '')}</textarea></div>
                <div class="form-group"><label for="author-edit-url">Официальная ссылка</label><input class="form-input" id="author-edit-url" name="official_url" type="url" autocomplete="off" spellcheck="false" maxlength="2048" value="${attr(author.official_url)}" placeholder="https://"></div>
                </div>
                <div class="author-form-actions author-profile-actions">
                    <p class="text-muted" role="status" data-profile-status>${author.profile_edit_available === false ? 'Сохранение станет доступно после обновления базы данных.' : ''}</p>
                    ${onArchive ? '<button type="button" class="author-profile-archive" data-author-archive aria-haspopup="dialog">'+renderUiIcon('trash')+'В корзину</button>' : ''}
                    <button type="submit" class="btn btn-primary btn-sm" ${author.profile_edit_available === false ? 'disabled' : ''}>Сохранить</button>
                </div>
            </form>
        </div>
        <div id="author-settings-series-panel" class="author-edit-series" role="tabpanel" aria-labelledby="author-settings-series-tab" hidden>
            <div data-series-editor><p class="text-muted">Загрузка…</p></div>
        </div>`;
    host.append(dialog);
    dialog.querySelector('[data-close]').addEventListener('click', () => {
        authorProfileDrafts.delete(draftKey);
        dialog.close();
    });
    let resumeView;
    const rememberProfile = () => {
        if (!canEditProfile) return;
        const { name, pinyin, bio, official_url, remove_avatar } = Object.fromEntries(new FormData(form));
        authorProfileDrafts.set(draftKey, { name, pinyin, pinyinEdited, aliases: aliasEditor.values(), bio, official_url, remove_avatar: Boolean(remove_avatar), avatarData });
    };
    const rememberView = () => {
        const focus = dialog.contains(document.activeElement) ? document.activeElement : null;
        const scrollPositions = [...dialog.querySelectorAll('[role="tabpanel"], .author-profile-fields, .author-series-page-body, .author-series-picker-results, .author-series-editor-covers')]
            .map(element => ({ element, top: element.scrollTop, left: element.scrollLeft }));
        return { focus, scrollPositions };
    };
    dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const view = rememberView();
        closeDialogOnBackdrop(event);
        if (!dialog.open) {
            resumeView = view;
            rememberProfile();
        }
    });
    dialog.addEventListener('cancel', () => { resumeView = rememberView(); rememberProfile(); });
    dialog.addEventListener('close', () => {
        if (!resumeView) dialog.remove();
        if (trigger.isConnected) trigger.focus({ preventScroll: true });
    });
    dialog.addEventListener('author-settings-resume', () => {
        if (!resumeView) return;
        resumeView.focus?.focus({ preventScroll: true });
        for (const { element, top, left } of resumeView.scrollPositions) {
            element.scrollTop = top;
            element.scrollLeft = left;
        }
        resumeView = null;
    });

    const form = dialog.querySelector('form');
    const status = dialog.querySelector('[data-profile-status]');
    const archive = dialog.querySelector('[data-author-archive]');
    archive?.addEventListener('click', () => onArchive(archive, () => {
        authorProfileDrafts.delete(draftKey);
        resumeView = null;
        dialog.close();
    }));
    if (!canEditProfile) {
        for (const control of form.elements) if (control !== archive) control.disabled = true;
        status.textContent = 'Профиль доступен для просмотра.';
    }
    const preview = dialog.querySelector('[data-avatar-preview]');
    const input = form.elements.avatar;
    dialog.querySelector('[data-avatar-picker]').addEventListener('click', () => input.click());
    form.elements.pinyin.addEventListener('input', () => { pinyinEdited = true; });
    form.elements.name.addEventListener('input', () => {
        if (automaticSpelling && !pinyinEdited) {
            form.elements.pinyin.value = form.elements.name.value.trim() === author.name ? automaticSpelling : '';
        }
    });
    const draft = canEditProfile ? authorProfileDrafts.get(draftKey) : null;
    const aliasEditor = setupAuthorAliasEditor(form, draft?.aliases ?? getNovelAlternateTitles(author.aliases), canEditProfile);
    let avatarData = draft?.avatarData || '';
    let selection = 0;
    let preparingAvatar = false;
    const updatePreview = () => {
        const url = avatarData || (form.elements.remove_avatar?.checked ? '' : avatar);
        preview.hidden = !url;
        if (url) preview.src = url;
        else preview.removeAttribute('src');
    };
    if (draft) {
        pinyinEdited = draft.pinyinEdited === true;
        for (const key of ['name', 'pinyin', 'bio', 'official_url']) form.elements[key].value = draft[key];
        if (form.elements.remove_avatar) form.elements.remove_avatar.checked = draft.remove_avatar;
        updatePreview();
    }
    preview.addEventListener('error', () => { preview.hidden = true; });
    input.addEventListener('change', async () => {
        const version = ++selection;
        const file = input.files[0];
        avatarData = '';
        status.textContent = '';
        try {
            preparingAvatar = !!file;
            if (file) {
                if (!/^image\/(jpeg|png|gif|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) throw new Error('Выберите изображение до 5 МБ в поддерживаемом формате.');
                const prepared = await fileToBase64(file, 480, .85);
                if (version !== selection) return;
                avatarData = prepared;
                if (form.elements.remove_avatar) form.elements.remove_avatar.checked = false;
            }
        } catch (error) {
            if (version !== selection) return;
            input.value = '';
            status.textContent = error.message;
        } finally {
            if (version === selection) { preparingAvatar = false; updatePreview(); }
        }
    });
    form.elements.remove_avatar?.addEventListener('change', () => {
        if (form.elements.remove_avatar.checked) { selection++; preparingAvatar = false; avatarData = ''; input.value = ''; }
        updatePreview();
    });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (preparingAvatar) { status.textContent = 'Подготавливаю изображение…'; return; }
        const button = event.submitter || form.querySelector('[type="submit"]');
        if (button.disabled) return;
        const fields = Object.fromEntries(new FormData(form));
        const { name, official_url, bio } = fields;
        // Showing the generated value does not make it a manual override.
        const pinyin = automaticSpelling && !pinyinEdited ? '' : fields.pinyin;
        const aliases = aliasEditor.serialize();
        if (aliases === null) return;
        if (aliases.length > 2000) {
            status.textContent = 'Другие имена вместе не должны быть длиннее 2000 символов.';
            return;
        }
        button.disabled = true;
        if (archive) archive.disabled = true;
        status.textContent = '';
        try {
            const result = await apiPostRequest('updateAuthorProfile', {
                author_id: author.id, name, pinyin, aliases, official_url, bio,
                avatar_base64: avatarData || undefined, remove_avatar: !!form.elements.remove_avatar?.checked
            });
            if (!result.success) throw new Error(result.error || 'Не удалось сохранить сведения');
            authorProfileDrafts.delete(draftKey);
            clearCache();
            for (const novel of STATE.novels) {
                const entry = novel.authors?.find(item => String(item.id) === String(author.id));
                if (entry) {
                    Object.assign(entry, { name: result.author.name, pinyin: result.author.pinyin, aliases: result.author.aliases });
                    novel.author = novel.authors.map(item => item.name).join(', ');
                }
            }
            if (dialog.isConnected) {
                dialog.close();
                if (onProfileSaved) await onProfileSaved(result.author);
                else {
                    await renderAuthorPage({ author: String(author.id) });
                    document.getElementById('author-settings-button')?.focus();
                }
            }
            showToast('Сведения сохранены', 'success');
        } catch (error) {
            status.textContent = error.message;
        } finally { button.disabled = false; if (archive) archive.disabled = false; }
    });

    let seriesLoading = false;
    const activateTab = setupAuthorSettingsTabs(dialog, async () => {
        if (seriesLoading) return;
        seriesLoading = true;
        const editor = dialog.querySelector('[data-series-editor]');
        editor.textContent = 'Загрузка…';
        try {
            const response = await loadSeries();
            if (!dialog.isConnected) return;
            if (canEditSeries) setupAuthorSeriesEditor(editor, response, author, authorNovels, seriesRoot, onSeriesSaved);
            else editor.innerHTML = getAuthorCollectionMarkup(response.series, authorNovels);
        } catch (error) { seriesLoading = false; editor.textContent = error.message; }
    });
    activateTab(dialog.querySelector(`#author-settings-${tab}-tab`));
    dialog.showModal();
    dialog.querySelector('[role="tab"][aria-selected="true"]').focus({ preventScroll: true });
}

function setupAuthorAliasEditor(form, values, editable) {
    const rows = form.querySelector('[data-alias-rows]');
    const add = form.querySelector('[data-add-alias]');
    const inputs = () => [...rows.querySelectorAll('input')];
    function renumber() {
        [...rows.children].forEach((row, index) => {
            row.querySelector('input').setAttribute('aria-label', 'Другое имя '+(index + 1));
            row.querySelector('button').setAttribute('aria-label', 'Убрать другое имя '+(index + 1));
        });
    }
    function append(value = '', focus = false) {
        const row = document.createElement('div');
        row.className = 'author-alias-row';
        row.innerHTML = '<input class="form-input" type="text" maxlength="2000" autocomplete="off"><button class="profile-icon-action" type="button">'+renderUiIcon('close')+'</button>';
        const input = row.querySelector('input');
        const remove = row.querySelector('button');
        input.value = value;
        input.disabled = !editable;
        remove.hidden = !editable;
        rows.append(row);
        renumber();
        input.addEventListener('input', () => input.setCustomValidity(''));
        input.addEventListener('keydown', event => {
            if (event.key !== 'Enter' || event.isComposing || !input.value.trim()) return;
            event.preventDefault();
            const next = row.nextElementSibling?.querySelector('input');
            if (next) next.focus();
            else append('', true);
        });
        remove.addEventListener('click', () => {
            const next = (row.nextElementSibling || row.previousElementSibling)?.querySelector('input');
            row.remove();
            renumber();
            (next || add).focus();
        });
        if (focus) input.focus();
    }
    for (const value of values) append(value);
    if (!values.length && editable) append();
    if (!values.length && !editable) {
        const empty = document.createElement('span');
        empty.className = 'text-muted';
        empty.textContent = 'Не указаны';
        rows.append(empty);
    }
    add.hidden = !editable;
    add.addEventListener('click', () => {
        const blank = inputs().find(input => !input.value.trim());
        if (blank) blank.focus();
        else append('', true);
    });
    return {
        values: () => inputs().map(input => input.value),
        serialize: () => {
            const invalid = inputs().find(input => input.value.includes('|'));
            if (invalid) {
                invalid.setCustomValidity('В этом поле укажите одно имя без знака |.');
                invalid.reportValidity();
                return null;
            }
            return inputs().map(input => input.value.trim()).filter(Boolean).join('|');
        }
    };
}

function setupAuthorSettingsTabs(dialog, loadSeries) {
    const tablist = dialog.querySelector('[role="tablist"]');
    const allTabs = [...tablist.querySelectorAll('[role="tab"]')];
    const tabs = allTabs.filter(tab => !tab.hidden);
    const activate = tab => {
        if (!tabs.includes(tab)) return;
        allTabs.forEach(item => {
            const active = item === tab;
            item.setAttribute('aria-selected', String(active));
            item.tabIndex = active ? 0 : -1;
            dialog.querySelector(`#${item.getAttribute('aria-controls')}`).hidden = !active;
        });
        if (tab.id === 'author-settings-series-tab') void loadSeries();
    };
    tabs.forEach(tab => tab.addEventListener('click', () => activate(tab)));
    tablist.addEventListener('keydown', event => {
        const index = tabs.indexOf(event.target);
        if (index === -1 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        activate(next);
        next.focus();
    });
    return activate;
}

const authorSeriesDrafts = new WeakMap();

function setupAuthorSeriesEditor(root, response, author, novels, seriesRoot, onSeriesSaved = series => renderAuthorSeries(seriesRoot, series, novels)) {
    const novelsById = new Map(novels.map(novel => [String(novel.novel_id), novel]));
    const selectableNovels = response.public_only ? novels.filter(novel => novel.access_type === 'public') : novels;
    const stored = (response.editor_series ?? response.series ?? []).map(item => ({ name: item.name, novel_ids: item.novel_ids.map(String) }));
    const state = authorSeriesDrafts.get(seriesRoot) || {
        draft: stored.map(item => ({ ...item, novel_ids: [...item.novel_ids], saved: item })),
        savedKey: JSON.stringify(stored), message: '', failed: false, pending: null, queued: false, timer: null
    };
    authorSeriesDrafts.set(seriesRoot, state);
    const { draft } = state;
    const dialog = root.closest('dialog');
    root.innerHTML = '<div data-series-items></div><p class="author-series-save-status" role="status" data-series-status></p>';
    const items = root.querySelector('[data-series-items]');
    const status = root.querySelector('[data-series-status]');
    const page = document.createElement('section');
    page.className = 'author-series-page';
    page.hidden = true;
    page.setAttribute('aria-labelledby', 'author-series-page-title');
    dialog.append(page);
    let overviewScroll = 0;
    const unavailable = response.available === false;
    state.showStatus = () => {
        const message = unavailable ? 'Сохранение станет доступно после обновления базы данных.' : state.message;
        status.textContent = message;
        const pageStatus = page.querySelector('[data-series-page-status]');
        if (pageStatus) pageStatus.textContent = message;
        if (state.failed && !root.isConnected) showToast(state.message, 'error');
    };
    state.showStatus();
    const saveChanges = (immediate = false) => {
        if (unavailable) return;
        clearTimeout(state.timer);
        const save = () => {
            state.timer = null;
            queueAuthorSeriesSave(state, author.id, seriesRoot, onSeriesSaved);
        };
        if (immediate) save();
        else state.timer = setTimeout(save, 350);
    };
    dialog.addEventListener('close', () => {
        if (!state.failed || state.timer !== null) saveChanges(true);
    });

    const renderOverview = () => {
        items.classList.toggle('author-series-empty', !draft.length);
        items.innerHTML = `<button type="button" class="author-series-empty-shelf" data-add-series ${selectableNovels.length && draft.length < 30 ? '' : 'disabled'}>
            <span class="author-series-book-cover author-series-cover-add" aria-hidden="true">+</span>
            <span>${draft.length ? 'Добавить новую серию' : 'Серий пока нет'}</span>${draft.length ? '' : '<span class="visually-hidden">. Добавить серию</span>'}
        </button>` + draft.map((series, index) => ({ series, index, name: series.name.trim() || 'Новая серия' }))
            .sort(compareAuthorSeriesNames).map(({ series, index, name }) => {
            return `<section class="author-series-editor-shelf" aria-labelledby="author-series-overview-${index}">
                <h3 id="author-series-overview-${index}"><button type="button" class="author-series-name-button" data-edit-series="${index}">${escapeHtml(name)}</button></h3>
                <div class="author-series-editor-row">
                    ${series.novel_ids.length ? `<ol class="author-series-editor-covers" aria-label="Новеллы серии">
                        ${series.novel_ids.map(id => {
                            const novel = novelsById.get(id);
                            const title = catalogAttribute(novel?.title || 'Новелла больше не доступна');
                            return `<li title="${title}"><span class="visually-hidden">${title}</span>${renderAuthorSeriesCover(novel)}</li>`;
                        }).join('')}
                    </ol>` : ''}
                    <button type="button" class="author-series-book-cover author-series-cover-add" data-edit-series="${index}"
                        aria-label="Открыть серию «${catalogAttribute(name)}»" title="Открыть серию"><span aria-hidden="true">+</span></button>
                </div>
            </section>`;
        }).join('');
    };

    const showOverview = series => {
        saveChanges(true);
        page.hidden = true;
        page.replaceChildren();
        dialog.removeAttribute('aria-labelledby');
        renderOverview();
        root.parentElement.scrollTop = overviewScroll;
        const index = draft.indexOf(series);
        (items.querySelector(`[data-edit-series="${index}"]`) || items.querySelector('[data-add-series]'))?.focus({ preventScroll: true });
    };

    const editSeries = (series, creating) => {
        overviewScroll = root.parentElement.scrollTop;
        page.innerHTML = `<header class="author-series-page-header">
            <button type="button" class="profile-icon-action" data-series-back aria-label="Назад к сериям" title="Назад">${renderUiIcon('arrow-left')}</button>
            <h2 id="author-series-page-title">${creating ? 'Новая серия' : 'Редактирование серии'}</h2>
            <button type="button" class="profile-icon-action" data-series-close aria-label="Закрыть" title="Закрыть">${renderUiIcon('close')}</button>
        </header>
        <div class="author-series-page-body" data-series-form>
            <label class="author-series-page-label" for="author-series-name">Название</label>
            <div class="author-series-name-field">
                <input class="form-input" id="author-series-name" maxlength="150" placeholder="Название серии" value="${catalogAttribute(series.name)}">
                <button type="button" class="profile-icon-action" data-clear-name aria-label="Очистить название" title="Очистить название" ${series.name ? '' : 'hidden'}>${renderUiIcon('close')}</button>
            </div>
            <div class="author-series-books-bar">
                <h3>Новеллы</h3>
                <div class="author-series-books-actions">
                    <button type="button" class="btn btn-ghost btn-sm author-series-compact-action" data-sort-books title="Сначала новые, при одинаковом годе — по названию">По году ↓</button>
                    <button type="button" class="btn btn-secondary btn-sm author-series-compact-action" data-pick-books aria-label="Добавить новеллу" title="Добавить новеллу">＋ Добавить</button>
                </div>
            </div>
            <ol class="author-series-book-list" aria-label="Порядок новелл"></ol>
        </div>
        <footer class="author-series-page-footer" data-series-footer>
            <p class="author-series-save-status" role="status" data-series-page-status></p>
            <div class="author-series-footer-actions">
                <button type="button" class="btn btn-ghost btn-sm author-series-compact-action" data-save-series>Сохранить</button>
                <button type="button" class="profile-icon-action" data-delete-series aria-label="Удалить серию" title="Удалить серию">${renderUiIcon('trash')}</button>
            </div>
        </footer>
        <div class="author-series-picker" data-series-picker hidden></div>`;
        dialog.setAttribute('aria-labelledby', 'author-series-page-title');
        page.hidden = false;
        const header = page.querySelector('.author-series-page-header');
        const form = page.querySelector('[data-series-form]');
        const footer = page.querySelector('[data-series-footer]');
        const picker = page.querySelector('[data-series-picker]');
        const nameField = page.querySelector('.author-series-name-field');
        const nameInput = nameField.querySelector('input');
        const clearName = nameField.querySelector('[data-clear-name]');
        const addBooks = page.querySelector('[data-pick-books]');
        const sortBooks = page.querySelector('[data-sort-books]');
        const bookList = page.querySelector('.author-series-book-list');
        const deleteSeries = footer.querySelector('[data-delete-series]');
        const saveSeries = footer.querySelector('[data-save-series]');
        const updateDraft = () => {
            const index = draft.indexOf(series);
            const hasContent = Boolean(series.name.trim() || series.novel_ids.length);
            if (hasContent && index === -1) draft.push(series);
            if (!hasContent && index !== -1 && !series.saved && !state.pending) draft.splice(index, 1);
            saveSeries.disabled = unavailable || !series.name.trim() || !series.novel_ids.length;
        };
        const renderBooks = () => {
            updateDraft();
            addBooks.disabled = series.novel_ids.length >= 100 || selectableNovels.every(novel => series.novel_ids.includes(String(novel.novel_id)));
            sortBooks.disabled = series.novel_ids.length < 2;
            bookList.innerHTML = series.novel_ids.map((id, position) => `<li class="author-series-book-row" data-series-position="${position}">
                <span class="author-series-book-number" aria-hidden="true">${position + 1}</span>
                ${renderAuthorSeriesBook(novelsById.get(id))}
                <span class="author-series-book-actions">
                    <button type="button" class="btn btn-ghost btn-sm" data-series-action="up" aria-label="Переместить выше" title="Переместить выше" ${position === 0 ? 'disabled' : ''}>↑</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-series-action="down" aria-label="Переместить ниже" title="Переместить ниже" ${position === series.novel_ids.length - 1 ? 'disabled' : ''}>↓</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-series-action="remove" aria-label="Убрать новеллу из серии" title="Убрать новеллу">×</button>
                </span></li>`).join('');
        };
        page.querySelector('[data-series-back]').addEventListener('click', () => showOverview(series));
        page.querySelector('[data-series-close]').addEventListener('click', () => dialog.close());
        nameInput.addEventListener('input', () => {
            series.name = nameInput.value;
            clearName.hidden = !series.name;
            updateDraft();
            saveChanges();
        });
        nameInput.addEventListener('keydown', event => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            saveChanges(true);
            nameInput.blur();
        });
        nameField.addEventListener('focusout', event => {
            if (!nameField.contains(event.relatedTarget)) saveChanges();
        });
        clearName.addEventListener('click', () => {
            series.name = nameInput.value = '';
            updateDraft();
            saveChanges();
            nameInput.focus();
            clearName.hidden = true;
        });
        sortBooks.addEventListener('click', () => {
            series.novel_ids.sort((a, b) => compareAuthorNovelsByYear(novelsById.get(a), novelsById.get(b)));
            renderBooks();
            saveChanges();
        });
        addBooks.addEventListener('click', () => {
            const scrollTop = form.scrollTop;
            header.hidden = form.hidden = footer.hidden = true;
            picker.hidden = false;
            dialog.setAttribute('aria-labelledby', 'author-series-picker-title');
            openAuthorSeriesPicker(picker, series, selectableNovels, ids => {
                if (ids.length) {
                    series.novel_ids.push(...ids);
                    renderBooks();
                    saveChanges();
                }
                picker.hidden = true;
                picker.replaceChildren();
                header.hidden = form.hidden = footer.hidden = false;
                dialog.setAttribute('aria-labelledby', 'author-series-page-title');
                form.scrollTop = scrollTop;
                (addBooks.disabled ? nameInput : addBooks).focus({ preventScroll: true });
            });
        });
        bookList.addEventListener('click', event => {
            const button = event.target.closest('[data-series-action]');
            if (!button || button.disabled) return;
            const { seriesAction } = button.dataset;
            const position = Number(button.closest('[data-series-position]').dataset.seriesPosition);
            const ids = series.novel_ids;
            let next;
            if (seriesAction === 'remove') {
                ids.splice(position, 1);
                next = Math.min(position, ids.length - 1);
            } else {
                next = position + (seriesAction === 'up' ? -1 : 1);
                [ids[position], ids[next]] = [ids[next], ids[position]];
            }
            renderBooks();
            saveChanges();
            const row = bookList.querySelector(`[data-series-position="${next}"]`);
            (row?.querySelector(`[data-series-action="${seriesAction}"]:enabled`) || row?.querySelector('button:enabled') || addBooks).focus({ preventScroll: true });
        });
        deleteSeries.addEventListener('click', () => {
            const index = draft.indexOf(series);
            if (index !== -1) draft.splice(index, 1);
            showOverview(series);
        });
        saveSeries.addEventListener('click', () => saveChanges(true));
        renderBooks();
        state.showStatus();
        (creating ? nameInput : page.querySelector('[data-series-back]')).focus({ preventScroll: true });
    };

    items.addEventListener('click', event => {
        if (event.target.closest('[data-add-series]')) {
            if (!selectableNovels.length || draft.length >= 30) return;
            const series = { name: '', novel_ids: [], saved: null };
            editSeries(series, true);
            return;
        }
        const button = event.target.closest('[data-edit-series]');
        if (button) editSeries(draft[Number(button.dataset.editSeries)], false);
    });
    renderOverview();
}

function queueAuthorSeriesSave(state, authorId, seriesRoot, onSeriesSaved) {
    state.queued = true;
    if (state.pending) return;
    const drain = async () => {
        while (state.queued) {
            state.queued = false;
            const entries = state.draft.map(item => ({ item, value: item.name.trim() && item.novel_ids.length
                ? { name: item.name.trim(), novel_ids: [...item.novel_ids] } : item.saved })).filter(entry => entry.value);
            const series = entries.map(entry => entry.value);
            const key = JSON.stringify(series);
            if (key === state.savedKey) {
                if (state.failed) {
                    state.failed = false;
                    state.message = '';
                    state.showStatus();
                }
                continue;
            }
            state.failed = false;
            state.message = 'Сохраняю…';
            state.showStatus();
            try {
                const sessionToken = localStorage.getItem('session_token');
                const result = await apiPostRequest('saveAuthorSeries', { author_id: authorId, series });
                if (!result.success) throw new Error(result.error || 'Не удалось сохранить серии');
                state.savedKey = key;
                entries.forEach(entry => { entry.item.saved = entry.value; });
                updateAuthorSeriesCache(authorId, result, sessionToken);
                if (seriesRoot.isConnected) onSeriesSaved(result.series, result);
                state.message = 'Сохранено';
            } catch (error) {
                state.failed = true;
                state.message = error.message || 'Не удалось сохранить серии';
            }
            state.showStatus();
        }
    };
    state.pending = Promise.resolve().then(drain).finally(() => { state.pending = null; });
}

function renderAuthorSeriesBook(novel) {
    const title = escapeHtml(novel?.title || 'Новелла больше не доступна');
    return `${renderAuthorSeriesCover(novel)}
        <span class="author-series-book-text"><span>${title}</span>${novel?.year ? `<small>${escapeHtml(String(novel.year))}</small>` : ''}</span>`;
}

function openAuthorSeriesPicker(picker, series, novels, close) {
    const available = novels.filter(novel => !series.novel_ids.includes(String(novel.novel_id)));
    const remainingSlots = 100 - series.novel_ids.length;
    const selected = new Set();
    picker.innerHTML = `<header class="author-series-picker-header">
        <button type="button" class="profile-icon-action" data-picker-back aria-label="Назад к серии" title="Назад">${renderUiIcon('arrow-left')}</button>
        <div><h3 id="author-series-picker-title">Добавить новеллы</h3>${series.name.trim() ? `<p>${escapeHtml(series.name.trim())}</p>` : ''}</div>
    </header>
    <label class="author-series-search">${renderUiIcon('search')}<input type="search" placeholder="Поиск по названию" aria-label="Поиск новелл"></label>
    <div class="author-series-picker-results" data-picker-results></div>
    <footer class="author-series-picker-footer"><span role="status" data-picker-count>Выбрано 0</span><button type="button" class="btn btn-primary btn-sm" data-picker-add disabled>Добавить</button></footer>`;
    const search = picker.querySelector('input[type="search"]');
    const results = picker.querySelector('[data-picker-results]');
    const count = picker.querySelector('[data-picker-count]');
    const add = picker.querySelector('[data-picker-add]');
    const renderResults = () => {
        const query = search.value.trim().toLocaleLowerCase('ru');
        const matches = available.filter(novel => [novel.title, ...getNovelAlternateTitles(novel.alt_titles)].some(title =>
            String(title).toLocaleLowerCase('ru').includes(query)));
        results.innerHTML = matches.length ? matches.map(novel => {
            const id = String(novel.novel_id);
            return `<label class="author-series-book-row author-series-picker-option">${renderAuthorSeriesBook(novel)}
                <input type="checkbox" value="${catalogAttribute(id)}" ${selected.has(id) ? 'checked' : ''}></label>`;
        }).join('') : `<p class="text-muted">${query ? 'По этому запросу ничего не найдено.' : 'Все новеллы уже в серии.'}</p>`;
        results.scrollTop = 0;
    };
    search.addEventListener('input', renderResults);
    results.addEventListener('change', event => {
        const checkbox = event.target;
        if (!checkbox.matches('input[type="checkbox"]')) return;
        if (checkbox.checked && selected.size >= remainingSlots) {
            checkbox.checked = false;
            count.textContent = 'В серии может быть до 100 новелл';
            return;
        }
        if (checkbox.checked) selected.add(checkbox.value);
        else selected.delete(checkbox.value);
        count.textContent = `Выбрано ${selected.size}`;
        add.disabled = !selected.size;
    });
    picker.querySelector('[data-picker-back]').addEventListener('click', () => close([]));
    add.addEventListener('click', () => close([...selected]));
    renderResults();
    search.focus({ preventScroll: true });
}

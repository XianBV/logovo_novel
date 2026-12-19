/* Личные настройки. Изменения в разных разделах остаются в одном черновике. */
function renderProfileSettingsPage() {
    if (profileHeroInteractionCleanup) profileHeroInteractionCleanup();
    const container = document.getElementById('page-content-container');
    const user = STATE.currentUser;
    if (!container || !user) return navigateTo('catalog');
    const sections = [
        ['edit-profile','avatar-silhouette','Профиль'], ['appearance','sliders','Вид сайта'],
        ['notifications','bell','Уведомления'], ['account','shield','Аккаунт']
    ];
    const art = { plain:'Без фона', lake:'Озеро', peaks:'Вершины', river:'Река' };
    const view = [['grid','Плитка','grid'],['list','Список','list']];
    const savedPlacement = localStorage.getItem(getProfileStorageKey('shelf_nav_placement'));
    const original = {
        username: user.username, bio: user.bio || '', avatar: user.avatar_url || null,
        profile_background: profileArtKey(user.preferences?.profile_background),
        catalog_view: STATE.viewMode, catalog_loading: getCatalogLoadingMode(),
        shelf_view: localStorage.getItem(getProfileStorageKey('shelf_view')) === 'list' ? 'list' : 'grid',
        shelf_placement: ['side','top'].includes(savedPlacement) ? savedPlacement : 'auto'
    };
    const draft = { ...original };
    const keys = { 'edit-profile':['username','bio','avatar','profile_background'],
        appearance:['catalog_view','catalog_loading','shelf_view','shelf_placement'], notifications:[], account:[] };
    const group = (name, label, choices) => `<div class="ps-options" data-option="${name}" role="group" aria-label="${label}">${choices.map(([value,title,icon]) =>
        `<button type="button" value="${value}">${icon ? renderUiIcon(icon) : ''}${title}</button>`).join('')}</div>`;
    const demo = type => `<div class="ps-demo" data-demo="${type}" aria-hidden="true">
        ${type === 'shelf' ? '<div class="ps-lines"><i></i><i></i><i></i><i></i></div>' : ''}
        <div class="ps-books">${['Письма с маяка','Первый снег','Тихая река'].map(name =>
            `<div><i>${name}</i><span>${name}</span></div>`).join('')}</div>
        ${type === 'catalog' ? '<div class="ps-pages"></div>' : ''}
    </div>`;
    const page = document.createElement('article');
    page.className = 'page-content personal-settings';
    page.innerHTML = `${getBreadcrumbs('profile-settings')}
        <div class="ps-layout">
        <nav aria-label="Разделы настроек">${sections.map(([id,icon,title]) => `<button type="button" data-section="${id}" aria-controls="settings-tab-${id}">${renderUiIcon(icon)}${title}</button>`).join('')}</nav>
        <div class="ps-content">
          <section id="settings-tab-edit-profile" hidden>
            <div class="ps-identity">
              <div id="profile-avatar-preview" class="ps-avatar"></div>
              <div><label class="ps-name-field" for="ps-name">
                <input class="form-input" id="ps-name" aria-label="Ник" placeholder="Ник" autocomplete="nickname" maxlength="100" required aria-describedby="ps-name-error">
                ${renderUiIcon('edit')}</label>
              <small id="ps-name-error" role="alert" hidden>От 2 до 100 символов, без угловых скобок.</small>
              ${renderAvatarFallbackSetting()}
              <div class="ps-upload"><input id="ps-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
              <button type="button" data-pick>Загрузить фото</button>
              <button type="button" data-remove hidden>${renderUiIcon('trash')}Убрать</button></div>
              <small>JPG, PNG, GIF или WebP · до 5&nbsp;МБ</small></div>
            </div>
            <div class="ps-line"><label for="profile-bio-input">О себе</label><small data-count></small></div>
            <textarea id="profile-bio-input" class="form-input" rows="3" maxlength="500" placeholder="Расскажите о себе"></textarea>
            <fieldset class="ps-art"><legend>Фон профиля</legend><div>${Object.entries(art).map(([k,label]) =>
                `<button type="button" data-art="${k}"><span data-profile-art="${k}">${renderUiIcon('check')}</span>${label}</button>`).join('')}</div></fieldset>
            <small>Ник, аватар, описание и фон видны в публичном профиле.</small>
          </section>
          <section id="settings-tab-appearance" hidden>
            <div class="ps-sample"><div><h2>Каталог</h2>${group('catalog_view','Вид каталога',view)}
              ${group('catalog_loading','Загрузка каталога',[['infinite','Прокрутка'],['pages','По страницам']])}
              <small data-flow></small></div>${demo('catalog')}</div>
            <div class="ps-sample"><div><h2>Мои полки</h2>${group('shelf_view','Вид полок',view)}
              ${group('shelf_placement','Кнопки полок',[['auto','Авто'],['side','Слева'],['top','Сверху']])}
              <small data-placement-help></small></div>${demo('shelf')}</div>
          </section>
          <section id="settings-tab-notifications" hidden>
            <h2>Новые главы</h2><p>С каких полок присылать уведомления?</p><div id="ps-alerts" aria-live="polite"></div>
          </section>
          <section id="settings-tab-account" hidden>
            <div class="ps-account-header">
              <h2 id="ps-methods-title">Способы входа</h2>
              <button type="button" data-exit aria-label="Выйти из аккаунта">${renderUiIcon('logout')}Выйти</button>
            </div>
            ${renderAccountConnectionsMarkup()}
          </section>
        </div></div>
        <footer class="ps-actions" aria-label="Изменения настроек"><span role="status"></span><button type="button" data-undo hidden>Отменить</button>
        <button type="button" class="btn btn-primary btn-sm" data-save disabled>${renderUiIcon('check')} Сохранить</button></footer>`;
    container.replaceChildren(page);
    const q = selector => page.querySelector(selector);
    const all = selector => Array.from(page.querySelectorAll(selector));
    const current = () => STATE.currentUser?.user_id === user.user_id && page.isConnected;
    const changed = key => draft[key] !== original[key];
    let tab, busy = false, processing = false, loadedAccount = false, alertsLoading = false;
    const notice = q('.ps-actions [role=status]');
    const hasChanges = () => Object.keys(draft).some(changed);
    const initials = 'avatar:initials';
    const photo = () => hasAvatarPhoto(draft.avatar);
    function draw() {
        for (const button of all('[data-section]')) {
            const key = button.dataset.section;
            const dirty = keys[key].some(changed);
            button.classList.toggle('edited', dirty);
            button.setAttribute('aria-pressed', String(tab === key));
            q('#settings-tab-' + key).hidden = key !== tab;
        }
        q('[data-count]').textContent = draft.bio.length + ' / 500';
        const preview = q('.ps-avatar');
        if (photo()) {
            if (preview.querySelector('img')?.getAttribute('src') !== draft.avatar) preview.innerHTML = renderProfileAvatarMarkup(draft.avatar);
        } else preview.innerHTML = renderAvatarFallbackStamp({username:draft.username,mode:draft.avatar === initials ? 'initials' : 'silhouette'});
        q('.profile-avatar-fallback-setting').hidden = photo();
        all('[name=avatar-fallback]').forEach(input => input.checked = input.value === (draft.avatar === initials ? 'initials' : 'silhouette'));
        q('[data-pick]').textContent = photo() ? 'Сменить фото' : 'Загрузить фото';
        q('[data-remove]').hidden = !photo();
        all('[data-art]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.art === draft.profile_background)));
        all('[data-option] button').forEach(el => el.setAttribute('aria-pressed', String(el.value === draft[el.parentElement.dataset.option])));
        for (const name of ['catalog','shelf']) q('[data-demo='+name+']').classList.toggle('as-list',draft[name+'_view']==='list');
        const pages = draft.catalog_loading === 'pages';
        q('.ps-pages').textContent = pages ? '1　2　3　…　8' : '• • •';
        q('[data-flow]').textContent = pages ? 'По 50 новелл на странице.' : 'При прокрутке загружаются ещё 24 новеллы.';
        q('[data-demo=shelf]').dataset.placement = draft.shelf_placement;
        q('[data-placement-help]').textContent = {auto:'На узком экране кнопки сверху, на широком слева.',side:'Кнопки всегда слева, даже на телефоне.',top:'Кнопки всегда сверху, даже на компьютере.'}[draft.shelf_placement];
        all('[data-alert]').forEach(el => el.checked = draft[el.dataset.alert]);
        const dirty = hasChanges();
        q('[data-save]').disabled = !dirty || processing || busy;
        q('[data-undo]').hidden = !dirty;
        q('.ps-actions').hidden = tab === 'account' && !dirty;
        notice.classList.toggle('ps-draft-note', dirty && !busy && !processing);
        notice.textContent = busy ? 'Сохраняем…' : processing ? 'Обрабатываем фото…' : dirty ? 'Есть изменения' : '';
    }
    async function alerts() {
        if (alertsLoading || keys.notifications.length) return;
        alertsLoading = true;
        const slot = q('#ps-alerts');
        slot.innerHTML = '<div class="ps-wait" aria-label="Загружаем настройки"><i></i><i></i><i></i></div>';
        try {
            const result = await apiRequest('getNotificationShelfSettings', {}, true);
            if (!result.success) throw new Error();
            slot.innerHTML = Object.entries(NOTIFICATION_SHELVES).map(([id,shelf]) => {
                const key = 'news_' + id;
                keys.notifications.push(key);
                original[key] = draft[key] = result.settings?.[id] ?? shelf.defaultEnabled;
                return `<label class="ps-alert"><span>${shelf.title}</span><input type="checkbox" role="switch" data-alert="${key}"></label>`;
            }).join('');
            all('[data-alert]').forEach(input => input.onchange = () => {draft[input.dataset.alert] = input.checked; draw();});
            draw();
        } catch {
            slot.innerHTML = '<p>Не удалось загрузить уведомления.</p><button type="button" class="btn btn-secondary btn-sm">Повторить</button>';
            slot.querySelector('button').onclick = alerts;
        } finally { alertsLoading = false; }
    }
    function switchTab(name) {
        tab = name;
        draw();
        if (name === 'account' && !loadedAccount) {loadedAccount = true; void loadAccountConnections();}
        if (name === 'notifications') void alerts();
    }
    all('[data-section]').forEach(button => button.onclick = () => switchTab(button.dataset.section));
    const nameInput = q('#ps-name'), bio = q('#profile-bio-input');
    function nameError(invalid) {
        nameInput.setAttribute('aria-invalid',String(invalid));
        q('#ps-name-error').hidden = !invalid;
    }
    nameInput.oninput = () => { nameError(false); draft.username = nameInput.value; draw(); };
    bio.oninput = () => { draft.bio = bio.value; draw(); };
    all('[name=avatar-fallback]').forEach(input => input.onchange = () => { draft.avatar = input.value === 'initials' ? initials : null; draw(); });
    all('[data-art]').forEach(button => button.onclick = () => { draft.profile_background = button.dataset.art; draw(); });
    all('[data-option] button').forEach(button => button.onclick = () => {draft[button.parentElement.dataset.option] = button.value; draw();});
    q('[data-exit]').onclick = () => {
        if (hasChanges()) showConfirmModal('Выйти из аккаунта?', 'Несохранённые изменения останутся только до выхода.', handleLogout);
        else handleLogout();
    };
    const file = q('#ps-file');
    q('[data-pick]').onclick = () => file.click();
    q('[data-remove]').onclick = () => {
        if (draft.avatar !== original.avatar) { draft.avatar = original.avatar; draw(); return; }
        showConfirmModal('Убрать фото?', 'После сохранения фото будет перемещено в корзину. Можно выбрать силуэт или инициалы.', () => { draft.avatar = null; draw(); });
    };
    file.onchange = async () => {
        const image = file.files[0];
        file.value = '';
        if (!image || busy) return;
        if (!['image/jpeg','image/png','image/gif','image/webp'].includes(image.type) || image.size > 5242880) {
            showToast('Выберите JPG, PNG, GIF или WebP до 5 МБ.', 'error'); return;
        }
        processing = true;
        page.inert = true;
        draw();
        try { draft.avatar = await fileToBase64(image, 400, .8); }
        catch (error) { showToast(error.message, 'error'); }
        finally { processing = page.inert = false; draw(); }
    };
    function fill() {
        nameError(false);
        nameInput.value = draft.username;
        bio.value = draft.bio;
        draw();
    }
    q('[data-undo]').onclick = () => { Object.assign(draft, original); fill(); };
    async function post(action, data) {
        if (!current()) throw new Error('Настройки закрыты.');
        const response = await apiPostRequest(action, data);
        if (!response.success) throw new Error(response.error || 'Не удалось сохранить изменения.');
        if (STATE.currentUser?.user_id !== user.user_id) throw new Error('Аккаунт изменился.');
        clearCache();
        return response;
    }
    function updateUser(fields) {
        Object.assign(STATE.currentUser, fields);
        updateUserDisplay();
    }
    async function savePhoto() {
        if (!changed('avatar')) return;
        if (photo()) {
            const result = await post('uploadAvatar', {avatar_base64:draft.avatar});
            draft.avatar = original.avatar = result.avatar_url;
            updateUser({avatar_url:original.avatar});
            return;
        }
        if (hasAvatarPhoto(original.avatar)) {
            await post('deleteAvatar', {expected_avatar: original.avatar});
            original.avatar = null;
            updateUser({avatar_url:null});
        }
        if (!changed('avatar')) return;
        if (!current() || !await setProfileAvatarFallbackMode(draft.avatar === initials ? 'initials' : 'silhouette')) {
            throw new Error('Не удалось сохранить выбор аватара.');
        }
        original.avatar = draft.avatar;
    }
    q('[data-save]').onclick = async () => {
        if (busy || processing || !current()) return;
        if (changed('username') && (draft.username.trim().length < 2 || /[\p{Cc}<>]/u.test(draft.username))) {
            switchTab('edit-profile');
            nameError(true);
            nameInput.focus();
            return;
        }
        const pick = list => Object.fromEntries(list.filter(changed).map(k => [k,draft[k]]));
        busy = page.inert = true;
        draw();
        let error;
        try {
            const details = pick(['username','bio']);
            if (Object.keys(details).length) {
                const response = await post('updateProfileBio', details);
                for (const key of Object.keys(details)) original[key] = draft[key] = details[key] = response[key];
                updateUser(details);
            }
            const prefs = pick([...keys.appearance,'profile_background']);
            if (Object.keys(prefs).length && current()) {
                await personalDisplay.save(prefs);
                if (!current()) return;
                personalDisplay.write(prefs, STATE.currentUser);
                Object.assign(original,prefs);
            }
            for (const field of keys.notifications.filter(changed)) {
                await post('updateNotificationShelfSetting',{list_type:field.slice(5),enabled:draft[field]});
                original[field] = draft[field];
            }
            await savePhoto();
        } catch (reason) { error = reason; }
        finally {
            busy = page.inert = false;
            if (current()) {
                fill();
                notice.classList.remove('ps-draft-note');
                notice.textContent = error ? error.message : 'Сохранено';
                if (!error) container.querySelector('[data-section][aria-pressed=true]')?.focus({preventScroll:true});
            }
        }
    };
    fill();
    const request = new URLSearchParams(location.search).get('tab');
    switchTab(request === 'catalog' ? 'appearance' : Object.hasOwn(keys,request) ? request : 'edit-profile');
}

// Only changed fields are sent. A phone changing its theme must not overwrite a shelf layout.
globalThis.personalDisplay = (() => {
    const browserKeys = {
        site_mode: 'novel-library-mode', site_palette: 'novel-library-palette',
        site_auto: 'novel-library-auto', catalog_view: 'novel-view-mode',
        catalog_sort: 'novel-sort-preference-v2', catalog_loading: 'catalog-loading-mode',
        reading_settings: 'reading-settings'
    };
    const shelfKeys = { shelf_view: 'shelf_view', shelf_placement: 'shelf_nav_placement',
        shelf_sort: 'shelf_sort', shelf_nav_width: 'shelf_nav_width' };
    let tail = Promise.resolve();
    let readerTimer, lastReading;
    function key(name, id) {
        return browserKeys[name] || (shelfKeys[name] && 'profile_' + id + '_' + shelfKeys[name]);
    }
    function write(patch, user) {
        for (const [name, value] of Object.entries(patch)) {
            const storage = key(name, user.user_id);
            if (storage && value != null) {
                try { localStorage.setItem(storage, typeof value === 'object' ? JSON.stringify(value) : String(value)); } catch {}
            }
        }
        if (patch.site_mode || patch.site_palette || patch.site_auto != null) {
            const auto = patch.site_auto ?? autoThemeEnabled();
            const mode = auto ? automaticThemeMode() : patch.site_mode || currentThemeMode;
            applyTheme(patch.site_palette || currentThemePalette, mode);
        }
        if (patch.catalog_view) {
            STATE.viewMode = patch.catalog_view;
            for (const mode of ['grid','list']) {
                const button = document.getElementById(mode + '-view');
                button?.classList.toggle('active', mode === patch.catalog_view);
                button?.setAttribute('aria-pressed', String(mode === patch.catalog_view));
            }
        }
        if (patch.catalog_sort) {
            const sort = readCatalogSortChoice(patch.catalog_sort);
            STATE.sortBy = sort.field;
            STATE.sortOrder = sort.order;
        }
    }
    // Separate guest choices from the last account that used this browser.
    function restore(user) {
        const id = user?.user_id == null ? '' : String(user.user_id);
        const prefs = user?.preferences || {};
        const patch = { ...prefs };
        try {
            const previous = localStorage.getItem('display-active-account') || '';
            if (previous !== id) {
                for (const [name, storage] of Object.entries(browserKeys)) {
                    const value = localStorage.getItem(storage);
                    const backup = 'display-before-login-' + name;
                    if (!previous && value != null) localStorage.setItem(backup, value);
                    if (!previous && value == null) localStorage.removeItem(backup);
                    if (previous && prefs[name] == null) {
                        const guest = localStorage.getItem(backup);
                        if (guest == null) localStorage.removeItem(storage);
                        else localStorage.setItem(storage, guest);
                        patch[name] = name === 'site_auto' ? guest === 'true' :
                            guest || ({site_mode:'light',site_palette:'hybrid',catalog_view:'grid',catalog_sort:'year_desc'})[name];
                    }
                }
                localStorage.setItem('display-active-account', id);
            }
        } catch {}
        write(patch, user || {});
    }
    function save(patch, options = {}) {
        const id = STATE.currentUser?.user_id;
        if (id == null) return Promise.resolve();
        const token = localStorage.getItem('session_token');
        const current = () => STATE.currentUser?.user_id === id && localStorage.getItem('session_token') === token;
        const task = async () => {
            if (!current()) throw new Error('Аккаунт изменился.');
            const response = await apiPostRequest('updateProfilePreferences', patch, options);
            if (!current()) return;
            if (!response.success || !response.synced) throw new Error(response.error || 'Синхронизация временно недоступна.');
            const user = STATE.currentUser;
            user.preferences = { ...user.preferences, ...patch };
            clearCache();
        };
        const work = tail.then(task);
        tail = work.catch(() => {});
        return work;
    }
    function remember(name, value) {
        if (!STATE.currentUser) return;
        const patch = name === 'site_mode' ? {site_mode:value, site_auto:false} : { [name]:value };
        save(patch).catch(() => showToast('Выбор сохранён только на этом устройстве.', 'warning'));
    }
    function flushReading() {
        clearTimeout(readerTimer);
        const last = lastReading;
        lastReading = null;
        if (last && STATE.currentUser?.user_id === last.id) {
            save({ reading_settings: last.settings }, {keepalive:true}).catch(() => showToast('Параметры чтения остались на устройстве.', 'warning'));
        }
    }
    function reading(settings) {
        if (!STATE.currentUser) return;
        clearTimeout(readerTimer);
        lastReading = {id: STATE.currentUser.user_id, settings: {...settings}};
        readerTimer = setTimeout(flushReading, 500);
    }
    window.addEventListener('pagehide', flushReading);
    window.matchMedia('(max-width: 767px)').addEventListener('change', () => {
        const layout = document.querySelector('.shelves-layout');
        if (!layout) return;
        applyProfileShelfPlacement();
        updateProfileShelfOverflow(layout);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushReading(); });
    return { restore, remember, reading, save, write };
})();

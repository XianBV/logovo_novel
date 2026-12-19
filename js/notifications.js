/* ==========================================
   ЛОГОВО НОВЕЛЛ — УВЕДОМЛЕНИЯ
   Новые главы и настройки книжных полок
   ========================================== */

console.log('📦 notifications.js загружен');

const NOTIFICATION_SHELVES = Object.freeze({
    reading: {
        title: 'Читаю',
        description: 'Сообщать о новых главах текущего чтения',
        defaultEnabled: true
    },
    favorite: {
        title: 'В любимом',
        description: 'Следить за обновлениями любимых новелл',
        defaultEnabled: true
    },
    want_to_read: {
        title: 'В планах',
        description: 'Сообщать об обновлениях отложенных новелл',
        defaultEnabled: false
    },
    completed: {
        title: 'Прочитано',
        description: 'Сообщать, если у завершённого чтения появится новая глава',
        defaultEnabled: false
    },
    dropped: {
        title: 'Брошено',
        description: 'Сообщать об обновлениях брошенных новелл',
        defaultEnabled: false
    }
});

let notificationCenterReady = false;
let notificationBadgeRequest = 0;
let notificationBadgeApplied = 0;
let notificationBadgeRevision = 0;
let notificationDriveApplied = 0;
let notificationItems = [];
let notificationSessionKey = null;
let notificationSummaryRequest = 0;
let notificationUnreadCount = 0;
let notificationCategory = 'all';
let notificationLoadError = null;
let notificationNextCursor = null;
let notificationOlderRequest = null;
let notificationOlderPagesLoaded = false;
let notificationCategoryLoading = false;
let notificationDriveReminder = null;
let notificationDriveDismissal = null;
const notificationWrites = new Set();
const notificationCategories = {
    all: 'Все', chapters: 'Главы', messages: 'Сообщения', comments: 'Комментарии',
    requests: 'Заявки', alerts: 'Оповещения', other: 'Другое'
};

function notificationItemCategory({ category, type }) {
    if (category && category !== 'all' && Object.hasOwn(notificationCategories, category)) return category;
    if (type === 'new_chapter') return 'chapters';
    if (['submission_message', 'submission_decision', 'glossary_request'].includes(type)) return 'requests';
    if (/^(?:message|direct_message|support_message)(?:_|$)/.test(type)) return 'messages';
    if (/^(?:comment|chapter_comment|novel_comment|new_comment)(?:_|$)/.test(type)) return 'comments';
    if (/^(?:system|announcement|notice|moderation|novel_moderation)(?:_|$)/.test(type)) return 'alerts';
    return 'other';
}

function getNotificationSessionKey() {
    const userId = STATE.currentUser?.user_id;
    return userId === null || userId === undefined ? null : `${userId}:${localStorage.getItem('session_token') || ''}`;
}

function syncNotificationSession() {
    const sessionKey = getNotificationSessionKey();
    if (sessionKey !== notificationSessionKey) {
        notificationSessionKey = sessionKey;
        notificationSummaryRequest += 1;
        notificationItems = [];
        notificationCategory = 'all';
        notificationLoadError = null;
        notificationNextCursor = null;
        notificationOlderPagesLoaded = false;
        notificationOlderRequest = null;
        notificationCategoryLoading = false;
        notificationDriveReminder = null;
        notificationDriveDismissal = null;
        notificationWrites.clear();
        setNotificationUnreadCount(0);
        renderNotificationCategories();
        renderNotificationList([]);
        closeNotificationMenu();
    }
    return sessionKey;
}

function setupNotificationCenter() {
    if (notificationCenterReady) return;
    const button = document.getElementById('notification-btn');
    const menu = document.getElementById('notification-menu');
    const readAllButton = document.getElementById('notification-read-all');
    if (!button || !menu) return;

    notificationCenterReady = true;
    button.addEventListener('click', event => {
        event.stopPropagation();
        toggleNotificationMenu();
    });
    menu.addEventListener('click', event => event.stopPropagation());
    document.getElementById('notification-close')?.addEventListener('click', () => closeNotificationMenu(true));
    readAllButton?.addEventListener('click', markAllNotificationsRead);
    document.addEventListener('click', event => {
        if (!event.target.closest('#notification-center')) closeNotificationMenu();
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !menu.hidden) closeNotificationMenu(true);
    });
    window.addEventListener('resize', () => { if (!menu.hidden) positionNotificationMenu(menu); });
    const categories = document.getElementById('notification-categories');
    const list = document.getElementById('notification-list');
    renderNotificationCategories();
    categories?.addEventListener('click', event => {
        const filter = event.target.closest('[data-notification-category]');
        if (!filter || filter.dataset.notificationCategory === notificationCategory) return;
        notificationCategory = filter.dataset.notificationCategory;
        [...categories.children].forEach(node => node.setAttribute('aria-pressed', String(node === filter)));
        list.scrollTop = 0;
        notificationItems = [];
        notificationNextCursor = null;
        notificationOlderPagesLoaded = false;
        notificationOlderRequest = null;
        notificationCategoryLoading = true;
        notificationLoadError = null;
        list.setAttribute('aria-busy', 'true');
        list.innerHTML = '<p class="notification-empty" role="status">Загружаем уведомления…</p>';
        void refreshNotificationSummary();
    });
    list?.addEventListener('click', event => {
        const action = event.target.closest('[data-notification-action]');
        if (!action) return;
        const id = action.closest('[data-notification-id]')?.dataset.notificationId;
        if (action.dataset.notificationAction === 'retry') refreshNotificationSummary();
        if (action.dataset.notificationAction === 'more') void loadOlderNotifications();
        if (!id) return;
        if (action.dataset.notificationAction === 'delete') void deleteNotificationItem(id);
        if (action.dataset.notificationAction === 'read') void markNotificationRead(id);
        if (action.dataset.notificationAction === 'open') openNotification(id);
    });
    if (list) setupNotificationSwipes(list);

}

function syncNotificationHeaderForUser() {
    syncNotificationSession();
    const center = document.getElementById('notification-center');
    if (!center) return;
    const isSignedIn = Boolean(STATE.currentUser?.user_id !== null && STATE.currentUser?.user_id !== undefined);
    center.style.display = isSignedIn ? 'flex' : 'none';
    if (!isSignedIn) {
        notificationItems = [];
        setNotificationUnreadCount(0);
        closeNotificationMenu();
        return;
    }
}

async function refreshNotificationSummary() {
    const sessionKey = syncNotificationSession();
    if (sessionKey === null) return;
    const deliverBadge = captureNotificationBadgeReceiver(localStorage.getItem('session_token'));
    const requestId = ++notificationSummaryRequest;
    const isCurrentRequest = () => requestId === notificationSummaryRequest && getNotificationSessionKey() === sessionKey;

    try {
        const response = await apiRequest('getNotifications', { limit: 50, category: notificationCategory, drive_reminder: '0' }, true);
        if (!isCurrentRequest()) return;
        if (!response.success) throw new Error(response.error);
        const recent = Array.isArray(response.notifications) ? response.notifications : [];
        if (notificationOlderPagesLoaded && response.next_cursor) {
            const known = new Set(recent.map(item => String(item.notification_id)));
            const boundary = recent.at(-1)?.created_at;
            notificationItems = [...recent, ...notificationItems.filter(item =>
                !known.has(String(item.notification_id)) && boundary && Date.parse(item.created_at) <= Date.parse(boundary))];
        } else {
            notificationItems = recent;
            notificationNextCursor = response.next_cursor || null;
            notificationOlderPagesLoaded = false;
        }
        notificationLoadError = null;
        notificationCategoryLoading = false;
        deliverBadge({ notification_unread_count: response.unread_count });
        renderNotificationList(notificationItems);
    } catch (error) {
        if (!isCurrentRequest()) return;
        notificationLoadError = error;
        notificationCategoryLoading = false;
        renderNotificationError(error);
    }
}

async function loadOlderNotifications() {
    const cursor = notificationNextCursor;
    const sessionKey = getNotificationSessionKey();
    if (!cursor || !sessionKey || notificationOlderRequest) return;
    const requestId = notificationSummaryRequest;
    const pageRequest = { category: notificationCategory };
    notificationOlderRequest = pageRequest;
    const oldButton = document.querySelector('[data-notification-action="more"]');
    if (oldButton) {
        oldButton.disabled = true;
        oldButton.textContent = 'Загружаем…';
    }
    try {
        const response = await apiRequest('getNotifications', { limit: 50, category: pageRequest.category, ...cursor }, true);
        if (getNotificationSessionKey() !== sessionKey || notificationNextCursor !== cursor || notificationSummaryRequest !== requestId) return;
        if (!response?.success || !Array.isArray(response.notifications)) throw new Error('Не удалось получить уведомления');
        const known = new Set(notificationItems.map(item => String(item.notification_id)));
        const next = response.notifications.filter(item => !known.has(String(item.notification_id)));
        notificationItems = [...notificationItems, ...next];
        notificationNextCursor = response.next_cursor || null;
        notificationOlderPagesLoaded = true;
        const focusMore = document.activeElement === oldButton || document.activeElement === document.body;
        renderNotificationList(notificationItems);
        if (focusMore && !document.getElementById('notification-menu')?.hidden) {
            const first = next.find(item => notificationCategory === 'all' || notificationItemCategory(item) === notificationCategory);
            const list = document.getElementById('notification-list');
            const row = first && [...list.querySelectorAll('[data-notification-id]')]
                .find(entry => entry.dataset.notificationId === String(first.notification_id));
            (row?.querySelector('.notification-main') || list.querySelector('[data-notification-action="more"]') || list).focus();
        }
    } catch {
        if (getNotificationSessionKey() === sessionKey && notificationOlderRequest === pageRequest) {
            showToast('Не удалось загрузить более ранние уведомления', 'error');
        }
    } finally {
        if (getNotificationSessionKey() === sessionKey && notificationOlderRequest === pageRequest) {
            notificationOlderRequest = null;
            const button = document.querySelector('[data-notification-action="more"]');
            if (button) {
                button.disabled = false;
                button.textContent = 'Показать ещё';
            }
        }
    }
}

function captureNotificationBadgeReceiver(token) {
    const request = ++notificationBadgeRequest;
    const revision = notificationBadgeRevision;
    return response => {
        if (!token || localStorage.getItem('session_token') !== token || !getNotificationSessionKey()) return;
        syncNotificationSession();
        if (request >= notificationDriveApplied && Object.hasOwn(response, 'drive_renewal_at')) {
            notificationDriveApplied = request;
            const wasUnread = Number(notificationDriveReminder?.is_read === false);
            updateDriveRenewalReminder(response.drive_renewal_at);
            setNotificationUnreadCount(notificationUnreadCount - wasUnread + Number(notificationDriveReminder?.is_read === false));
            const menu = document.getElementById('notification-menu');
            if (menu && !menu.hidden && !notificationCategoryLoading && !notificationLoadError) renderNotificationList(notificationItems);
        }
        const count = response.notification_unread_count;
        if (revision !== notificationBadgeRevision || request < notificationBadgeApplied || notificationWrites.size || !Number.isSafeInteger(count) || count < 0) return;
        notificationBadgeApplied = request;
        setNotificationUnreadCount(count + Number(notificationDriveReminder?.is_read === false));
    };
}

function setNotificationUnreadCount(count) {
    notificationUnreadCount = Math.max(0, Number(count) || 0);
    updateNotificationBadge(notificationUnreadCount);
}

function updateDriveRenewalReminder(expiresAt) {
    notificationDriveReminder = null;
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return;
    const id = `drive-${expiresAt}`;
    const storageKey = `drive-renewal-reminder:${STATE.currentUser.user_id}`;
    let dismissal = notificationDriveDismissal;
    try { dismissal ||= localStorage.getItem(storageKey); } catch { /* Session-only when storage is unavailable. */ }
    if (dismissal === `${id}:deleted`) return;
    notificationDriveReminder = {
        notification_id: id, type: 'system_drive_renewal', category: 'alerts', storageKey,
        title: 'Пора продлить доступ к Google Диску',
        message: 'До окончания разрешения осталось меньше суток. Откройте подключение, чтобы подтвердить доступ заранее.',
        created_at: new Date(expiresAt - 86400000).toISOString(), is_read: dismissal === `${id}:read`
    };
}

function dismissDriveRenewalReminder(reminder, deleted = false) {
    if (reminder.notification_id !== notificationDriveReminder?.notification_id) return;
    notificationDriveDismissal = `${reminder.notification_id}:${deleted ? 'deleted' : 'read'}`;
    try { localStorage.setItem(reminder.storageKey, notificationDriveDismissal); } catch { /* Keep it in this session. */ }
    if (!notificationDriveReminder.is_read) setNotificationUnreadCount(notificationUnreadCount - 1);
    notificationDriveReminder = deleted ? null : { ...reminder, is_read: true };
}

function updateNotificationBadge(safeCount) {
    const badge = document.getElementById('notification-badge');
    const button = document.getElementById('notification-btn');
    if (!badge || !button) return;
    badge.textContent = safeCount > 99 ? '99+' : String(safeCount);
    badge.hidden = safeCount === 0;
    button.setAttribute('aria-label', safeCount
        ? `Открыть уведомления, непрочитанных: ${safeCount}`
        : 'Открыть уведомления');
}

function toggleNotificationMenu() {
    const menu = document.getElementById('notification-menu');
    const button = document.getElementById('notification-btn');
    if (!menu || !button) return;
    const willOpen = menu.hidden;
    menu.hidden = !willOpen;
    button.setAttribute('aria-expanded', String(willOpen));
    if (willOpen) {
        positionNotificationMenu(menu);
        const list = document.getElementById('notification-list');
        if (list && !notificationItems.length) {
            list.setAttribute('aria-busy', 'true');
            list.innerHTML = '<p class="notification-empty" role="status">Загружаем уведомления…</p>';
        }
        void refreshNotificationSummary();
    }
}

function positionNotificationMenu(menu) {
    const bottom = document.getElementById('main-header')?.getBoundingClientRect().bottom;
    if (Number.isFinite(bottom)) menu.style.setProperty('--notification-menu-top', Math.max(0, bottom + 4) + 'px');
    const footerHeight = document.querySelector('#app > .footer')?.getBoundingClientRect().height;
    if (footerHeight > 0) menu.style.setProperty('--notification-menu-bottom', Math.round(footerHeight + 6) + 'px');
}

function closeNotificationMenu(restoreFocus = false) {
    const menu = document.getElementById('notification-menu');
    const button = document.getElementById('notification-btn');
    if (menu) menu.hidden = true;
    button?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) button?.focus({ preventScroll: true });
}

function formatNotificationTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (seconds < 60) return 'только что';
    if (seconds < 3600) return `${Math.floor(seconds / 60)} мин. назад`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)} ч. назад`;
    if (seconds < 604800) return `${Math.floor(seconds / 86400)} дн. назад`;
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

function renderNotificationCategories() {
    const container = document.getElementById('notification-categories');
    if (!container) return;
    container.innerHTML = Object.entries(notificationCategories).map(([key, label]) =>
        `<button type="button" data-notification-category="${key}" aria-pressed="${notificationCategory === key}">${label}</button>`
    ).join('');
}

function renderNotificationList(items) {
    const container = document.getElementById('notification-list');
    const readAllButton = document.getElementById('notification-read-all');
    if (!container) return;
    container.removeAttribute('aria-busy');
    const scroll = container.scrollTop;
    const focus = document.activeElement;
    const focusedRow = focus?.closest?.('[data-notification-id]');
    const focusedId = focusedRow && container.contains(focusedRow) ? focusedRow.dataset.notificationId : null;
    const visible = (notificationDriveReminder ? [notificationDriveReminder, ...items] : items)
        .filter(item => notificationCategory === 'all' || notificationItemCategory(item) === notificationCategory);
    if (readAllButton) readAllButton.disabled = !notificationUnreadCount || notificationWrites.size > 0;

    if (!visible.length) {
        container.innerHTML = `
            <div class="notification-empty">
                ${renderUiIcon('bell')}
                <strong>${notificationCategory === 'all' ? 'Уведомлений пока нет' : 'В этой категории пока пусто'}</strong>
            </div>
        `;
    } else {
        const icons = { chapters: 'book', messages: 'comment', comments: 'comment', requests: 'file-text', alerts: 'warning', other: 'bell' };
        container.innerHTML = visible.map(item => {
            const id = String(item.notification_id);
            const disabled = notificationWrites.has(id) || notificationWrites.has('all') ? ' disabled' : '';
            return `<article class="notification-item${item.is_read ? '' : ' is-unread'}" data-notification-id="${catalogAttribute(id)}">
                <div class="notification-swipe-hint" aria-hidden="true">
                    <span>${renderUiIcon('check')} Прочитано</span><span>${renderUiIcon('trash')} Удалить</span>
                </div>
                <div class="notification-face">
                    <button class="notification-main" type="button" data-notification-action="open"${disabled}>
                        <span class="notification-item-icon">${renderUiIcon(icons[notificationItemCategory(item)])}</span>
                        <span class="notification-item-copy">
                            <strong>${escapeHtml(item.title || 'Уведомление')}</strong>
                            <span>${escapeHtml(item.message || '')}</span>
                            <time>${formatNotificationTime(item.created_at)}</time>
                        </span>
                    </button>
                    <div class="notification-item-actions">
                        <button class="notification-delete" type="button" data-notification-action="delete" aria-label="Удалить уведомление"${disabled}>
                            ${renderUiIcon('trash')}
                        </button>
                        ${item.is_read ? '' : `<button class="notification-mark-read" type="button" data-notification-action="read"
                            aria-label="Отметить прочитанным"${disabled}>Прочитано</button>`}
                    </div>
                </div>
            </article>`;
        }).join('');
    }
    if (notificationNextCursor) container.insertAdjacentHTML('beforeend', `<div class="notification-more">
        <button class="btn btn-ghost btn-sm" type="button" data-notification-action="more"${notificationOlderRequest ? ' disabled' : ''}>
            ${notificationOlderRequest ? 'Загружаем…' : 'Показать ещё'}
        </button></div>`);
    container.scrollTop = scroll;
    if (focusedId) {
        const next = [...container.querySelectorAll('[data-notification-id]')].find(row => row.dataset.notificationId === focusedId);
        (next?.querySelector(`[data-notification-action="${focus.dataset.notificationAction}"]:enabled`) ||
            next?.querySelector('.notification-main:enabled') || container).focus({ preventScroll: true });
    }
}

function renderNotificationError(error) {
    const container = document.getElementById('notification-list');
    if (!container) return;
    container.removeAttribute('aria-busy');
    container.innerHTML = `
        <div class="notification-empty notification-error">
            ${renderUiIcon('warning')}
            <strong>Не удалось загрузить уведомления</strong>
            <button class="btn btn-ghost btn-sm" type="button" data-notification-action="retry">Повторить</button>
        </div>
    `;
    console.warn('Не удалось загрузить уведомления:', error);
}

function openNotification(notificationId) {
    if (notificationId === notificationDriveReminder?.notification_id) {
        void markNotificationRead(notificationId);
        closeNotificationMenu();
        navigateTo('admin', { section: 'stats', resource: 'drive' });
        return;
    }
    const item = notificationItems.find(row => String(row.notification_id) === String(notificationId));
    if (!item) return;
    void markNotificationRead(notificationId);
    const canOpenChapter = item.novel_reference != null && item.chapter_number != null;
    if (!canOpenChapter && !item.request_id && !item.submission_id) return;
    closeNotificationMenu();
    if (item?.type === 'glossary_request' && item.request_id) navigateTo('glossary-request', { id: item.request_id });
    else if (item?.type === 'submission_message') navigateTo('submission', { id: item.submission_id });
    else if (item?.type === 'submission_decision') navigateTo('profile', { tab: 'requests', submission: item.submission_id || '' });
    else if (canOpenChapter) navigateTo('chapter-read', { novel: item.novel_reference, chapter: item.chapter_number });
}

async function changeNotifications(action, id) {
    const sessionKey = getNotificationSessionKey();
    const all = id == null;
    const key = all ? 'all' : String(id);
    const reminder = notificationDriveReminder;
    const localReminder = reminder?.notification_id === key;
    const item = localReminder ? reminder : notificationItems.find(row => String(row.notification_id) === key);
    if (sessionKey === null || notificationWrites.has('all') || notificationWrites.has(key) ||
        (all ? !notificationUnreadCount || notificationWrites.size : !item || (action === 'markNotificationRead' && item.is_read))) return;
    notificationWrites.add(key);
    notificationBadgeRevision += 1;
    const category = notificationCategory;
    const activeButton = document.activeElement;
    const activeAction = activeButton?.dataset.notificationAction;
    const activeRowId = activeButton?.closest?.('[data-notification-id]')?.dataset.notificationId;
    const rows = document.getElementById('notification-list');
    const target = [...rows?.querySelectorAll('[data-notification-id]') || []].find(row => row.dataset.notificationId === key);
    target?.querySelectorAll('button').forEach(button => { button.disabled = true; });
    const readAllButton = document.getElementById('notification-read-all');
    if (readAllButton) readAllButton.disabled = true;
    try {
        if (!localReminder && (!all || notificationUnreadCount > Number(reminder?.is_read === false))) {
            const response = await apiPostRequest(action, all ? {} : { notification_id: item.notification_id });
            if (!response.success) throw new Error(response.error);
        }
        if (getNotificationSessionKey() !== sessionKey) return;
        if (localReminder || (all && reminder?.is_read === false)) dismissDriveRenewalReminder(reminder, action === 'deleteNotification');
        if (category !== notificationCategory || notificationCategoryLoading) {
            notificationBadgeRevision += 1;
            notificationWrites.delete(key);
            await refreshNotificationSummary();
            return;
        }
        notificationBadgeRevision += 1;
        notificationSummaryRequest += 1;
        if (all) {
            notificationItems = notificationItems.map(row => ({ ...row, is_read: true }));
            setNotificationUnreadCount(0);
        } else if (!localReminder) {
            const found = notificationItems.find(row => String(row.notification_id) === key);
            notificationItems = action === 'deleteNotification'
                ? notificationItems.filter(row => String(row.notification_id) !== key)
                : notificationItems.map(row => String(row.notification_id) === key ? { ...row, is_read: true } : row);
            if (found && !found.is_read) setNotificationUnreadCount(notificationUnreadCount - 1);
        }
    } catch (error) {
        if (getNotificationSessionKey() !== sessionKey) return;
        showToast(action === 'deleteNotification' ? 'Не удалось удалить уведомление' : 'Не удалось отметить уведомления', 'error');
    } finally {
        if (getNotificationSessionKey() === sessionKey) {
            notificationWrites.delete(key);
            if (!notificationCategoryLoading && !notificationLoadError) renderNotificationList(notificationItems);
            if (activeRowId && document.activeElement === document.body && !document.getElementById('notification-menu')?.hidden) {
                const row = [...rows?.querySelectorAll('[data-notification-id]') || []].find(entry => entry.dataset.notificationId === activeRowId);
                (row?.querySelector(`[data-notification-action="${activeAction}"]:enabled`) || row?.querySelector('button:enabled') || rows)?.focus({ preventScroll: true });
            }
        }
    }
}

function markAllNotificationsRead() { return changeNotifications('markAllNotificationsRead'); }
function markNotificationRead(id) { return changeNotifications('markNotificationRead', id); }
function deleteNotificationItem(id) { return changeNotifications('deleteNotification', id); }

function setupNotificationSwipes(list) {
    let gesture, ignoreClickUntil = 0;
    list.addEventListener('pointerdown', event => {
        ignoreClickUntil = 0;
        if (!['touch', 'pen'].includes(event.pointerType) || !event.isPrimary) return;
        const row = event.target.closest('[data-notification-id]');
        if (!row || row.querySelector('button:disabled')) return;
        gesture = { row, pointer: event.pointerId, x: event.clientX, y: event.clientY, horizontal: false, offset: 0 };
    });
    list.addEventListener('pointermove', event => {
        if (gesture?.pointer !== event.pointerId) return;
        const x = event.clientX - gesture.x;
        const y = event.clientY - gesture.y;
        if (!gesture.horizontal) {
            if (Math.abs(y) > 10 && Math.abs(y) >= Math.abs(x)) { gesture = null; return; }
            if (Math.abs(x) < 12 || Math.abs(x) < Math.abs(y) * 1.35) return;
            gesture.horizontal = true;
            list.setPointerCapture(event.pointerId);
        }
        if (event.cancelable) event.preventDefault();
        gesture.offset = x > 0 && !gesture.row.classList.contains('is-unread') ? 0 : x;
        gesture.row.dataset.swipe = gesture.offset < 0 ? 'delete' : 'read';
        gesture.row.style.setProperty('--notification-swipe', Math.max(-115, Math.min(115, gesture.offset)) + 'px');
    });
    function finish(event, cancelled = false) {
        if (gesture?.pointer !== event.pointerId) return;
        const { row, offset, horizontal } = gesture;
        gesture = null;
        delete row.dataset.swipe;
        row.style.removeProperty('--notification-swipe');
        if (!horizontal || cancelled) return;
        ignoreClickUntil = event.timeStamp + 350;
        const threshold = Math.min(95, Math.max(60, row.clientWidth * .25));
        if (offset >= threshold) void markNotificationRead(row.dataset.notificationId);
        if (offset <= -threshold) void deleteNotificationItem(row.dataset.notificationId);
    }
    list.addEventListener('pointerup', event => finish(event));
    list.addEventListener('pointercancel', event => finish(event, true));
    list.addEventListener('lostpointercapture', event => {
        if (event.target === list) finish(event, true);
    });
    list.addEventListener('click', event => {
        if (event.detail && event.timeStamp < ignoreClickUntil) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);
}

function renderNotificationSettingsMarkup() {
    return `
        <section class="notification-settings-card">
            <header>
                ${renderUiIcon('bell')}
                <span>
                    <h3>Новые главы</h3>
                    <p>Выберите полки, обновления которых должны появляться в уведомлениях.</p>
                </span>
            </header>
            <div id="notification-shelf-settings" class="notification-shelf-settings">
                <div class="notification-settings-loading">Загрузка настроек…</div>
            </div>
        </section>
    `;
}

async function loadNotificationShelfSettings() {
    const container = document.getElementById('notification-shelf-settings');
    if (!container || container.dataset.loaded === 'true') return;
    try {
        const response = await apiRequest('getNotificationShelfSettings', {}, true);
        if (!response.success) throw new Error(response.error);
        container.dataset.loaded = 'true';
        renderNotificationShelfSettings(response.settings || {});
    } catch (error) {
        container.innerHTML = '<p class="notification-settings-error">Настройки станут доступны после подключения таблиц уведомлений.</p>';
    }
}

function renderNotificationShelfSettings(settings) {
    const container = document.getElementById('notification-shelf-settings');
    if (!container) return;
    container.innerHTML = Object.entries(NOTIFICATION_SHELVES).map(([listType, shelf]) => {
        const enabled = Object.hasOwn(settings, listType) ? settings[listType] === true : shelf.defaultEnabled;
        return `
            <label class="notification-setting-row">
                <span>
                    <strong>${shelf.title}</strong>
                    <small>${shelf.description}</small>
                </span>
                <input type="checkbox" ${enabled ? 'checked' : ''} onchange="saveNotificationShelfSetting('${listType}', this)">
                <span class="notification-switch" aria-hidden="true"></span>
            </label>
        `;
    }).join('');
}

async function saveNotificationShelfSetting(listType, input) {
    const row = input.closest('.notification-setting-row');
    input.disabled = true;
    row?.classList.add('is-saving');
    try {
        const response = await apiPostRequest('updateNotificationShelfSetting', {
            list_type: listType,
            enabled: input.checked
        });
        if (!response.success) throw new Error(response.error);
        showToast('Настройка уведомлений сохранена', 'success');
    } catch (error) {
        input.checked = !input.checked;
        showToast('Не удалось сохранить настройку', 'error');
    } finally {
        input.disabled = false;
        row?.classList.remove('is-saving');
    }
}

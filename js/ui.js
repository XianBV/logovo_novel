/* ==========================================
   ЛОГОВО НОВЕЛЛ — ИНТЕРФЕЙС
   Модальные окна, загрузка, уведомления и утилиты
   ========================================== */

console.log('📦 ui.js загружен');

function formatDateShort(dateString) {
    if (!dateString) return '-';
    try {
        const date = new Date(dateString);
        // Формат: ДД.ММ.ГГГГ ЧЧ:ММ
        return date.toLocaleDateString('ru-RU', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        }) + ' ' + date.toLocaleTimeString('ru-RU', {
            hour: '2-digit',
            minute: '2-digit'
        });
    } catch (e) {
        return dateString;
    }
}

function showModal(modalId, options = {}) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.classList.add('show', 'visible');
        modal.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';

        if (modalId === 'auth-modal' && options.loadTelegram !== false && typeof prepareTelegramLogin === 'function') {
            prepareTelegramLogin();
        }
    }
}

function hideModal(modalId) {
    if (modalId === 'auth-modal' && typeof cancelTelegramLogin === 'function') cancelTelegramLogin();
    const modal = document.getElementById(modalId);
    if (modal) {
        if (document.activeElement) document.activeElement.blur(); // <-- ДОБАВЛЕНО: Снимаем фокус
        modal.classList.remove('show', 'visible');
        modal.setAttribute('aria-hidden', 'true');
        document.body.style.overflow = '';
    }
}

function showConfirmModal(title, message, onConfirm, onCancel) {
    const modal = document.createElement('div');
    modal.className = 'modal show visible';
    modal.innerHTML = `
        <div class="modal-content confirm-modal">
            <h3>${escapeHtml(title)}</h3>
            <p class="modal-text">${escapeHtml(message)}</p>
            <div class="modal-actions">
                <button class="btn btn-primary confirm-yes">Да</button>
                <button class="btn btn-secondary confirm-no">Отмена</button>
            </div>
        </div>
    `;
    
    document.body.appendChild(modal);
    
    const yesBtn = modal.querySelector('.confirm-yes');
    const noBtn = modal.querySelector('.confirm-no');
    
    const cleanup = () => {
        modal.remove();
    };
    
    yesBtn.onclick = () => {
        cleanup();
        if (onConfirm) onConfirm();
    };
    
    noBtn.onclick = () => {
        cleanup();
        if (onCancel) onCancel();
    };
    
    // Закрытие по ESC
    const escHandler = (e) => {
        if (e.key === 'Escape') {
            cleanup();
            if (onCancel) onCancel();
            document.removeEventListener('keydown', escHandler);
        }
    };
    document.addEventListener('keydown', escHandler);
}

function showAlertModal(title, message, type = 'info') {
    const icons = {
        success: '✅',
        error: '❌',
        warning: '⚠️',
        info: 'ℹ️'
    };
    
    const modal = document.createElement('div');
    modal.className = 'modal show visible';
    modal.innerHTML = `
        <div class="modal-content alert-modal alert-${type}">
            <div class="alert-icon">${icons[type] || icons.info}</div>
            <h3>${escapeHtml(title)}</h3>
            <p class="modal-text">${escapeHtml(message)}</p>
            <div class="modal-actions">
                <button class="btn btn-primary alert-ok">OK</button>
            </div>
        </div>
    `;
    
    document.body.appendChild(modal);
    
    const okBtn = modal.querySelector('.alert-ok');
    
    const cleanup = () => {
        modal.remove();
    };
    
    okBtn.onclick = cleanup;
    
    // Закрытие по ESC
    const escHandler = (e) => {
        if (e.key === 'Escape') {
            cleanup();
            document.removeEventListener('keydown', escHandler);
        }
    };
    document.addEventListener('keydown', escHandler);
}

function showPromptModal(title, message, defaultValue = '', onConfirm, onCancel) {
    const modal = document.createElement('div');
    modal.className = 'modal show visible';
    modal.innerHTML = `
        <div class="modal-content prompt-modal">
            <h3>${escapeHtml(title)}</h3>
            <p class="modal-text">${escapeHtml(message)}</p>
            <input type="text" class="form-input prompt-input" value="${escapeHtml(defaultValue)}">
            <div class="modal-actions">
                <button class="btn btn-primary prompt-ok">OK</button>
                <button class="btn btn-secondary prompt-cancel">Отмена</button>
            </div>
        </div>
    `;
    
    document.body.appendChild(modal);
    
    const input = modal.querySelector('.prompt-input');
    const okBtn = modal.querySelector('.prompt-ok');
    const cancelBtn = modal.querySelector('.prompt-cancel');
    
    const cleanup = () => {
        modal.remove();
    };
    
    okBtn.onclick = () => {
        const value = input.value.trim();
        cleanup();
        if (onConfirm) onConfirm(value);
    };
    
    cancelBtn.onclick = () => {
        cleanup();
        if (onCancel) onCancel();
    };
    
    // Enter для подтверждения
    input.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            okBtn.click();
        }
    });
    
    // ESC для отмены
    const escHandler = (e) => {
        if (e.key === 'Escape') {
            cleanup();
            if (onCancel) onCancel();
            document.removeEventListener('keydown', escHandler);
        }
    };
    document.addEventListener('keydown', escHandler);
    
    // Фокус на input
    setTimeout(() => input.focus(), 100);
}

function showSection(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'block';
}

function hideSection(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
}

function showLoading(show, options = {}) {
    const overlay = document.getElementById('loading-overlay');
    if (!overlay) return;
    const novelEditor = show && options.variant === 'novel-editor';
    overlay.classList.toggle('novel-editor-loading-mode', novelEditor);

    // Показываем/скрываем сам оверлей (темный фон)
    overlay.style.display = show ? 'flex' : 'none';

    if (show) {
        // Очищаем предыдущее содержимое
        overlay.innerHTML = '';

        // --- КЛЮЧЕВОЕ РЕШЕНИЕ: Что показать? ---
        if (options.animationType) {
            // ПОКАЗЫВАЕМ КАСТОМНУЮ АНИМАЦИЮ
            overlay.innerHTML = '<div id="custom-loading-animation"></div>'; // Контейнер для анимации
            overlay.classList.add('custom-animation-mode'); // Добавляем класс для стилизации фона, если нужно

            // Вызываем нужную функцию для отрисовки анимации
            if (options.animationType === 'bubbles') {
                showBubbleLoadingAnimation(); // Новое имя функции
            } else if (options.animationType === 'book') {
                showBookLoadingAnimation(); // Новое имя функции
            }
            // Можно добавить другие типы анимации
        } else {
            // ПОКАЗЫВАЕМ СТАНДАРТНОЕ ОКНО
            overlay.classList.remove('custom-animation-mode'); // Убираем класс кастомной анимации
            overlay.innerHTML = `
                <div class="loading-box"${novelEditor ? ' role="status" aria-live="polite"' : ''}>
                    ${novelEditor ? `<span class="novel-editor-loader-icon" aria-hidden="true">${renderUiIcon('edit')}</span>` : '<div class="loading-spinner-large"></div>'}
                    <h3 id="loading-title">${options.title || 'Загрузка...'}</h3>
                    <p id="loading-description">${options.description || ''}</p>
                    ${options.progress ? `
                        <div class="progress-container" id="progress-container">
                            <div class="progress-bar">
                                <div class="progress-fill" id="progress-fill" style="width: 0%;"></div>
                            </div>
                            ${novelEditor ? '' : '<span id="progress-text">0%</span>'}
                        </div>` : novelEditor ? '<div class="novel-editor-loading-track" aria-hidden="true"></div>' : ''}
                </div>
            `;
            // Обновляем прогресс, если нужно
            if (options.progress) {
                updateProgress(0, options.description || '');
            }
        }
    } else {
        // При скрытии просто очищаем
        overlay.classList.remove('custom-animation-mode');
        overlay.innerHTML = '';
    }
}

function updateProgress(percent, text = '') {
    const progressFill = document.getElementById('progress-fill');
    const progressText = document.getElementById('progress-text');
    const loadingDesc = document.getElementById('loading-description');
    
    if (progressFill) {
        progressFill.style.width = `${Math.min(100, Math.max(0, percent))}%`;
    }
    
    if (progressText) {
        progressText.textContent = `${Math.round(percent)}%`;
    }
    
    if (text && loadingDesc) {
        loadingDesc.textContent = text;
    }
}

function getDisplayRoleName(role) {
    // 1. Берем тему из STATE, которую мы получили от сервера в initializeApp
    const currentThemeName = STATE.currentRoleTheme || 'default';
    
    // 2. Ищем объект темы в справочнике ROLE_THEMES (он у тебя в начале script.js)
    const theme = ROLE_THEMES[currentThemeName] || ROLE_THEMES['default'];
    
    // 3. Возвращаем перевод для конкретной роли
    return theme[role] || ROLE_THEMES.default[role] || role;
}

function showBubbleLoadingAnimation() {
    const container = document.querySelector('#loading-overlay #custom-loading-animation');
    if (!container){
        console.error("Контейнер #custom-loading-animation не найден внутри #loading-overlay!");
        return;
    }

    let bubblesHtml = '<div class="bubbles-container">';

    const bubbleCount = 50; // Оставляем 50
    const blurProbability = 0.4; // Оставляем 40%
    // ✨ 1. Увеличиваем силу размытия ✨
    const blurAmount = '4px';  // Попробуем 3px (было 1.5px)

    for (let i = 0; i < bubbleCount; i++) {
        const size = 5 + Math.random() * 25;
        const left = Math.random() * 100;
        const delay = Math.random() * 5;
        const duration = 5 + Math.random() * 5;
        let opacity = 0.1 + Math.random() * 0.3; // Начальная прозрачность

        let individualStyle = '';

        if (Math.random() < blurProbability) {
            individualStyle += `filter: blur(${blurAmount});`;
            // ✨ 2. Затемняем: Уменьшаем opacity еще сильнее для размытых ✨
            opacity = Math.max(0.02, opacity * 0.4); // Уменьшаем на 60%, минимум 0.02 (было * 0.7)
        }

        bubblesHtml += `
            <div class="bubble" style="
                left: ${left}%;
                width: ${size}px;
                height: ${size}px;
                opacity: ${opacity};
                animation-delay: ${delay}s;
                animation-duration: ${duration}s;
                ${individualStyle}
            "></div>`;
    }
    bubblesHtml += '</div>';

    container.innerHTML = bubblesHtml;
}

function showFishLoading() {
    const overlay = document.getElementById('loading-overlay');
    if (!overlay) return;
    
    const loadingBox = overlay.querySelector('.loading-box');
    if (!loadingBox) return;
    
    loadingBox.classList.add('fish-loading');
    
    // Создаём рыбок
    const fishContainer = document.createElement('div');
    fishContainer.className = 'fish-container';
    
    const fishes = ['🐟', '🐠', '🐡', '🦈', '🐙'];
    
    for (let i = 0; i < 5; i++) {
        const fish = document.createElement('div');
        fish.className = 'swimming-fish';
        fish.textContent = fishes[i % fishes.length];
        fish.style.top = `${20 + i * 15}%`;
        fish.style.animationDelay = `${i * 0.5}s`;
        fish.style.animationDuration = `${4 + Math.random() * 2}s`;
        fishContainer.appendChild(fish);
    }
    
    loadingBox.appendChild(fishContainer);
}

function renderBookLoadingMarkup(compact = false) {
    return `<div class="page-loading-animation${compact ? ' is-compact' : ''}" role="status" aria-live="polite">
        <div class="book" aria-hidden="true">
            <span class="book__shadow"></span>
            <span class="book__cover book__cover--left"></span><span class="book__cover book__cover--right"></span>
            <span class="book__page book__page--left"></span><span class="book__page book__page--right"></span>
            <span class="book__leaf"></span><span class="book__leaf book__leaf--2"></span><span class="book__leaf book__leaf--3"></span>
            <span class="book__spine"></span>
        </div>
        <span class="book-loading-label">Загрузка…</span>
    </div>`;
}

function showBookLoadingAnimation() {
    const container = document.getElementById('custom-loading-animation');
    if (container) container.innerHTML = renderBookLoadingMarkup(true);
}

function showToast(message, type = 'info', duration = 3600) {
    const container = document.getElementById('toast-container');
    if (!container) {
        console.log(`🔔 [${type}]:`, message);
        return;
    }

    const allowedTypes = ['success', 'error', 'warning', 'info'];
    const normalizedType = allowedTypes.includes(type) ? type : 'info';
    const normalizedDuration = Math.min(
        10000,
        Math.max(1800, Number(duration) || 3600)
    );
    const cleanMessage = String(message || '')
        .replace(/^\s*[✅❌⚠️ℹ️🔔]\s*/u, '')
        .trim();
    const iconNames = {
        success: 'check',
        error: 'close',
        warning: 'warning',
        info: 'info'
    };

    // Не даём серии сообщений закрыть весь интерфейс.
    while (container.children.length >= 4) {
        const oldestToast = container.firstElementChild;
        if (typeof oldestToast?._dismissToast === 'function') {
            oldestToast._dismissToast(true);
        } else {
            oldestToast?.remove();
        }
    }

    const toast = document.createElement('div');
    toast.className = `toast toast-${normalizedType}`;
    toast.setAttribute('role', normalizedType === 'error' ? 'alert' : 'status');

    toast.innerHTML = `
        <span class="toast-icon" aria-hidden="true">
            <svg class="ui-icon" focusable="false"><use href="assets/icons.svg#icon-${iconNames[normalizedType]}"></use></svg>
        </span>
        <div class="toast-content">
            <p class="toast-message">${escapeHtml(cleanMessage)}</p>
        </div>
        <button type="button" class="toast-close" aria-label="Закрыть уведомление">
            <svg class="ui-icon" aria-hidden="true" focusable="false"><use href="assets/icons.svg#icon-close"></use></svg>
        </button>
    `;

    container.appendChild(toast);

    let removeTimer = null;
    let dismissed = false;
    const dismissToast = (immediate = false) => {
        if (dismissed) return;
        dismissed = true;
        if (removeTimer) clearTimeout(removeTimer);
        if (immediate) {
            toast.remove();
            return;
        }
        toast.classList.remove('show');
        toast.classList.add('hide');
        setTimeout(() => toast.remove(), 240);
    };
    toast._dismissToast = dismissToast;
    toast.querySelector('.toast-close')?.addEventListener('click', () => dismissToast());

    requestAnimationFrame(() => {
        toast.classList.add('show');
        removeTimer = setTimeout(() => dismissToast(), normalizedDuration);
    });
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function renderReadingError(container, { title, description, retry, novelId, illustrate = true }) {
    const destination = novelId ? `?page=novel-details&amp;id=${encodeURIComponent(novelId)}` : '?page=catalog';
    const backLink = `<a class="chapter-error-action" href="${destination}" onclick="handleLinkClick(event)">${renderUiIcon('arrow-left')} ${novelId ? 'К оглавлению' : 'В каталог'}</a>`;
    const illustration = illustrate ? `<svg class="chapter-error-jellyfish" viewBox="0 0 144 110" width="144" height="110" aria-hidden="true" focusable="false">
        <path class="chapter-error-current" d="M7 60c16-9 30-11 45-5s32 7 48 1 26-4 37 0M22 82c10-5 19-6 29-2m61-11c9-4 17-4 23-1"/>
        <path class="chapter-error-bell" d="M41 53C37 27 53 14 75 14c22 0 39 16 39 37-10 4-15-3-23-1s-12 9-21 4c-7-4-10-2-16 1-5 3-9 1-13-2Z"/>
        <path class="chapter-error-tentacles" d="M55 55c-7 14 5 16 2 26m14-26c-4 10 6 13 2 21s-3 11 1 19m14-44c-5 13 8 17 4 30m13-28c-4 9 3 13 3 19"/>
        <circle cx="22" cy="41" r="3"/><circle cx="125" cy="33" r="2"/><circle cx="32" cy="70" r="1.5"/>
    </svg>` : '';
    container.innerHTML = `${novelId ? `<nav class="page-content reader-error-back" aria-label="Навигация по новелле">${backLink}</nav>` : ''}
        <section class="page-content chapter-read-error${novelId ? ' has-back-link' : ''}" role="alert">
        ${illustration}<h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p>
        <div class="chapter-error-actions">
            ${retry ? `<button type="button" class="chapter-error-action" data-retry-page>${renderUiIcon('refresh')} Повторить загрузку</button>` : ''}
            ${novelId ? '' : backLink}
        </div>
    </section>`;
    if (retry) container.querySelector('[data-retry-page]').addEventListener('click', retry);
}

function retryReadingPage() {
    const { page, params } = readPageRoute(new URLSearchParams(window.location.search));
    void renderPage(page, params);
}

function formatNumber(num) {
    if (!num) return '0';
    return new Intl.NumberFormat('ru-RU').format(num);
}

function truncateText(text, maxLength) {
    if (!text || text.length <= maxLength) return escapeHtml(text);
    return escapeHtml(text.substring(0, maxLength)) + '...';
}

function getNounEnding(number, one, two, five) {
    const n = Math.abs(number) % 100;
    const n1 = n % 10;
    if (n > 10 && n < 20) return five;
    if (n1 > 1 && n1 < 5) return two;
    if (n1 === 1) return one;
    return five;
}

function makeLinksClickable(text) {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    return escapeHtml(text).replace(urlRegex, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}

function formatDate(dateString) {
    if (!dateString) return 'Неизвестно';
    const date = new Date(dateString);
    return date.toLocaleDateString('ru-RU', { 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric' 
    });
}

function getAvatarFallbackStorageKey(user = STATE.currentUser) {
    return user?.user_id == null ? '' : `profile_${user.user_id}_avatar_fallback`;
}

function getAvatarFallbackMode(user = STATE.currentUser) {
    const key = getAvatarFallbackStorageKey(user);
    if (!key) return 'silhouette';
    try {
        return localStorage.getItem(key) === 'silhouette' ? 'silhouette' : 'initials';
    } catch {
        return 'initials';
    }
}

function renderAvatarFallbackStamp({
    username = STATE.currentUser?.username || '',
    mode = getAvatarFallbackMode(),
    hidden = false
} = {}) {
    const words = String(username).match(/[\p{L}\p{N}]+/gu) || [];
    const initials = words.slice(0, 2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase();
    const showSilhouette = mode === 'silhouette' || !initials;
    const content = showSilhouette
        ? '<svg class="ui-icon" aria-hidden="true" focusable="false"><use href="assets/icons.svg?v=20261206avatar-stamp#icon-avatar-silhouette"></use></svg>'
        : initials;
    return `<span class="header-avatar-fallback" data-avatar-fallback="${showSilhouette ? 'silhouette' : 'initials'}" aria-hidden="true"${hidden ? ' hidden' : ''}>${content}</span>`;
}

function renderHeaderAvatarFallback(button) {
    button.innerHTML = renderAvatarFallbackStamp();
}

function updateHeaderProfileAvatar(button = document.getElementById('profile-btn')) {
    if (!button) return;
    const avatarUrl = STATE.currentUser?.avatar_url;
    if (avatarUrl && avatarUrl !== 'null' && avatarUrl !== 'undefined') {
        const currentImage = button.querySelector('img.header-avatar-image');
        if (currentImage && currentImage.getAttribute('src') === avatarUrl) return;
        const image = document.createElement('img');
        image.alt = '';
        image.className = 'header-avatar-image';
        image.addEventListener('error', () => {
            if (image.parentNode === button) renderHeaderAvatarFallback(button);
        }, { once: true });
        button.replaceChildren(image);
        image.src = avatarUrl;
    } else {
        renderHeaderAvatarFallback(button);
    }
}
function updateUserDisplay() {
    const loginBtn = document.getElementById('login-btn');
    const userInfoBlock = document.getElementById('user-info');
    const adminBtn = document.getElementById('admin-btn');

    if (!loginBtn || !userInfoBlock) {
        console.error("UI elements not found!");
        return;
    }

    if (STATE.currentUser) {
        // Показываем профиль
        loginBtn.style.display = 'none';
        userInfoBlock.style.display = 'flex';
        
        // Обновляем имя и аватар
        const userNameEl = document.getElementById('user-name');
        const userAvatarEl = document.getElementById('user-avatar');
        
        if (userNameEl) userNameEl.textContent = STATE.currentUser.username;
        if (userAvatarEl) userAvatarEl.textContent = STATE.currentUser.username[0].toUpperCase();
        
        // Управление кнопками на основе ролей
        const role = STATE.currentUser.role;
        
        // Админ панель
        if (adminBtn) {
            adminBtn.style.display = hasUserPermission('access_admin') ? 'inline-flex' : 'none';
        }
        
        // Добавляем классы к документу для CSS
        document.documentElement.setAttribute('data-user-role', role);
        document.documentElement.classList.toggle('is-admin', hasUserPermission('access_admin'));
        document.documentElement.classList.toggle('can-create', checkUserPermission('create'));

        updateHeaderProfileAvatar();
        
    } else {
        // Неавторизован
        loginBtn.style.display = '';
        userInfoBlock.style.display = 'none';
        if (adminBtn) adminBtn.style.display = 'none';

        const userAvatarHeader = document.querySelector('#user-info .user-icon');
        if (userAvatarHeader) renderHeaderAvatarFallback(userAvatarHeader);
        
        // Убираем классы
        document.documentElement.classList.remove('is-admin', 'can-create');
        document.documentElement.removeAttribute('data-user-role');
    }

    if (typeof syncNotificationHeaderForUser === 'function') {
        syncNotificationHeaderForUser();
    }
}

function hasUserPermission(key, fallback = STATE.currentUser?.role === 'admin') {
    const user = STATE.currentUser;
    if (!user) return false;
    if (user.role === 'owner' || String(user.user_id) === '0') return true;
    return user.permission_overrides?.[key] ?? user.permission_defaults?.[key] ?? fallback;
}

function checkUserPermission(action, novel) {
    if (!STATE.currentUser) return false;
    
    const userId = STATE.currentUser.user_id;
    const role = STATE.currentUser.role;
    if (action === 'create') return hasUserPermission('create_novel', ['creator', 'admin'].includes(role));
    if (action === 'edit') {
        const ownNovel = novel && String(novel.creator_id) === String(userId);
        return Boolean((ownNovel || hasUserPermission('moderate_novels')) && hasUserPermission('edit_novel', true));
    }
    
    // Владелец может всё
    if (userId === 0 || role === 'owner') return true;
    
    // Админы могут всё
    if (role === 'admin') return true;
    
    return false;
}

document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') {
        return;
    }

    document.querySelectorAll('.modal.show').forEach(modal => {
        hideModal(modal.id);
    });
});

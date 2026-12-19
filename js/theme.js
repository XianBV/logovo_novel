/* ==========================================
   ЛОГОВО НОВЕЛЛ — ТЕМЫ
   
   ========================================== */

let currentThemePalette = document.documentElement.dataset.theme || 'hybrid';
let currentThemeMode = document.documentElement.dataset.mode || 'light';

function renderThemeIcon(name) {
    return `<svg class="ui-icon" aria-hidden="true" focusable="false"><use href="assets/icons.svg?v=20261202theme#icon-${name}"></use></svg>`;
}

function toggleThemeMode() {
    const newMode = currentThemeMode === 'light' ? 'dark' : 'light';
    localStorage.setItem('novel-library-auto','false');
    applyTheme(currentThemePalette, newMode);
    globalThis.personalDisplay?.remember('site_mode', newMode);
}

/**
 * Применяет выбранную палитру и режим
 * @param {string} palette - Название палитры (classic, sunset, etc.)
 * @param {string} mode - Режим (light или dark)
 */
function applyTheme(palette, mode) {
    const html = document.documentElement;
    html.setAttribute('data-theme', palette);
    html.setAttribute('data-mode', mode);

    // ✨ НОВОЕ: Обновляем кнопку в панели настроек чтения (если она открыта) ✨
    const readerThemeBtn = document.getElementById('reader-theme-toggle-btn');
    if (readerThemeBtn) {
        readerThemeBtn.innerHTML = mode === 'dark'
            ? `Тема: Светлая ${renderThemeIcon('sun-moon')}`
            : `Тема: Тёмная ${renderThemeIcon('sun-moon')}`;
    }
    // ✨ КОНЕЦ ✨

    document.querySelectorAll('.theme-option').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.theme === palette));
    });

    localStorage.setItem('novel-library-mode', mode);

    // Обновляем глобальные переменные
    currentThemePalette = palette;
    currentThemeMode = mode;
    const toggle = document.getElementById('auto-theme-toggle');
    if (toggle) toggle.checked = autoThemeEnabled();
}

/**
 * Устанавливает новую палитру, сохраняя текущий режим
 * @param {string} newPalette - Название новой палитры
 */
function setThemePalette(newPalette) {
    localStorage.setItem('novel-library-palette', newPalette);
    applyTheme(newPalette, currentThemeMode);
    globalThis.personalDisplay?.remember('site_palette', newPalette);
}

function autoThemeEnabled() {
    return localStorage.getItem('novel-library-auto') === 'true';
}
function automaticThemeMode() {
    const hour = new Date().getHours();
    return hour >= 7 && hour < 19 ? 'light' : 'dark';
}

// ✨ Добавляем новые обработчики событий
// Эту функцию нужно вызвать один раз внутри setupEventListeners()
function setupThemeSwitcher() {
    const themeToggleBtn = document.getElementById('theme-toggle');
    const themeMenu = document.getElementById('theme-menu');
    if (!themeToggleBtn || !themeMenu) return;

    let longPressTimer;
    const setMenuOpen = (open, focus = false) => {
        themeMenu.classList.toggle('hidden', !open);
        themeToggleBtn.setAttribute('aria-expanded', String(open));
        if (focus) {
            if (open) themeMenu.querySelector('.theme-option[aria-pressed="true"]')?.focus();
            else themeToggleBtn.focus();
        }
    };

    // ОБЫЧНЫЙ КЛИК: переключение light/dark
    themeToggleBtn.addEventListener('click', toggleThemeMode);
    const auto = document.getElementById('auto-theme-toggle');
    auto?.addEventListener('change', () => {
        localStorage.setItem('novel-library-auto',String(auto.checked));
        applyTheme(currentThemePalette, auto.checked ? automaticThemeMode() : currentThemeMode);
        if (auto.checked) globalThis.personalDisplay?.remember('site_auto', true);
        else globalThis.personalDisplay?.remember('site_mode', currentThemeMode);
    });
    function refreshMode() {
        if (autoThemeEnabled() && currentThemeMode !== automaticThemeMode()) {
            applyTheme(currentThemePalette, automaticThemeMode());
        }
    }
    refreshMode();
    window.setInterval(refreshMode, 60000);

    // ПРАВЫЙ КЛИК (для ПК): открывает меню палитр
    themeToggleBtn.addEventListener('contextmenu', (e) => {
        e.preventDefault(); // Отменяем стандартное меню браузера
        clearTimeout(longPressTimer);
        const fromTouch = e.pointerType === 'touch';
        setMenuOpen(fromTouch || themeMenu.classList.contains('hidden'), !fromTouch);
    });

    // ДОЛГОЕ НАЖАТИЕ (для телефонов): открывает меню палитр
    themeToggleBtn.addEventListener('touchstart', () => {
        longPressTimer = setTimeout(() => {
            setMenuOpen(true);
        }, 500); // 500 мс = 0.5 секунды
    });

    themeToggleBtn.addEventListener('touchend', (event) => {
        clearTimeout(longPressTimer);
        if (!themeMenu.classList.contains('hidden') && event.cancelable) event.preventDefault();
    });
    themeToggleBtn.addEventListener('touchcancel', () => clearTimeout(longPressTimer));

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !themeMenu.classList.contains('hidden')) setMenuOpen(false, true);
    });

    // Закрываем меню, если кликнуть куда-то еще
    document.addEventListener('click', (e) => {
        if (!themeToggleBtn.contains(e.target) && !themeMenu.contains(e.target)) {
            setMenuOpen(false);
        }
    });

    // Обработчики для кнопок внутри меню палитр
    document.querySelectorAll('.theme-option').forEach(button => {
        button.addEventListener('click', () => {
            const newPalette = button.dataset.theme;
            setThemePalette(newPalette);
            setMenuOpen(false, true);
        });
    });
}

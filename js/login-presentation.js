// Общая сцена для формы входа и изолированного просмотра из настроек.
function loginScene() {
    return `<div class="login-river" aria-hidden="true">
        <div class="login-boat"><i></i></div>
    </div>
    <div class="login-welcome" role="status" hidden>
        <div class="login-lights" aria-hidden="true"><i></i><i></i><i></i></div>
        <strong>С возвращением<span></span></strong>
        <small>Загружаем библиотеку…</small>
    </div>`;
}

function loginWelcome(box, user) {
    const name = user?.username?.trim();
    const welcome = box.querySelector('.login-welcome');
    welcome.querySelector('strong span').textContent = name ? ', ' + name : '!';
    welcome.hidden = false;
    box.querySelector('.login-sheet').inert = true;
    box.dataset.phase = 'welcome';
}

function loginCheckButton(button, text) {
    const label = button.innerHTML;
    button.innerHTML = '<span class="login-dots" aria-hidden="true"><i></i><i></i><i></i></span>' + text;
    return () => { button.innerHTML = label; };
}

window.loginPresentation = (() => {
    const modal = document.getElementById('auth-modal');
    const box = modal.querySelector('.login-window');
    const sheet = box.querySelector('.login-sheet');
    const marker = 'lair-login-transition';
    let opener, previousOverflow;
    box.insertAdjacentHTML('afterbegin', loginScene());

    function open() {
        if (modal.classList.contains('show')) return;
        opener = document.activeElement;
        previousOverflow = document.body.style.overflow;
        if (box.dataset.phase !== 'welcome') box.dataset.theme = STATE.loginTheme || 'river';
        requestAnimationFrame(() => {
            if (!modal.classList.contains('show') || modal.contains(document.activeElement)) return;
            const input = [...sheet.querySelectorAll('input:not(:disabled)')].find(el => el.getClientRects().length);
            (input || box.querySelector('.login-close')).focus({ preventScroll: true });
        });
    }
    function close() {
        if (box.dataset.phase === 'welcome') {
            box.querySelector('.login-welcome').hidden = true;
            delete box.dataset.phase;
            sheet.inert = false;
        }
        document.body.style.overflow = previousOverflow || '';
        const target = opener?.isConnected && opener !== document.body ? opener
            : document.getElementById(STATE.currentUser ? 'profile-btn' : 'login-btn');
        target?.focus({ preventScroll: true });
        opener = null;
    }
    modal.addEventListener('click', e => {
        if (e.target === modal) hideModal('auth-modal');
    });
    modal.addEventListener('keydown', e => {
        if (e.key !== 'Tab') return;
        const items = [...modal.querySelectorAll('button:enabled, a[href], input:enabled')]
            .filter(el => el.getClientRects().length && !el.closest('[inert]'));
        const edge = e.shiftKey ? items[0] : items.at(-1);
        if (document.activeElement === edge || !items.includes(document.activeElement)) {
            e.preventDefault();
            (e.shiftKey ? items.at(-1) : items[0])?.focus();
        }
    });
    sheet.addEventListener('input', e => {
        const message = e.target.form?.querySelector('.login-error');
        if (message) message.textContent = '';
    });

    function wait(kind) {
        const button = sheet.querySelector(kind === 'telegram' ? '#telegram-login-button'
            : kind === 'register' ? '#registration-form button' : '#login-form button');
        sheet.querySelectorAll('.login-error').forEach(el => { el.textContent = ''; });
        const text = { login: 'Проверяем данные', register: 'Создаём аккаунт', telegram: 'Проверяем Telegram' };
        let restore;
        const timer = setTimeout(() => {
            box.dataset.phase = 'checking';
            if (button) restore = loginCheckButton(button, text[kind]);
        }, 150);
        sheet.setAttribute('aria-busy', 'true');
        sheet.inert = true;
        return () => {
            clearTimeout(timer);
            restore?.();
            delete box.dataset.phase;
            sheet.inert = false;
            sheet.removeAttribute('aria-busy');
            const error = [...sheet.querySelectorAll('.login-error')].find(el => el.textContent && el.getClientRects().length);
            if (error) error.closest('form')?.querySelector('input[type=password]')?.focus({ preventScroll: true });
        };
    }
    function error(form, message) {
        const el = sheet.querySelector('#' + form + ' .login-error');
        if (!el?.getClientRects().length) return false;
        el.textContent = message;
        return true;
    }
    function beforeReload() {
        const { page } = readPageRoute(new URLSearchParams(location.search));
        if (STATE.isInitialized && isCatalogRoute(page)) saveCatalogHistoryPosition();
        if (!modal.classList.contains('show')) return;
        try {
            sessionStorage.setItem(marker, JSON.stringify({ at: Date.now(), theme: box.dataset.theme }));
        } catch { /* Хранилище вкладки может быть отключено. */ }
    }
    // Маркер одноразовый. В него не попадают имя, пароль или токен.
    function resume(profileHeader) {
        let saved;
        try {
            const raw = sessionStorage.getItem(marker);
            if (!raw) return;
            sessionStorage.removeItem(marker);
            saved = JSON.parse(raw);
        } catch { return; }
        if (!(STATE.currentUser || profileHeader) || !Number.isFinite(saved?.at) || Math.abs(Date.now() - saved.at) > 15000) return;
        const timer = setTimeout(() => {
            const displayUser = STATE.currentUser || profileHeader;
            if (modal.classList.contains('show') || !displayUser) return;
            box.dataset.theme = saved.theme === 'quiet' ? 'quiet' : 'river';
            loginWelcome(box, displayUser);
            showModal('auth-modal', { loadTelegram: false });
        }, 130);
        return () => {
            clearTimeout(timer);
            if (box.dataset.phase === 'welcome') hideModal('auth-modal');
        };
    }
    return { open, close, wait, error, beforeReload, resume };
})();

// Предпросмотр не копирует форму, не запускает Telegram и не меняет сеанс.
function openLoginPreview(theme) {
    const preview = document.createElement('dialog');
    preview.className = 'login-preview';
    preview.setAttribute('aria-label', 'Предпросмотр входа');
    preview.innerHTML = `<div class="login-window">
        ${loginScene()}
        <button class="login-close" type="button" aria-label="Закрыть">${renderUiIcon('close')}</button>
        <div class="login-sheet">
            <h2>Вход</h2>
            <div class="login-sample" aria-hidden="true">Электронная почта<span>reader@example.com</span>
                Пароль<span>••••••••••</span></div>
            <button type="button" class="btn btn-primary">Войти</button>
            <p class="auth-hint">Предпросмотр без отправки данных</p>
        </div>
    </div>`;
    const box = preview.querySelector('.login-window');
    box.dataset.theme = theme;
    const button = preview.querySelector('.btn');
    const timers = [];
    function play() {
        button.disabled = true;
        box.dataset.phase = 'checking';
        const restore = loginCheckButton(button, 'Проверяем данные');
        timers.push(setTimeout(() => loginWelcome(box, STATE.currentUser), 1550));
        timers.push(setTimeout(() => {
            restore();
            delete box.dataset.phase;
            box.querySelector('.login-sheet').inert = false;
            box.querySelector('.login-welcome').hidden = true;
            button.disabled = false;
            button.textContent = 'Повторить';
            button.focus({ preventScroll: true });
        }, 4200));
    }
    preview.querySelector('.login-close').onclick = () => preview.close();
    preview.onclick = e => { if (e.target === preview) preview.close(); };
    preview.onclose = () => { timers.forEach(clearTimeout); preview.remove(); };
    button.onclick = play;
    document.body.append(preview);
    preview.showModal();
    play();
}

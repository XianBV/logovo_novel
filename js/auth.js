/* ==========================================
   ЛОГОВО НОВЕЛЛ — АВТОРИЗАЦИЯ
   Вход, регистрация и выход из аккаунта
   ========================================== */

console.log('📦 auth.js загружен');

// ==========================================
// АУТЕНТИФИКАЦИЯ - EMAIL/ПАРОЛЬ
// ==========================================

function setAuthFormDisabled(formId, disabled) {
    const form = document.getElementById(formId);

    if (!form) {
        return;
    }

    form.querySelectorAll('input, button, select, textarea').forEach(element => {
        element.disabled = disabled;
    });
}

/**
 * Показать форму входа
 */
function showLogin() {
    if (typeof hideAccountHelp === 'function') hideAccountHelp();
    const loginContainer = document.getElementById('auth-container');
    const registrationContainer = document.getElementById('registration-container');

    loginContainer.style.display = 'flex';
    registrationContainer.style.display = 'none';

    setAuthFormDisabled('login-form', false);
    setAuthFormDisabled('registration-form', true);

    const emailInput = document.getElementById('auth-email');
    if (emailInput) {
        emailInput.focus();
    }
    if (typeof prepareTelegramLogin === 'function' && document.getElementById('auth-modal')?.classList.contains('show')) {
        if (typeof cancelTelegramLogin === 'function') cancelTelegramLogin();
        prepareTelegramLogin();
    }
}

/**
 * Показать форму регистрации
 */
function showRegistration() {
    if (typeof hideAccountHelp === 'function') hideAccountHelp();
    const loginContainer = document.getElementById('auth-container');
    const registrationContainer = document.getElementById('registration-container');

    loginContainer.style.display = 'none';
    registrationContainer.style.display = 'flex';

    setAuthFormDisabled('login-form', true);
    setAuthFormDisabled('registration-form', false);

    const usernameInput = document.getElementById('reg-username');
    if (usernameInput) {
        usernameInput.focus();
    }
    if (typeof prepareTelegramLogin === 'function' && document.getElementById('auth-modal')?.classList.contains('show')) {
        if (typeof cancelTelegramLogin === 'function') cancelTelegramLogin();
        prepareTelegramLogin();
    }
}

let authRequestPending = false;

function authFailure(message, form = 'login-form') {
    if (!window.loginPresentation?.error(form, message)) showToast(message, 'error');
}

function handleEmailLogin() {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    if (!email || !password) return authFailure('Заполните все поля');
    return authenticateUser('loginWithEmail', { email, password });
}

async function authenticateUser(action, credentials) {
    if (authRequestPending) return false;
    const telegram = action === 'authenticateTelegram';
    authRequestPending = true;
    let endWait;
    let signedIn = false;
    try {
        endWait = window.loginPresentation?.wait(telegram ? 'telegram' : 'login');
        const response = await apiPostRequest(action, credentials);
        if (!response?.success || !response.user || !response.session_token) {
            if (!telegram && response?.code === 'EMAIL_CONFIRMATION_REQUIRED') {
                endWait?.();
                endWait = null;
                showAccountHelp('resend', credentials.email);
            } else {
                authFailure(response?.error || (telegram ? 'Не удалось войти через Telegram.' : 'Неверная почта или пароль.'));
            }
            return false;
        }
        const { user } = response;
        localStorage.setItem('session_token', response.session_token);
        localStorage.setItem('currentUser', JSON.stringify(user));
        localStorage.setItem('userRole', user.role);
        localStorage.setItem('userFeatures', JSON.stringify(user.features || []));
        STATE.currentUser = user;
        signedIn = true;
        // Обновляем весь сеанс, включая разрешения и персональные данные каталога.
        setTimeout(() => window.location.reload(), 0);
        window.loginPresentation?.beforeReload();
        updateUserDisplay();
        return true;
    } catch {
        if (signedIn) return true;
        authFailure('Не удалось войти. Проверьте соединение и попробуйте снова.');
        return false;
    } finally {
        if (!signedIn) {
            authRequestPending = false;
            endWait?.();
        }
    }
}

/**
 * Регистрация нового пользователя
 */
async function handleRegistration() {
    const username = document.getElementById('reg-username').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const password = document.getElementById('reg-password').value;
    
    if (!username || !email || !password) {
        showToast('Заполните все поля', 'warning');
        return;
    }
    
    if (password.length < 8 || password.length > 128) {
        showToast('Пароль должен содержать от 8 до 128 символов', 'warning');
        return;
    }
    if (!/^[\x21-\x7E]+$/.test(password)) {
        showToast('Используйте латинские буквы, цифры и стандартные знаки без пробелов', 'warning');
        return;
    }
    
    if (authRequestPending) return;
    authRequestPending = true;
    let endWait;
    try {
        endWait = window.loginPresentation?.wait('register');
        
        const response = await apiPostRequest('registerWithEmail', {
            username: username,
            email: email,
            password: password
        });
        
        if (response.success) {
            endWait?.();
            endWait = null;
            if (response.verification_required) {
                document.getElementById('reg-password').value = '';
                if (response.retry_after) rememberAccountEmailCooldown(email, 'resend', response.retry_after);
                showAccountHelp(response.confirmation_id ? 'verify' : 'resend', email, response.message, response.confirmation_id);
                return;
            }
            showToast('Регистрация успешна! Войдите в систему.', 'success');
            
            document.getElementById('reg-password').value = '';
            // Переключаемся через функцию, которая правильно
            // включает форму входа и отключает регистрацию
            showLogin();// Подставляем зарегистрированный email
            document.getElementById('auth-email').value = email;

            // Поле пароля входа оставляем пустым
            document.getElementById('auth-password').value = '';

            // Сразу переводим курсор в пароль
            document.getElementById('auth-password').focus();
        } else {
            authFailure(response.error || 'Не удалось зарегистрироваться.', 'registration-form');
        }
    } catch {
        authFailure('Не удалось зарегистрироваться.', 'registration-form');
    } finally {
        authRequestPending = false;
        endWait?.();
    }
}

/**
 * Выход из системы
 */
async function handleLogout() {
    // Получаем токен, чтобы отправить его на сервер для завершения сессии
    const session_token = localStorage.getItem('session_token');

    // ✅ Немедленно очищаем все локальные данные о пользователе
    localStorage.removeItem('session_token');
    localStorage.removeItem('currentUser');
    localStorage.removeItem('userRole'); // Также чистим роль
    localStorage.removeItem('userFeatures'); // и права
    STATE.currentUser = null;
    clearCache(); // Очищаем кэш данных
    
    // ✅ В фоне отправляем запрос на сервер, чтобы он тоже завершил сессию.
    // Нам не нужно ждать ответа, поэтому мы не используем await.
    if (session_token) {
        apiPostRequest('logout', { session_token })
            .catch(e => console.warn('Фоновый выход не удался:', e));
    }

    showToast('Вы вышли из системы. Переход на главную...', 'info');

    // 3. ✨ КЛЮЧЕВОЕ ИЗМЕНЕНИЕ: Жесткий редирект на чистый URL (Главную) ✨
    // Это уберет все параметры типа ?page=profile и предотвратит ошибку
    setTimeout(() => {
        window.location.href = window.location.origin + window.location.pathname;
    }, 500);
}

window.onTelegramAuth = credentials => authenticateUser('authenticateTelegram', credentials);

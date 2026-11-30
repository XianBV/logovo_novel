/* ==========================================
   ЛОГОВО НОВЕЛЛ — API
   Запросы к Google Apps Script
   ========================================== */

const pendingApiReads = new Map();
const latestApiReads = new Map();
const AUTHORIZED_READS = new Set([
    'getNovel', 'getChapter', 'getChapterForEdit', 'getNovelPermissions', 'getAuthor', 'searchUserForPermission',
    'getAdminContentList', 'getAdminErrors', 'getDashboardData', 'getAllUsers', 'searchUsers',
    'getTrash', 'getSubmissions', 'getSetting'
]);
let apiReadId = 0;
let apiCacheVersion = 0;
const CONFIGURED_API_BASE = String(window.LOVO_API_BASE || '').replace(/\/$/, '');
const IS_LOCAL_SITE = ['127.0.0.1', 'localhost'].includes(window.location.hostname);
const NORMAL_API_BASE = CONFIGURED_API_BASE || (
    window.location.port === '3000'
        ? `${window.location.origin}/api`
        : (IS_LOCAL_SITE ? 'http://127.0.0.1:3000/api' : '')
);
const NORMAL_GET_ACTIONS = new Set([
    'getNextChapterNumber',
    'checkChapterNumber',
    'getTags',
    'getCommonGlossary',
    'searchAuthors',
    'getAuthor',
    'getAuthorSeries',
    'getAdminContentList',
    'getNovel',
    'getChapter',
    'getChapterForEdit',
    'getReadingLists',
    'getProfilePreferences',
    'getReadingProgress',
    'getNotifications',
    'getNotificationShelfSettings',
    'getMyCreatedNovels',
    'getTrash',
    'getNovelPermissions',
    'searchUserForPermission',
    'getUserPublicProfile',
    'getSubmissions',
    'getDashboardData',
    'getAdminPublicationCalendar',
    'getAdminTranslationContext',
    'getTranslationCalendar',
    'getAdminErrors',
    'getAllUsers',
    'searchUsers',
    'getUserPermissionOverrides',
    'getSetting',
    'cleanupSessions'
]);

function getNormalApiBase() {
    if (NORMAL_API_BASE) return NORMAL_API_BASE;
    throw new Error('Адрес серверной функции Supabase ещё не указан в js/config.js');
}

function shouldUseNormalGet(action, data) {
    return NORMAL_GET_ACTIONS.has(action) || (
        action === 'getInitialData' && (data.scope === 'session' || data.scope === 'full')
    );
}

console.log('📦 api.js загружен');

// ==========================================
// API КОММУНИКАЦИЯ - ОПТИМИЗИРОВАННАЯ
// ==========================================

// ✅ ПРАВИЛЬНАЯ И РАБОЧАЯ ВЕРСИЯ ДЛЯ ПОЛУЧЕНИЯ ДАННЫХ (GET-ЗАПРОСЫ)
function updateAuthorSeriesCache(authorId, result, sessionToken) {
    if (localStorage.getItem('session_token') !== sessionToken) return;
    const params = { author_id: String(authorId) };
    if (sessionToken) params.session_token = sessionToken;
    const cacheKey = `getAuthorSeries_${JSON.stringify(params)}`;
    pendingApiReads.delete(cacheKey);
    latestApiReads.delete(cacheKey);
    STATE.cache.data[cacheKey] = { data: result, timestamp: Date.now() };
}

function apiRequest(action, data = {}, forceFresh = false) {
    // Параметры вызывающего кода могут использоваться повторно после смены сессии.
    data = { ...data };
    // Добавляем токен сессии, если он есть
    const sessionToken = localStorage.getItem('session_token');
    if (sessionToken) {
        data.session_token = sessionToken;
    }

    const cacheKey = `${action}_${JSON.stringify(data)}`;
    const cacheResponse = !sessionToken || !AUTHORIZED_READS.has(action);

// Проверяем кэш, НО игнорируем его для опроса статуса
    if (cacheResponse && !forceFresh && STATE.cache.data[cacheKey]) {
        const cached = STATE.cache.data[cacheKey];
        if (Date.now() - cached.timestamp < STATE.cache.ttl) {
            console.log(`💾 Кэш: ${action}`);
            return Promise.resolve(cached.data);
        }
    }

    if (shouldUseNormalGet(action, data)) {
        if (!forceFresh && pendingApiReads.has(cacheKey)) return pendingApiReads.get(cacheKey);
        const { session_token: token, ...query } = data;
        const params = new URLSearchParams({ action, ...query });
        const headers = token ? { 'X-Session-Token': token } : {};
        const url = `${getNormalApiBase()}/query?${params}`;
        const cacheVersion = apiCacheVersion;
        const readId = ++apiReadId;
        latestApiReads.set(cacheKey, readId);
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), action === 'getChapterForEdit' ? 60000 : 30000);
        const request = Promise.resolve().then(() => fetch(url, { headers, signal: controller.signal }))
            .then(async response => {
                const result = await response.json();
                if (!response.ok) throw new Error(result.error || `Ошибка сервера: HTTP ${response.status}`);
                if (cacheResponse && result?.success !== false && cacheVersion === apiCacheVersion && latestApiReads.get(cacheKey) === readId && localStorage.getItem('session_token') === sessionToken) {
                    STATE.cache.data[cacheKey] = { data: result, timestamp: Date.now() };
                }
                return result;
            })
            .catch(error => {
                if (controller.signal.aborted) throw new Error('Сервер не ответил вовремя. Повторите загрузку.');
                throw error;
            })
            .finally(() => {
                clearTimeout(timeout);
                if (pendingApiReads.get(cacheKey) === request) pendingApiReads.delete(cacheKey);
                if (latestApiReads.get(cacheKey) === readId) latestApiReads.delete(cacheKey);
            });
        if (!forceFresh) pendingApiReads.set(cacheKey, request);
        return request;
    }
    
    return Promise.reject(new Error('Этот запрос не поддерживается сервером.'));
}

// POST-запросы идут через Node.js локально или через Supabase Edge Function на сайте.
// Пока перенос не завершён, серверная логика сама вызывает оставшийся мост Apps Script.
async function apiPostRequest(action, data = {}, requestOptions = {}) {
    console.log(`📤 POST через серверную функцию: ${action}`);
    
    const sessionToken = localStorage.getItem('session_token');
    if (sessionToken) { 
        data.session_token = sessionToken; 
    }
    
    try {
        const mutationId = window.crypto?.randomUUID
            ? window.crypto.randomUUID()
            : `mutation_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        const response = await fetch(`${getNormalApiBase()}/action`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            keepalive: requestOptions.keepalive === true,
            body: JSON.stringify({ action, data, mutation_id: mutationId })
        });

        let result;
        try {
            result = await response.json();
        } catch {
            throw new Error('Новый сервер вернул некорректный ответ');
        }

        if (!response.ok) {
            throw new Error(result.error || `Ошибка сервера: HTTP ${response.status}`);
        }
        
        console.log(`✅ POST успешен: ${action}`);
        return result;
        
    } catch (error) {
        console.error(`❌ POST ошибка: ${action}`, error);
        if (error instanceof TypeError && /fetch/i.test(error.message)) {
            throw new Error(IS_LOCAL_SITE
                ? 'Локальный сервер не запущен. Откройте сайт через http://127.0.0.1:3000'
                : 'Серверная функция Supabase сейчас недоступна');
        }
        throw error;
    }
}

// Очистка кэша
function clearCache() {
    // Ответ, начатый до выхода или изменения данных, не должен вернуть старый кэш.
    apiCacheVersion += 1;
    pendingApiReads.clear();
    latestApiReads.clear();
    STATE.cache.data = {};
    console.log('🗑️ Кэш очищен');
}

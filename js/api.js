/* ==========================================
   ЛОГОВО НОВЕЛЛ — API
   Запросы к Google Apps Script
   ========================================== */

function novelPublicationRequests(publications) {
    const rows = Array.isArray(publications) ? publications : [];
    const preceding = new Map();
    const newest = new Map();
    for (const row of rows) {
        const key = String(row.novel_id), id = Number(row.submission_id);
        newest.set(key, Math.max(newest.get(key) || 0, id));
    }
    return [...rows].sort((a,b) => Number(a.submission_id) - Number(b.submission_id)).map(row => {
        const snapshot = row.snapshot || {};
        const previous = preceding.get(String(row.novel_id));
        preceding.set(String(row.novel_id), snapshot);
        const aliases = Array.isArray(snapshot.alt_titles) ? snapshot.alt_titles
            : String(snapshot.alt_titles || '').split('|').map(label => label.trim()).filter(Boolean);
        return {
            submission_id: 'publication:' + row.submission_id,
            category: 'novel_publication',
            submission_type: 'novel_publication',
            publication_id: row.submission_id,
            publication_superseded: row.status === 'revise' && (row.superseded || Number(row.submission_id) < newest.get(String(row.novel_id))),
            publication_novel_id: row.novel_id,
            publication_access_type: row.access_type,
            created_by: row.creator_id, title: snapshot.title || 'Новелла',
            body: window.NovelDescription?.novelDescriptionText(snapshot.description)
                ?? (String(snapshot.description || '').startsWith('novel-description:v1') ? '' : String(snapshot.description || '')),
            aliases, messages: [], can_reply: false,
            status: row.status === 'withdrawn' ? 'cancelled' : row.status,
            review_comment: row.reason,
            created_at: row.created_at, reviewed_at: row.decided_at, updated_at: row.decided_at || row.created_at,
            payload: { snapshot, previous_snapshot: row.previous_snapshot || previous, access_type: row.access_type,
                aliases, publication_id: row.submission_id, duplicates: row.duplicates || [] }
        };
    }).reverse();
}
const pendingApiReads = new Map();
const latestApiReads = new Map();
const pendingBrowserIncidents = new Map();
const sentBrowserIncidents = new Set();
let sendingBrowserIncidents = false;

function reportBrowserIncident(code, knownPage) {
    if (typeof navigator === 'undefined') return;
    const route = new URLSearchParams(window.location.search).get('page');
    const page = knownPage || (typeof PAGE_TITLES !== 'undefined' && PAGE_TITLES.has(route) ? route : 'other');
    const key = `${page}/${code}`;
    if (sentBrowserIncidents.has(key) || pendingBrowserIncidents.size >= 12) return;
    pendingBrowserIncidents.set(key, { page, code });
    void flushBrowserIncidents();
}

async function flushBrowserIncidents() {
    if (!pendingBrowserIncidents.size || sendingBrowserIncidents || navigator.onLine === false) return;
    sendingBrowserIncidents = true;
    try {
        for (const [key, incident] of pendingBrowserIncidents) {
            const response = await fetch(`${getNormalApiBase()}/browser-incident`, {
                method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(incident), signal: AbortSignal.timeout(3000)
            });
            if (!response.ok && response.status >= 500) break;
            pendingBrowserIncidents.delete(key);
            sentBrowserIncidents.add(key);
        }
    } catch {
        // The next successful request or the online event can retry delivery.
    } finally {
        sendingBrowserIncidents = false;
    }
}

window.addEventListener?.('online', flushBrowserIncidents);
window.addEventListener?.('error', event => {
    if (event.error && !event.error.apiRequest) reportBrowserIncident('RENDER_FAILED');
});
window.addEventListener?.('unhandledrejection', event => {
    if (!event.reason?.apiRequest) reportBrowserIncident('RENDER_FAILED');
});

function createApiError(response, result) {
    const reference = /^[a-f0-9]{16}$/.test(result?.incident_id || '') ? result.incident_id : undefined;
    const message = response.status >= 500 && !reference
        ? 'Сайт временно не смог выполнить запрос. Попробуйте ещё раз.'
        : result?.error || `Ошибка сервера: HTTP ${response.status}`;
    return Object.assign(new Error(message), { code: result?.code, status: response.status, reference, apiRequest: true });
}

function noteApiFailure(error, aborted = false) {
    if (aborted) reportBrowserIncident('REQUEST_TIMED_OUT');
    else if (error instanceof SyntaxError) reportBrowserIncident('INVALID_RESPONSE');
    else if (error instanceof TypeError && !error.apiRequest) reportBrowserIncident('NETWORK_FAILED');
}
const AUTHORIZED_READS = new Set([
    'getReadingDiary', 'getReadingProgress',
    'getNovelPublication', 'getNovelPublicationQueue', 'getProfileProjects',
    'getNovel', 'getNovelGlossary', 'getNovelGallery', 'getReaderArtwork', 'getChapter', 'getChapterForEdit', 'getHomeReading', 'getNovelPermissions', 'getAuthor', 'searchUserForPermission',
    'getAdminContentList', 'getAdminTagDirectory', 'getAdminTagWorks', 'getAdminErrors', 'getAdminDriveConnection', 'getAdminResources', 'getAdminLibraryStatistics', 'getAdminLibraryStatDetails', 'getAdminSupabaseUsage', 'getDashboardData', 'getAllUsers', 'searchUsers',
    'getTrash', 'getSubmission', 'getMySubmissions', 'getGlossaryRequests', 'getSubmissions', 'getSetting', 'getHomeEditorialForEdit', 'getHeaderBrandingForEdit'
]);




const NOTIFICATION_BADGE_READS = new Set(['getCatalogPage', 'getHomeReading', 'getNovel', 'getChapter', 'getReadingLists', 'getDashboardData']);
let apiReadId = 0;
let apiCacheVersion = 0;

const CONFIGURED_API_BASE = String(
    window.LOVO_API_BASE || ''
).replace(/\/$/, '');

const IS_LOCAL_SITE = [
    '127.0.0.1',
    'localhost'
].includes(window.location.hostname);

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
    'getNovelGlossary',
    'getNovelGallery',
    'getReaderArtwork',
    'searchAuthors',
    'getAuthor',
    'getAuthorSeries',
    'getAdminContentList',
    'getAdminTagDirectory',
    'getAdminTagWorks',
    'getNovel',
    'getChapter',
    'getChapterForEdit',
    'getReadingLists',
    'getHomeReading',
    'getHomeEditorialForEdit',
    'getHeaderBrandingForEdit',
    'getProfilePreferences',
    'getReadingProgress',
    'getReadingDiary',
    'getNotifications',
    'getNotificationShelfSettings',
    'getMyCreatedNovels',
    'getNovelPublication', 'getNovelPublicationQueue', 'getProfileProjects',
    'getSubmission',
    'getMySubmissions',
    'getTrash',
    'getNovelPermissions',
    'searchUserForPermission',
    'getUserPublicProfile',
    'searchSiteDirectory',
    'getCatalogPage',
    'getSubmissions',
    'getGlossaryRequests',
    'resolveGlossaryRequests',
    'getDashboardData',
    'getAdminPublicationCalendar',
    'getAdminTranslationContext',
    'getTranslationCalendar',
    'getAdminErrors',
    'getAdminDriveConnection',
    'getAdminResources',
    'getAdminSupabaseUsage',
    'getAdminLibraryStatistics',
    'getAdminLibraryStatDetails',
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

async function requestGoogleDriveReconnect() {
    const token = localStorage.getItem('session_token');
    if (!token) throw new Error('Откройте админ-панель под аккаунтом владельца.');
    const response = await fetch(`${getNormalApiBase()}/google/oauth/start`, {
        method: 'POST', headers: { 'X-Session-Token': token }, signal: AbortSignal.timeout(15000), credentials: 'omit'
    });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || 'Не удалось начать подключение.');
    const authorizationUrl = new URL(result.authorizationUrl);
    if (authorizationUrl.origin !== 'https://accounts.google.com' || authorizationUrl.pathname !== '/o/oauth2/v2/auth') {
        throw new Error('Не удалось открыть подтверждение Google.');
    }
    window.location.assign(authorizationUrl.href);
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

    const includesBadge = Boolean(sessionToken) && NOTIFICATION_BADGE_READS.has(action);
    const cacheKey = `${action}_${JSON.stringify(data)}`;
    const cacheResponse = action !== 'getChapter' && (!sessionToken || !AUTHORIZED_READS.has(action));
    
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
        if (action === 'getInitialData') params.set('brand_schedule', '1');
        if (includesBadge || (token && action === 'getInitialData')) params.set('notification_badge', '1');
        const headers = token ? { 'X-Session-Token': token } : {};
        const url = `${getNormalApiBase()}/query?${params}`;
        const cacheVersion = apiCacheVersion;
        const deliverBadge = includesBadge && typeof captureNotificationBadgeReceiver === 'function'
            ? captureNotificationBadgeReceiver(sessionToken) : null;
        const readId = ++apiReadId;
        latestApiReads.set(cacheKey, readId);
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), action === 'getChapterForEdit' ? 60000 : 30000);
        const request = Promise.resolve().then(() => fetch(url, { headers, signal: controller.signal }))
            .then(async response => {
                const result = await response.json();
                if (!response.ok) throw createApiError(response, result);
                if (result?.success) deliverBadge?.(result);
                void flushBrowserIncidents();
                if (cacheResponse && result?.success !== false && cacheVersion === apiCacheVersion && latestApiReads.get(cacheKey) === readId && localStorage.getItem('session_token') === sessionToken) {
                    const cachedResult = result && typeof result === 'object' && ('notification_unread_count' in result || 'drive_renewal_at' in result)
                        ? Object.fromEntries(Object.entries(result).filter(([key]) => key !== 'notification_unread_count' && key !== 'drive_renewal_at'))
                        : result;
                    STATE.cache.data[cacheKey] = { data: cachedResult, timestamp: Date.now() };
                }
                return result;
            })
            .catch(error => {
                if (action !== 'getHomeReading') noteApiFailure(error, controller.signal.aborted);
                if (controller.signal.aborted) throw Object.assign(new Error('Сервер не ответил вовремя. Повторите загрузку.'), { apiRequest: true, code: 'REQUEST_TIMED_OUT' });
                error.apiRequest = true;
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
    // Keep transport credentials out of callers' drafts and preference caches.
    if (sessionToken) data = { ...data, session_token: sessionToken };
    
    try {
        const mutationId = requestOptions.mutationId || (window.crypto?.randomUUID
            ? window.crypto.randomUUID()
            : `mutation_${Date.now()}_${Math.random().toString(36).slice(2)}`);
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
            reportBrowserIncident('INVALID_RESPONSE');
            throw new Error('Сервер вернул некорректный ответ. Попробуйте ещё раз.');
        }

        if (!response.ok) throw createApiError(response, result);
        void flushBrowserIncidents();
        
        console.log(`✅ POST успешен: ${action}`);
        return result;
        
    } catch (error) {
        noteApiFailure(error);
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

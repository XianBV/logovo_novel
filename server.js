import http from 'node:http';
import { Buffer } from 'node:buffer';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pinyin } from './vendor/pinyin-pro-3.29.5.mjs';
import { descriptionTermId, novelDescriptionText } from './js/novel-description.js';
import { TELEGRAM_AUTH_ACTIONS, handleTelegramAuthAction } from './telegram-auth.js';
import { ACCOUNT_LINK_ACTIONS, handleAccountLinkAction } from './account-links.js';
import { readTranslationCalendar, saveTranslationPlan, getTranslationNovels } from './translation-calendar.js';
import { ACCOUNT_EMAIL_ACTIONS, accountPasswordMatches, dummyPasswordCheck, getAccountEmailConfig, getAccountMailAvailability, handleAccountEmailAction, hashAccountPassword, isModernPasswordHash, passwordValidationError, requestAccountEmail } from './account-auth.js';

import { readBrandStates, readPublicBrand, updateBrandSlot, getBrandPresets, updateBrandPair } from './header-branding.js';
import { createLocalIncidentDb, INCIDENT_TABLE, makeIncident } from './runtime-incidents.js';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SCRIPT_URL = '';
const PUBLIC_ROOT_FILES = new Set(['index.html', 'style.css', 'script.js']);
const PUBLIC_ASSET = /^(?:js|css|assets|vendor)\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.(?:js|css|svg|png|jpe?g|gif|webp|ico|woff2?)$/i;
const CLIENT_CONFIG = Object.freeze({
  languages: ['Китайский', 'Корейский', 'Японский', 'Английский', 'Русский', 'Другой'],
  eras: ['Современность', 'Будущее', 'Альтернативная история', 'Другое'],
  perspectives: ['Главный герой', 'Главная героиня', 'ГГ-шоу', 'ГГ-гун', 'Неизвестно'],
  orientations: ['Без CP', 'Лили', 'Чистая любовь', 'Романтика'],
  statusOptions: ['Завершен', 'Продолжается', 'Заморожен', 'Заброшен']
});
const DIRECT_MUTATION_ACTIONS = new Set([
  'beginTelegramLogin',
  'beginTelegramLink',
  'linkTelegram',
  'getAccountConnections',
  'beginEmailLink',
  'confirmEmailLink',
  'authenticateTelegram',
  'loginWithEmail',
  'registerWithEmail',
  'requestPasswordReset',
  'resendEmailConfirmation',
  'confirmEmail',
  'confirmEmailCode',
  'resetPassword',
  'logout',
  'createNovel',
  'updateNovel',
  'setNovelVisibility',
  'deleteNovel',
  'restoreNovel',
  'restoreFromTrash',
  'permanentDeleteNovel',
  'permanentDeleteChapter',
  'emptyTrash',
  'grantPermission',
  'revokePermission',
  'createAuthorSubmission',
  'createTagSubmission',
  'reviewSubmission',
  'reviewTagSubmission',
  'submitGlossaryRequest',
  'decideGlossaryRequest',
  'saveCommonGlossaryTerm',
  'addNovelGlossaryTerm',
  'updateNovelGlossaryTerm',
  'deleteNovelGlossaryTerm',
  'uploadNovelGalleryImage',
  'saveCommonGlossaryTopic',
  'deleteCommonGlossaryTopic',
  'deleteCommonGlossaryTerm',
  'setAuthorPinyin',
  'updateAuthorProfile',
  'saveAuthorSeries',
  'saveTranslationPlan',
  'saveHomeEditorial',
  'updateHeaderBranding',
  'setUserPermissionOverrides',
  'uploadAvatar',
  'deleteAvatar',
  'updateUserRole',
  'blockUser',
  'unblockUser',
  'deleteUser',
  'setRoleTheme',
  'setNovelDetailsLayout',
  'setGlobalLimits',
  'addTag',
  'updateTag',
  'deleteTag',
  'addChapter',
  'updateChapter',
  'deleteChapter',
  'deleteChaptersBulk',
  'addToReadingList',
  'removeFromReadingList',
  'setNovelChapterSubscription',
  'markNotificationRead',
  'markAllNotificationsRead',
  'deleteNotification',
  'updateNotificationShelfSetting',
  'updateProfileBio',
  'updateProfilePreferences',
  'touchPresence',
  'updateReadingProgress',
  'markChapterRead',
  'markChapterUnread'
]);
const GOOGLE_DRIVE_ROOT_FOLDER_ID = '1QNtdwGiVZFS4FI9MS-scFv3x-KLeb7OK';
const GOOGLE_DRIVE_USERS_FOLDER_ID = '1X1JHzUNGnf0hJIt0dUguGkhl_W_zO4u5';
const USER_ONLINE_WINDOW_MS = 20 * 60 * 1000;
const USER_ACTIVITY_INTERVAL_MS = 10 * 60 * 1000;
const GOOGLE_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/documents'
];
const googleOAuthStates = new Map();
const PUBLIC_DRIVE_RETURN_URL = 'https://xianbv.github.io/logovo_novel/';
const DRIVE_OAUTH_CALLBACK = '/google/oauth/callback';
const DRIVE_OAUTH_TTL_MS = 10 * 60 * 1000;
const DRIVE_TEST_GRANT_MS = 7 * 24 * 60 * 60 * 1000;
const DRIVE_RENEWAL_NOTICE_MS = 24 * 60 * 60 * 1000;
let googleOAuthAttempt = 0;
let googleAccessTokenCache = { token: '', expiresAt: 0, refreshToken: '' };

function loadLocalEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!existsSync(envPath)) return;

  const content = readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
       (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

loadLocalEnv();

function setLocalEnvValues(values) {
  const envPath = path.join(ROOT_DIR, '.env');
  const current = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
  const updated = current.split(/\r?\n/).filter(line => !Object.hasOwn(values, line.split('=', 1)[0].trim()));
  while (updated.at(-1) === '') updated.pop();
  const entries = Object.entries(values).map(([key, value]) => `${key}=${String(value).replace(/[\r\n]/g, '')}`);
  const tempPath = path.join(ROOT_DIR, `.env.${crypto.randomUUID()}.log`);
  try {
    writeFileSync(tempPath, `${[...updated, ...entries].join('\n')}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    renameSync(tempPath, envPath);
  } catch (error) {
    try { unlinkSync(tempPath); } catch {}
    throw error;
  }
  Object.assign(process.env, values);
}

export function getGoogleConfig(env = process.env, grant) {
  const port = Number(env.PORT || 3000);
  const clientId = String(env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(env.GOOGLE_CLIENT_SECRET || '').trim();
  const refreshToken = String(grant?.GOOGLE_REFRESH_TOKEN || env.GOOGLE_REFRESH_TOKEN || '').trim();
  const mode = ['personal', 'production'].includes(env.GOOGLE_DRIVE_OAUTH_MODE) ? env.GOOGLE_DRIVE_OAUTH_MODE : 'testing';
  const tokenStamp = crypto.createHash('sha256').update(refreshToken).digest('hex');
  const dates = grant || env;
  const datesMatch = !dates.GOOGLE_REFRESH_TOKEN_STAMP || dates.GOOGLE_REFRESH_TOKEN_STAMP === tokenStamp;
  const issuedAt = datesMatch ? Date.parse(dates.GOOGLE_REFRESH_TOKEN_ISSUED_AT) : NaN;
  const exactExpiry = datesMatch ? Date.parse(dates.GOOGLE_REFRESH_TOKEN_EXPIRES_AT) : NaN;
  const testExpiry = mode === 'testing' ? issuedAt + DRIVE_TEST_GRANT_MS : NaN;
  const expiresAt = [exactExpiry, testExpiry].filter(Number.isFinite).sort((a, b) => a - b)[0] ?? null;
  return {
    clientId,
    clientSecret,
    refreshToken,
    redirectUri: String(
      env.GOOGLE_OAUTH_REDIRECT_URI ||
      `http://127.0.0.1:${port}/api/google/oauth/callback`
    ).trim(),
    rootFolderId: String(env.GOOGLE_DRIVE_ROOT_FOLDER_ID || GOOGLE_DRIVE_ROOT_FOLDER_ID).trim(),
    credentialsConfigured: Boolean(clientId && clientSecret),
    connected: Boolean(clientId && clientSecret && refreshToken),
    oauthMode: mode,
    confirmedAt: Number.isFinite(issuedAt) ? issuedAt : null,
    expiresAt,
    estimatedExpiry: expiresAt !== null && expiresAt !== exactExpiry
  };
}

async function exchangeGoogleToken(form, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const response = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
    signal: options.googleSignal
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (payload.error === 'invalid_grant') {
      const error = new Error('Google Диск требует повторного подключения. Владельцу сайта нужно заново разрешить доступ к Диску.');
      error.code = 'GOOGLE_REAUTH_REQUIRED';
      error.upstreamStatus = response.status;
      throw error;
    }
    const error = new Error(payload.error_description || payload.error || `Google OAuth: HTTP ${response.status}`);
    error.code = 'GOOGLE_TOKEN_FAILED';
    error.upstreamStatus = response.status;
    throw error;
  }
  return payload;
}

async function getGoogleAccessToken(options = {}) {
  const config = await resolveGoogleDriveConfig(options);
  if (!config.connected) throw new Error('Google Диск ещё не подключён');
  const mayUseCache = !options.fetchImpl;
  if (
    mayUseCache &&
    googleAccessTokenCache.refreshToken === config.refreshToken &&
    googleAccessTokenCache.token &&
    googleAccessTokenCache.expiresAt > Date.now()
  ) {
    return googleAccessTokenCache.token;
  }
  const tokens = await exchangeGoogleToken({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: config.refreshToken,
    grant_type: 'refresh_token'
  }, options);
  if (!tokens.access_token) throw new Error('Google не вернул токен доступа');
  if (mayUseCache) {
    googleAccessTokenCache = {
      token: tokens.access_token,
      expiresAt: Date.now() + Math.max(60, Number(tokens.expires_in || 3600) - 60) * 1000,
      refreshToken: config.refreshToken
    };
  }
  return tokens.access_token;
}

async function googleJsonRequest(url, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const accessToken = await getGoogleAccessToken(options);
  const method = String(options.method || 'GET').toUpperCase();
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json'
  };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetchImpl(url, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.googleSignal
  });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 404 && options.allowNotFound) return null;
  if (!response.ok) {
    const error = new Error(payload.error?.message || `Google API: HTTP ${response.status}`);
    error.code = 'GOOGLE_API_FAILED';
    error.upstreamStatus = response.status;
    throw error;
  }
  return payload;
}

function googleRgbToHex(rgb = {}) {
  const values = ['red', 'green', 'blue'].map(channel => {
    const value = Math.max(0, Math.min(1, Number(rgb[channel] || 0)));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  });
  return `#${values.join('')}`;
}

function hexToGoogleRgb(color) {
  const normalized = /^#[0-9a-f]{6}$/i.test(color || '') ? color.slice(1) : '000000';
  return {
    red: parseInt(normalized.slice(0, 2), 16) / 255,
    green: parseInt(normalized.slice(2, 4), 16) / 255,
    blue: parseInt(normalized.slice(4, 6), 16) / 255
  };
}

function normalizeChapterRichContent(chapterData = {}) {
  try {
    const parsed = typeof chapterData.content_rich === 'string'
      ? JSON.parse(chapterData.content_rich)
      : chapterData.content_rich;
    if (parsed && Array.isArray(parsed.blocks)) {
      return parsed.blocks.map(block => ({
        type: ['quote', 'divider'].includes(block.type) ? block.type : 'paragraph',
        runs: Array.isArray(block.runs) ? block.runs.map(run => ({
          text: String(run.text || ''),
          bold: run.bold === true,
          italic: run.italic === true,
          underline: run.underline === true,
          strike: run.strike === true,
          color: /^#[0-9a-f]{6}$/i.test(run.color || '') ? run.color.toLowerCase() : '',
          size: Number.isFinite(Number(run.size))
            ? Math.max(10, Math.min(48, Math.round(Number(run.size))))
            : null
        })) : []
      }));
    }
  } catch {}

  const plainLines = String(chapterData.content || '').split('\n').filter(line => line.trim() !== '');
  if (!plainLines.length) plainLines.push('[Содержимое главы будет добавлено позже]');
  return plainLines.map(line => ({
    type: 'paragraph',
    runs: [{
      text: line,
      bold: false,
      italic: false,
      underline: false,
      strike: false,
      color: '',
      size: null
    }]
  }));
}

export function buildChapterDocumentUpdateRequests(document, chapterData = {}) {
  const structural = Array.isArray(document?.body?.content) ? document.body.content : [];
  const titleElement = structural.find(element => element.paragraph);
  if (!titleElement) throw new Error('В документе главы не найден заголовок');
  const titleStart = Number(titleElement.startIndex || 1);
  const titleEnd = Number(titleElement.endIndex || titleStart + 1);
  const tableElement = structural.find(element => element.table);
  const lastEnd = Number(structural.at(-1)?.endIndex || titleEnd);
  const contentEnd = tableElement
    // Google Docs does not allow deleting the final paragraph marker directly
    // before a table unless the table is deleted too. Keep that marker so the
    // navigation table stays structurally separate from the chapter body.
    ? Math.max(titleEnd, Number(tableElement.startIndex) - 1)
    : Math.max(titleEnd, lastEnd - 1);
  const title = `Глава ${chapterData.chapter_number}: ${chapterData.chapter_title}`;
  const blocks = normalizeChapterRichContent(chapterData);
  const requests = [];

  if (contentEnd > titleEnd) {
    requests.push({
      deleteContentRange: { range: { startIndex: titleEnd, endIndex: contentEnd } }
    });
  }
  if (titleEnd - 1 > titleStart) {
    requests.push({
      deleteContentRange: { range: { startIndex: titleStart, endIndex: titleEnd - 1 } }
    });
  }
  requests.push({ insertText: { location: { index: titleStart }, text: title } });

  const contentInsertIndex = titleStart + title.length;
  const contentStart = contentInsertIndex + 1;
  requests.push({
    updateParagraphStyle: {
      range: { startIndex: titleStart, endIndex: contentStart },
      paragraphStyle: {
        namedStyleType: 'HEADING_1',
        alignment: 'CENTER'
      },
      fields: 'namedStyleType,alignment'
    }
  });
  const insertedText = blocks.map(block => (
    block.type === 'divider'
      ? '\n'
      : `${block.runs.map(run => run.text).join('')}\n`
  )).join('');
  if (insertedText) {
    requests.push({
      insertText: {
        location: { index: contentInsertIndex },
        text: `\n${insertedText}`
      }
    });
  }

  let blockOffset = 0;
  for (const block of blocks) {
    const blockText = block.type === 'divider'
      ? ''
      : block.runs.map(run => run.text).join('');
    const paragraphStart = contentStart + blockOffset;
    const paragraphEnd = paragraphStart + blockText.length + 1;
    const paragraphStyle = {
      namedStyleType: 'NORMAL_TEXT',
      alignment: 'START',
      indentStart: {
        magnitude: block.type === 'quote' ? 36 : 0,
        unit: 'PT'
      },
      indentFirstLine: { magnitude: 0, unit: 'PT' }
    };
    let paragraphFields = 'namedStyleType,alignment,indentStart,indentFirstLine';
    if (block.type === 'divider') {
      paragraphStyle.borderBottom = {
        color: { color: { rgbColor: { red: 0.55, green: 0.55, blue: 0.55 } } },
        width: { magnitude: 1.5, unit: 'PT' },
        padding: { magnitude: 6, unit: 'PT' },
        dashStyle: 'SOLID'
      };
      paragraphFields += ',borderBottom';
    }
    requests.push({
      updateParagraphStyle: {
        range: { startIndex: paragraphStart, endIndex: paragraphEnd },
        paragraphStyle,
        fields: paragraphFields
      }
    });

    let runOffset = 0;
    for (const run of block.runs) {
      const runText = String(run.text || '');
      if (!runText) continue;
      const startIndex = paragraphStart + runOffset;
      const endIndex = startIndex + runText.length;
      requests.push({
        updateTextStyle: {
          range: { startIndex, endIndex },
          textStyle: {
            bold: run.bold === true,
            italic: run.italic === true,
            underline: run.underline === true,
            strikethrough: run.strike === true,
            foregroundColor: {
              color: { rgbColor: hexToGoogleRgb(run.color || '#000000') }
            },
            fontSize: { magnitude: run.size || 11, unit: 'PT' }
          },
          fields: 'bold,italic,underline,strikethrough,foregroundColor,fontSize'
        }
      });
      runOffset += runText.length;
    }
    blockOffset += blockText.length + 1;
  }
  return requests;
}

export function buildContentsDocumentUpdateRequests(document, novel = {}, chapters = [], descriptionFileId = '') {
  const structural = Array.isArray(document?.body?.content) ? document.body.content : [];
  const lastEnd = Number(structural.at(-1)?.endIndex || 1);
  const sortedChapters = [...chapters].sort((a, b) => (
    (Number(a.volume_order ?? 9999) - Number(b.volume_order ?? 9999)) ||
    (Number(a.chapter_number) - Number(b.chapter_number))
  ));
  const volumes = new Map();

  for (const chapter of sortedChapters) {
    const volumeName = String(chapter.volume_name || 'Основной том').trim() || 'Основной том';
    if (!volumes.has(volumeName)) {
      volumes.set(volumeName, {
        name: volumeName,
        order: Number(chapter.volume_order ?? 9999),
        chapters: []
      });
    }
    volumes.get(volumeName).chapters.push(chapter);
  }

  const orderedVolumes = [...volumes.values()].sort((a, b) => a.order - b.order);
  const lines = [{
    text: String(novel.title || 'Без названия'),
    style: 'TITLE',
    alignment: 'CENTER',
    link: descriptionFileId
      ? `https://docs.google.com/document/d/${descriptionFileId}/edit`
      : ''
  }];

  orderedVolumes.forEach((volume, volumeIndex) => {
    if (volume.name !== 'Основной том') {
      lines.push({ text: volume.name, style: 'HEADING_1', alignment: 'START', link: '' });
    }
    for (const chapter of volume.chapters) {
      lines.push({
        text: `Глава ${chapter.chapter_number}: ${chapter.chapter_title}`,
        style: 'NORMAL_TEXT',
        alignment: 'START',
        link: chapter.file_id
          ? `https://docs.google.com/document/d/${chapter.file_id}/edit`
          : ''
      });
    }
    if (volumeIndex < orderedVolumes.length - 1) {
      lines.push({ text: '', style: 'NORMAL_TEXT', alignment: 'START', link: '' });
    }
  });

  const text = lines.map(line => line.text).join('\n');
  const requests = [];
  if (lastEnd > 1) {
    requests.push({
      deleteContentRange: { range: { startIndex: 1, endIndex: lastEnd - 1 } }
    });
  }
  if (text) {
    requests.push({ insertText: { location: { index: 1 }, text } });
    requests.push({
      updateTextStyle: {
        range: { startIndex: 1, endIndex: 1 + text.length },
        textStyle: {},
        fields: 'bold,italic,underline,strikethrough,foregroundColor,fontSize,link'
      }
    });
  }

  let offset = 0;
  for (const line of lines) {
    const startIndex = 1 + offset;
    const textEnd = startIndex + line.text.length;
    const paragraphEnd = textEnd + 1;
    requests.push({
      updateParagraphStyle: {
        range: { startIndex, endIndex: paragraphEnd },
        paragraphStyle: {
          namedStyleType: line.style,
          alignment: line.alignment
        },
        fields: 'namedStyleType,alignment'
      }
    });
    if (line.text && line.link) {
      requests.push({
        updateTextStyle: {
          range: { startIndex, endIndex: textEnd },
          textStyle: { link: { url: line.link } },
          fields: 'link'
        }
      });
    }
    offset += line.text.length + 1;
  }
  return requests;
}

async function listGoogleDriveFolderFiles(folderId, options = {}) {
  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('q', `'${String(folderId).replaceAll("'", "\\'")}' in parents and trashed = false`);
  url.searchParams.set('fields', 'files(id,name,mimeType,trashed)');
  url.searchParams.set('pageSize', '1000');
  url.searchParams.set('supportsAllDrives', 'true');
  url.searchParams.set('includeItemsFromAllDrives', 'true');
  const result = await googleJsonRequest(url, options);
  return Array.isArray(result.files) ? result.files : [];
}

export async function updateContentsDocumentDirect(novelId, options = {}) {
  const novel = await getNovelRecordDirect(novelId, options);
  if (!novel?.folder_id) throw new Error('У новеллы не найдена папка Google Drive');

  const files = await listGoogleDriveFolderFiles(novel.folder_id, options);
  const contentsFile = files.find(file => (
    file.name === 'Содержание' && file.mimeType === 'application/vnd.google-apps.document'
  ));
  if (!contentsFile) throw new Error('В папке новеллы не найден документ «Содержание»');
  const descriptionFile = files.find(file => (
    file.name === 'Описание' && file.mimeType === 'application/vnd.google-apps.document'
  ));

  const chapterRows = await supabaseRestRequest('chapters', {
    novel_id: `eq.${Number(novel.novel_id)}`,
    is_deleted: 'eq.false',
    select: 'chapter_id,volume_name,volume_order,chapter_number,chapter_title,file_id,publish_at',
    order: 'volume_order.asc,chapter_number.asc'
  }, options);
  const now = Date.now();
  const visibleChapters = chapterRows.filter(chapter => (
    !chapter.publish_at || new Date(chapter.publish_at).getTime() <= now
  ));
  const document = await googleJsonRequest(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(contentsFile.id)}`,
    options
  );
  const requests = buildContentsDocumentUpdateRequests(
    document,
    novel,
    visibleChapters,
    descriptionFile?.id || ''
  );
  const body = { requests };
  if (document.revisionId) body.writeControl = { requiredRevisionId: document.revisionId };
  await googleJsonRequest(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(contentsFile.id)}:batchUpdate`,
    { ...options, method: 'POST', body }
  );
  return {
    success: true,
    document_id: contentsFile.id,
    chapter_count: visibleChapters.length
  };
}

async function getOrCreateGoogleDriveFolder(parentId, name, options = {}) {
  const files = await listGoogleDriveFolderFiles(parentId, options);
  const existing = files.find(file => (
    file.name === name && file.mimeType === 'application/vnd.google-apps.folder'
  ));
  if (existing) return existing;
  return googleJsonRequest('https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,parents', {
    ...options,
    method: 'POST',
    body: {
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId]
    }
  });
}

function sortChapterRows(rows = []) {
  return [...rows].sort((a, b) => (
    (Number(a.volume_order ?? 9999) - Number(b.volume_order ?? 9999)) ||
    (Number(a.chapter_number) - Number(b.chapter_number))
  ));
}

function getNavigationTableCellRanges(document) {
  const structural = Array.isArray(document?.body?.content) ? document.body.content : [];
  const tableElement = structural.find(element => element.table);
  const cells = tableElement?.table?.tableRows?.[0]?.tableCells || [];
  return {
    tableElement,
    cells: cells.slice(0, 3).map(cell => {
      const cellContent = Array.isArray(cell.content) ? cell.content : [];
      const firstParagraph = cellContent.find(element => element.paragraph);
      const lastParagraph = [...cellContent].reverse().find(element => element.paragraph);
      return firstParagraph && lastParagraph ? {
        startIndex: Number(firstParagraph.startIndex),
        endIndex: Number(lastParagraph.endIndex)
      } : null;
    })
  };
}

async function updateChapterNavigationDocumentDirect(chapter, previous, next, contentsDocId, options = {}) {
  if (!chapter?.file_id) return { success: false, error: 'У главы отсутствует Google-документ' };
  const documentUrl = `https://docs.googleapis.com/v1/documents/${encodeURIComponent(chapter.file_id)}`;
  let document = await googleJsonRequest(documentUrl, options);
  let navigation = getNavigationTableCellRanges(document);

  if (!navigation.tableElement) {
    const structural = Array.isArray(document?.body?.content) ? document.body.content : [];
    const lastEnd = Number(structural.at(-1)?.endIndex || 1);
    const insertIndex = Math.max(1, lastEnd - 1);
    const insertBody = {
      requests: [{
        insertTable: {
          rows: 1,
          columns: 3,
          location: { index: insertIndex }
        }
      }]
    };
    if (document.revisionId) insertBody.writeControl = { requiredRevisionId: document.revisionId };
    await googleJsonRequest(`${documentUrl}:batchUpdate`, {
      ...options,
      method: 'POST',
      body: insertBody
    });
    document = await googleJsonRequest(documentUrl, options);
    navigation = getNavigationTableCellRanges(document);
  }

  if (navigation.cells.length < 3 || navigation.cells.some(cell => !cell)) {
    throw new Error(`В документе главы ${chapter.chapter_id} не удалось подготовить таблицу навигации`);
  }

  const entries = [
    previous?.file_id ? {
      text: '◀ Предыдущая',
      url: `https://docs.google.com/document/d/${previous.file_id}/edit`,
      alignment: 'START'
    } : { text: '', url: '', alignment: 'START' },
    contentsDocId ? {
      text: '📖 Содержание',
      url: `https://docs.google.com/document/d/${contentsDocId}/edit`,
      alignment: 'CENTER'
    } : { text: '', url: '', alignment: 'CENTER' },
    next?.file_id ? {
      text: 'Следующая ▶',
      url: `https://docs.google.com/document/d/${next.file_id}/edit`,
      alignment: 'END'
    } : { text: '', url: '', alignment: 'END' }
  ];
  const requests = [];

  navigation.cells
    .map((cell, index) => ({ cell, entry: entries[index] }))
    .sort((a, b) => b.cell.startIndex - a.cell.startIndex)
    .forEach(({ cell, entry }) => {
      if (cell.endIndex - 1 > cell.startIndex) {
        requests.push({
          deleteContentRange: {
            range: { startIndex: cell.startIndex, endIndex: cell.endIndex - 1 }
          }
        });
      }
      if (entry.text) {
        requests.push({ insertText: { location: { index: cell.startIndex }, text: entry.text } });
        requests.push({
          updateTextStyle: {
            range: { startIndex: cell.startIndex, endIndex: cell.startIndex + entry.text.length },
            textStyle: { link: { url: entry.url } },
            fields: 'link'
          }
        });
      }
      requests.push({
        updateParagraphStyle: {
          range: {
            startIndex: cell.startIndex,
            endIndex: cell.startIndex + entry.text.length + 1
          },
          paragraphStyle: { alignment: entry.alignment },
          fields: 'alignment'
        }
      });
    });

  const updateBody = { requests };
  if (document.revisionId) updateBody.writeControl = { requiredRevisionId: document.revisionId };
  await googleJsonRequest(`${documentUrl}:batchUpdate`, {
    ...options,
    method: 'POST',
    body: updateBody
  });
  return { success: true };
}

async function syncChapterNavigationDirect(novelId, chapterIds, options = {}) {
  const novel = await getNovelRecordDirect(novelId, options);
  if (!novel?.folder_id) return { success: false, errors: ['У новеллы не найдена папка Google Drive'] };
  const [files, rows] = await Promise.all([
    listGoogleDriveFolderFiles(novel.folder_id, options),
    supabaseRestRequest('chapters', {
      novel_id: `eq.${Number(novel.novel_id)}`,
      is_deleted: 'eq.false',
      select: 'chapter_id,volume_name,volume_order,chapter_number,chapter_title,file_id',
      order: 'volume_order.asc,chapter_number.asc'
    }, options)
  ]);
  const contentsDocId = files.find(file => (
    file.name === 'Содержание' && file.mimeType === 'application/vnd.google-apps.document'
  ))?.id || '';
  const chapters = sortChapterRows(rows);
  const targets = new Set((chapterIds || []).map(Number));
  const errors = [];

  for (let index = 0; index < chapters.length; index += 1) {
    const chapter = chapters[index];
    if (!targets.has(Number(chapter.chapter_id))) continue;
    try {
      await updateChapterNavigationDocumentDirect(
        chapter,
        index > 0 ? chapters[index - 1] : null,
        index < chapters.length - 1 ? chapters[index + 1] : null,
        contentsDocId,
        options
      );
    } catch (error) {
      errors.push(`Глава ${chapter.chapter_id}: ${error.message}`);
    }
  }
  return { success: errors.length === 0, errors };
}

export function extractChapterContentFromGoogleDocument(document) {
  const structuralElements = Array.isArray(document?.body?.content)
    ? document.body.content
    : [];
  const blocks = [];
  const plainLines = [];
  let skippedTitle = false;

  for (const structural of structuralElements) {
    if (structural.table) break;
    const paragraph = structural.paragraph;
    if (!paragraph) continue;
    if (!skippedTitle) {
      skippedTitle = true;
      continue;
    }

    const elements = Array.isArray(paragraph.elements) ? paragraph.elements : [];
    const hasDividerBorder = Number(paragraph.paragraphStyle?.borderBottom?.width?.magnitude || 0) > 0;
    if (elements.some(element => element.horizontalRule) || hasDividerBorder) {
      blocks.push({ type: 'divider', runs: [] });
      plainLines.push('');
      continue;
    }

    const block = {
      type: Number(paragraph.paragraphStyle?.indentStart?.magnitude || 0) >= 30
        ? 'quote'
        : 'paragraph',
      runs: []
    };
    for (const element of elements) {
      if (!element.textRun) continue;
      let text = String(element.textRun.content || '');
      if (text.endsWith('\n')) text = text.slice(0, -1);
      if (!text) continue;
      const style = element.textRun.textStyle || {};
      const color = style.foregroundColor?.color?.rgbColor
        ? googleRgbToHex(style.foregroundColor.color.rgbColor)
        : '';
      const size = Number(style.fontSize?.magnitude);
      block.runs.push({
        text,
        bold: style.bold === true,
        italic: style.italic === true,
        underline: style.underline === true,
        strike: style.strikethrough === true,
        color: color && color !== '#000000' ? color : '',
        size: Number.isFinite(size) && Math.round(size) !== 11 ? Math.round(size) : null
      });
    }
    const paragraphText = block.runs.map(run => run.text).join('');
    blocks.push(block);
    plainLines.push(paragraphText);
  }

  while (
    blocks.length &&
    blocks.at(-1).type === 'paragraph' &&
    blocks.at(-1).runs.length === 0
  ) {
    blocks.pop();
    plainLines.pop();
  }
  return {
    content: plainLines.join('\n').trim(),
    content_rich: { version: 1, blocks }
  };
}

async function readChapterGoogleDocument(documentId, options = {}) {
  if (!documentId) return { content: '', content_rich: null };
  const document = await googleJsonRequest(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
    options
  );
  return extractChapterContentFromGoogleDocument(document);
}

export async function checkGoogleDriveConnection(options = {}) {
  const config = await resolveGoogleDriveConfig(options);
  if (!config.connected) {
    return {
      success: false,
      credentials_configured: config.credentialsConfigured,
      connected: false
    };
  }
  const fetchImpl = options.fetchImpl || fetch;
  const accessToken = await getGoogleAccessToken({ ...options, config });
  const url = new URL(`https://www.googleapis.com/drive/v3/files/${config.rootFolderId}`);
  url.searchParams.set('fields', 'id,name,mimeType,trashed');
  url.searchParams.set('supportsAllDrives', 'true');
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: options.googleSignal
  });
  const folder = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(folder.error?.message || `Google Drive: HTTP ${response.status}`);
  if (folder.trashed) throw new Error('Корневая папка Google Диска находится в корзине');
  return {
    success: true,
    credentials_configured: true,
    connected: true,
    folder: {
      id: folder.id,
      name: folder.name,
      mimeType: folder.mimeType
    }
  };
}

function googleAuthorizationUrl(config, state, verifier) {
  if (!config.credentialsConfigured) {
    throw new Error('Сначала заполните GOOGLE_CLIENT_ID и GOOGLE_CLIENT_SECRET в .env');
  }
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: GOOGLE_OAUTH_SCOPES.join(' '),
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'consent',
    state,
    ...(verifier && {
      code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256'
    })
  }).toString();
  return url.toString();
}

function createGoogleAuthorizationUrl(config, returnOrigin) {
  const state = crypto.randomBytes(24).toString('hex');
  googleOAuthStates.clear();
  googleOAuthStates.set(state, { expiresAt: Date.now() + DRIVE_OAUTH_TTL_MS, returnOrigin, number: ++googleOAuthAttempt });
  return googleAuthorizationUrl(config, state);
}

async function completeGoogleAuthorization(requestUrl, options = {}) {
  const state = String(requestUrl.searchParams.get('state') || '');
  const attempt = googleOAuthStates.get(state);
  googleOAuthStates.delete(state);
  if (!attempt || attempt.expiresAt < Date.now()) {
    throw new Error('Ссылка подключения устарела. Начните подключение заново.');
  }
  const config = await resolveGoogleDriveConfig(options);
  const grant = await verifyGoogleAuthorization(requestUrl, config, options);
  if (attempt.number !== googleOAuthAttempt) throw new Error('Открыто более новое окно подключения.');
  const save = options.saveGoogleAuthorization || setLocalEnvValues;
  await save(grant);
  return attempt.returnOrigin;
}

async function verifyGoogleAuthorization(requestUrl, config, options, verifier) {
  if (requestUrl.searchParams.get('error')) {
    throw new Error('Доступ к Google Диску не был разрешён');
  }
  const code = String(requestUrl.searchParams.get('code') || '');
  if (!code) throw new Error('Google не вернул код авторизации');
  const tokens = await exchangeGoogleToken({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    grant_type: 'authorization_code',
    ...(verifier && { code_verifier: verifier })
  }, options);
  if (!tokens.refresh_token) {
    throw new Error('Google не выдал долгоживущий токен. Повторите подключение с подтверждением доступа.');
  }
  if (!GOOGLE_OAUTH_SCOPES.every(scope => String(tokens.scope || '').split(/\s+/).includes(scope))) {
    throw new Error('Подтвердите запрошенные разрешения для Диска и Документов. Предыдущее подключение сохранено.');
  }
  const issuedAt = Date.now();
  const newConfig = { ...config, refreshToken: tokens.refresh_token, connected: true };
  const drive = await checkGoogleDriveConnection({ ...options, googleConfig: newConfig });
  if (!drive.connected) throw new Error('Не удалось проверить доступ к папке библиотеки.');
  const ttl = Number(tokens.refresh_token_expires_in);
  const expiry = new Date(issuedAt + ttl * 1000);
  return {
    GOOGLE_REFRESH_TOKEN: tokens.refresh_token,
    GOOGLE_REFRESH_TOKEN_ISSUED_AT: new Date(issuedAt).toISOString(),
    GOOGLE_REFRESH_TOKEN_EXPIRES_AT: ttl > 0 && Number.isFinite(expiry.getTime()) ? expiry.toISOString() : '',
    GOOGLE_REFRESH_TOKEN_STAMP: crypto.createHash('sha256').update(tokens.refresh_token).digest('hex')
  };
}

async function getAdminDriveConnection(params, options) {
  const user = await resolveSessionUser(params, { ...options, withPermissions: true });
  const accessError = requireSitePermission(user, 'view_admin_errors');
  if (accessError) return accessError;
  const canManage = !requireAdministrator(user, true);
  const config = await resolveGoogleDriveConfig(options);
  let state = 'not-connected';
  if (config.connected) {
    try {
      const connection = await checkGoogleDriveConnection({ ...options, googleConfig: config, googleSignal: AbortSignal.timeout(10000) });
      state = connection.connected ? 'connected' : 'unavailable';
    } catch (error) {
      state = error.code === DRIVE_RECONNECT_CODE ? 'reconnect' : 'unavailable';
    }
  }
  const canReconnectHere = options.hostedDriveOAuth ||
    (options.localOAuthOrigin && matchesLocalOAuthCallback(config, options.localOAuthOrigin));
  return { success: true, state, mode: config.oauthMode, expiresAt: config.expiresAt ?? null,
    confirmedAt: config.confirmedAt ?? null, canManage,
    estimatedExpiry: Boolean(config.estimatedExpiry), canReconnect: Boolean(canManage && config.credentialsConfigured &&
      canReconnectHere) };
}

function resourceByteCount(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
  const bytes = Number(value);
  return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
}

async function getAdminDatabaseResource(options) {
  const db = options.dbRequest || supabaseRestRequest;
  try {
    const size = await db('rpc/admin_database_size', {}, {
      ...options, method: 'POST', body: {}, signal: AbortSignal.timeout(4000)
    });
    return { state: 'connected', bytes: resourceByteCount(size) };
  } catch {
    const result = await db('novels', { select: 'novel_id', limit: 1 }, { ...options, supabaseReadTimeoutMs: 3000 });
    return { state: Array.isArray(result) ? 'connected' : 'unavailable', bytes: null };
  }
}

async function getAdminMailResource(options) {
  const config = options.accountEmailConfig || getAccountEmailConfig(options.env || process.env);
  if (!config.configured) return { state: 'not-configured' };
  const result = await getAccountMailAvailability({
    ...options, accountEmailConfig: config, includeMailQuota: true, mailTimeoutMs: 8000
  });
  const state = result.success ? (config.provider === 'apps-script' ? 'ready' : 'configured')
    : result.code === 'MAIL_DAILY_LIMIT' ? 'quota-exhausted' : 'unavailable';
  return { state, remaining: result.code === 'MAIL_DAILY_LIMIT' ? 0 : result.remaining ?? null };
}

async function getAdminDriveStorage(options) {
  const config = await resolveGoogleDriveConfig(options);
  if (!config.connected) return { state: 'not-connected' };
  const { storageQuota } = await googleJsonRequest('https://www.googleapis.com/drive/v3/about?fields=storageQuota', {
    ...options, googleConfig: config, googleSignal: AbortSignal.timeout(10000)
  });
  return {
    state: 'available',
    driveBytes: resourceByteCount(storageQuota?.usageInDrive),
    accountBytes: resourceByteCount(storageQuota?.usage),
    limitBytes: resourceByteCount(storageQuota?.limit)
  };
}

async function getAdminResources(params, options) {
  const user = await resolveSessionUser(params, { ...options, withPermissions: true });
  const accessError = requireSitePermission(user, 'view_admin_statistics');
  if (accessError) return accessError;
  const canViewDrive = !requireSitePermission(user, 'view_admin_errors');
  const [database, mail, drive] = await Promise.allSettled([
    getAdminDatabaseResource(options),
    getAdminMailResource(options),
    canViewDrive ? getAdminDriveStorage(options) : null
  ]);
  const resource = result => result.status === 'fulfilled' ? result.value : { state: 'unavailable' };
  return { success: true, database: resource(database), mail: resource(mail), drive: resource(drive) };
}

function getHostedDriveOAuth(options) {
  if (options.hostedDriveOAuth) return options.hostedDriveOAuth;
  if (process.env.GOOGLE_PUBLIC_OAUTH_ENABLED !== 'true') return null;
  const { url } = options.config || getSupabaseConfig();
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) return null;
  return { redirectUri: `${url}/functions/v1/api${DRIVE_OAUTH_CALLBACK}`, returnUrl: PUBLIC_DRIVE_RETURN_URL };
}

function resolveGoogleDriveConfig(options) {
  if (options.googleConfig) return options.googleConfig;
  if (options.getHostedGoogleConfig) return options.getHostedGoogleConfig();
  return options.config?.clientId ? options.config : getGoogleConfig();
}

async function readHostedDriveConfig(options) {
  const db = options.dbRequest || supabaseRestRequest;
  const grant = await db('rpc/read_hosted_drive_grant', {}, {
    ...options, method: 'POST', body: {}, signal: AbortSignal.timeout(3000)
  });
  return getGoogleConfig(process.env, grant?.GOOGLE_REFRESH_TOKEN ? grant : undefined);
}

async function startHostedDriveOAuth(request, options) {
  const { hostedDriveOAuth: oauth } = options;
  if (request.headers.get('origin') !== new URL(oauth.returnUrl).origin) {
    return edgeJson(request, 403, { success: false, error: 'Откройте публичную админ-панель.' }, options);
  }
  try {
    const user = await resolveSessionUser({ session_token: request.headers.get('x-session-token') }, options);
    const accessError = requireAdministrator(user, true);
    if (accessError) return edgeJson(request, 403, accessError, options);
    const config = { ...await resolveGoogleDriveConfig(options), redirectUri: oauth.redirectUri };
    if (!config.credentialsConfigured) return edgeJson(request, 503, { success: false, error: 'Подключение Google не настроено.' }, options);
    const state = crypto.randomBytes(32).toString('hex');
    const verifier = crypto.randomBytes(32).toString('base64url');
    const db = options.dbRequest || supabaseRestRequest;
    await db('hosted_drive_oauth_attempt', { on_conflict: 'singleton' }, {
      ...options, method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: { singleton: true, state_hash: driveStateHash(state), verifier, claimed: false,
        expires_at: new Date(Date.now() + DRIVE_OAUTH_TTL_MS).toISOString() }
    });
    return edgeJson(request, 200, { success: true, authorizationUrl: googleAuthorizationUrl(config, state, verifier) }, options);
  } catch {
    return edgeJson(request, 503, { success: false, error: 'Не удалось начать подключение. Попробуйте ещё раз.' }, options);
  }
}

function driveStateHash(state) {
  return crypto.createHash('sha256').update(state).digest('hex');
}

async function finishHostedDriveOAuth(requestUrl, options) {
  const { hostedDriveOAuth: oauth } = options;
  const redirect = new URL(oauth.returnUrl);
  const state = requestUrl.searchParams.get('state') || '';
  redirect.search = new URLSearchParams({ page: 'admin', section: 'stats', resource: 'drive', drive: 'failed' });
  try {
    if (!/^[a-f0-9]{64}$/.test(state)) throw new Error('Неверный запрос подтверждения');
    const stateHash = driveStateHash(state);
    const db = options.dbRequest || supabaseRestRequest;
    const [attempt] = await db('hosted_drive_oauth_attempt', {
      state_hash: `eq.${stateHash}`, expires_at: `gt.${new Date().toISOString()}`, claimed: 'eq.false', select: 'verifier'
    }, { ...options, method: 'PATCH', body: { claimed: true } });
    if (!attempt) throw new Error('Подтверждение уже использовано или истекло');
    const config = { ...await resolveGoogleDriveConfig(options), redirectUri: oauth.redirectUri };
    const grant = await verifyGoogleAuthorization(requestUrl, config, { ...options, googleSignal: AbortSignal.timeout(15000) }, attempt.verifier);
    const saved = await db('rpc/save_hosted_drive_grant', {}, {
      ...options, method: 'POST', body: { p_state_hash: stateHash, p_grant: grant }
    });
    if (saved === true) redirect.searchParams.set('drive', 'connected');
  } catch {
    // Neither the authorization code nor Google's response belongs in the public URL or incident log.
  }
  return new Response(null, { status: 303, headers: {
    Location: redirect.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'
  } });
}

function isLoopbackHost(hostname) {
  return ['127.0.0.1', 'localhost', '[::1]'].includes(hostname);
}

function matchesLocalOAuthCallback(config, origin) {
  try {
    const callback = new URL(config.redirectUri);
    return callback.protocol === 'http:' && isLoopbackHost(callback.hostname) && callback.port === new URL(origin).port &&
      callback.pathname === '/api/google/oauth/callback' && !callback.search && !callback.hash && !callback.username && !callback.password;
  } catch {
    return false;
  }
}

function getLocalOAuthOrigin(request) {
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress)) return null;
  try {
    const url = new URL(`http://${request.headers.host}`);
    return isLoopbackHost(url.hostname) && Number(url.port || 80) === request.socket.localPort ? url.origin : null;
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function getSupabaseConfig(env = process.env) {
  const url = String(env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  let hostedSecretKey = '';
  try {
    const hostedSecretKeys = JSON.parse(String(env.SUPABASE_SECRET_KEYS || '{}'));
    hostedSecretKey = String(
      hostedSecretKeys.default || Object.values(hostedSecretKeys)[0] || ''
    ).trim();
  } catch {
    hostedSecretKey = '';
  }
  const key = String(
    env.SUPABASE_SECRET_KEY ||
    hostedSecretKey ||
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.SUPABASE_SERVICE_KEY ||
    ''
  ).trim();

  return {
    url,
    key,
    configured: /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) && key.length >= 30,
    isLegacyKey: key !== '' && !key.startsWith('sb_secret_')
  };
}

export async function checkSupabaseConnection(options = {}) {
  const config = options.config || getSupabaseConfig();
  const fetchImpl = options.fetchImpl || fetch;
  if (!config.configured) {
    throw new Error('SUPABASE_URL и серверный ключ ещё не заполнены в .env');
  }

  const headers = { apikey: config.key };
  if (config.isLegacyKey) headers.Authorization = `Bearer ${config.key}`;

  const response = await fetchImpl(
    `${config.url}/rest/v1/novels?select=novel_id&limit=1`,
    { method: 'GET', headers }
  );
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Supabase отклонил подключение: HTTP ${response.status}${detail ? ` — ${detail.slice(0, 160)}` : ''}`);
  }

  return { success: true, configured: true };
}

export async function supabaseRestRequest(table, query = {}, options = {}) {
  const config = options.config || getSupabaseConfig();
  const fetchImpl = options.fetchImpl || fetch;
  if (!config.configured) {
    throw new Error('Подключение к Supabase ещё не настроено');
  }

  const url = new URL(`${config.url}/rest/v1/${table}`);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }

  const method = options.countOnly ? 'HEAD' : String(options.method || 'GET').toUpperCase();
  const headers = {
    apikey: config.key,
    Accept: 'application/json'
  };
  if (config.isLegacyKey) headers.Authorization = `Bearer ${config.key}`;
  if (options.countOnly) headers.Prefer = 'count=exact';
  if (method !== 'GET' && method !== 'HEAD') {
    headers['Content-Type'] = 'application/json';
    headers.Prefer = options.prefer || 'return=representation';
  }

  const readOnly = method === 'GET' || method === 'HEAD';
  for (let attempt = 0; attempt < (readOnly ? 2 : 1); attempt++) {
    const controller = readOnly ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), options.supabaseReadTimeoutMs || 6000) : null;
    try {
      const response = await fetchImpl(url, {
        method,
        headers,
        ...(controller ? { signal: controller.signal } : { signal: options.signal }),
        body: options.body === undefined ? undefined : JSON.stringify(options.body)
      });
      if (!response.ok) {
        const detail = await response.text();
        const error = new Error(`Ошибка Supabase: HTTP ${response.status}${detail ? ` — ${detail.slice(0, 200)}` : ''}`);
        error.code = 'DATABASE_REQUEST_FAILED';
        error.upstreamStatus = response.status;
        throw error;
      }
      if (options.countOnly) {
        const total = response.headers.get('content-range')?.split('/').at(-1) || '';
        if (!/^\d+$/.test(total)) throw new Error('Supabase не вернул количество записей');
        return Number(total);
      }
      const text = await response.text();
      return text ? JSON.parse(text) : [];
    } catch (error) {
      const networkFailure = controller?.signal.aborted ||
        /fetch failed|failed to fetch|networkerror|ECONNRESET|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|EAI_AGAIN/i.test(`${error.message} ${error.cause?.code || ''}`);
      if (!readOnly || !networkFailure) throw error;
      if (attempt) {
        const unavailable = new Error('База данных временно недоступна. Повторите загрузку.', { cause: error });
        unavailable.code = 'DATABASE_UNAVAILABLE';
        throw unavailable;
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

function anonymousUser() {
  return {
    user_id: null,
    username: 'Аноним',
    role: 'reader',
    avatar_url: null,
    auth_type: 'anonymous',
    features: []
  };
}

export async function resolveSessionUser(params = {}, options = {}) {
  if (!params.session_token) return anonymousUser();

  const query = {
    token: `eq.${params.session_token}`,
    select: `expires_at,users(user_id,username,email,role,avatar_url,telegram_id,is_banned,bio,created_at${options.recordActivity ? ',last_active' : ''})`,
    limit: 1
  };
  let rows;
  let separatePermissionLookup = false;
  if (options.withPermissions || options.withAuthorPermissions) {
    try {
      rows = await supabaseRestRequest('sessions', {
        ...query, select: query.select.replace(/\)$/, ',user_permission_overrides(permissions))')
      }, options);
    } catch (error) {
      if (!permissionOverridesSchemaMissing(error)) throw error;
      separatePermissionLookup = true;
    }
  }
  rows ??= await supabaseRestRequest('sessions', query, options);
  const session = rows[0];
  const sessionUser = session?.users;
  const expiresAt = session?.expires_at ? new Date(session.expires_at) : null;
  if (!sessionUser || sessionUser.is_banned || !expiresAt || expiresAt <= new Date()) {
    return anonymousUser();
  }
  if (separatePermissionLookup) {
    try {
      const [record] = await supabaseRestRequest('user_permission_overrides', {
        user_id: `eq.${sessionUser.user_id}`, select: 'permissions', limit: 1
      }, options);
      sessionUser.user_permission_overrides = record;
    } catch (error) {
      if (!permissionOverridesSchemaMissing(error)) throw error;
    }
  }

  if (options.recordActivity && Object.hasOwn(sessionUser, 'last_active')) {
    const lastActive = Date.parse(sessionUser.last_active);
    if (!Number.isFinite(lastActive) || Date.now() - lastActive >= USER_ACTIVITY_INTERVAL_MS) {
      try {
        await touchPresenceDirect(sessionUser, options);
      } catch (error) {
        console.warn('Не удалось обновить статус присутствия:', error.message);
      }
    }
  }

  const features = ['personal_novels', 'community_novels'];
  const permissionOverrides = readUserPermissionOverrides(sessionUser);
  if (hasSitePermission({ ...sessionUser, permission_overrides: permissionOverrides }, 'access_admin')) {
    features.push('admin_panel');
  }
  return {
    user_id: sessionUser.user_id,
    username: sessionUser.username,
    email: sessionUser.email || null,
    role: sessionUser.role,
    avatar_url: sessionUser.avatar_url || null,
    bio: sessionUser.bio || '',
    created_at: sessionUser.created_at || null,
    auth_type: sessionUser.telegram_id ? 'telegram' : 'email',
    ...((options.withPermissions || options.withAuthorPermissions) && { permission_overrides: permissionOverrides }),
    ...moderatorSessionPermissions(sessionUser),
    features
  };
}

async function getTagsDirect(options = {}) {
  const rows = await supabaseRestRequest('tags', {
    is_active: 'eq.true',
    select: 'tag_id,name,description',
    order: 'name.asc'
  }, options);
  return rows.map(tag => ({
    id: tag.tag_id,
    name: tag.name,
    description: tag.description || ''
  }));
}

function glossaryOriginalFieldsMissing(error) {
  return /42703|PGRST204/.test(error.message) && /original_text|original_language/.test(error.message);
}

function glossaryTopicsMissing(error) {
  return /42P01|42883|PGRST20[025]/.test(error.message) && /glossary_topics|glossary_term_topics|save_common_glossary_(entry|topic)/.test(error.message);
}

async function getCommonGlossaryDirect(params, options, matches = null) {
  const db = options.dbRequest || supabaseRestRequest;
  const baseColumns = 'term_id,term,definition,alt_names';
  let select = `${baseColumns},original_text,original_language`;
  const wantsTopics = params.term_id === undefined && (params.include_topics === 'true' || params.include_topics === true);
  let topicsAvailable = wantsTopics;
  const read = async query => {
    try {
      const fields = topicsAvailable ? `${select},glossary_term_topics(topic_id)` : select;
      return await db('glossary_terms', { ...query, novel_id: 'is.null', select: fields }, options);
    } catch (error) {
      if (topicsAvailable && glossaryTopicsMissing(error)) topicsAvailable = false;
      else if (select !== baseColumns && glossaryOriginalFieldsMissing(error)) select = baseColumns;
      else throw error;
      return read(query);
    }
  };
  if (params.term_id !== undefined) {
    const id = descriptionTermId(params.term_id);
    if (!id) return { success: false, error: 'Термин не найден' };
    return { success: true, terms: await read({ term_id: `eq.${id}`, limit: 1 }) };
  }
  const terms = [];
  const limit = 200;
  for (let offset = 0; ; offset += limit) {
    const page = await read({ order: 'term.asc,term_id.asc', limit, offset });
    terms.push(...(matches ? page.filter(matches) : page));
    if (page.length < limit) break;
  }
  if (!wantsTopics) return { success: true, terms };

  const topics = [];
  if (topicsAvailable) {
    try {
      for (let offset = 0; ; offset += limit) {
        const page = await db('glossary_topics', {
          select: 'topic_id,parent_topic_id,title,description', order: 'title.asc,topic_id.asc', limit, offset
        }, options);
        topics.push(...page);
        if (page.length < limit) break;
      }
    } catch (error) {
      if (!glossaryTopicsMissing(error)) throw error;
      topicsAvailable = false;
    }
  }
  return { success: true, topics_available: topicsAvailable, topics: topicsAvailable ? topics : [],
    terms: terms.map(({ glossary_term_topics, ...term }) => ({
      ...term, topic_ids: topicsAvailable ? (glossary_term_topics || []).map(link => link.topic_id) : []
    }))
  };
}

async function saveCommonGlossaryTopicDirect(data, user, options) {
  const accessError = requireSitePermission(user, 'manage_common_glossary');
  if (accessError) return accessError;
  const title = String(data.title ?? '').trim();
  const description = String(data.description ?? '').trim();
  const id = descriptionTermId(data.topic_id);
  const parent = descriptionTermId(data.parent_topic_id);
  if (!title || title.length > 100 || description.length > 600 ||
      (data.topic_id && !id) || (data.parent_topic_id && !parent)) {
    return { success: false, error: 'Проверьте название, описание и родительскую тему' };
  }
  const db = options.dbRequest || supabaseRestRequest;
  try {
    const rows = await db('rpc/save_common_glossary_topic', {}, { ...options, method: 'POST',
      body: { p_topic_id: id || null, p_title: title, p_description: description, p_parent_id: parent || null } });
    return rows[0]?.topic_id ? { success: true, topic_id: rows[0].topic_id } : { success: false, error: 'Тема не найдена' };
  } catch (error) {
    if (glossaryTopicsMissing(error)) return { success: false, error: 'Темы станут доступны после обновления базы.' };
    if (/23505/.test(error.message)) return { success: false, error: 'В этом разделе уже есть тема с таким названием.' };
    if (/22023/.test(error.message)) return { success: false, error: 'Подтемы можно добавлять только в основные темы. Тему с подтемами нельзя вложить в другую.' };
    throw error;
  }
}

async function deleteCommonGlossaryTopicDirect(data, user, options) {
  const accessError = requireGlossaryDeletion(user);
  if (accessError) return accessError;
  const id = descriptionTermId(data.topic_id);
  const children = Array.isArray(data.child_ids) && data.child_ids.map(descriptionTermId);
  if (!id || !children || children.includes('')) return { success: false, error: 'Проверьте выбранную тему и подтемы.' };
  const db = options.dbRequest || supabaseRestRequest;
  try {
    const removed = await db('rpc/delete_common_glossary_topic', {}, { ...options, method: 'POST',
      body: { p_topic_id: id, p_child_ids: children } });
    return removed === true ? { success: true } : { success: false, error: 'Тема уже удалена.' };
  } catch (error) {
    if (/22023/.test(error.message)) return { success: false, error: 'Состав подтем изменился. Откройте тему заново и проверьте список.' };
    if (/PGRST202|42883/.test(error.message)) return { success: false, error: 'Для удаления тем нужно обновить базу глоссария.' };
    throw error;
  }
}

async function deleteCommonGlossaryTermDirect(data, user, options) {
  const accessError = requireGlossaryDeletion(user);
  if (accessError) return accessError;
  const id = descriptionTermId(data.term_id);
  if (!id) return { success: false, error: 'Термин не найден.' };
  const db = options.dbRequest || supabaseRestRequest;
  const rows = await db('glossary_terms', { term_id: `eq.${id}`, novel_id: 'is.null', select: 'term_id' },
    { ...options, method: 'DELETE' });
  return rows[0]?.term_id ? { success: true } : { success: false, error: 'Термин не найден.' };
}

function glossaryNameKey(value) {
  return String(value ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('ru').replaceAll('ё','е');
}

const glossarySubmissionFilter = { submission_type: 'eq.other', 'payload->>kind': 'eq.glossary' };

async function submissionReviewDirect(action, data, user, options) {
  const auth = requireSignedInUser(user);
  if (auth) return auth;
  const id = descriptionTermId(data.submission_id);
  if (!id) return { success: false, error: 'Некорректная заявка' };
  const db = options.dbRequest || supabaseRestRequest;
  const [row] = await db('submissions', { submission_id: `eq.${id}`, limit: 1,
    select: 'submission_type,created_by,title,body,status,payload,result_entity_id,result_entity_type,review_comment' }, options);
  const missing = { success: false, error: 'Заявка недоступна' };
  if (!row || (row.submission_type === 'other' && row.payload?.kind === 'glossary')) return missing;
  const owner = String(row.created_by) === String(user.user_id);
  const permission = { author: 'review_author_submissions', tag: 'review_tag_submissions' }[row.submission_type] || 'review_other_submissions';
  const moderator = hasSitePermission(user,'view_submissions') && hasSitePermission(user,permission);
  if (!owner && !moderator) return missing;
  const messages = row.payload?.messages || [];
  const canReply = owner && messages.at(-1)?.action === 'question';
  if (action === 'getSubmission') return { success: true, request: { title: row.title, body: row.body, status: row.status,
    type: row.submission_type, aliases: row.payload?.aliases || [], messages, moderator, can_reply: canReply,
    author_id: row.result_entity_type === 'author' ? row.result_entity_id : null, comment: row.review_comment } };
  const decision = data.decision;
  if (!(decision === 'reply' ? canReply : moderator && (decision === 'question' ||
      (row.submission_type === 'author' && ['approved','rejected'].includes(decision))))) return missing;
  const message = String(data.message || '').trim();
  if (message.length > 2000 || (['reply','question'].includes(decision) && !message)) return { success:false,error:'Введите сообщение до 2000 символов' };
  if (row.status !== 'pending' || messages.length !== data.revision) return { success:false,error:'Заявка изменилась. Обновите страницу.' };
  const ok = await db('rpc/review_submission', {}, { ...options,method:'POST',body:{
    p_id:id,p_actor:user.user_id,p_type:row.submission_type,p_revision:data.revision,p_action:decision,p_text:message } });
  return ok === true ? { success:true } : { success:false,error:'Заявка изменилась. Обновите страницу.' };
}

async function glossaryRequestDirect(action, data, user, options) {
  const auth = requireSignedInUser(user);
  if (auth) return auth;
  const db = options.dbRequest || supabaseRestRequest;
  const moderator = hasSitePermission(user, 'view_submissions') && hasSitePermission(user, 'review_glossary_submissions');
  const id = String(data.request_id || '');
  if (action === 'getGlossaryRequests' && !id) {
    const requests = await db('submissions', { ...glossarySubmissionFilter, created_by: `eq.${user.user_id}`,
      select: 'request_id:payload->>request_id,title,status,latest:payload->messages->-1->>action,updated_at', order: 'updated_at.desc' }, options);
    return { success: true, requests };
  }
  if (!NOVEL_GLOSSARY_TERM_ID.test(id)) return { success: false, error: 'Некорректный номер заявки' };
  if (action === 'submitGlossaryRequest') {
    const accessError = requireSitePermission(user, 'submit_glossary');
    if (accessError) return accessError;
    const term = String(data.term || '').trim();
    const definition = String(data.definition || '').trim();
    const language = String(data.original_language || '').trim();
    if (!term || term.length > 160 || !definition || definition.length > 3000 || language.length > 80) {
      return { success: false, error: 'Проверьте название, пояснение и язык' };
    }
    const success = await db('rpc/submit_glossary_request', {}, { ...options, method: 'POST',
      body: { p_id: id, p_actor: user.user_id, p_term: term, p_definition: definition, p_language: language } });
    return success === true ? { success: true, request_id: id } : { success: false, error: 'Не удалось отправить заявку' };
  }
  const [row] = await db('submissions', { ...glossarySubmissionFilter, 'payload->>request_id': `eq.${id}`,
    ...(!moderator && { created_by: `eq.${user.user_id}` }), select: 'created_by,title,body,payload,status,result_entity_id', limit: 1 }, options);
  if (!row) return { success: false, error: 'Заявка недоступна' };
  const messages = row.payload.messages || [];
  const owner = String(row.created_by) === String(user.user_id);
  if (action === 'getGlossaryRequests') return { success: true, request: {
    title: row.title, definition: row.body, language: row.payload.original_language, status: row.status,
    term_id: row.result_entity_id, messages, can_review: moderator, can_reply: owner && messages.at(-1)?.action === 'question'
  } };
  const decision = data.decision;
  const message = String(data.message || '').trim();
  const definition = String(data.definition || '').trim();
  if (!['reply','question','approved','rejected'].includes(decision) ||
      (decision === 'reply' ? !owner : !moderator)) return { success: false, error: 'Недостаточно прав' };
  if (row.status !== 'pending' || data.revision !== messages.length) return { success: false, error: 'Заявка изменилась. Откройте её ещё раз.' };
  if ((!message && decision !== 'approved') || message.length > 2000 || definition.length > 3000) return { success: false, error: 'Проверьте текст сообщения' };
  const existing = descriptionTermId(data.term_id);
  if (decision === 'approved' && !existing) {
    const key = glossaryNameKey(row.title);
    const { terms } = await getCommonGlossaryDirect({}, options, entry => glossaryNameKey(entry.term) === key);
    const confirmed = new Set((Array.isArray(data.confirmed_duplicate_ids) ? data.confirmed_duplicate_ids : []).map(String));
    if (terms.some(entry => !confirmed.has(String(entry.term_id)))) return { success: false, duplicates: terms, error: 'Найдены статьи с таким названием' };
  }
  const saved = await db('rpc/decide_glossary_request', {}, { ...options, method: 'POST', body: {
    p_id: id, p_actor: user.user_id, p_revision: data.revision, p_action: decision, p_message: message,
    p_existing: existing || null, p_definition: definition || null
  } });
  return saved === true ? { success: true } : { success: false, error: 'Заявка изменилась. Откройте её ещё раз.' };
}

async function saveCommonGlossaryTermDirect(data, user, options) {
  const accessError = requireSitePermission(user, 'manage_common_glossary');
  if (accessError) return accessError;
  const term = String(data.term ?? '').trim();
  const definition = String(data.definition ?? '').trim();
  const altNames = String(data.alt_names ?? '').trim();
  const originalText = String(data.original_text ?? '').trim().normalize('NFC');
  const originalLanguage = String(data.original_language ?? '').trim().normalize('NFC');
  const id = descriptionTermId(data.term_id);
  if (!term || term.length > 160 || !definition || definition.length > 3000 || altNames.length > 300) {
    return { success: false, error: 'Проверьте название, пояснение и варианты написания' };
  }
  if (originalText.length > 300 || originalLanguage.length > 80) {
    return { success: false, error: 'Оригинальное написание или название языка слишком длинное' };
  }
  if (data.term_id != null && data.term_id !== '' && !id) return { success: false, error: 'Термин не найден' };
  if (!id) {
    const name = glossaryNameKey(term);
    const original = glossaryNameKey(originalText);
    const confirmed = new Set(Array.isArray(data.confirmed_duplicate_ids) ? data.confirmed_duplicate_ids.map(String) : []);
    const { terms } = await getCommonGlossaryDirect({}, options, entry =>
      glossaryNameKey(entry.term) === name || (original && glossaryNameKey(entry.original_text) === original));
    if (terms.some(entry => !confirmed.has(String(entry.term_id)))) {
      return { success: false, error: 'В общем глоссарии есть похожие статьи.', duplicates: terms };
    }
  }
  const db = options.dbRequest || supabaseRestRequest;
  const body = { term, definition, alt_names: altNames };
  const original = {
    ...(Object.hasOwn(data, 'original_text') && { original_text: originalText || null }),
    ...(Object.hasOwn(data, 'original_language') && { original_language: originalLanguage || null })
  };
  if (Object.hasOwn(data, 'topic_ids')) {
    const topicIds = Array.isArray(data.topic_ids) ? data.topic_ids.map(descriptionTermId) : null;
    if (!topicIds || topicIds.includes('')) return { success: false, error: 'Проверьте выбранные темы' };
    try {
      const rows = await db('rpc/save_common_glossary_entry', {}, { ...options, method: 'POST',
        body: { p_term_id: id || null, p_fields: { ...body, ...original }, p_topic_ids: [...new Set(topicIds)] } });
      return rows[0]?.term_id ? { success: true, term_id: rows[0].term_id } : { success: false, error: 'Термин не найден' };
    } catch (error) {
      if (glossaryTopicsMissing(error)) return { success: false, error: 'Темы станут доступны после обновления базы.' };
      if (/22023|23503/.test(error.message)) return { success: false, error: 'Одна из выбранных тем больше недоступна.' };
      throw error;
    }
  }
  const save = fields => id
    ? db('glossary_terms', { term_id: `eq.${id}`, novel_id: 'is.null' }, { ...options, method: 'PATCH', body: fields })
    : db('glossary_terms', {}, { ...options, method: 'POST', body: { ...fields, novel_id: null, is_spoiler: false } });
  let rows;
  try {
    rows = await save({ ...body, ...original });
  } catch (error) {
    if (!glossaryOriginalFieldsMissing(error)) throw error;
    if (originalText || originalLanguage) return { success: false, error: 'Оригинальное написание и язык можно будет сохранить после обновления базы.' };
    rows = await save(body);
  }
  return rows[0]?.term_id ? { success: true, term_id: rows[0].term_id } : { success: false, error: 'Термин не удалось сохранить' };
}

async function getTrashDirect(user, options = {}) {
  if (!hasSitePermission(user, 'view_trash')) {
    return { success: false, error: 'Нет прав на просмотр корзины' };
  }
  const db = options.dbRequest || supabaseRestRequest;
  const [novels, chapters] = await Promise.all([
    db('novels', {
      is_deleted: 'eq.true',
      select: 'novel_id,title,deleted_at'
    }, options),
    db('chapters', {
      is_deleted: 'eq.true',
      select: 'chapter_id,chapter_number,chapter_title,deleted_at'
    }, options)
  ]);
  const items = [
    ...novels.map(novel => ({
      item_type: 'novel',
      item_id: novel.novel_id,
      title: novel.title || `Новелла ID: ${novel.novel_id}`,
      deleted_at: novel.deleted_at
    })),
    ...chapters.map(chapter => ({
      item_type: 'chapter',
      item_id: chapter.chapter_id,
      title: `Глава ${chapter.chapter_number}: ${chapter.chapter_title || ''}`.trim(),
      deleted_at: chapter.deleted_at
    }))
  ].sort((a, b) => new Date(b.deleted_at || 0) - new Date(a.deleted_at || 0));
  return { success: true, items };
}

async function getNovelPermissionsDirect(params, user, options = {}) {
  const novelId = Number(params.novelId ?? params.novel_id);
  if (!Number.isFinite(novelId)) return { success: false, error: 'Не передан ID новеллы' };
  const novel = await getNovelIncludingDeletedDirect(novelId, options);
  if (!canActOnNovel(user, 'view_novel_permissions', canManageNovelDirect(novel, user))) {
    return { success: false, error: 'Нет доступа к списку прав' };
  }
  const db = options.dbRequest || supabaseRestRequest;
  const rows = await db('novel_permissions', {
    novel_id: `eq.${novelId}`,
    select: 'permission,granted_at,user_id,users(username,avatar_url)',
    order: 'granted_at.desc'
  }, options);
  return {
    success: true,
    permissions: rows.map(row => ({
      user_id: row.user_id,
      permission: row.permission,
      granted_at: row.granted_at,
      username: row.users?.username || 'Неизвестный пользователь',
      avatar_url: row.users?.avatar_url || ''
    }))
  };
}

async function searchUserForPermissionDirect(params, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const novelId = Number(params.novelId ?? params.novel_id);
  if (!Number.isSafeInteger(novelId) || novelId < 1) return { success: false, error: 'Не выбрана новелла' };
  const novel = await getNovelIncludingDeletedDirect(novelId, options, 'novel_id,creator_id,is_deleted,access_type');
  const canManage = canManageNovelDirect(novel, user);
  if (!novel || novel.is_deleted || (!canActOnNovel(user, 'grant_novel_permissions', canManage) && !canActOnNovel(user, 'revoke_novel_permissions', canManage))) {
    return { success: false, error: 'Нет прав на управление доступом' };
  }
  const input = String(params.query || '').trim().slice(0, 100);
  if (input.length < 2) return { success: true, users: [] };
  const query = input.replace(/[,%_*()"\\]/g, '');
  const db = options.dbRequest || supabaseRestRequest;
  const rows = await db('users', {
    username: query === input ? `ilike.*${query}*` : `eq.${input}`,
    select: 'user_id,username,avatar_url',
    order: 'username.asc',
    limit: 10
  }, options);
  return {
    success: true,
    users: rows.map(row => ({
      user_id: row.user_id,
      username: row.username,
      avatar_url: row.avatar_url || ''
    }))
  };
}

async function getUserPublicProfileDirect(params, currentUser, options = {}) {
  const profileUserId = Number(params.userId ?? params.user_id);
  if (!Number.isFinite(profileUserId)) return { success: false, error: 'Пользователь не найден' };
  const db = options.dbRequest || supabaseRestRequest;
  const profileRows = await db('users', {
    user_id: `eq.${profileUserId}`,
    select: 'user_id,username,avatar_url,bio,created_at,last_active',
    limit: 1
  }, options);
  const profile = profileRows[0];
  if (!profile) return { success: false, error: 'Пользователь не найден' };
  const hasCurrentUser = currentUser?.user_id !== null && currentUser?.user_id !== undefined;
  const activityAge = Date.now() - Date.parse(profile.last_active);
  const canSeePresence = hasCurrentUser && Number.isFinite(activityAge) && activityAge >= 0;
  const isOnline = canSeePresence && activityAge <= USER_ONLINE_WINDOW_MS;
  let lastSeenPeriod = null;
  if (canSeePresence && !isOnline) {
    const ageHours = activityAge / 3_600_000;
    if (ageHours < 1) lastSeenPeriod = 'recent';
    else if (ageHours < 24) lastSeenPeriod = 'hours';
    else if (ageHours < 7 * 24) lastSeenPeriod = 'days';
    else lastSeenPeriod = 'older';
  }

  const seesEverything = hasCurrentUser && (
    String(currentUser.user_id) === '0' ||
    String(currentUser.user_id) === String(profileUserId) ||
    currentUser.role === 'admin' ||
    currentUser.role === 'owner'
  );
  const [novels, readingRows, permissionRows] = await Promise.all([
    db('novels', {
      creator_id: `eq.${profileUserId}`,
      is_deleted: 'eq.false',
      select: 'novel_id,slug,title,cover_urls,language,translation_status,access_type,novel_authors(authors(name))',
      order: 'updated_at.desc'
    }, options),
    hasCurrentUser && !seesEverything
      ? db('reading_lists', { user_id: `eq.${currentUser.user_id}`, select: 'novel_id' }, options)
      : Promise.resolve([]),
    hasCurrentUser && !seesEverything
      ? db('novel_permissions', { user_id: `eq.${currentUser.user_id}`, select: 'novel_id' }, options)
      : Promise.resolve([])
  ]);
  const readingIds = new Set(readingRows.map(row => String(row.novel_id)));
  const permittedIds = new Set(permissionRows.map(row => String(row.novel_id)));
  const visible = novels.filter(novel => {
    if (seesEverything || novel.access_type === 'public') return true;
    if (!hasCurrentUser) return false;
    const id = String(novel.novel_id);
    if (novel.access_type === 'link_only') return readingIds.has(id) || permittedIds.has(id);
    return novel.access_type === 'private' && permittedIds.has(id);
  }).map(novel => ({
    novel_id: novel.novel_id,
    slug: novel.slug,
    title: novel.title,
    cover_url: Array.isArray(novel.cover_urls) ? novel.cover_urls[0] || null : null,
    language: novel.language,
    translation_status: novel.translation_status,
    access_type: novel.access_type,
    author: novel.novel_authors?.[0]?.authors?.name || 'Неизвестно'
  }));
  return {
    success: true,
    user: {
      user_id: profile.user_id,
      username: profile.username,
      avatar_url: profile.avatar_url,
      bio: profile.bio,
      created_at: profile.created_at,
      is_online: isOnline,
      ...(lastSeenPeriod && { last_seen_period: lastSeenPeriod })
    },
    novels: visible,
    novels_count: visible.length
  };
}

async function getSubmissionsDirect(params, user, options = {}) {
  if (!hasSitePermission(user, 'view_submissions')) {
    return { success: false, error: 'Нет прав на просмотр заявок' };
  }
  const allowedStatuses = new Set(['pending', 'approved', 'rejected', 'cancelled', 'all']);
  const allowedTypes = new Set(['author', 'tag', 'novel_request', 'other', 'all']);
  const status = allowedStatuses.has(params.status) ? params.status : 'pending';
  const type = allowedTypes.has(params.type) ? params.type : 'all';
  const query = {
    select: 'submission_id,submission_type,title,body,payload,status,created_by,reviewed_by,review_comment,result_entity_type,result_entity_id,created_at,updated_at,reviewed_at',
    order: 'created_at.desc'
  };
  if (status !== 'all') query.status = `eq.${status}`;
  if (type !== 'all') query.submission_type = `eq.${type}`;
  const db = options.dbRequest || supabaseRestRequest;
  const submissions = await db('submissions', query, options);
  return { success: true, submissions };
}

function requireAdministrator(user, ownerOnly = false) {
  const isOwner = user && (user.role === 'owner' || String(user.user_id) === '0');
  if (ownerOnly) return isOwner ? null : { success: false, error: 'Это действие доступно только владельцу' };
  return user && (isOwner || user.role === 'admin')
    ? null
    : { success: false, error: 'Доступ запрещён' };
}

const SITE_PERMISSIONS = Object.freeze({
  access_admin: ['Админ-панель', 'Открывать админ-панель', 'moderator'],
  view_admin_overview: ['Админ-панель', 'Видеть обзор', 'admin'],
  view_admin_errors: ['Админ-панель', 'Видеть ошибки', 'admin'],
  view_admin_statistics: ['Админ-панель', 'Видеть полную статистику', 'admin'],
  view_admin_novels: ['Админ-панель', 'Видеть список новелл', 'admin'],
  view_admin_authors: ['Админ-панель', 'Видеть список авторов', 'admin'],
  view_admin_tags: ['Админ-панель', 'Видеть раздел тегов', 'admin'],
  view_users: ['Пользователи', 'Видеть список пользователей', 'admin'],
  search_users: ['Пользователи', 'Искать пользователей', 'admin'],
  block_user: ['Пользователи', 'Блокировать аккаунты', 'admin'],
  unblock_user: ['Пользователи', 'Разблокировать аккаунты', 'admin'],
  open_author_profile_editor: ['Авторы', 'Открывать редактор автора', 'author_profile'],
  edit_author_profile: ['Авторы', 'Сохранять профиль автора', 'admin'],
  open_author_series_editor: ['Авторы', 'Открывать редактор серий', 'author_series'],
  edit_author_series: ['Авторы', 'Сохранять серии автора', 'admin'],
  submit_author: ['Заявки и теги', 'Подавать заявки на авторов', 'signed-in'],
  submit_tag: ['Заявки и теги', 'Предлагать теги', 'signed-in'],
  submit_glossary: ['Заявки и теги', 'Предлагать термины общего глоссария', 'signed-in'],
  view_submissions: ['Заявки и теги', 'Видеть заявки', 'moderator'],
  review_author_submissions: ['Заявки и теги', 'Рассматривать заявки на авторов', 'moderator'],
  review_other_submissions: ['Заявки и теги', 'Уточнять заявки на новеллы и другие предложения', 'moderator'],
  review_tag_submissions: ['Заявки и теги', 'Рассматривать заявки на теги', 'moderator'],
  review_glossary_submissions: ['Заявки и теги', 'Рассматривать заявки на термины общего глоссария', 'moderator'],
  create_tag: ['Заявки и теги', 'Создавать теги', 'admin'],
  edit_tag: ['Заявки и теги', 'Редактировать теги', 'admin'],
  delete_tag: ['Заявки и теги', 'Скрывать теги', 'admin'],
  manage_common_glossary: ['Глоссарий', 'Создавать и редактировать статьи и темы', 'admin'],
  delete_common_glossary: ['Глоссарий', 'Удалять статьи и темы (при наличии права редактирования)', 'admin'],
  view_nonpublic_novels: ['Новеллы', 'Видеть все закрытые новеллы и новеллы по ссылке', 'admin'],
  read_novel: ['Новеллы', 'Читать доступные новеллы', 'project'],
  create_novel: ['Новеллы', 'Создавать новеллы', 'creator'],
  moderate_novels: ['Новеллы', 'Управлять чужими новеллами', 'admin'],
  edit_novel: ['Новеллы', 'Редактировать карточку доступного проекта', 'project'],
  change_novel_visibility: ['Новеллы', 'Менять видимость проекта', 'project'],
  view_novel_permissions: ['Команды переводов', 'Смотреть права проекта', 'project'],
  grant_novel_permissions: ['Команды переводов', 'Выдавать права проекта', 'project'],
  revoke_novel_permissions: ['Команды переводов', 'Отзывать права проекта', 'project'],
  read_chapter: ['Главы', 'Читать доступные главы', 'project'],
  view_scheduled_chapters: ['Главы', 'Читать отложенные главы доступного проекта', 'project'],
  create_chapter: ['Главы', 'Добавлять главы', 'project'],
  edit_chapter: ['Главы', 'Редактировать главы', 'project'],
  publish_chapter: ['Главы', 'Публиковать главы', 'project'],
  schedule_chapter: ['Главы', 'Назначать публикацию глав', 'project'],
  delete_chapter: ['Корзина', 'Перемещать главы в корзину', 'project'],
  bulk_delete_chapters: ['Корзина', 'Перемещать главы в корзину списком', 'project'],
  delete_novel: ['Корзина', 'Перемещать новеллы в корзину', 'project'],
  restore_novel: ['Корзина', 'Восстанавливать новеллы проекта', 'project'],
  view_trash: ['Корзина', 'Просматривать общую корзину', 'admin'],
  restore_from_trash: ['Корзина', 'Восстанавливать из общей корзины', 'admin'],
  permanently_delete_novel: ['Корзина', 'Окончательно удалять новеллы', 'project'],
  permanently_delete_chapter: ['Корзина', 'Окончательно удалять главы', 'project'],
  empty_trash: ['Корзина', 'Очищать общую корзину', 'admin'],
  view_site_branding: ['Логотип сайта', 'Просматривать варианты и расписание', 'owner'],
  manage_site_branding: ['Логотип сайта', 'Загружать, редактировать и включать варианты', 'owner'],
  view_site_settings: ['Настройки', 'Читать настройки сайта', 'admin'],
  change_role_theme: ['Настройки', 'Менять тему названий ролей', 'admin'],
  change_novel_layout: ['Настройки', 'Менять компоновку страницы новеллы', 'admin'],
  cleanup_sessions: ['Настройки', 'Очищать просроченные сессии', 'admin'],
  comment: ['Будущие функции', 'Оставлять комментарии', 'signed-in'],
  rate_novel: ['Будущие функции', 'Ставить оценки', 'signed-in'],
  review_novel: ['Будущие функции', 'Писать отзывы', 'signed-in']
});

function defaultSitePermission(user, key) {
  const preset = SITE_PERMISSIONS[key]?.[2];
  if (requireSignedInUser(user)) return false;
  if (preset === 'signed-in') return true;
  if (preset === 'creator') return user.role === 'creator' || !requireAdministrator(user);
  if (key === 'review_glossary_submissions' && user.role !== 'moderator') return hasSitePermission(user, 'manage_common_glossary');
  if (preset === 'moderator') return user.role === 'moderator' || !requireAdministrator(user);
  return preset === 'admin' && !requireAdministrator(user);
}

function moderatorSessionPermissions(user) {
  if (user.role !== 'moderator') return {};
  return { permission_defaults: Object.fromEntries(Object.entries(SITE_PERMISSIONS)
    .filter(([, [, , preset]]) => preset === 'moderator')
    .map(([key]) => [key, true])) };
}

function hasSitePermission(user, key, fallback = defaultSitePermission(user, key)) {
  if (!requireAdministrator(user, true)) return true;
  return user?.permission_overrides?.[key] ?? fallback;
}

function requireSitePermission(user, key) {
  return hasSitePermission(user, key) ? null : { success: false, error: 'Доступ запрещён' };
}

function requireGlossaryDeletion(user) {
  return requireSitePermission(user, 'manage_common_glossary') || requireSitePermission(user, 'delete_common_glossary');
}

function permissionOverridesSchemaMissing(error) {
  return /user_permission_overrides/i.test(error.message) && /PGRST20[05]|42P01/.test(error.message);
}

function readUserPermissionOverrides(row) {
  const permissions = row?.user_permission_overrides?.permissions;
  return Object.fromEntries(Object.keys(SITE_PERMISSIONS)
    .filter(key => typeof permissions?.[key] === 'boolean')
    .map(key => [key, permissions[key]]));
}

function canEditAuthor(user, permission) {
  return hasSitePermission(user, permission);
}

function requireAuthorPermission(user, permission) {
  return canEditAuthor(user, permission) ? null : { success: false, error: 'Доступ запрещён' };
}

async function getOrSetUserPermissionOverrides(data, user, options, write = false) {
  const accessError = requireAdministrator(user, true);
  if (accessError) return accessError;
  const id = String(data.user_id ?? '');
  if (!/^[1-9]\d{0,18}$/.test(id)) return { success: false, error: 'Выберите пользователя, чьи доступы нужно настроить' };
  const overrides = data.overrides;
  if (write && (!overrides || typeof overrides !== 'object' || Array.isArray(overrides) ||
      Object.entries(overrides).some(([key, value]) => !Object.hasOwn(SITE_PERMISSIONS, key) || typeof value !== 'boolean'))) {
    return { success: false, error: 'Недопустимое разрешение' };
  }

  const db = options.dbRequest || supabaseRestRequest;
  try {
    const [target] = await db('users', {
      user_id: `eq.${id}`, select: 'user_id,username,role,user_permission_overrides(permissions)', limit: 1
    }, options);
    if (!target) return { success: false, error: 'Пользователь не найден' };
    if (!requireAdministrator(target, true)) return { success: false, error: 'Доступы владельца менять нельзя' };

    if (write) await db('user_permission_overrides', { on_conflict: 'user_id' }, {
      ...options, method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: { user_id: id, permissions: overrides }
    });
    return {
      success: true,
      username: target.username,
      role: target.role,
      overrides: write ? overrides : readUserPermissionOverrides(target),
      permissions: Object.entries(SITE_PERMISSIONS).map(([key, [group, label, preset]]) => ({
        key, group, label,
        defaultAllowed: preset === 'project' ? null : defaultSitePermission(target, key),
        ...(preset.startsWith('author_') && { defaultAllowed: !requireAdministrator(target) })
      }))
    };
  } catch (error) {
    if (permissionOverridesSchemaMissing(error)) return { success: false, error: 'Настройка доступов станет доступна после обновления базы данных' };
    throw error;
  }
}

async function getAllUsersDirect(user, options = {}) {
  const accessError = requireSitePermission(user, 'view_users');
  if (accessError) return accessError;
  const db = options.dbRequest || supabaseRestRequest;
  const users = await db('users', {
    select: 'user_id,telegram_id,username,email,role,created_at,last_active,avatar_url,is_banned,custom_limit_personal,custom_limit_community',
    order: 'created_at.desc',
    limit: 100
  }, options);
  return { success: true, users };
}

async function searchUsersDirect(params, user, options = {}) {
  const accessError = requireSitePermission(user, 'search_users');
  if (accessError) return accessError;
  const text = String(params.query || '').trim().replace(/[,*()]/g, '');
  const db = options.dbRequest || supabaseRestRequest;
  const query = {
    select: 'user_id,telegram_id,username,email,role,created_at,last_active,avatar_url,is_banned,custom_limit_personal,custom_limit_community',
    order: 'created_at.desc',
    limit: 50
  };
  if (text) query.or = `(username.ilike.*${text}*,email.ilike.*${text}*,telegram_id.ilike.*${text}*)`;
  const rows = await db('users', query, options);
  const users = rows.map(row => ({
    ...row,
    custom_limits: {
      personal: row.custom_limit_personal ?? 10,
      community: row.custom_limit_community ?? 50
    }
  }));
  return { success: true, users, count: users.length };
}

async function getSettingDirect(params, user, options = {}) {
  const accessError = requireSitePermission(user, 'view_site_settings');
  if (accessError) return accessError;
  const key = String(params.key || '').trim();
  if (!key) return { success: false, error: 'Не указан ключ настройки' };
  if (!['roleTheme', 'novelDetailsLayout', 'global_limit_personal', 'global_limit_community'].includes(key) && requireAdministrator(user)) {
    return { success: false, error: 'Доступ запрещён' };
  }
  const db = options.dbRequest || supabaseRestRequest;
  const rows = await db('settings', { key: `eq.${key}`, select: 'value', limit: 1 }, options);
  return { success: true, key, value: rows[0]?.value ?? null };
}

async function getDashboardDataDirect(user, options = {}, statsOnly = false) {
  const accessError = requireSitePermission(user, statsOnly ? 'view_admin_statistics' : 'view_admin_overview');
  if (accessError) return accessError;
  const db = options.dbRequest || supabaseRestRequest;
  const now = new Date();
  const since = new Date(now.getTime() - 7 * 86400000).toISOString();
  const until = now.toISOString();
  const count = (table, select, filter) => db(table, { ...filter, select, limit: 1 }, { ...options, countOnly: true });
  const createdThisWeek = `(created_at.gte.${since},created_at.lte.${until})`;
  const canSeeNonpublic = hasSitePermission(user, 'view_nonpublic_novels');
  const weeklyCounts = Promise.allSettled([
    count('novels', 'novel_id', { is_deleted: 'eq.false', and: createdThisWeek }),
    count('chapters', 'chapter_id,novels!inner(novel_id)', {
      is_deleted: 'eq.false', 'novels.is_deleted': 'eq.false',
      or: `(and(publish_at.gte.${since},publish_at.lte.${until}),and(publish_at.is.null,created_at.gte.${since},created_at.lte.${until}))`
    }),
    count('users', 'user_id', { and: createdThisWeek })
  ]);
  const [activeNovels, activeChapters, activeTags, users, deletedNovels, deletedChapters, recentNovels, recentChapters, errors, additions] = await Promise.all([
    count('novels', 'novel_id', { is_deleted: 'eq.false' }),
    count('chapters', 'chapter_id', { is_deleted: 'eq.false' }),
    count('tags', 'tag_id', { is_active: 'eq.true' }),
    count('users', 'user_id', {}),
    count('novels', 'novel_id', { is_deleted: 'eq.true' }),
    count('chapters', 'chapter_id', { is_deleted: 'eq.true' }),
    statsOnly ? [] : db('novels', { is_deleted: 'eq.false', select: 'novel_id,title,slug,access_type,created_at', created_at: `gte.${since}`, order: 'created_at.desc,novel_id.desc', limit: 10, ...(!canSeeNonpublic && { access_type: 'eq.public' }) }, options),
    statsOnly ? [] : db('chapters', { is_deleted: 'eq.false', select: 'chapter_id,chapter_title,chapter_number,created_at,novel:novels!inner(title,is_deleted)', 'novel.is_deleted': 'eq.false', created_at: `gte.${since}`, order: 'created_at.desc,chapter_id.desc', limit: 10, ...(!canSeeNonpublic && { 'novel.access_type': 'eq.public' }) }, options),
    statsOnly || !hasSitePermission(user, 'view_admin_errors') ? { items: [] } : getAdminErrorsDirect({}, user, options, 5, false),
    weeklyCounts
  ]);
  return {
    success: true,
    stats: {
      novels: activeNovels,
      chapters: activeChapters,
      tags: activeTags,
      users,
      trashItems: deletedNovels + deletedChapters,
      lastUpdated: until,
      last7Days: Object.fromEntries(['novels', 'chapters', 'users'].map((key, index) => [
        key, additions[index].status === 'fulfilled' ? additions[index].value : null
      ]))
    },
    errorNovels: errors.items,
    recentNovels,
    recentChapters
  };
}

async function getAdminErrorsDirect(params, user, options = {}, pageSize = 20, includeReadingIncidents = true) {
  const accessError = requireSitePermission(user, 'view_admin_errors');
  if (accessError) return accessError;
  const offset = Number(params.offset || 0);
  if (!Number.isSafeInteger(offset) || offset < 0) return { success: false, error: 'Неверный номер страницы' };
  const db = options.dbRequest || supabaseRestRequest;
  const rows = await db('novels', {
    is_deleted: 'eq.false', original_status: 'eq.error',
    ...(!hasSitePermission(user, 'view_nonpublic_novels') && { access_type: 'eq.public' }),
    select: 'novel_id,title,created_at', order: 'created_at.desc.nullslast,novel_id.desc',
    limit: pageSize + 1, offset
  }, options);
  const incidents = offset === 0 && includeReadingIncidents ? await readRuntimeIncidents(options) : [];
  return { success: true, items: rows.slice(0, pageSize), hasMore: rows.length > pageSize, incidents };
}

const DRIVE_RECONNECT_CODE = 'GOOGLE_REAUTH_REQUIRED';
const INCIDENT_SOURCES = new Map([
  [DRIVE_RECONNECT_CODE, 'google'], ['GOOGLE_TOKEN_FAILED', 'google'], ['GOOGLE_API_FAILED', 'google'],
  ['CHAPTER_FILE_MISSING', 'database'],
  ['DATABASE_REQUEST_FAILED', 'database'], ['DATABASE_UNAVAILABLE', 'database']
]);
const HANDLED_FAILURE = Symbol('handled server failure');

function failedOperation(error, message = error.message) {
  const result = { success: false, error: message };
  Object.defineProperty(result, HANDLED_FAILURE, { value: error });
  return result;
}

async function readRuntimeIncidents(options) {
  const db = options.incidentDbRequest || options.dbRequest || supabaseRestRequest;
  try {
    return await db(INCIDENT_TABLE, { select: '*', order: 'detected_at.desc', limit: 30 }, options);
  } catch {
    return null;
  }
}

async function saveRuntimeIncident(incident, options) {
  const db = options.incidentDbRequest || supabaseRestRequest;
  try {
    await db(INCIDENT_TABLE, { on_conflict: 'id' }, {
      ...options,
      method: 'POST',
      signal: AbortSignal.timeout(1500),
      prefer: 'resolution=ignore-duplicates,return=minimal',
      body: incident
    });
  } catch {
    // In hosted environments the platform log remains available if Postgres is offline.
    console.warn('Не удалось сохранить отчёт о сбое', JSON.stringify(incident));
  }
}

async function recordApiFailure(operation, error, options) {
  const source = INCIDENT_SOURCES.get(error?.code) || 'api';
  const isChapter = operation === 'getChapter';
  const unavailableChapter = isChapter && [DRIVE_RECONNECT_CODE, 'CHAPTER_FILE_MISSING'].includes(error?.code);
  const status = unavailableChapter ? 503 : 502;
  const incident = makeIncident({ operation: /^[a-zA-Z][a-zA-Z0-9-]{1,47}$/.test(operation || '') ? operation : 'api',
    code: source === 'api' ? 'UNEXPECTED_FAILURE' : error.code, source, status, error, subject: error?.incidentSubject });
  await saveRuntimeIncident(incident, options);
  return { status, payload: {
    success: false,
    error: unavailableChapter ? 'Текст главы временно недоступен.' : isChapter ? 'Не удалось загрузить главу.' : 'Сайт временно не смог выполнить запрос. Попробуйте ещё раз.',
    code: unavailableChapter ? 'CHAPTER_TEXT_UNAVAILABLE' : 'TEMPORARY_FAILURE',
    incident_id: incident.id
  } };
}

const BROWSER_INCIDENT_PAGES = new Set(['home', 'catalog', 'novel-details', 'chapter-read', 'glossary', 'novel-glossary',
  'novel-gallery', 'author', 'creator', 'profile', 'profile-settings', 'admin', 'add-novel', 'edit-novel', 'add-chapter',
  'edit-chapter', 'manage-chapters', 'translation-calendar', 'submission', 'glossary-request', 'novel-term-editor', 'other']);
const BROWSER_INCIDENT_CODES = new Set(['RENDER_FAILED', 'NETWORK_FAILED', 'REQUEST_TIMED_OUT', 'INVALID_RESPONSE']);

async function recordBrowserFailure(data, options) {
  if (!BROWSER_INCIDENT_PAGES.has(data?.page) || !BROWSER_INCIDENT_CODES.has(data?.code)) return false;
  await saveRuntimeIncident(makeIncident({ operation: data.page, code: data.code, source: 'browser', status: 0 }), options);
  return true;
}

async function getAdminPublicationCalendarDirect(params, user, options = {}) {
  const accessError = requireAdministrator(user);
  if (accessError) return accessError;
  return readTranslationCalendar(params, user, options.dbRequest || supabaseRestRequest, options);
}

async function getAdminTranslationContextDirect(params, user, options = {}) {
  const accessError = requireSignedInUser(user);
  if (accessError) return accessError;
  const requested = new Set(String(params.novel_ids || '').split(','));
  const novels = await getTranslationNovels(user, options.dbRequest || supabaseRestRequest, options);
  return { success: true, novels: novels.filter(novel => requested.has(String(novel.novel_id))) };
}

async function cleanupSessionsDirect(user, options = {}) {
  const accessError = requireSitePermission(user, 'cleanup_sessions');
  if (accessError) return accessError;
  const db = options.dbRequest || supabaseRestRequest;
  const removed = await db('sessions', { expires_at: `lt.${new Date().toISOString()}` }, {
    ...options,
    method: 'DELETE'
  });
  return { success: true, deletedCount: removed.length };
}

async function getRoleThemeDirect(options = {}) {
  const rows = await supabaseRestRequest('settings', {
    key: 'eq.roleTheme',
    select: 'value',
    limit: 1
  }, options);
  return rows[0]?.value || 'default';
}

async function getNovelDetailsLayoutDirect(options = {}) {
  const rows = await supabaseRestRequest('settings', {
    key: 'eq.novelDetailsLayout',
    select: 'value',
    limit: 1
  }, options);
  return rows[0]?.value === 'fixed' ? 'fixed' : 'adaptive';
}

function mapAuthor(author) {
  const name = author.name;
  const automatic = /\p{Script=Han}/u.test(name) && !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(name)
    ? pinyin(name, { toneType: 'none', nonZh: 'consecutive' }).replace(/(^|\s)\p{Script=Latin}/gu, syllable => syllable.toUpperCase())
    : '';
  return {
    id: author.author_id,
    name,
    aliases: author.aliases || '',
    pinyin: author.pinyin || automatic
  };
}

function mapNovelAuthors(row) {
  return Array.isArray(row.novel_authors)
    ? row.novel_authors.map(link => link.authors).filter(author => author?.name).map(mapAuthor)
    : [];
}

function mapCatalogNovel(row) {
  const authors = mapNovelAuthors(row);
  const tags = Array.isArray(row.novel_tags)
    ? row.novel_tags
        .map(link => link.tags ? { id: link.tags.tag_id, name: link.tags.name } : null)
        .filter(Boolean)
    : [];
  const coverUrl = Array.isArray(row.cover_urls) && row.cover_urls.length
    ? row.cover_urls[0]
    : (row.cover_url || null);

  return {
    novel_id: row.novel_id,
    title: row.title,
    author: authors.map(author => author.name).join(', ') || 'Автор не указан',
    authors,
    alt_titles: row.alt_titles || '',
    cover_url: coverUrl,
    language: row.language,
    era: row.era,
    perspective: row.perspective,
    orientation: row.orientation,
    chapter_count: row.chapter_count,
    created_at: row.created_at,
    creator: {
      user_id: row.creator_id,
      username: row.creator?.username || 'Неизвестен'
    },
    translation_status: row.translation_status,
    original_chapter_count: row.original_chapter_count,
    original_status: row.original_status || 'Не указан',
    year: row.year ?? '',
    original_word_count: row.original_word_count || 0,
    slug: row.slug || null,
    access_type: row.access_type || 'public',
    tags,
    description: row.description || '',
    updated_at: row.updated_at
  };
}

async function getVisibleNovelsDirect(user, options = {}) {
  if (!hasSitePermission(user, 'read_novel', true)) return [];
  const hasUser = user && user.user_id !== null && user.user_id !== undefined;
  const seesEverything = hasUser && hasSitePermission(user, 'view_nonpublic_novels');
  let readingListRows = [];
  let permissionRows = [];

  if (hasUser && !seesEverything) {
    [readingListRows, permissionRows] = await Promise.all([
      supabaseRestRequest('reading_lists', {
        user_id: `eq.${user.user_id}`,
        select: 'novel_id'
      }, options),
      supabaseRestRequest('novel_permissions', {
        user_id: `eq.${user.user_id}`,
        select: 'novel_id'
      }, options)
    ]);
  }

  const readingListIds = new Set(readingListRows.map(row => String(row.novel_id)));
  const permittedIds = new Set(permissionRows.map(row => String(row.novel_id)));
  const userId = hasUser ? String(user.user_id) : null;
  const rows = await supabaseRestRequest('novels', {
    is_deleted: 'eq.false',
    select: '*,creator:creator_id(user_id,username),novel_authors(authors(*)),novel_tags(tags(tag_id,name))',
    order: 'updated_at.desc'
  }, options);

  return rows.filter(row => {
    if (seesEverything || row.access_type === 'public') return true;
    if (!userId) return false;

    const novelId = String(row.novel_id);
    const isCreator = String(row.creator_id) === userId;
    if (row.access_type === 'link_only') {
      return isCreator || readingListIds.has(novelId) || permittedIds.has(novelId);
    }
    if (row.access_type === 'private') {
      return isCreator || permittedIds.has(novelId);
    }
    return false;
  }).map(mapCatalogNovel);
}

function requireSignedInUser(user) {
  if (!user || user.user_id === null || user.user_id === undefined) {
    return { success: false, error: 'Требуется авторизация.' };
  }
  return null;
}

async function getReadingListsDirect(user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;

  const lists = {
    reading: [],
    completed: [],
    want_to_read: [],
    favorite: [],
    dropped: []
  };
  const rows = await supabaseRestRequest('reading_lists', {
    user_id: `eq.${user.user_id}`,
    select: 'novel_id,list_type,created_at,updated_at,notes,novel:novels(novel_id,title,cover_urls,updated_at)'
  }, options);
  for (const item of rows) {
    if (!Array.isArray(lists[item.list_type])) continue;
    lists[item.list_type].push({
      novel_id: item.novel_id,
      added_at: item.created_at,
      updated_at: item.updated_at,
      notes: item.notes || '',
      novel: item.novel ? {
        novel_id: item.novel.novel_id,
        title: item.novel.title,
        updated_at: item.novel.updated_at || null,
        cover_url: Array.isArray(item.novel.cover_urls) && item.novel.cover_urls.length
          ? item.novel.cover_urls[0]
          : null
      } : null
    });
  }
  return { success: true, lists };
}

async function getHomeReadingDirect(user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;

  const db = options.dbRequest || supabaseRestRequest;
  const userFilter = { user_id: `eq.${user.user_id}` };
  const canReadChapters = hasSitePermission(user, 'read_chapter', true);
  const [shelves, progress] = await Promise.all([
    db('reading_lists', { ...userFilter, select: 'novel_id,list_type' }, options),
    canReadChapters ? db('reading_progress', {
      ...userFilter, last_chapter_id: 'not.is.null',
      select: 'novel_id,last_chapter_id,updated_at',
      order: 'updated_at.desc.nullslast,novel_id.asc', limit: 20
    }, options) : []
  ]);
  const chapterIds = [...new Set(progress.map(row => String(row.last_chapter_id)))]
    .filter(id => /^\d+$/.test(id));
  const chapters = chapterIds.length ? await db('chapters', {
    chapter_id: `in.(${chapterIds.join(',')})`,
    is_deleted: 'eq.false',
    or: `(publish_at.is.null,publish_at.lte.${new Date().toISOString()})`,
    select: 'chapter_id,novel_id,chapter_number,novel:novels(novel_id,slug,access_type,creator_id,is_deleted,deleted_at)'
  }, options) : [];
  const visible = await Promise.all(chapters.map(async chapter =>
    await canReadNovel(chapter.novel, chapter.novel_id, user, options) ? chapter : null));
  const published = new Map(visible.filter(Boolean).map(row => [String(row.chapter_id), row]));
  const recent = progress.flatMap(row => {
    const chapter = published.get(String(row.last_chapter_id));
    return chapter && String(chapter.novel_id) === String(row.novel_id)
      ? [{ novel_id: row.novel_id, chapter_number: chapter.chapter_number }]
      : [];
  });
  return { success: true, shelves, recent };
}

const HOME_EDITORIAL_KEY = 'homeEditorial';
const HOME_COLLECTION_KEYS = ['het', 'bl', 'gl', 'no-cp', 'historical', 'xianxia', 'modern', 'future', 'omegaverse'];

function normalizeHomeEditorial(value, publishedIds) {
  const normalizeIds = ids => Array.isArray(ids)
    ? [...new Set(ids.map(String))].filter(id =>
      /^[1-9]\d{0,18}$/.test(id) && (!publishedIds || publishedIds.has(id))).slice(0, 9)
    : [];

  return {
    recommendations: normalizeIds(value?.recommendations),
    collections: Object.fromEntries(HOME_COLLECTION_KEYS.map(key =>
      [key, normalizeIds(value?.collections?.[key])])),
    announcement: typeof value?.announcement === 'string' ? value.announcement.trim().slice(0, 600) : ''
  };
}

async function getHomeEditorialDirect(options) {
  const db = options.dbRequest || supabaseRestRequest;
  const [row] = await db('settings', { key: `eq.${HOME_EDITORIAL_KEY}`, select: 'value', limit: 1 }, options);
  let editorial;
  try {
    editorial = JSON.parse(row?.value || 'null');
  } catch {
    editorial = null;
  }
  return normalizeHomeEditorial(editorial);
}

async function saveHomeEditorialDirect(data, user, options) {
  const accessError = requireAdministrator(user, true);
  if (accessError) return accessError;

  const editorial = normalizeHomeEditorial(data.editorial);
  const ids = [...new Set([...editorial.recommendations, ...Object.values(editorial.collections).flat()])];
  const db = options.dbRequest || supabaseRestRequest;
  const novels = ids.length ? await db('novels', {
    novel_id: `in.(${ids.join(',')})`, access_type: 'eq.public', is_deleted: 'eq.false', select: 'novel_id'
  }, options) : [];
  const saved = normalizeHomeEditorial(editorial, new Set(novels.map(row => String(row.novel_id))));
  await db('settings', { on_conflict: 'key' }, {
    ...options, method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: { key: HOME_EDITORIAL_KEY, value: JSON.stringify(saved) }
  });
  return { success: true, editorial: saved };
}

const PROFILE_SHELF_WIDTH_DEFAULT = 180;
const PROFILE_SHELF_WIDTH_MIN = 64;
const PROFILE_SHELF_WIDTH_MAX = 320;

function normalizeProfileShelfWidth(value) {
  const width = Number(value);
  if (!Number.isFinite(width)) return PROFILE_SHELF_WIDTH_DEFAULT;
  return Math.round(Math.min(PROFILE_SHELF_WIDTH_MAX, Math.max(PROFILE_SHELF_WIDTH_MIN, width)));
}

function isMissingProfilePreferencesTable(error) {
  return /profile_preferences|PGRST205|42P01/i.test(String(error?.message || ''));
}

async function getProfilePreferencesDirect(user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  try {
    const rows = await db('profile_preferences', {
      user_id: `eq.${user.user_id}`,
      select: 'shelf_nav_width',
      limit: 1
    }, options);
    return {
      success: true,
      preferences: {
        shelf_nav_width: normalizeProfileShelfWidth(rows[0]?.shelf_nav_width)
      },
      synced: true
    };
  } catch (error) {
    if (!isMissingProfilePreferencesTable(error)) throw error;
    return {
      success: true,
      preferences: { shelf_nav_width: PROFILE_SHELF_WIDTH_DEFAULT },
      synced: false
    };
  }
}

async function updateProfilePreferencesDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const shelfNavWidth = normalizeProfileShelfWidth(data.shelf_nav_width);
  try {
    await db('profile_preferences', { on_conflict: 'user_id' }, {
      ...options,
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=representation',
      body: {
        user_id: user.user_id,
        shelf_nav_width: shelfNavWidth,
        updated_at: new Date().toISOString()
      }
    });
    return {
      success: true,
      preferences: { shelf_nav_width: shelfNavWidth },
      synced: true
    };
  } catch (error) {
    if (!isMissingProfilePreferencesTable(error)) throw error;
    return {
      success: true,
      preferences: { shelf_nav_width: shelfNavWidth },
      synced: false
    };
  }
}

async function touchPresenceDirect(user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const lastActive = new Date().toISOString();
  const previous = options.chapterOpened ? lastActive : new Date(Date.now() - USER_ACTIVITY_INTERVAL_MS).toISOString();
  await db('users', {
    user_id: `eq.${user.user_id}`,
    or: `(last_active.is.null,last_active.lte.${previous})`
  }, {
    ...options,
    method: 'PATCH',
    body: { last_active: lastActive }
  });
  return { success: true, is_online: true };
}

async function updateProfileBioDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const bio = String(data.bio || '').trim();
  if (bio.length > 500) {
    return { success: false, error: 'Описание профиля не должно превышать 500 символов' };
  }
  const db = options.dbRequest || supabaseRestRequest;
  await db('users', { user_id: `eq.${user.user_id}` }, {
    ...options,
    method: 'PATCH',
    body: { bio }
  });
  return { success: true, bio };
}

async function getReadingProgressDirect(params, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const novelId = Number(params.novel_id);
  if (!Number.isFinite(novelId)) return { success: false, error: 'Не передан ID новеллы' };

  const [progressRows, chapterRows] = await Promise.all([
    supabaseRestRequest('reading_progress', {
      user_id: `eq.${user.user_id}`,
      novel_id: `eq.${novelId}`,
      select: '*',
      limit: 1
    }, options),
    supabaseRestRequest('chapters', {
      novel_id: `eq.${novelId}`,
      deleted_at: 'is.null',
      select: 'publish_at'
    }, options)
  ]);

  const now = new Date();
  const totalChapters = chapterRows.filter(chapter => (
    !chapter.publish_at || new Date(chapter.publish_at) <= now
  )).length;
  if (!progressRows.length) {
    return {
      success: true,
      progress: 0,
      chapters_read: 0,
      total_chapters: totalChapters,
      read_chapters: [],
      last_paragraph_index: 0
    };
  }

  const progress = progressRows[0];
  const readChapters = Array.isArray(progress.read_chapters) ? progress.read_chapters : [];
  return {
    success: true,
    last_chapter_id: progress.last_chapter_id,
    last_chapter_number: progress.last_chapter_number,
    last_paragraph_index: progress.last_paragraph_index || 0,
    chapters_read: readChapters.length,
    total_chapters: totalChapters,
    progress: progress.progress_percent,
    read_chapters: readChapters,
    updated_at: progress.updated_at
  };
}

async function getMyCreatedNovelsDirect(user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const rows = await supabaseRestRequest('novels', {
    creator_id: `eq.${user.user_id}`,
    select: 'novel_id,title,cover_urls,chapter_count,access_type,is_deleted,translation_status',
    order: 'updated_at.desc'
  }, options);
  return {
    success: true,
    novels: rows.map(novel => ({
      novel_id: novel.novel_id,
      title: novel.title,
      cover_url: Array.isArray(novel.cover_urls) && novel.cover_urls.length
        ? novel.cover_urls[0]
        : null,
      chapter_count: novel.chapter_count,
      access_type: novel.access_type,
      is_deleted: novel.is_deleted,
      translation_status: novel.translation_status
    }))
  };
}

function userFeatures(user) {
  const features = ['personal_novels', 'community_novels'];
  if (hasSitePermission(user, 'access_admin')) features.push('admin_panel');
  return features;
}

function publicSessionUser(user) {
  return {
    user_id: user.user_id,
    username: user.username,
    email: user.email || null,
    role: user.role,
    avatar_url: user.avatar_url || null,
    bio: user.bio || '',
    created_at: user.created_at || null,
    auth_type: user.telegram_id ? 'telegram' : 'email',
    ...moderatorSessionPermissions(user),
    features: userFeatures(user)
  };
}

async function loginWithEmailDirect(data, options = {}) {
  const email = String(data.email || '').trim().toLowerCase();
  const password = String(data.password || '');
  const invalid = { success: false, error: 'Неверный email или пароль' };
  if (!email || !password || email.length > 254 || password.length > 1024) return invalid;
  const db = options.dbRequest || supabaseRestRequest;
  const mailConfig = options.accountEmailConfig || getAccountEmailConfig(options.env || process.env);
  if (mailConfig.enabled) {
    const allowed = await db('rpc/auth_take_login_attempt', {}, { ...options, method: 'POST', body: { p_key_hash: crypto.createHash('sha256').update(email).digest('hex') } });
    if (allowed !== true) return { success: false, error: 'Слишком много попыток входа. Подождите минуту.' };
  }
  // select * совместим со старой схемой; наружу возвращается только publicSessionUser.
  const users = await db('users', { email: `eq.${email}`, select: '*', limit: 1 }, options);
  const user = users[0];
  const matches = await accountPasswordMatches(password, user?.password_hash);
  if (!user || !matches || user.is_banned) {
    if (!isModernPasswordHash(user?.password_hash)) await dummyPasswordCheck(password);
    return invalid;
  }
  if (user.email_verification_required && !user.email_verified_at) {
    return { success: false, code: 'EMAIL_CONFIRMATION_REQUIRED', error: 'Подтвердите почту по ссылке в письме.' };
  }
  if (!isModernPasswordHash(user.password_hash)) {
    const upgraded = await hashAccountPassword(password);
    const updated = await db('users', { user_id: `eq.${user.user_id}`, password_hash: `eq.${user.password_hash}` }, { ...options, method: 'PATCH', body: { password_hash: upgraded } });
    if (!Array.isArray(updated) || !updated.length) return invalid;
    user.password_hash = upgraded;
  }
  const token = crypto.randomUUID();
  if (user.email_verification_required !== undefined) {
    const created = await db('rpc/auth_create_email_session', {}, { ...options, method: 'POST', body: { p_user_id: user.user_id, p_password_hash: user.password_hash, p_token: token } });
    if (created !== true) return invalid;
  } else {
    const now = new Date();
    await db('sessions', {}, { ...options, method: 'POST', body: { token, user_id: user.user_id, created_at: now.toISOString(), last_used: now.toISOString(), expires_at: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString() } });
  }
  return { success: true, user: publicSessionUser(user), session_token: token };
}

async function registerWithEmailDirect(data, options = {}) {
  const username = String(data.username || '').trim();
  const email = String(data.email || '').trim().toLowerCase();
  const password = String(data.password || '');
  if (username.length < 2 || username.length > 100) return { success: false, error: 'Имя пользователя должно содержать от 2 до 100 символов' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { success: false, error: 'Некорректный email' };
  const passwordError = passwordValidationError(password);
  if (passwordError) return { success: false, error: passwordError };
  const db = options.dbRequest || supabaseRestRequest;
  const mailConfig = options.accountEmailConfig || getAccountEmailConfig(options.env || process.env);
  if (mailConfig.enabled && !mailConfig.configured) return { success: false, error: 'Регистрация с подтверждением почты ещё не настроена' };
  if (mailConfig.enabled) {
    const availability = await getAccountMailAvailability({ ...options, accountEmailConfig: mailConfig });
    if (!availability.success) return availability;
  }
  const existing = await db('users', { email: `eq.${email}`, select: 'user_id', limit: 1 }, options);
  if (!existing.length) {
    const timestamp = new Date().toISOString();
    await db('users', {}, { ...options, method: 'POST', body: {
      username, email, role: 'reader', password_hash: await hashAccountPassword(password),
      created_at: timestamp, last_active: timestamp, avatar_url: null,
      ...(mailConfig.enabled ? { email_verification_required: true, email_verified_at: null } : {})
    } });
  } else if (!mailConfig.enabled) {
    return { success: false, error: 'Не удалось зарегистрировать аккаунт с указанными данными' };
  }
  if (mailConfig.enabled) {
    const result = await requestAccountEmail('email_confirm', email, { ...options, dbRequest: db, accountEmailConfig: mailConfig });
    return { ...result, verification_required: true };
  }
  return { success: true, message: 'Регистрация прошла успешно' };
}

async function logoutDirect(data, options = {}) {
  const token = String(data.session_token || '').trim();
  if (!token) return { success: false, error: 'Token is required' };
  await supabaseRestRequest('sessions', { token: `eq.${token}` }, {
    ...options,
    method: 'DELETE'
  });
  return { success: true };
}

async function addToReadingListDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const validTypes = new Set(['reading', 'completed', 'want_to_read', 'favorite', 'dropped']);
  const listType = String(data.list_type || '');
  const novelId = Number(data.novel_id);
  if (!validTypes.has(listType)) return { success: false, error: 'Неверный тип списка' };
  if (!Number.isFinite(novelId)) return { success: false, error: 'Не передан ID новеллы' };
  const timestamp = new Date().toISOString();
  await supabaseRestRequest('reading_lists', {
    on_conflict: 'user_id,novel_id'
  }, {
    ...options,
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=representation',
    body: {
      user_id: user.user_id,
      novel_id: novelId,
      list_type: listType,
      created_at: timestamp,
      updated_at: timestamp,
      notes: ''
    }
  });
  return { success: true, message: 'Добавлено в список' };
}

async function removeFromReadingListDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const novelId = Number(data.novel_id);
  if (!Number.isFinite(novelId)) return { success: false, error: 'Не передан ID новеллы' };
  await supabaseRestRequest('reading_lists', {
    user_id: `eq.${user.user_id}`,
    novel_id: `eq.${novelId}`
  }, { ...options, method: 'DELETE' });
  return { success: true, message: 'Удалено из списка' };
}

const NOTIFICATION_SHELF_DEFAULTS = Object.freeze({
  reading: true,
  completed: false,
  want_to_read: false,
  favorite: true,
  dropped: false
});

const NOTIFICATION_SHELF_COLUMNS = Object.freeze({
  reading: 'reading_enabled',
  favorite: 'favorite_enabled',
  want_to_read: 'want_to_read_enabled',
  completed: 'completed_enabled',
  dropped: 'dropped_enabled'
});

function isNotificationShelfEnabled(listType, preferenceRows = [], userId = null) {
  const preference = preferenceRows.find(row => String(row.user_id) === String(userId));
  const column = NOTIFICATION_SHELF_COLUMNS[listType];
  if (preference && column && typeof preference[column] === 'boolean') return preference[column];
  return NOTIFICATION_SHELF_DEFAULTS[listType] === true;
}

async function readNovelChapterSubscriptions(novelId, options, userId = null) {
  const db = options.dbRequest || supabaseRestRequest;
  try {
    return await db('novel_chapter_subscriptions', {
      novel_id: `eq.${novelId}`,
      ...(userId === null ? {} : { user_id: `eq.${userId}` }),
      select: 'user_id'
    }, options);
  } catch (error) {
    if (/PGRST205|42P01/i.test(error.message)) return null;
    throw error;
  }
}

export async function setNovelChapterSubscriptionDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  if (typeof data.subscribed !== 'boolean') return { success: false, error: 'Укажите состояние подписки' };

  const reference = String(data.novel || '').trim();
  const novel = await getNovelRecordDirect(reference, options);
  if (!await canReadNovel(novel, reference, user, options)) {
    return { success: false, error: 'Новелла недоступна' };
  }

  const db = options.dbRequest || supabaseRestRequest;
  try {
    await db('rpc/set_novel_chapter_subscription', {}, {
      ...options,
      method: 'POST',
      body: { p_user_id: user.user_id, p_novel_id: novel.novel_id, p_subscribed: data.subscribed }
    });
  } catch (error) {
    if (/PGRST20[25]|42P01/i.test(error.message)) {
      return { success: false, error: 'Подписки на главы ещё не подключены к базе данных' };
    }
    throw error;
  }
  return { success: true, subscribed: data.subscribed };
}

export async function createChapterNotificationsDirect(chapter, novel, options = {}) {
  const db = options.dbRequest || supabaseRestRequest;
  if (!chapter?.chapter_id || !novel?.novel_id) return { created: 0 };

  const [shelfRows, subscriptionRows] = await Promise.all([
    db('reading_lists', { novel_id: `eq.${novel.novel_id}`, select: 'user_id,list_type' }, options),
    readNovelChapterSubscriptions(novel.novel_id, options)
  ]);

  const userIds = [...new Set(shelfRows.map(row => Number(row.user_id)).filter(Number.isFinite))];
  const preferenceRows = options.notifyShelves !== false && userIds.length
    ? await db('notification_preferences', {
        user_id: `in.(${userIds.join(',')})`,
        select: `user_id,${Object.values(NOTIFICATION_SHELF_COLUMNS).join(',')}`
      }, options)
    : [];
  const shelfRecipients = new Set(shelfRows.filter(row => (
    options.notifyShelves !== false && isNotificationShelfEnabled(row.list_type, preferenceRows, row.user_id)
  )).map(row => Number(row.user_id)));
  let subscribers = (subscriptionRows || []).map(row => Number(row.user_id));
  if (novel.access_type === 'private' && subscribers.length) {
    const permissions = await db('novel_permissions', {
      novel_id: `eq.${novel.novel_id}`,
      select: 'user_id'
    }, options);
    const permitted = new Set([0, Number(novel.creator_id), ...userIds, ...permissions.map(row => Number(row.user_id))]);
    subscribers = subscribers.filter(userId => permitted.has(userId));
  }
  const recipients = new Set([...shelfRecipients, ...subscribers]);
  if (!recipients.size) return { created: 0 };

  const now = new Date().toISOString();
  const availableAt = chapter.publish_at && new Date(chapter.publish_at) > new Date()
    ? new Date(chapter.publish_at).toISOString()
    : now;
  const title = `Новая глава: ${novel.title}`;
  const chapterLabel = `Глава ${chapter.chapter_number}${chapter.chapter_title ? ` — ${chapter.chapter_title}` : ''}`;
  const link = `?page=chapter-read&novel=${encodeURIComponent(novel.slug || novel.novel_id)}&chapter=${encodeURIComponent(chapter.chapter_number)}`;
  const body = [...recipients].map(userId => ({
    user_id: userId,
    type: 'new_chapter',
    novel_id: Number(novel.novel_id),
    chapter_id: Number(chapter.chapter_id),
    title,
    message: chapterLabel,
    link,
    is_read: false,
    available_at: availableAt,
    created_at: now,
    read_at: null,
    ...(subscriptionRows ? { chapter_subscription_only: !shelfRecipients.has(userId) } : {})
  }));

  await db('notifications', {
    on_conflict: 'user_id,type,chapter_id'
  }, {
    ...options,
    method: 'POST',
    prefer: 'resolution=ignore-duplicates,return=representation',
    body
  });
  return { created: body.length };
}

const notificationCategoryPatterns = Object.freeze({
  chapters: '^new_chapter$',
  messages: '^(message|direct_message|support_message)(_|$)',
  comments: '^(comment|chapter_comment|novel_comment|new_comment)(_|$)',
  requests: '^(submission_message|submission_decision|glossary_request)$',
  alerts: '^(system|announcement|notice|moderation|novel_moderation)(_|$)'
});
const notificationCategoryMatchers = Object.entries(notificationCategoryPatterns).map(([key, pattern]) => [key, new RegExp(pattern)]);

export async function getNotificationsDirect(params, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const limit = Math.min(50, Math.max(1, Math.trunc(Number(params.limit)) || 20));
  const category = String(params.category || 'all');
  if (category !== 'all' && category !== 'other' && !Object.hasOwn(notificationCategoryPatterns, category)) {
    return { success: false, error: 'Категория уведомлений не найдена' };
  }
  const typeFilter = category === 'other'
    ? 'not.match.' + Object.values(notificationCategoryPatterns).join('|')
    : category === 'all' ? null : 'match.' + notificationCategoryPatterns[category];
  const beforeAt = String(params.before_at || '');
  const beforeId = String(params.before_id || '');
  const older = Boolean(beforeAt || beforeId);
  if (older && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(beforeAt) ||
      !Number.isFinite(Date.parse(beforeAt)) || !/^[1-9]\d{0,18}$/.test(beforeId) || BigInt(beforeId) > 9223372036854775807n)) {
    return { success: false, error: 'Не удалось продолжить список уведомлений' };
  }
  const now = new Date().toISOString();
  const baseQuery = {
    user_id: `eq.${user.user_id}`,
    available_at: `lte.${now}`
  };
  const [rows, unreadRows] = await Promise.all([
    db('notifications', {
      ...baseQuery,
      ...(typeFilter && { type: typeFilter }),
      select: 'notification_id,type,novel_id,chapter_id,title,message,link,is_read,available_at,created_at,novel:novels(title,slug,access_type),chapter:chapters(chapter_number,chapter_title)',
      ...(older && { or: `(available_at.lt.${beforeAt},and(available_at.eq.${beforeAt},notification_id.lt.${beforeId}))` }),
      order: 'available_at.desc,notification_id.desc',
      limit: limit + 1
    }, options),
    older ? null : db('notifications', {
      ...baseQuery,
      is_read: 'eq.false',
      select: 'notification_id'
    }, options)
  ]);

  const page = rows.slice(0, limit);
  const last = page.at(-1);
  let driveRenewalAt;
  if (!older && hasSitePermission(user, 'view_admin_overview') && hasSitePermission(user, 'view_admin_errors')) {
    const drive = await resolveGoogleDriveConfig(options);
    const remaining = drive.expiresAt - Date.parse(now);
    if (drive.connected && remaining > 0 && remaining <= DRIVE_RENEWAL_NOTICE_MS) driveRenewalAt = drive.expiresAt;
  }
  return {
    success: true,
    ...(!older && { unread_count: unreadRows.length }),
    ...(driveRenewalAt !== undefined && { drive_renewal_at: driveRenewalAt }),
    next_cursor: rows.length > limit ? { before_at: last.available_at, before_id: String(last.notification_id) } : null,
    notifications: page.map(row => {
      const novel = row.novel || {};
      const useSlug = (novel.access_type === 'link_only' || novel.access_type === 'private') && novel.slug;
      return {
        notification_id: row.notification_id,
        type: row.type,
        category: notificationCategoryMatchers.find(([, pattern]) => pattern.test(row.type))?.[0] || 'other',
        ...(row.type === 'submission_message' && { submission_id: descriptionTermId(String(row.link || '').split('&id=')[1]) }),
        ...(row.type === 'submission_decision' && { submission_id: descriptionTermId(String(row.link || '').split('&submission=')[1]) }),
        ...(row.type === 'glossary_request' && { request_id: String(row.link || '').split('?page=glossary-request&id=')[1] }),
        title: row.title,
        message: row.message,
        is_read: row.is_read === true,
        created_at: row.available_at || row.created_at,
        novel_id: row.novel_id,
        novel_reference: useSlug ? novel.slug : row.novel_id,
        novel_title: novel.title || '',
        chapter_id: row.chapter_id,
        chapter_number: row.chapter?.chapter_number ?? null
      };
    })
  };
}

export async function getNotificationShelfSettingsDirect(user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const rows = await db('notification_preferences', {
    user_id: `eq.${user.user_id}`,
    select: Object.values(NOTIFICATION_SHELF_COLUMNS).join(','),
    limit: 1
  }, options);
  const settings = { ...NOTIFICATION_SHELF_DEFAULTS };
  const preference = rows[0];
  if (preference) Object.entries(NOTIFICATION_SHELF_COLUMNS).forEach(([listType, column]) => {
    if (typeof preference[column] === 'boolean') settings[listType] = preference[column];
  });
  return { success: true, settings };
}

export async function updateNotificationShelfSettingDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const listType = String(data.list_type || '');
  if (!Object.hasOwn(NOTIFICATION_SHELF_DEFAULTS, listType)) {
    return { success: false, error: 'Неизвестная книжная полка' };
  }
  const enabled = data.enabled === true || data.enabled === 'true';
  const column = NOTIFICATION_SHELF_COLUMNS[listType];
  const now = new Date().toISOString();
  await db('notification_preferences', {
    on_conflict: 'user_id'
  }, {
    ...options,
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=representation',
    body: {
      user_id: user.user_id,
      [column]: enabled,
      updated_at: now
    }
  });
  return { success: true, list_type: listType, enabled };
}

export async function markNotificationReadDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const notificationId = Number(data.notification_id);
  if (!Number.isFinite(notificationId)) return { success: false, error: 'Уведомление не найдено' };
  const db = options.dbRequest || supabaseRestRequest;
  await db('notifications', {
    notification_id: `eq.${notificationId}`,
    user_id: `eq.${user.user_id}`
  }, {
    ...options,
    method: 'PATCH',
    body: { is_read: true, read_at: new Date().toISOString() }
  });
  return { success: true };
}

export async function markAllNotificationsReadDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  await db('notifications', {
    user_id: `eq.${user.user_id}`,
    is_read: 'eq.false',
    available_at: `lte.${new Date().toISOString()}`
  }, {
    ...options,
    method: 'PATCH',
    body: { is_read: true, read_at: new Date().toISOString() }
  });
  return { success: true };
}

export async function deleteNotificationDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const notificationId = Number(data.notification_id);
  if (!Number.isFinite(notificationId)) return { success: false, error: 'Уведомление не найдено' };
  const db = options.dbRequest || supabaseRestRequest;
  await db('notifications', {
    notification_id: `eq.${notificationId}`,
    user_id: `eq.${user.user_id}`
  }, { ...options, method: 'DELETE' });
  return { success: true };
}

async function getChapterAndPublishedRows(chapterId, options = {}) {
  const chapters = await supabaseRestRequest('chapters', {
    chapter_id: `eq.${chapterId}`,
    is_deleted: 'eq.false',
    select: 'chapter_id,novel_id,chapter_number',
    limit: 1
  }, options);
  if (!chapters.length) return null;
  const chapter = chapters[0];
  const publishedRows = await supabaseRestRequest('chapters', {
    novel_id: `eq.${chapter.novel_id}`,
    deleted_at: 'is.null',
    select: 'chapter_id,chapter_number,publish_at'
  }, options);
  const now = new Date();
  return {
    chapter,
    publishedRows: publishedRows.filter(row => !row.publish_at || new Date(row.publish_at) <= now)
  };
}

async function updateReadingProgressDirectMutation(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const chapterId = Number(data.chapter_id);
  if (!Number.isFinite(chapterId)) return { success: false, error: 'Не передан ID главы' };
  const chapterData = await getChapterAndPublishedRows(chapterId, options);
  if (!chapterData) return { success: false, error: 'Глава не найдена' };
  const { chapter, publishedRows } = chapterData;
  const novelId = Number(data.novel_id || chapter.novel_id);
  if (novelId !== Number(chapter.novel_id)) return { success: false, error: 'Глава не принадлежит этой новелле' };

  const progressRows = await supabaseRestRequest('reading_progress', {
    user_id: `eq.${user.user_id}`,
    novel_id: `eq.${novelId}`,
    select: '*',
    limit: 1
  }, options);
  const readChapters = new Set((progressRows[0]?.read_chapters || []).map(Number));
  readChapters.add(chapterId);
  const updatedReadChapters = [...readChapters];
  const currentProgress = progressRows[0] || {};
  const preserveLastChapter = data.preserve_last_chapter === true;
  const lastChapterId = preserveLastChapter
    ? (currentProgress.last_chapter_id ?? null)
    : chapterId;
  const lastChapterNumber = preserveLastChapter
    ? (currentProgress.last_chapter_number ?? null)
    : chapter.chapter_number;
  const lastParagraphIndex = preserveLastChapter
    ? Number(currentProgress.last_paragraph_index || 0)
    : Number(data.last_paragraph_index || data.paragraph_index || 0);
  const percent = publishedRows.length
    ? Math.round((updatedReadChapters.length / publishedRows.length) * 100)
    : 0;
  await supabaseRestRequest('reading_progress', {
    on_conflict: 'user_id,novel_id'
  }, {
    ...options,
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=representation',
    body: {
      user_id: user.user_id,
      novel_id: novelId,
      last_chapter_id: lastChapterId,
      last_chapter_number: lastChapterNumber,
      read_chapters: updatedReadChapters,
      progress_percent: percent,
      // Older clients may still send a paragraph; the reader no longer does.
      ...((preserveLastChapter || Object.hasOwn(data, 'last_paragraph_index') || Object.hasOwn(data, 'paragraph_index'))
        && { last_paragraph_index: lastParagraphIndex }),
      updated_at: new Date().toISOString()
    }
  });
  return {
    success: true,
    progress: percent,
    chapters_read: updatedReadChapters.length,
    total_chapters: publishedRows.length,
    last_chapter_id: lastChapterId,
    last_chapter_number: lastChapterNumber,
    last_chapter: lastChapterNumber
  };
}

async function markChapterUnreadDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const chapterId = Number(data.chapter_id);
  if (!Number.isFinite(chapterId)) return { success: false, error: 'Не передан ID главы' };
  const chapterData = await getChapterAndPublishedRows(chapterId, options);
  if (!chapterData) return { success: false, error: 'Глава не найдена' };
  const { chapter, publishedRows } = chapterData;
  const progressRows = await supabaseRestRequest('reading_progress', {
    user_id: `eq.${user.user_id}`,
    novel_id: `eq.${chapter.novel_id}`,
    select: '*',
    limit: 1
  }, options);
  if (!progressRows.length) return { success: true, message: 'Прогресс пуст', progress: 0 };

  const current = progressRows[0];
  const remaining = (current.read_chapters || []).map(Number).filter(id => id !== chapterId);
  if (remaining.length === (current.read_chapters || []).length) {
    return { success: true, message: 'Глава и так не прочитана', progress: current.progress_percent || 0 };
  }
  if (!remaining.length) {
    await supabaseRestRequest('reading_progress', {
      user_id: `eq.${user.user_id}`,
      novel_id: `eq.${chapter.novel_id}`
    }, { ...options, method: 'DELETE' });
    return {
      success: true,
      message: 'Прогресс сброшен',
      progress: 0,
      chapters_read: 0,
      total_chapters: publishedRows.length,
      last_chapter_id: null,
      last_chapter_number: null
    };
  }

  const remainingSet = new Set(remaining);
  const remainingRows = publishedRows
    .filter(row => remainingSet.has(Number(row.chapter_id)))
    .sort((a, b) => Number(a.chapter_number) - Number(b.chapter_number));
  const last = remainingRows.at(-1) || null;
  const percent = publishedRows.length ? Math.round((remaining.length / publishedRows.length) * 100) : 0;
  await supabaseRestRequest('reading_progress', {
    user_id: `eq.${user.user_id}`,
    novel_id: `eq.${chapter.novel_id}`
  }, {
    ...options,
    method: 'PATCH',
    body: {
      read_chapters: remaining,
      progress_percent: percent,
      last_chapter_id: last?.chapter_id || null,
      last_chapter_number: last?.chapter_number || null,
      updated_at: new Date().toISOString()
    }
  });
  return {
    success: true,
    progress: percent,
    chapters_read: remaining.length,
    total_chapters: publishedRows.length,
    last_chapter_id: last?.chapter_id || null,
    last_chapter_number: last?.chapter_number || null
  };
}

function countWords(text) {
  const normalized = String(text || '').trim();
  return normalized ? normalized.split(/\s+/).filter(Boolean).length : 0;
}

async function updateNovelStatsDirect(novelId, options = {}) {
  const rows = await supabaseRestRequest('chapters', {
    novel_id: `eq.${novelId}`,
    is_deleted: 'eq.false',
    select: 'word_count'
  }, options);
  const translationWordCount = rows.reduce((sum, row) => sum + Number(row.word_count || 0), 0);
  await supabaseRestRequest('novels', { novel_id: `eq.${novelId}` }, {
    ...options,
    method: 'PATCH',
    body: {
      chapter_count: rows.length,
      translation_word_count: translationWordCount,
      updated_at: new Date().toISOString()
    }
  });
}

function determineVolumeOrder(rows, volumeName, excludeChapterId = null) {
  const normalized = String(volumeName || '').trim();
  if (!normalized) return 1;
  const comparableRows = rows.filter(row => (
    excludeChapterId === null || String(row.chapter_id) !== String(excludeChapterId)
  ));
  const existing = comparableRows.find(row => String(row.volume_name || '').trim() === normalized);
  if (existing && Number.isFinite(Number(existing.volume_order))) return Number(existing.volume_order);
  const maxOrder = comparableRows.reduce(
    (max, row) => Math.max(max, Number(row.volume_order) || 0),
    0
  );
  return maxOrder + 1;
}

async function updateNovelVolumeStructureDirect(novelId, options = {}) {
  const rows = await supabaseRestRequest('chapters', {
    novel_id: `eq.${Number(novelId)}`,
    is_deleted: 'eq.false',
    select: 'volume_name'
  }, options);
  const names = new Set(rows.map(row => String(row.volume_name || '').trim()).filter(Boolean));
  const hasVolumes = names.size > 1 || (
    names.size === 1 && !['Том 1', 'Основной том'].includes([...names][0])
  );
  await supabaseRestRequest('novels', { novel_id: `eq.${Number(novelId)}` }, {
    ...options,
    method: 'PATCH',
    body: { has_volumes: hasVolumes }
  });
  return hasVolumes;
}

async function createChapterGoogleDocumentDirect(chapterData, parentFolderId, options = {}) {
  const created = await googleJsonRequest('https://docs.googleapis.com/v1/documents', {
    ...options,
    method: 'POST',
    body: { title: `Глава ${chapterData.chapter_number} - ${chapterData.chapter_title}` }
  });
  const documentId = created.documentId;
  if (!documentId) throw new Error('Google Docs не вернул ID созданной главы');
  try {
    const moveUrl = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(documentId)}`);
    moveUrl.searchParams.set('addParents', parentFolderId);
    moveUrl.searchParams.set('removeParents', 'root');
    moveUrl.searchParams.set('fields', 'id,name,parents');
    moveUrl.searchParams.set('supportsAllDrives', 'true');
    await googleJsonRequest(moveUrl, { ...options, method: 'PATCH', body: {} });

    const document = await googleJsonRequest(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
      options
    );
    const body = { requests: buildChapterDocumentUpdateRequests(document, chapterData) };
    if (document.revisionId) body.writeControl = { requiredRevisionId: document.revisionId };
    await googleJsonRequest(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
      { ...options, method: 'POST', body }
    );
    return documentId;
  } catch (error) {
    await googleJsonRequest(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(documentId)}?supportsAllDrives=true`,
      { ...options, method: 'PATCH', body: { trashed: true } }
    ).catch(() => {});
    throw error;
  }
}

async function resolveChapterParentFolderDirect(novel, volumeName, options = {}) {
  return volumeName && volumeName !== 'Том 1'
    ? getOrCreateGoogleDriveFolder(novel.folder_id, volumeName, options)
    : getOrCreateGoogleDriveFolder(novel.folder_id, 'Главы', options);
}

async function addChapterDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const novelId = Number(data.novel_id);
  const chapterNumber = Number(data.chapter_number);
  const chapterTitle = String(data.chapter_title || '').trim();
  const volumeName = String(data.volume_name || '').trim();
  if (!Number.isFinite(novelId)) return { success: false, error: 'Не передан ID новеллы' };
  if (!Number.isFinite(chapterNumber) || !chapterTitle) {
    return { success: false, error: 'Не указан номер или название главы' };
  }
  const novel = await getNovelRecordDirect(novelId, options);
  if (!novel || !await canEditNovelDirect(novel, user, options, "create_chapter")) {
    return { success: false, error: 'У вас нет прав на добавление главы в эту новеллу' };
  }
  if (!novel.folder_id) return { success: false, error: 'У новеллы отсутствует папка Google Drive' };

  const existingRows = await supabaseRestRequest('chapters', {
    novel_id: `eq.${novelId}`,
    is_deleted: 'eq.false',
    select: 'chapter_id,volume_name,volume_order,chapter_number,chapter_title,file_id,publish_at',
    order: 'volume_order.asc,chapter_number.asc'
  }, options);
  if (existingRows.some(row => Number(row.chapter_number) === chapterNumber)) {
    return { success: false, error: `Глава №${chapterNumber} уже существует.` };
  }

  let publishAt = null;
  if (data.publish_at) {
    const date = new Date(data.publish_at);
    if (Number.isNaN(date.getTime())) return { success: false, error: 'Некорректная дата публикации' };
    publishAt = date.toISOString();
  }
  const publicationPermission = publishAt && Date.parse(publishAt) > Date.now() ? 'schedule_chapter' : 'publish_chapter';
  if (!hasSitePermission(user, publicationPermission, true)) return { success: false, error: 'У вас нет права на эту публикацию' };
  const volumeOrder = determineVolumeOrder(existingRows, volumeName);
  const resolveParentFolder = options.resolveChapterParentFolder || resolveChapterParentFolderDirect;
  const createChapterDocument = options.createChapterDocument || createChapterGoogleDocumentDirect;
  const parentFolder = await resolveParentFolder(novel, volumeName, options);
  let fileId = '';
  let insertedChapter = null;
  try {
    fileId = await createChapterDocument({
      ...data,
      chapter_number: chapterNumber,
      chapter_title: chapterTitle
    }, parentFolder.id, options);
    const now = new Date().toISOString();
    const inserted = await supabaseRestRequest('chapters', {}, {
      ...options,
      method: 'POST',
      body: {
        novel_id: novelId,
        volume_name: volumeName,
        volume_order: volumeOrder,
        chapter_number: chapterNumber,
        chapter_title: chapterTitle,
        file_id: fileId,
        word_count: countWords(data.content),
        publish_at: publishAt,
        created_at: now,
        updated_at: now,
        is_deleted: false
      }
    });
    insertedChapter = inserted[0];
    if (!insertedChapter?.chapter_id) throw new Error('Supabase не вернул ID созданной главы');
  } catch (error) {
    if (fileId && !insertedChapter) {
      await googleJsonRequest(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
        { ...options, method: 'PATCH', body: { trashed: true } }
      ).catch(() => {});
    }
    throw error;
  }

  const updateStats = options.updateNovelStats || updateNovelStatsDirect;
  const updateVolumeStructure = options.updateNovelVolumeStructure || updateNovelVolumeStructureDirect;
  const syncContents = options.syncContents || updateContentsDocumentDirect;
  const syncNavigation = options.syncNavigation || syncChapterNavigationDirect;
  await Promise.all([
    updateStats(novelId, options),
    updateVolumeStructure(novelId, options),
    syncContents(novelId, options)
  ]);
  const planned = sortChapterRows([...existingRows, insertedChapter]);
  const index = planned.findIndex(row => Number(row.chapter_id) === Number(insertedChapter.chapter_id));
  const navigationIds = [
    insertedChapter.chapter_id,
    index > 0 ? planned[index - 1].chapter_id : null,
    index < planned.length - 1 ? planned[index + 1].chapter_id : null
  ].filter(Boolean);
  const navigation = await syncNavigation(novelId, navigationIds, options);
  let notificationWarning;
  try {
    const createNotifications = options.createChapterNotifications || createChapterNotificationsDirect;
    await createNotifications({
      ...insertedChapter,
      chapter_number: chapterNumber,
      chapter_title: chapterTitle,
      publish_at: publishAt
    }, novel, options);
  } catch (error) {
    notificationWarning = error.message;
    console.error(`[notifications] Не удалось создать уведомления для главы ${insertedChapter.chapter_id}:`, error);
  }
  return {
    success: true,
    chapter_id: insertedChapter.chapter_id,
    word_count: Number(insertedChapter.word_count || countWords(data.content)),
    navigation_warning: navigation.success ? undefined : navigation.errors.join('; '),
    notification_warning: notificationWarning
  };
}

async function deleteChapterDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const chapterId = Number(data.chapter_id ?? data.chapterId);
  if (!Number.isFinite(chapterId)) return { success: false, error: 'Не передан ID главы' };
  const rows = await supabaseRestRequest('chapters', {
    chapter_id: `eq.${chapterId}`,
    is_deleted: 'eq.false',
    select: '*',
    limit: 1
  }, options);
  const chapter = rows[0];
  if (!chapter) return { success: false, error: 'Глава не найдена или уже удалена' };
  const novel = await getNovelRecordDirect(chapter.novel_id, options);
  if (!novel || !await canEditNovelDirect(novel, user, options, "delete_chapter")) {
    return { success: false, error: 'У вас нет прав на удаление этой главы' };
  }
  const activeRows = sortChapterRows(await supabaseRestRequest('chapters', {
    novel_id: `eq.${Number(chapter.novel_id)}`,
    is_deleted: 'eq.false',
    select: 'chapter_id,volume_name,volume_order,chapter_number,chapter_title,file_id',
    order: 'volume_order.asc,chapter_number.asc'
  }, options));
  const index = activeRows.findIndex(row => Number(row.chapter_id) === chapterId);
  const navigationIds = [
    index > 0 ? activeRows[index - 1].chapter_id : null,
    index >= 0 && index < activeRows.length - 1 ? activeRows[index + 1].chapter_id : null
  ].filter(Boolean);

  const now = new Date().toISOString();
  await supabaseRestRequest('chapters', { chapter_id: `eq.${chapterId}` }, {
    ...options,
    method: 'PATCH',
    body: { is_deleted: true, deleted_at: now, updated_at: now }
  });
  let driveWarning;
  if (chapter.file_id) {
    const trashChapterDocument = options.trashChapterDocument || (fileId => (
      googleJsonRequest(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,trashed`,
        { ...options, method: 'PATCH', body: { trashed: true } }
      )
    ));
    try {
      await trashChapterDocument(chapter.file_id, options);
    } catch (error) {
      driveWarning = error.message;
    }
  }
  const updateStats = options.updateNovelStats || updateNovelStatsDirect;
  const updateVolumeStructure = options.updateNovelVolumeStructure || updateNovelVolumeStructureDirect;
  const syncContents = options.syncContents || updateContentsDocumentDirect;
  const syncNavigation = options.syncNavigation || syncChapterNavigationDirect;
  await Promise.all([
    updateStats(chapter.novel_id, options),
    updateVolumeStructure(chapter.novel_id, options),
    syncContents(chapter.novel_id, options)
  ]);
  const navigation = await syncNavigation(chapter.novel_id, navigationIds, options);
  return {
    success: true,
    drive_warning: driveWarning,
    navigation_warning: navigation.success ? undefined : navigation.errors.join('; ')
  };
}

async function deleteChaptersBulkDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;

  const chapterIds = [...new Set(
    (Array.isArray(data.chapter_ids) ? data.chapter_ids : [])
      .map(Number)
      .filter(Number.isFinite)
  )];
  if (!chapterIds.length) return { success: false, error: 'Не выбраны главы' };
  if (chapterIds.length > 100) {
    return { success: false, error: 'За один раз можно удалить не более 100 глав' };
  }

  const idFilter = `in.(${chapterIds.join(',')})`;
  const selectedRows = await supabaseRestRequest('chapters', {
    chapter_id: idFilter,
    is_deleted: 'eq.false',
    select: 'chapter_id,novel_id,volume_name,volume_order,chapter_number,chapter_title,file_id'
  }, options);
  if (selectedRows.length !== chapterIds.length) {
    return { success: false, error: 'Некоторые выбранные главы не найдены или уже удалены' };
  }

  const novelIds = [...new Set(selectedRows.map(row => Number(row.novel_id)))];
  if (novelIds.length !== 1 || !Number.isFinite(novelIds[0])) {
    return { success: false, error: 'Можно удалять главы только одной новеллы за раз' };
  }

  const novelId = novelIds[0];
  const novel = await getNovelRecordDirect(novelId, options);
  if (!novel || !await canEditNovelDirect(novel, user, options, "bulk_delete_chapters")) {
    return { success: false, error: 'У вас нет прав на удаление этих глав' };
  }

  const activeRows = sortChapterRows(await supabaseRestRequest('chapters', {
    novel_id: `eq.${novelId}`,
    is_deleted: 'eq.false',
    select: 'chapter_id,volume_name,volume_order,chapter_number,chapter_title,file_id',
    order: 'volume_order.asc,chapter_number.asc'
  }, options));
  const selectedIdSet = new Set(chapterIds.map(Number));
  const navigationIdSet = new Set();
  activeRows.forEach((row, index) => {
    if (!selectedIdSet.has(Number(row.chapter_id))) return;
    const previous = activeRows[index - 1];
    const next = activeRows[index + 1];
    if (previous && !selectedIdSet.has(Number(previous.chapter_id))) {
      navigationIdSet.add(previous.chapter_id);
    }
    if (next && !selectedIdSet.has(Number(next.chapter_id))) {
      navigationIdSet.add(next.chapter_id);
    }
  });

  const now = new Date().toISOString();
  await supabaseRestRequest('chapters', { chapter_id: idFilter }, {
    ...options,
    method: 'PATCH',
    body: { is_deleted: true, deleted_at: now, updated_at: now }
  });

  const trashChapterDocument = options.trashChapterDocument || (fileId => (
    googleJsonRequest(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,trashed`,
      { ...options, method: 'PATCH', body: { trashed: true } }
    )
  ));
  const driveResults = await Promise.allSettled(
    selectedRows
      .filter(chapter => chapter.file_id)
      .map(chapter => trashChapterDocument(chapter.file_id, options))
  );
  const driveWarnings = driveResults
    .filter(result => result.status === 'rejected')
    .map(result => result.reason?.message || 'Не удалось переместить документ главы в корзину');

  const updateStats = options.updateNovelStats || updateNovelStatsDirect;
  const updateVolumeStructure = options.updateNovelVolumeStructure || updateNovelVolumeStructureDirect;
  const syncContents = options.syncContents || updateContentsDocumentDirect;
  const syncNavigation = options.syncNavigation || syncChapterNavigationDirect;
  await Promise.all([
    updateStats(novelId, options),
    updateVolumeStructure(novelId, options),
    syncContents(novelId, options)
  ]);
  const navigation = await syncNavigation(novelId, [...navigationIdSet], options);

  return {
    success: true,
    deleted_count: selectedRows.length,
    drive_warnings: driveWarnings,
    navigation_warning: navigation.success ? undefined : navigation.errors.join('; ')
  };
}

async function updateChapterDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const chapterId = Number(data.chapter_id);
  const chapterNumber = Number(data.chapter_number);
  const chapterTitle = String(data.chapter_title || '').trim();
  if (!Number.isFinite(chapterId)) return { success: false, error: 'Не передан ID главы' };
  if (!Number.isFinite(chapterNumber) || !chapterTitle) {
    return { success: false, error: 'Не указан номер или название главы' };
  }

  const chapterRows = await supabaseRestRequest('chapters', {
    chapter_id: `eq.${chapterId}`,
    is_deleted: 'eq.false',
    select: '*',
    limit: 1
  }, options);
  if (!chapterRows.length) return { success: false, error: 'Глава не найдена или была удалена' };
  const currentChapter = chapterRows[0];
  const novel = await getNovelRecordDirect(currentChapter.novel_id, options);
  if (!novel || !await canEditNovelDirect(novel, user, options)) {
    return { success: false, error: 'У вас нет прав на редактирование этой главы' };
  }

  if (chapterNumber !== Number(currentChapter.chapter_number)) {
    const duplicates = await supabaseRestRequest('chapters', {
      novel_id: `eq.${currentChapter.novel_id}`,
      chapter_number: `eq.${chapterNumber}`,
      chapter_id: `neq.${chapterId}`,
      is_deleted: 'eq.false',
      select: 'chapter_id',
      limit: 1
    }, options);
    if (duplicates.length) {
      return { success: false, error: 'Глава с таким номером уже существует в этой новелле.' };
    }
  }
  if (!currentChapter.file_id) return { success: false, error: 'У главы отсутствует файл Google Docs' };

  const volumeName = data.volume_name !== undefined
    ? String(data.volume_name).trim()
    : String(currentChapter.volume_name || '').trim();
  const contentsMetadataChanged = (
    chapterNumber !== Number(currentChapter.chapter_number) ||
    chapterTitle !== String(currentChapter.chapter_title || '') ||
    volumeName !== String(currentChapter.volume_name || '')
  );

  let publishAtValue;
  if (data.publish_at !== undefined) {
    if (!data.publish_at) {
      publishAtValue = null;
    } else {
      const publishDate = new Date(data.publish_at);
      if (Number.isNaN(publishDate.getTime())) {
        return { success: false, error: 'Некорректная дата публикации' };
      }
      publishAtValue = publishDate.toISOString();
    }
    const previous = currentChapter.publish_at ? Date.parse(currentChapter.publish_at) : null;
    const next = publishAtValue ? Date.parse(publishAtValue) : null;
    const publicationPermission = next > Date.now() ? 'schedule_chapter' : 'publish_chapter';
    if (next !== previous && !hasSitePermission(user, publicationPermission, true)) {
      return { success: false, error: 'У вас нет права менять публикацию этой главы' };
    }
  }

  const googleDocument = await googleJsonRequest(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(currentChapter.file_id)}`,
    options
  );
  const requests = buildChapterDocumentUpdateRequests(googleDocument, data);
  const batchBody = { requests };
  if (googleDocument.revisionId) {
    batchBody.writeControl = { requiredRevisionId: googleDocument.revisionId };
  }
  await googleJsonRequest(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(currentChapter.file_id)}:batchUpdate`,
    { ...options, method: 'POST', body: batchBody }
  );
  await googleJsonRequest(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(currentChapter.file_id)}?supportsAllDrives=true`,
    {
      ...options,
      method: 'PATCH',
      body: { name: `Глава ${chapterNumber} - ${chapterTitle}` }
    }
  );

  const wordCount = countWords(data.content);
  const chapterPatch = {
    volume_name: volumeName,
    chapter_number: chapterNumber,
    chapter_title: chapterTitle,
    word_count: wordCount,
    updated_at: new Date().toISOString()
  };
  if (data.publish_at !== undefined) chapterPatch.publish_at = publishAtValue;
  await supabaseRestRequest('chapters', { chapter_id: `eq.${chapterId}` }, {
    ...options,
    method: 'PATCH',
    body: chapterPatch
  });
  await updateNovelStatsDirect(currentChapter.novel_id, options);
  if (contentsMetadataChanged) {
    const syncContents = options.syncContents || updateContentsDocumentDirect;
    await syncContents(currentChapter.novel_id, options);
  }
  return { success: true, word_count: wordCount };
}

const NOVEL_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp'
]);

function isTruthyFormValue(value) {
  return value === true || value === 1 || value === '1' || value === 'true' || value === 'on';
}

function generateNovelSlugDirect(title) {
  const transliteration = {
    А: 'A', Б: 'B', В: 'V', Г: 'G', Д: 'D', Е: 'E', Ё: 'E', Ж: 'ZH', З: 'Z',
    И: 'I', Й: 'Y', К: 'K', Л: 'L', М: 'M', Н: 'N', О: 'O', П: 'P', Р: 'R',
    С: 'S', Т: 'T', У: 'U', Ф: 'F', Х: 'H', Ц: 'C', Ч: 'CH', Ш: 'SH', Щ: 'SCH',
    Ъ: '', Ы: 'Y', Ь: '', Э: 'E', Ю: 'YU', Я: 'YA'
  };
  const words = String(title || '').trim().match(/[\p{L}\p{N}]+/gu) || [];
  const slug = words.map(word => {
    const first = word[0].toUpperCase();
    return transliteration[first] ?? (/^[A-Z0-9]$/.test(first) ? first : '');
  }).join('');
  return slug || 'NOVEL';
}

async function ensureUniqueNovelSlugDirect(title, options = {}) {
  const db = options.dbRequest || supabaseRestRequest;
  const base = generateNovelSlugDirect(title);
  const rows = await db('novels', { slug: `eq.${base}`, select: 'novel_id', limit: 1 }, options);
  if (!rows.length) return base;
  return `${base}-${Math.floor(Date.now() / 1000)}`;
}

async function findOrCreateAuthorDirect(authorName, options = {}) {
  const db = options.dbRequest || supabaseRestRequest;
  const name = String(authorName || '').trim();
  if (!name) return null;
  const existing = await db('authors', {
    name: `ilike.${name}`,
    select: 'author_id',
    limit: 1
  }, options);
  if (existing.length) return existing[0].author_id;
  const created = await db('authors', {}, {
    ...options,
    method: 'POST',
    body: { name, aliases: '' }
  });
  if (!created[0]?.author_id) throw new Error('Не удалось сохранить автора новеллы');
  return created[0].author_id;
}

async function syncNovelAuthorDirect(novelId, authorName, options = {}, knownAuthorId = null) {
  const db = options.dbRequest || supabaseRestRequest;
  const name = String(authorName || '').trim();
  const authorId = knownAuthorId || (name ? await findOrCreateAuthorDirect(name, options) : null);
  await db('novel_authors', { novel_id: `eq.${Number(novelId)}` }, {
    ...options,
    method: 'DELETE'
  });
  if (authorId) {
    await db('novel_authors', {}, {
      ...options,
      method: 'POST',
      body: { novel_id: Number(novelId), author_id: authorId }
    });
  }
  return authorId;
}

async function syncNovelTagsDirect(novelId, tags, options = {}) {
  const db = options.dbRequest || supabaseRestRequest;
  const names = [...new Set((Array.isArray(tags) ? tags : [])
    .map(tag => String(tag || '').trim())
    .filter(Boolean))];
  const tagIds = [];
  for (const name of names) {
    const existing = await db('tags', { name: `eq.${name}`, select: 'tag_id', limit: 1 }, options);
    let tagId = existing[0]?.tag_id;
    if (!tagId) {
      const created = await db('tags', {}, {
        ...options,
        method: 'POST',
        body: { name, is_active: true }
      });
      tagId = created[0]?.tag_id;
    }
    if (!tagId) throw new Error(`Не удалось сохранить тег «${name}»`);
    tagIds.push(tagId);
  }
  await db('novel_tags', { novel_id: `eq.${Number(novelId)}` }, {
    ...options,
    method: 'DELETE'
  });
  if (tagIds.length) {
    await db('novel_tags', {}, {
      ...options,
      method: 'POST',
      body: tagIds.map(tagId => ({ novel_id: Number(novelId), tag_id: tagId }))
    });
  }
}

async function createGoogleDriveFolderDirect(parentId, name, options = {}) {
  return googleJsonRequest('https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,parents', {
    ...options,
    method: 'POST',
    body: {
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId]
    }
  });
}

async function uploadGoogleDriveFileDirect({ parentId, name, mimeType, bytes, publicRead = true }, options = {}) {
  const accessToken = await getGoogleAccessToken(options);
  const fetchImpl = options.fetchImpl || fetch;
  const boundary = `novel-lair-${crypto.randomBytes(12).toString('hex')}`;
  const metadata = Buffer.from(JSON.stringify({ name, parents: [parentId] }), 'utf8');
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`),
    metadata,
    Buffer.from(`\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`),
    Buffer.from(bytes),
    Buffer.from(`\r\n--${boundary}--`)
  ]);
  const response = await fetchImpl(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body
    }
  );
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.id) {
    throw new Error(payload.error?.message || `Не удалось загрузить изображение: HTTP ${response.status}`);
  }
  if (publicRead) await googleJsonRequest(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(payload.id)}/permissions?supportsAllDrives=true`,
    { ...options, method: 'POST', body: { type: 'anyone', role: 'reader' } }
  );
  return payload;
}

function parseNovelCoverDataUrl(value) {
  const match = /^data:([^;,]+);base64,([a-z0-9+/=\s]+)$/i.exec(String(value || ''));
  if (!match) throw new Error('Не удалось прочитать файл обложки');
  const mimeType = match[1].toLowerCase();
  if (!NOVEL_IMAGE_MIME_TYPES.has(mimeType)) throw new Error('Поддерживаются JPG, PNG, GIF и WebP');
  const bytes = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) {
    throw new Error('Размер обложки должен быть не больше 10 МБ');
  }
  return { mimeType, bytes };
}

async function processNovelCoverDirect(data, imageFolderId, options = {}) {
  if (options.processNovelCover) return options.processNovelCover(data, imageFolderId, options);
  let image;
  if (data.cover_base64) {
    image = parseNovelCoverDataUrl(data.cover_base64);
  } else if (String(data.cover_url || '').trim()) {
    let url;
    try {
      url = new URL(String(data.cover_url).trim());
    } catch {
      throw new Error('Некорректная ссылка на обложку');
    }
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Некорректная ссылка на обложку');
    const response = await (options.imageFetchImpl || fetch)(url, {
      headers: { 'User-Agent': 'NovelLibraryBot/1.0' },
      redirect: 'follow'
    });
    if (!response.ok) throw new Error(`Не удалось загрузить обложку (код ${response.status})`);
    const mimeType = String(response.headers.get('content-type') || '').split(';')[0].toLowerCase();
    if (!NOVEL_IMAGE_MIME_TYPES.has(mimeType)) throw new Error('Ссылка ведёт не на поддерживаемое изображение');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > 10 * 1024 * 1024) {
      throw new Error('Размер обложки должен быть не больше 10 МБ');
    }
    image = { mimeType, bytes };
  } else {
    return { file_id: null, url: null };
  }
  const extension = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp'
  }[image.mimeType];
  const uploaded = await uploadGoogleDriveFileDirect({
    parentId: imageFolderId,
    name: `cover_${Date.now()}.${extension}`,
    mimeType: image.mimeType,
    bytes: image.bytes
  }, options);
  return {
    file_id: uploaded.id,
    url: `https://lh3.googleusercontent.com/d/${uploaded.id}`
  };
}

async function createGoogleDocumentInFolderDirect(title, parentFolderId, options = {}) {
  const created = await googleJsonRequest('https://docs.googleapis.com/v1/documents', {
    ...options,
    method: 'POST',
    body: { title }
  });
  if (!created.documentId) throw new Error(`Google Docs не создал документ «${title}»`);
  const moveUrl = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(created.documentId)}`);
  moveUrl.searchParams.set('addParents', parentFolderId);
  moveUrl.searchParams.set('removeParents', 'root');
  moveUrl.searchParams.set('fields', 'id,name,parents');
  moveUrl.searchParams.set('supportsAllDrives', 'true');
  await googleJsonRequest(moveUrl, { ...options, method: 'PATCH', body: {} });
  return created.documentId;
}

function buildNovelDescriptionDocument(novel, author, contentsDocumentId) {
  const coverUrl = Array.isArray(novel.cover_urls) ? novel.cover_urls[0] : '';
  const title = String(novel.title || 'Без названия');
  const description = novelDescriptionText(novel.description) || 'Описание пока не добавлено.';
  const lines = [
    title,
    '',
    ...(coverUrl ? ['🖼️ Обложка', ''] : []),
    'Описание',
    description,
    '',
    '📗 Содержание 📗',
    '',
    `Автор: ${author || 'Не указан'}`,
    `Язык: ${novel.language || 'Не указан'}`,
    `Год: ${novel.year || 'Не указан'}`,
    `Статус оригинала: ${novel.original_status || 'Не указан'}`,
    `Статус перевода: ${novel.translation_status || 'Не указан'}`,
    `Эра: ${novel.era || 'Не указана'}`,
    `Тип отношений: ${novel.orientation || 'Не указан'}`,
    `Перспектива: ${novel.perspective || 'Не указана'}`,
    `Слов в оригинале: ${Number(novel.original_word_count || 0).toLocaleString('ru-RU')}`,
    `Глав в оригинале: ${Number(novel.original_chapter_count || 0).toLocaleString('ru-RU')}`,
    ...(novel.alt_titles ? [`Альтернативные названия: ${String(novel.alt_titles).split('|').join(', ')}`] : [])
  ];
  const text = `${lines.join('\n')}\n`;
  const titleEnd = title.length + 1;
  const descriptionHeadingStart = text.indexOf('Описание\n');
  const contentsStart = text.indexOf('📗 Содержание 📗');
  const coverStart = coverUrl ? text.indexOf('🖼️ Обложка') : -1;
  return {
    text,
    styles: [
      { kind: 'named', startIndex: 1, endIndex: 1 + titleEnd, value: 'TITLE' },
      { kind: 'named', startIndex: 1 + descriptionHeadingStart, endIndex: 1 + descriptionHeadingStart + 'Описание\n'.length, value: 'HEADING_1' },
      { kind: 'link', startIndex: 1 + contentsStart, endIndex: 1 + contentsStart + '📗 Содержание 📗'.length, url: `https://docs.google.com/document/d/${contentsDocumentId}/edit` },
      ...(coverStart >= 0 ? [{ kind: 'link', startIndex: 1 + coverStart, endIndex: 1 + coverStart + '🖼️ Обложка'.length, url: coverUrl }] : [])
    ]
  };
}

async function replaceGoogleDocumentDirect(documentId, content, options = {}) {
  const document = await googleJsonRequest(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
    options
  );
  const lastEnd = Number(document.body?.content?.at(-1)?.endIndex || 1);
  const requests = [];
  if (lastEnd > 1) {
    requests.push({ deleteContentRange: { range: { startIndex: 1, endIndex: lastEnd - 1 } } });
  }
  requests.push({ insertText: { location: { index: 1 }, text: content.text } });
  for (const style of content.styles || []) {
    if (style.kind === 'named') {
      requests.push({
        updateParagraphStyle: {
          range: { startIndex: style.startIndex, endIndex: style.endIndex },
          paragraphStyle: { namedStyleType: style.value },
          fields: 'namedStyleType'
        }
      });
    } else if (style.kind === 'link') {
      requests.push({
        updateTextStyle: {
          range: { startIndex: style.startIndex, endIndex: style.endIndex },
          textStyle: { link: { url: style.url } },
          fields: 'link'
        }
      });
    }
  }
  const body = { requests };
  if (document.revisionId) body.writeControl = { requiredRevisionId: document.revisionId };
  await googleJsonRequest(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
    { ...options, method: 'POST', body }
  );
}

async function writeNovelDocumentsDirect(folderId, novel, author, options = {}) {
  const files = await listGoogleDriveFolderFiles(folderId, options);
  let contentsId = files.find(file => (
    file.name === 'Содержание' && file.mimeType === 'application/vnd.google-apps.document'
  ))?.id;
  let descriptionId = files.find(file => (
    file.name === 'Описание' && file.mimeType === 'application/vnd.google-apps.document'
  ))?.id;
  if (!contentsId) contentsId = await createGoogleDocumentInFolderDirect('Содержание', folderId, options);
  if (!descriptionId) descriptionId = await createGoogleDocumentInFolderDirect('Описание', folderId, options);

  const title = String(novel.title || 'Без названия');
  const contentsText = `${title}\nОглавление будет заполнено автоматически при добавлении глав.\n`;
  await Promise.all([
    replaceGoogleDocumentDirect(contentsId, {
      text: contentsText,
      styles: [
        { kind: 'named', startIndex: 1, endIndex: 1 + title.length + 1, value: 'TITLE' },
        { kind: 'link', startIndex: 1, endIndex: 1 + title.length, url: `https://docs.google.com/document/d/${descriptionId}/edit` }
      ]
    }, options),
    replaceGoogleDocumentDirect(
      descriptionId,
      buildNovelDescriptionDocument(novel, author, contentsId),
      options
    )
  ]);
  return { contentsId, descriptionId };
}

async function createNovelDriveResourcesDirect(novelId, data, user, storageType, options = {}) {
  if (options.createNovelDriveResources) {
    return options.createNovelDriveResources(novelId, data, user, storageType, options);
  }
  const rootId = (options.googleConfig || getGoogleConfig()).rootFolderId;
  let target = await getOrCreateGoogleDriveFolder(
    rootId,
    storageType === 'owner' ? 'Owner Novels' : storageType === 'personal' ? 'Personal Novels' : 'Community Novels',
    options
  );
  if (storageType === 'personal') {
    target = await getOrCreateGoogleDriveFolder(
      target.id,
      `user_${user.user_id}_${String(user.username || 'user')}`.slice(0, 100),
      options
    );
  }
  const folder = await createGoogleDriveFolderDirect(target.id, `${novelId} - ${String(data.title).trim()}`, options);
  try {
    const imageFolder = await getOrCreateGoogleDriveFolder(folder.id, 'Картинки', options);
    const cover = await processNovelCoverDirect(data, imageFolder.id, options);
    const novelForDocument = {
      ...data,
      cover_urls: cover.url ? [cover.url] : [],
      original_status: data.original_status || 'Продолжается',
      translation_status: data.translation_status || 'Продолжается'
    };
    const documents = await writeNovelDocumentsDirect(
      folder.id,
      novelForDocument,
      String(data.author || '').trim(),
      options
    );
    return { folderId: folder.id, cover, ...documents };
  } catch (error) {
    await googleJsonRequest(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folder.id)}?supportsAllDrives=true`,
      { ...options, method: 'PATCH', body: { trashed: true } }
    ).catch(() => {});
    throw error;
  }
}

async function getNovelCreationLimitDirect(user, storageType, options = {}) {
  if (user.role === 'owner' || String(user.user_id) === '0') return Infinity;
  const db = options.dbRequest || supabaseRestRequest;
  const rows = await db('users', {
    user_id: `eq.${user.user_id}`,
    select: 'custom_limit_personal,custom_limit_community',
    limit: 1
  }, options);
  const field = storageType === 'personal' ? 'custom_limit_personal' : 'custom_limit_community';
  const fallback = storageType === 'personal' ? 10 : 50;
  const value = rows[0]?.[field];
  return value === null || value === undefined ? fallback : Number(value);
}

async function findNovelDuplicateDirect(title, authorId, accessType, user, excludedId, options) {
  if (!authorId) return false;
  const db = options.dbRequest || supabaseRestRequest;
  const duplicates = await db('novel_authors', {
    author_id: `eq.${authorId}`,
    ...(excludedId ? { novel_id: `neq.${excludedId}` } : {}),
    select: 'novel_id,novels!inner(title,is_deleted)',
    'novels.title': `eq.${title}`,
    'novels.is_deleted': 'eq.false',
    'novels.access_type': `eq.${accessType}`,
    ...(accessType !== 'public' ? { 'novels.creator_id': `eq.${user.user_id}` } : {}),
    limit: 1
  }, options);
  return duplicates.length > 0;
}

export async function createNovelDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  if (!hasSitePermission(user, 'create_novel')) {
    return { success: false, error: 'У вас нет прав на создание новелл' };
  }
  const db = options.dbRequest || supabaseRestRequest;
  const title = String(data.title || '').trim();
  const author = String(data.author || '').trim();
  if (!title) return { success: false, error: 'Укажите название новеллы' };

  const storageType = user.role === 'owner' || String(user.user_id) === '0'
    ? 'owner'
    : isTruthyFormValue(data.is_personal) ? 'personal' : 'community';
  const accessType = storageType === 'personal' ? 'private'
    : ['public', 'private', 'link_only'].includes(data.access_type) ? data.access_type : 'public';
  const limit = await getNovelCreationLimitDirect(user, storageType, options);
  const currentRows = await db('novels', {
    creator_id: `eq.${user.user_id}`,
    storage_type: `eq.${storageType}`,
    is_deleted: 'eq.false',
    select: 'novel_id'
  }, options);
  if (currentRows.length >= limit) {
    return { success: false, error: `Достигнут лимит новелл (${limit})` };
  }

  const authorId = author ? await findOrCreateAuthorDirect(author, options) : null;
  if (await findNovelDuplicateDirect(title, authorId, accessType, user, null, options)) {
    return { success: false, error: 'Новелла с таким названием и автором уже существует' };
  }

  const slug = await ensureUniqueNovelSlugDirect(title, options);
  const now = new Date().toISOString();
  let novelId = null;
  let driveResources = null;
  try {
    const inserted = await db('novels', {}, {
      ...options,
      method: 'POST',
      body: {
        title,
        description: String(data.description || ''),
        language: String(data.language || ''),
        original_status: 'processing',
        translation_status: 'processing',
        original_chapter_count: Number(data.original_chapter_count || 0),
        cover_urls: [],
        cover_file_ids: [],
        owner_id: user.user_id,
        creator_id: user.user_id,
        storage_type: storageType,
        created_at: now,
        updated_at: now,
        is_deleted: false,
        slug,
        access_type: accessType
      }
    });
    novelId = inserted[0]?.novel_id;
    if (!novelId) throw new Error('Supabase не вернул ID созданной новеллы');

    driveResources = await createNovelDriveResourcesDirect(novelId, { ...data, title }, user, storageType, options);
    const finalPatch = {
      original_status: String(data.original_status || 'Продолжается'),
      translation_status: String(data.translation_status || 'Продолжается'),
      folder_id: driveResources.folderId,
      cover_urls: driveResources.cover?.url ? [driveResources.cover.url] : [],
      cover_file_ids: driveResources.cover?.file_id ? [driveResources.cover.file_id] : [],
      alt_titles: String(data.alt_titles || ''),
      year: data.year || '',
      era: String(data.era || ''),
      perspective: String(data.perspective || ''),
      orientation: String(data.orientation || ''),
      original_word_count: Number(data.original_word_count || 0),
      additional_links: String(data.additional_links || ''),
      updated_at: new Date().toISOString()
    };
    await db('novels', { novel_id: `eq.${novelId}` }, {
      ...options,
      method: 'PATCH',
      body: finalPatch
    });
    await syncNovelAuthorDirect(novelId, author, options, authorId);
    await syncNovelTagsDirect(novelId, data.tags, options);
    return {
      success: true,
      novel_id: novelId,
      slug,
      status: finalPatch.translation_status,
      message: 'Новелла успешно создана'
    };
  } catch (error) {
    if (driveResources?.folderId) {
      await googleJsonRequest(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveResources.folderId)}?supportsAllDrives=true`,
        { ...options, method: 'PATCH', body: { trashed: true } }
      ).catch(() => {});
    }
    if (novelId) {
      await db('novels', { novel_id: `eq.${novelId}` }, { ...options, method: 'DELETE' })
        .catch(async () => {
          await db('novels', { novel_id: `eq.${novelId}` }, {
            ...options,
            method: 'PATCH',
            body: { original_status: 'error', updated_at: new Date().toISOString() }
          }).catch(() => {});
        });
    }
    return failedOperation(error);
  }
}

async function getNovelIncludingDeletedDirect(novelId, options = {}, select = '*,novel_authors(authors(name))') {
  const db = options.dbRequest || supabaseRestRequest;
  const rows = await db('novels', {
    novel_id: `eq.${Number(novelId)}`,
    select,
    limit: 1
  }, options);
  return rows[0] || null;
}

function canManageNovelDirect(novel, user) {
  return Boolean(novel && !requireSignedInUser(user) && (
    String(novel.creator_id) === String(user.user_id) || (hasSitePermission(user, 'moderate_novels') &&
      (novel.access_type === 'public' || hasSitePermission(user, 'view_nonpublic_novels')))
  ));
}

function canActOnNovel(user, key, eligible) {
  return Boolean(eligible && hasSitePermission(user, key, true));
}

async function hasPublicNovelDuplicateDirect(title, author, user, novelId, options) {
  const db = options.dbRequest || supabaseRestRequest;
  const authors = author ? await db('authors', { name: `eq.${author}`, select: 'author_id', limit: 1 }, options) : [];
  return findNovelDuplicateDirect(title, authors[0]?.author_id, 'public', user, novelId, options);
}

const PUBLIC_NOVEL_DUPLICATE_MESSAGE = 'Публичная новелла с таким названием и автором уже существует. Оставьте проект закрытым или обратитесь к администрации.';
const NOVEL_ACCESS_TYPES = new Set(['public', 'private', 'link_only']);

export async function setNovelVisibilityDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const novelId = Number(data.novel_id ?? data.novelId);
  if (!Number.isSafeInteger(novelId) || novelId < 1) return { success: false, error: 'Не передан ID новеллы' };
  const accessType = data.access_type;
  if (!NOVEL_ACCESS_TYPES.has(accessType)) return { success: false, error: 'Неизвестный тип доступа' };
  const current = await getNovelIncludingDeletedDirect(novelId, options);
  if (!current || current.is_deleted) return { success: false, error: 'Новелла не найдена' };
  if (!hasSitePermission(user, 'change_novel_visibility', canManageNovelDirect(current, user)) ||
      !await canEditNovelDirect(current, user, options, 'edit_novel')) {
    return { success: false, error: 'У вас нет прав менять видимость новеллы' };
  }
  if ((current.access_type ?? 'public') === accessType) return { success: true, access_type: accessType };

  const author = current.novel_authors?.[0]?.authors?.name || '';
  if (accessType === 'public' && await hasPublicNovelDuplicateDirect(current.title, author, user, novelId, options)) {
    return { success: false, error: PUBLIC_NOVEL_DUPLICATE_MESSAGE };
  }

  const db = options.dbRequest || supabaseRestRequest;
  const [updated] = await db('novels', { novel_id: `eq.${novelId}`, select: 'access_type' }, {
    ...options,
    method: 'PATCH',
    body: { access_type: accessType, updated_at: new Date().toISOString() }
  });
  if (!updated) return { success: false, error: 'Новелла не найдена' };
  return { success: true, access_type: accessType };
}

export async function updateNovelDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const novelId = Number(data.novel_id ?? data.novelId);
  if (!Number.isFinite(novelId)) return { success: false, error: 'Не передан ID новеллы' };
  const current = await getNovelIncludingDeletedDirect(novelId, options);
  if (!current || current.is_deleted) return { success: false, error: 'Новелла не найдена' };
  const editable = await canEditNovelDirect(current, user, options, 'edit_novel');
  if (!editable) return { success: false, error: 'У вас нет прав на редактирование этой новеллы' };

  const title = String(data.title || current.title || '').trim();
  if (!title) return { success: false, error: 'Укажите название новеллы' };
  const accessType = data.access_type ?? current.access_type ?? 'public';
  if (accessType !== (current.access_type ?? 'public') && !hasSitePermission(user, 'change_novel_visibility', canManageNovelDirect(current, user))) {
    return { success: false, error: 'У вас нет прав менять видимость новеллы' };
  }
  if (!NOVEL_ACCESS_TYPES.has(accessType)) return { success: false, error: 'Неизвестный тип доступа' };
  const author = data.author !== undefined ? String(data.author || '').trim() : current.novel_authors?.[0]?.authors?.name || '';
  if (accessType === 'public' && await hasPublicNovelDuplicateDirect(title, author, user, novelId, options)) {
    return { success: false, error: PUBLIC_NOVEL_DUPLICATE_MESSAGE };
  }
  const currentCoverUrl = Array.isArray(current.cover_urls) ? current.cover_urls[0] || '' : '';
  const hasNewCover = Boolean(data.cover_base64) || (
    String(data.cover_url || '').trim() && String(data.cover_url).trim() !== currentCoverUrl
  );
  let newCover = null;
  let imageFolder = null;
  try {
    if (hasNewCover) {
      if (!current.folder_id) throw new Error('У новеллы отсутствует папка Google Drive');
      imageFolder = await getOrCreateGoogleDriveFolder(current.folder_id, 'Картинки', options);
      newCover = await processNovelCoverDirect(data, imageFolder.id, options);
    }
    const patch = {
      title,
      alt_titles: String(data.alt_titles || ''),
      description: String(data.description || ''),
      language: String(data.language || ''),
      year: data.year || '',
      original_status: String(data.original_status || 'Продолжается'),
      translation_status: String(data.translation_status || 'Продолжается'),
      era: String(data.era || ''),
      perspective: String(data.perspective || ''),
      orientation: String(data.orientation || ''),
      original_word_count: Number(data.original_word_count || 0),
      original_chapter_count: Number(data.original_chapter_count || 0),
      ...(data.access_type != null && { access_type: accessType }),
      additional_links: String(data.additional_links || ''),
      cover_urls: newCover ? (newCover.url ? [newCover.url] : []) : (current.cover_urls || []),
      cover_file_ids: newCover ? (newCover.file_id ? [newCover.file_id] : []) : (current.cover_file_ids || []),
      updated_at: new Date().toISOString()
    };
    await db('novels', { novel_id: `eq.${novelId}` }, { ...options, method: 'PATCH', body: patch });
    if (data.author !== undefined) await syncNovelAuthorDirect(novelId, data.author, options);
    if (Array.isArray(data.tags)) await syncNovelTagsDirect(novelId, data.tags, options);

    const driveWarnings = [];
    if (current.folder_id) {
      if (title !== current.title) {
        await googleJsonRequest(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(current.folder_id)}?supportsAllDrives=true`,
          { ...options, method: 'PATCH', body: { name: `${novelId} - ${title}` } }
        ).catch(error => driveWarnings.push(error.message));
      }
      const author = data.author !== undefined
        ? String(data.author || '').trim()
        : current.novel_authors?.[0]?.authors?.name || '';
      await writeNovelDocumentsDirect(current.folder_id, { ...current, ...patch }, author, options)
        .catch(error => driveWarnings.push(error.message));
    }
    if (newCover) {
      for (const oldId of current.cover_file_ids || []) {
        if (!oldId || oldId === newCover.file_id) continue;
        await googleJsonRequest(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(oldId)}?supportsAllDrives=true`,
          { ...options, method: 'PATCH', body: { trashed: true } }
        ).catch(error => driveWarnings.push(error.message));
      }
    }
    return {
      success: true,
      novel_id: novelId,
      slug: current.slug,
      message: 'Новелла успешно обновлена',
      drive_warning: driveWarnings.length ? driveWarnings.join('; ') : undefined
    };
  } catch (error) {
    if (newCover?.file_id) {
      await googleJsonRequest(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(newCover.file_id)}?supportsAllDrives=true`,
        { ...options, method: 'PATCH', body: { trashed: true } }
      ).catch(() => {});
    }
    return failedOperation(error);
  }
}

export async function deleteNovelDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const novelId = Number(data.novel_id ?? data.novelId);
  if (!Number.isFinite(novelId)) return { success: false, error: 'Не передан ID новеллы' };
  const novel = await getNovelIncludingDeletedDirect(novelId, options);
  if (!novel) return { success: false, error: 'Новелла не найдена' };
  const permanent = isTruthyFormValue(data.permanent);
  if (!canActOnNovel(user, permanent ? 'permanently_delete_novel' : 'delete_novel', canManageNovelDirect(novel, user))) {
    return { success: false, error: 'У вас нет прав на удаление этой новеллы' };
  }

  if (!permanent) {
    const now = new Date().toISOString();
    await db('novels', { novel_id: `eq.${novelId}` }, {
      ...options,
      method: 'PATCH',
      body: { is_deleted: true, deleted_at: now, updated_at: now }
    });
    return { success: true };
  }

  if (
    !['admin', 'owner'].includes(user.role) &&
    String(user.user_id) !== '0' &&
    !novel.is_deleted
  ) {
    return { success: false, error: 'Сначала переместите новеллу в корзину' };
  }

  const trashedIds = [];
  const idsToTrash = novel.folder_id ? [novel.folder_id] : (novel.cover_file_ids || []);
  try {
    for (const fileId of idsToTrash.filter(Boolean)) {
      await googleJsonRequest(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
        { ...options, method: 'PATCH', body: { trashed: true } }
      );
      trashedIds.push(fileId);
    }
    await db('novels', { novel_id: `eq.${novelId}` }, { ...options, method: 'DELETE' });
    return { success: true, drive_trashed: trashedIds.length };
  } catch (error) {
    for (const fileId of trashedIds) {
      await googleJsonRequest(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
        { ...options, method: 'PATCH', body: { trashed: false } }
      ).catch(() => {});
    }
    return failedOperation(error);
  }
}

export async function restoreNovelDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const novelId = Number(data.novel_id ?? data.novelId);
  if (!Number.isFinite(novelId)) return { success: false, error: 'Не передан ID новеллы' };
  const novel = await getNovelIncludingDeletedDirect(novelId, options);
  if (!novel) return { success: false, error: 'Новелла не найдена' };
  if (!canActOnNovel(user, 'restore_novel', canManageNovelDirect(novel, user))) {
    return { success: false, error: 'У вас нет прав на восстановление этой новеллы' };
  }
  await db('novels', { novel_id: `eq.${novelId}` }, {
    ...options,
    method: 'PATCH',
    body: { is_deleted: false, deleted_at: null, updated_at: new Date().toISOString() }
  });
  return { success: true, message: 'Новелла восстановлена' };
}

async function setGoogleDriveTrashedDirect(fileId, trashed, options = {}) {
  if (options.setDriveTrashed) return options.setDriveTrashed(fileId, trashed, options);
  return googleJsonRequest(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,trashed&supportsAllDrives=true`,
    { ...options, method: 'PATCH', body: { trashed } }
  );
}

export async function restoreFromTrashDirect(data, user, options = {}) {
  if (!hasSitePermission(user, 'restore_from_trash')) {
    return { success: false, error: 'Нет прав на восстановление из корзины' };
  }
  const itemType = String(data.itemType || data.item_type || '');
  const itemId = Number(data.itemId ?? data.item_id);
  if (!Number.isFinite(itemId) || !['novel', 'chapter'].includes(itemType)) {
    return { success: false, error: 'Некорректный элемент корзины' };
  }
  if (itemType === 'novel') {
    return restoreNovelDirect({ novelId: itemId }, user, options);
  }

  const db = options.dbRequest || supabaseRestRequest;
  const rows = await db('chapters', {
    chapter_id: `eq.${itemId}`,
    select: '*',
    limit: 1
  }, options);
  const chapter = rows[0];
  if (!chapter || !chapter.is_deleted) return { success: false, error: 'Глава не найдена в корзине' };

  let driveRestored = false;
  try {
    if (chapter.file_id) {
      await setGoogleDriveTrashedDirect(chapter.file_id, false, options);
      driveRestored = true;
    }
    const updated = await db('chapters', { chapter_id: `eq.${itemId}` }, {
      ...options,
      method: 'PATCH',
      body: { is_deleted: false, deleted_at: null, updated_at: new Date().toISOString() }
    });
    const restoredChapter = updated[0] || { ...chapter, is_deleted: false };
    const warnings = [];
    const updateStats = options.updateNovelStats || updateNovelStatsDirect;
    const updateVolumes = options.updateNovelVolumeStructure || updateNovelVolumeStructureDirect;
    const syncContents = options.syncContents || updateContentsDocumentDirect;
    await Promise.all([
      updateStats(restoredChapter.novel_id, options),
      updateVolumes(restoredChapter.novel_id, options),
      syncContents(restoredChapter.novel_id, options)
    ]).catch(error => warnings.push(error.message));
    const active = sortChapterRows(await db('chapters', {
      novel_id: `eq.${Number(restoredChapter.novel_id)}`,
      is_deleted: 'eq.false',
      select: 'chapter_id',
      order: 'volume_order.asc,chapter_number.asc'
    }, options));
    const index = active.findIndex(row => Number(row.chapter_id) === itemId);
    const navigationIds = [
      active[index - 1]?.chapter_id,
      itemId,
      active[index + 1]?.chapter_id
    ].filter(Boolean);
    const syncNavigation = options.syncNavigation || syncChapterNavigationDirect;
    await syncNavigation(restoredChapter.novel_id, navigationIds, options)
      .then(result => {
        if (!result.success) warnings.push(...result.errors);
      })
      .catch(error => warnings.push(error.message));
    return {
      success: true,
      message: 'Глава восстановлена',
      warning: warnings.length ? warnings.join('; ') : undefined
    };
  } catch (error) {
    if (driveRestored && chapter.file_id) {
      await setGoogleDriveTrashedDirect(chapter.file_id, true, options).catch(() => {});
    }
    return failedOperation(error);
  }
}

export async function permanentDeleteNovelDirect(data, user, options = {}) {
  return deleteNovelDirect({
    novelId: data.novelId ?? data.novel_id,
    permanent: true
  }, user, options);
}

export async function permanentDeleteChapterDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const chapterId = Number(data.chapterId ?? data.chapter_id);
  if (!Number.isFinite(chapterId)) return { success: false, error: 'Не передан ID главы' };
  const rows = await db('chapters', {
    chapter_id: `eq.${chapterId}`,
    select: '*',
    limit: 1
  }, options);
  const chapter = rows[0];
  if (!chapter) return { success: false, error: 'Глава не найдена' };
  const novel = await getNovelIncludingDeletedDirect(chapter.novel_id, options);
  const isAdministrator = ['admin', 'owner'].includes(user.role) || String(user.user_id) === '0';
  const isCreator = novel && String(novel.creator_id) === String(user.user_id);
  if (!hasSitePermission(user, 'permanently_delete_chapter', true)) return { success: false, error: 'У вас нет прав на полное удаление этой главы' };
  if (!isAdministrator && (!isCreator || !chapter.is_deleted)) {
    return { success: false, error: 'У вас нет прав на полное удаление этой главы' };
  }
  if (!isAdministrator && !chapter.is_deleted) {
    return { success: false, error: 'Сначала переместите главу в корзину' };
  }

  try {
    if (chapter.file_id) await setGoogleDriveTrashedDirect(chapter.file_id, true, options);
    await db('chapters', { chapter_id: `eq.${chapterId}` }, { ...options, method: 'DELETE' });
    const warnings = [];
    if (chapter.novel_id) {
      const updateStats = options.updateNovelStats || updateNovelStatsDirect;
      const updateVolumes = options.updateNovelVolumeStructure || updateNovelVolumeStructureDirect;
      const syncContents = options.syncContents || updateContentsDocumentDirect;
      await Promise.all([
        updateStats(chapter.novel_id, options),
        updateVolumes(chapter.novel_id, options),
        syncContents(chapter.novel_id, options)
      ]).catch(error => warnings.push(error.message));
    }
    return {
      success: true,
      message: `Глава ${chapterId} полностью удалена`,
      warning: warnings.length ? warnings.join('; ') : undefined
    };
  } catch (error) {
    return failedOperation(error);
  }
}

export async function emptyTrashDirect(_data, user, options = {}) {
  if (!hasSitePermission(user, 'empty_trash')) {
    return { success: false, error: 'Нет прав на очистку корзины' };
  }
  const db = options.dbRequest || supabaseRestRequest;
  const [chapters, novels] = await Promise.all([
    db('chapters', { is_deleted: 'eq.true', select: 'chapter_id' }, options),
    db('novels', { is_deleted: 'eq.true', select: 'novel_id' }, options)
  ]);
  let deletedCount = 0;
  const errors = [];
  for (const chapter of chapters) {
    const result = await permanentDeleteChapterDirect({ chapterId: chapter.chapter_id }, user, options);
    if (result.success) deletedCount += 1;
    else errors.push(`Глава ${chapter.chapter_id}: ${result.error}`);
  }
  for (const novel of novels) {
    const result = await permanentDeleteNovelDirect({ novelId: novel.novel_id }, user, options);
    if (result.success) deletedCount += 1;
    else errors.push(`Новелла ${novel.novel_id}: ${result.error}`);
  }
  if (errors.length) {
    return {
      success: false,
      error: `Удалено: ${deletedCount}. Не удалось удалить: ${errors.length}. ${errors.join('; ')}`,
      deleted_count: deletedCount,
      errors
    };
  }
  return {
    success: true,
    message: `Корзина очищена. Удалено навсегда: ${deletedCount}`,
    deleted_count: deletedCount
  };
}

export async function grantPermissionDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const novelId = Number(data.novelId ?? data.novel_id);
  const targetUserId = Number(data.targetUserId ?? data.target_user_id);
  const permission = String(data.permission || '');
  if (!Number.isFinite(novelId) || !Number.isFinite(targetUserId)) {
    return { success: false, error: 'Некорректные данные доступа' };
  }
  if (!['read', 'edit', 'translate'].includes(permission)) {
    return { success: false, error: 'Право должно быть read, edit или translate' };
  }
  const novel = await getNovelIncludingDeletedDirect(novelId, options);
  if (!novel || novel.is_deleted) return { success: false, error: 'Новелла не найдена' };
  if (!canActOnNovel(user, 'grant_novel_permissions', canManageNovelDirect(novel, user))) {
    return { success: false, error: 'Нет прав на управление доступом' };
  }
  if (String(novel.creator_id) === String(targetUserId)) {
    return { success: false, error: 'Создатель уже имеет полный доступ к новелле' };
  }
  const target = await db('users', {
    user_id: `eq.${targetUserId}`,
    select: 'user_id',
    limit: 1
  }, options);
  if (!target.length) return { success: false, error: 'Пользователь не найден' };
  const payload = {
    novel_id: novelId,
    user_id: targetUserId,
    permission,
    granted_at: new Date().toISOString()
  };
  const updated = await db('novel_permissions', {
    novel_id: `eq.${novelId}`,
    user_id: `eq.${targetUserId}`
  }, { ...options, method: 'PATCH', body: payload });
  if (!updated.length) {
    await db('novel_permissions', {}, { ...options, method: 'POST', body: payload });
  }
  return { success: true, message: `Права «${permission}» выданы` };
}

export async function revokePermissionDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const novelId = Number(data.novelId ?? data.novel_id);
  const targetUserId = Number(data.targetUserId ?? data.target_user_id);
  if (!Number.isFinite(novelId) || !Number.isFinite(targetUserId)) {
    return { success: false, error: 'Некорректные данные доступа' };
  }
  const novel = await getNovelIncludingDeletedDirect(novelId, options);
  if (!canActOnNovel(user, 'revoke_novel_permissions', canManageNovelDirect(novel, user))) {
    return { success: false, error: 'Нет прав на управление доступом' };
  }
  await db('novel_permissions', {
    novel_id: `eq.${novelId}`,
    user_id: `eq.${targetUserId}`
  }, { ...options, method: 'DELETE' });
  return { success: true, message: 'Права отозваны' };
}

export async function createAuthorSubmissionDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  if (!hasSitePermission(user, 'submit_author')) return { success: false, error: 'Отправка заявок для этого аккаунта недоступна' };
  const db = options.dbRequest || supabaseRestRequest;
  const name = String(data.name || '').trim();
  const bio = String(data.bio || '').trim();
  const rawAliases = Array.isArray(data.aliases)
    ? data.aliases
    : String(data.aliases || '').split(/\r?\n|,|;/);
  const aliases = [...new Map(rawAliases
    .map(alias => String(alias || '').trim())
    .filter(Boolean)
    .map(alias => [alias.toLocaleLowerCase(), alias])).values()];
  if (!name) return { success: false, error: 'Укажите основное имя автора' };
  if (name.length > 200) return { success: false, error: 'Имя автора слишком длинное' };
  if (aliases.length > 30) return { success: false, error: 'Можно указать не более 30 альтернативных имён' };
  if (bio.length > 3000) return { success: false, error: 'Краткая информация слишком длинная' };

  const existingAuthors = await db('authors', {
    name: literalTagFilter(name),
    select: 'author_id,name',
    limit: 1
  }, options);
  if (existingAuthors.length) {
    return { success: false, error: `Автор «${existingAuthors[0].name}» уже существует` };
  }
  const existingSubmissions = await db('submissions', {
    submission_type: 'eq.author',
    status: 'eq.pending',
    created_by: `eq.${user.user_id}`,
    title: literalTagFilter(name),
    select: 'submission_id',
    limit: 1
  }, options);
  if (existingSubmissions.length) {
    return { success: false, error: 'Вы уже отправляли заявку на этого автора' };
  }
  const created = await db('submissions', {}, {
    ...options,
    method: 'POST',
    body: {
      submission_type: 'author',
      title: name,
      body: bio,
      payload: { aliases },
      status: 'pending',
      created_by: user.user_id
    }
  });
  if (!created[0]?.submission_id) throw new Error('База не вернула созданную заявку');
  return {
    success: true,
    submission_id: created[0].submission_id,
    message: 'Заявка отправлена на модерацию'
  };
}

function extractGoogleDriveFileId(url) {
  const value = String(url || '');
  const driveMatch = /googleusercontent\.com\/d\/([^/?#]+)/i.exec(value);
  if (driveMatch) return driveMatch[1];
  const legacyMatch = /picture\/0([^/?#]+)/i.exec(value);
  return legacyMatch ? legacyMatch[1] : '';
}

export async function uploadAvatarDirect(data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const image = parseNovelCoverDataUrl(data.avatar_base64);
  const currentRows = await db('users', {
    user_id: `eq.${user.user_id}`,
    select: 'avatar_url',
    limit: 1
  }, options);
  if (!currentRows.length) return { success: false, error: 'Пользователь не найден' };
  const usersFolderId = String(
    options.usersFolderId || process.env.GOOGLE_DRIVE_USERS_FOLDER_ID || GOOGLE_DRIVE_USERS_FOLDER_ID
  );
  const avatarsFolder = await getOrCreateGoogleDriveFolder(usersFolderId, 'Avatars', options);
  const extension = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp'
  }[image.mimeType];
  const uploaded = await uploadGoogleDriveFileDirect({
    parentId: avatarsFolder.id,
    name: `avatar_${user.user_id}_${Date.now()}.${extension}`,
    mimeType: image.mimeType,
    bytes: image.bytes
  }, options);
  const avatarUrl = `https://lh3.googleusercontent.com/d/${uploaded.id}`;
  try {
    const updated = await db('users', { user_id: `eq.${user.user_id}` }, {
      ...options,
      method: 'PATCH',
      body: { avatar_url: avatarUrl }
    });
    if (!updated.length) throw new Error('Не удалось обновить профиль');
  } catch (error) {
    await setGoogleDriveTrashedDirect(uploaded.id, true, options).catch(() => {});
    return failedOperation(error);
  }
  const oldFileId = extractGoogleDriveFileId(currentRows[0].avatar_url);
  if (oldFileId && oldFileId !== uploaded.id) {
    await setGoogleDriveTrashedDirect(oldFileId, true, options).catch(() => {});
  }
  return { success: true, avatar_url: avatarUrl };
}

export async function deleteAvatarDirect(_data, user, options = {}) {
  const authError = requireSignedInUser(user);
  if (authError) return authError;
  const db = options.dbRequest || supabaseRestRequest;
  const currentRows = await db('users', {
    user_id: `eq.${user.user_id}`,
    select: 'avatar_url',
    limit: 1
  }, options);
  if (!currentRows.length) return { success: false, error: 'Пользователь не найден' };
  const oldFileId = extractGoogleDriveFileId(currentRows[0].avatar_url);
  let fileTrashed = false;
  try {
    if (oldFileId) {
      await setGoogleDriveTrashedDirect(oldFileId, true, options);
      fileTrashed = true;
    }
    const updated = await db('users', { user_id: `eq.${user.user_id}` }, {
      ...options,
      method: 'PATCH',
      body: { avatar_url: null }
    });
    if (!updated.length) throw new Error('Не удалось обновить профиль');
    return { success: true };
  } catch (error) {
    if (fileTrashed && oldFileId) {
      await setGoogleDriveTrashedDirect(oldFileId, false, options).catch(() => {});
    }
    return failedOperation(error);
  }
}

async function setSettingDirect(key, value, options = {}) {
  const db = options.dbRequest || supabaseRestRequest;
  const updated = await db('settings', { key: `eq.${key}` }, {
    ...options,
    method: 'PATCH',
    body: { value }
  });
  if (!updated.length) {
    await db('settings', {}, { ...options, method: 'POST', body: { key, value } });
  }
}

export async function updateUserRoleDirect(data, user, options = {}) {
  const accessError = requireAdministrator(user, true);
  if (accessError) return accessError;
  const db = options.dbRequest || supabaseRestRequest;
  const userId = Number(data.user_id ?? data.userId);
  const newRole = String(data.new_role ?? data.newRole ?? '');
  if (!Number.isFinite(userId)) return { success: false, error: 'Пользователь не найден' };
  if (String(userId) === '0') return { success: false, error: 'Нельзя изменить роль владельца' };
  if (!['reader', 'creator', 'moderator', 'admin'].includes(newRole)) {
    return { success: false, error: 'Несуществующая роль' };
  }
  const updated = await db('users', { user_id: `eq.${userId}` }, {
    ...options,
    method: 'PATCH',
    body: { role: newRole }
  });
  if (!updated.length) return { success: false, error: 'Пользователь не найден' };
  return { success: true, message: `Роль пользователя обновлена на ${newRole}` };
}

export async function setUserBlockedDirect(data, user, blocked, options = {}) {
  const accessError = requireSitePermission(user, blocked ? 'block_user' : 'unblock_user');
  if (accessError) return accessError;
  const db = options.dbRequest || supabaseRestRequest;
  const userId = Number(data.user_id ?? data.userId);
  if (!Number.isFinite(userId)) return { success: false, error: 'Пользователь не найден' };
  if (String(userId) === String(user.user_id)) {
    return { success: false, error: 'Нельзя заблокировать собственную учётную запись' };
  }

  const rows = await db('users', {
    user_id: `eq.${userId}`,
    select: 'user_id,username,role,is_banned',
    limit: 1
  }, options);
  const target = rows[0];
  if (!target) return { success: false, error: 'Пользователь не найден' };
  if (target.role === 'owner' || String(target.user_id) === '0') {
    return { success: false, error: 'Нельзя заблокировать владельца сайта' };
  }
  if (target.role === 'admin' && user.role !== 'owner' && String(user.user_id) !== '0') {
    return { success: false, error: 'Заблокировать администратора может только владелец' };
  }

  const updated = await db('users', { user_id: `eq.${userId}` }, {
    ...options,
    method: 'PATCH',
    body: { is_banned: Boolean(blocked) }
  });
  if (!updated.length) return { success: false, error: 'Пользователь не найден' };

  if (blocked) {
    await db('sessions', { user_id: `eq.${userId}` }, {
      ...options,
      method: 'DELETE'
    });
  }
  return {
    success: true,
    is_banned: Boolean(blocked),
    message: blocked
      ? 'Пользователь заблокирован и выведен из аккаунта'
      : 'Пользователь разблокирован'
  };
}

export async function deleteUserDirect(data, user, options = {}) {
  const accessError = requireAdministrator(user, true);
  if (accessError) return accessError;
  const db = options.dbRequest || supabaseRestRequest;
  const userId = Number(data.user_id ?? data.userId);
  if (!Number.isFinite(userId)) return { success: false, error: 'Пользователь не найден' };
  if (String(userId) === String(user.user_id)) {
    return { success: false, error: 'Нельзя удалить собственную учётную запись' };
  }

  const rows = await db('users', {
    user_id: `eq.${userId}`,
    select: 'user_id,username,role,avatar_url',
    limit: 1
  }, options);
  const target = rows[0];
  if (!target) return { success: false, error: 'Пользователь не найден' };
  if (target.role === 'owner' || String(target.user_id) === '0') {
    return { success: false, error: 'Нельзя удалить владельца сайта' };
  }

  const ownerId = Number(user.user_id);
  let avatarFileId = '';
  let avatarTrashed = false;
  try {
    await db('novels', { owner_id: `eq.${userId}` }, {
      ...options,
      method: 'PATCH',
      body: { owner_id: ownerId, updated_at: new Date().toISOString() }
    });
    await db('novels', { creator_id: `eq.${userId}` }, {
      ...options,
      method: 'PATCH',
      body: { creator_id: ownerId, updated_at: new Date().toISOString() }
    });

    await Promise.all([
      db('sessions', { user_id: `eq.${userId}` }, { ...options, method: 'DELETE' }),
      db('reading_lists', { user_id: `eq.${userId}` }, { ...options, method: 'DELETE' }),
      db('reading_progress', { user_id: `eq.${userId}` }, { ...options, method: 'DELETE' }),
      db('novel_permissions', { user_id: `eq.${userId}` }, { ...options, method: 'DELETE' }),
      db('comments', { user_id: `eq.${userId}` }, { ...options, method: 'DELETE' }),
      db('submissions', { created_by: `eq.${userId}` }, { ...options, method: 'DELETE' })
    ]);
    await db('submissions', { reviewed_by: `eq.${userId}` }, {
      ...options,
      method: 'PATCH',
      body: { reviewed_by: null }
    });

    avatarFileId = extractGoogleDriveFileId(target.avatar_url);
    if (avatarFileId) {
      await setGoogleDriveTrashedDirect(avatarFileId, true, options);
      avatarTrashed = true;
    }

    const deleted = await db('users', { user_id: `eq.${userId}` }, {
      ...options,
      method: 'DELETE'
    });
    if (!deleted.length) throw new Error('Пользователь не найден');
    return {
      success: true,
      message: 'Пользователь и его личные данные удалены. Новеллы переданы владельцу сайта'
    };
  } catch (error) {
    if (avatarTrashed && avatarFileId) {
      await setGoogleDriveTrashedDirect(avatarFileId, false, options).catch(() => {});
    }
    return failedOperation(error, `Не удалось полностью удалить пользователя: ${error.message}`);
  }
}

export async function setRoleThemeDirect(data, user, options = {}) {
  const accessError = requireSitePermission(user, 'change_role_theme');
  if (accessError) return accessError;
  const theme = String(data.theme || '').trim();
  if (!theme || theme.length > 50) return { success: false, error: 'Некорректная тема ролей' };
  await setSettingDirect('roleTheme', theme, options);
  return { success: true, message: `Тема изменена на ${theme}` };
}

export async function setNovelDetailsLayoutDirect(data, user, options = {}) {
  const accessError = requireSitePermission(user, 'change_novel_layout');
  if (accessError) return accessError;
  const layout = String(data.layout || '').trim();
  if (!['adaptive', 'fixed'].includes(layout)) {
    return { success: false, error: 'Некорректный режим страницы новеллы' };
  }
  await setSettingDirect('novelDetailsLayout', layout, options);
  return { success: true, layout, message: 'Макет страницы новеллы сохранён' };
}

export async function setGlobalLimitsDirect(data, user, options = {}) {
  const accessError = requireAdministrator(user, true);
  if (accessError) return accessError;
  const personal = Number.parseInt(data.personalLimit, 10);
  const community = Number.parseInt(data.communityLimit, 10);
  if (!Number.isInteger(personal) || personal < 0 || !Number.isInteger(community) || community < 0) {
    return { success: false, error: 'Лимиты должны быть неотрицательными целыми числами' };
  }
  await Promise.all([
    setSettingDirect('global_limit_personal', personal, options),
    setSettingDirect('global_limit_community', community, options)
  ]);
  return { success: true, message: 'Глобальные лимиты сохранены' };
}

function normalizeTagName(value) {
  return typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
}

function literalTagFilter(name) {
  return `ilike.${name.replace(/[\\%_*]/g, '\\$&')}`;
}

async function findTagByName(name, options) {
  const db = options.dbRequest || supabaseRestRequest;
  const rows = await db('tags', { name: literalTagFilter(name), select: 'tag_id,name,is_active', limit: 1 }, options);
  return rows[0];
}

async function insertTag(name, description, options) {
  const db = options.dbRequest || supabaseRestRequest;
  const created = await db('tags', {}, { ...options, method: 'POST', body: { name, description, is_active: true } });
  return created[0];
}

export async function addTagDirect(data, user, options = {}) {
  const accessError = requireSitePermission(user, 'create_tag');
  if (accessError) return accessError;
  const name = normalizeTagName(data.name);
  const description = String(data.description || '').trim();
  if (!name || name.length > 80) return { success: false, error: 'Введите название тега до 80 символов' };
  if (await findTagByName(name, options)) return { success: false, error: `Тег «${name}» уже существует` };
  const created = await insertTag(name, description, options);
  if (!created?.tag_id) return { success: false, error: 'Не удалось создать тег' };
  return { success: true, tag_id: created.tag_id, name: created.name || name };
}

export async function createTagSubmissionDirect(data, user, options = {}) {
  const accessError = requireSitePermission(user, 'submit_tag');
  if (accessError) return accessError;
  const name = normalizeTagName(data.name);
  if (!name || name.length > 80) return { success: false, error: 'Введите название тега до 80 символов' };
  const db = options.dbRequest || supabaseRestRequest;
  if (await findTagByName(name, options)) return { success: false, error: `Тег «${name}» уже существует` };
  const duplicates = await db('submissions', {
    submission_type: 'eq.tag', status: 'eq.pending', created_by: `eq.${user.user_id}`,
    title: literalTagFilter(name), select: 'submission_id', limit: 1
  }, options);
  if (duplicates.length) return { success: true, submission_id: duplicates[0].submission_id };
  const rows = await db('submissions', {}, {
    ...options,
    method: 'POST',
    body: { submission_type: 'tag', title: name, body: '', payload: {}, status: 'pending', created_by: user.user_id }
  });
  if (!rows[0]?.submission_id) return { success: false, error: 'Не удалось отправить заявку' };
  return { success: true, submission_id: rows[0].submission_id };
}

export async function reviewTagSubmissionDirect(data, user, options = {}) {
  const accessError = requireSitePermission(user, 'review_tag_submissions') || requireSitePermission(user, 'view_submissions');
  if (accessError) return accessError;
  const id = String(data.submission_id ?? '');
  const decision = data.decision;
  if (!/^[1-9]\d{0,18}$/.test(id) || !['approved', 'rejected'].includes(decision)) {
    return { success: false, error: 'Некорректное решение по заявке' };
  }
  const db = options.dbRequest || supabaseRestRequest;
  const query = { submission_id: `eq.${id}`, submission_type: 'eq.tag', status: 'eq.pending' };
  const [submission] = await db('submissions', { ...query, select: 'title', limit: 1 }, options);
  if (!submission) return { success: false, error: 'Заявка уже обработана или не найдена' };
  let tag;
  if (decision === 'approved') {
    const name = normalizeTagName(submission.title);
    if (!name || name.length > 80) return { success: false, error: 'Название тега некорректно' };
    tag = await findTagByName(name, options);
    if (tag?.is_active === false) return { success: false, error: 'Тег уже существует и скрыт' };
    if (!tag) {
      try {
        tag = await insertTag(name, '', options);
      } catch (error) {
        tag = await findTagByName(name, options);
        if (!tag || tag.is_active === false) throw error;
      }
    }
    if (!tag?.tag_id) return { success: false, error: 'Не удалось создать тег' };
  }
  const now = new Date().toISOString();
  const updated = await db('submissions', query, {
    ...options, method: 'PATCH', body: {
      status: decision, reviewed_by: user.user_id, reviewed_at: now, updated_at: now,
      ...(tag && { result_entity_type: 'tag', result_entity_id: String(tag.tag_id) })
    }
  });
  return updated.length ? { success: true } : { success: false, error: 'Заявка уже обработана' };
}

export async function updateTagDirect(data, user, options = {}) {
  const accessError = requireSitePermission(user, 'edit_tag');
  if (accessError) return accessError;
  const db = options.dbRequest || supabaseRestRequest;
  const tagId = Number(data.id ?? data.tag_id);
  const name = String(data.name || '').trim();
  const description = String(data.description || '').trim();
  if (!Number.isFinite(tagId) || !name) return { success: false, error: 'Некорректные данные тега' };
  const duplicates = await db('tags', {
    name: `ilike.${name}`,
    tag_id: `neq.${tagId}`,
    select: 'tag_id',
    limit: 1
  }, options);
  if (duplicates.length) return { success: false, error: `Тег «${name}» уже существует` };
  const updated = await db('tags', { tag_id: `eq.${tagId}` }, {
    ...options,
    method: 'PATCH',
    body: { name, description }
  });
  return updated.length ? { success: true } : { success: false, error: 'Тег не найден' };
}

export async function deleteTagDirect(data, user, options = {}) {
  const accessError = requireSitePermission(user, 'delete_tag');
  if (accessError) return accessError;
  const db = options.dbRequest || supabaseRestRequest;
  const tagId = Number(data.id ?? data.tag_id);
  if (!Number.isFinite(tagId)) return { success: false, error: 'Тег не найден' };
  const updated = await db('tags', { tag_id: `eq.${tagId}` }, {
    ...options,
    method: 'PATCH',
    body: { is_active: false }
  });
  return updated.length
    ? { success: true, message: 'Тег деактивирован' }
    : { success: false, error: 'Тег не найден' };
}

async function setAuthorPinyinDirect(data, user, options) {
  const accessError = requireAuthorPermission(user, 'edit_author_profile');
  if (accessError) return accessError;
  const authorId = Number(data.author_id);
  if (!Number.isSafeInteger(authorId) || authorId <= 0) return { success: false, error: 'Автор не найден' };
  if (typeof data.pinyin !== 'string') return { success: false, error: 'Укажите пиньинь' };
  const spelling = normalizeAuthorPinyin(data.pinyin);
  if (spelling === undefined) {
    return { success: false, error: 'Введите пиньинь латиницей, с тонами или без них' };
  }
  const db = options.dbRequest || supabaseRestRequest;
  const rows = await db('authors', { author_id: `eq.${authorId}` }, {
    ...options,
    method: 'PATCH',
    body: { pinyin: spelling || null }
  });
  return rows.length ? { success: true, author: mapAuthor(rows[0]) } : { success: false, error: 'Автор не найден' };
}

function normalizeAuthorPinyin(value) {
  const spelling = String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  return spelling.length <= 200 && (!spelling || /^\p{Script=Latin}[\p{Script=Latin}\p{M} '’·-]*$/u.test(spelling))
    ? spelling : undefined;
}

function mapAuthorProfile(row) {
  return { ...mapAuthor(row), avatar_url: row.avatar_url || '', bio: row.bio || '', official_url: row.official_url || '',
    pinyin_override: row.pinyin || '', profile_edit_available: Object.hasOwn(row, 'official_url') };
}

async function updateAuthorProfileDirect(data, user, options) {
  const accessError = requireAuthorPermission(user, 'edit_author_profile');
  if (accessError) return accessError;
  const id = String(data.author_id ?? '');
  const name = String(data.name ?? '').trim();
  const aliases = String(data.aliases ?? '').trim();
  const bio = String(data.bio ?? '').trim();
  const officialUrl = String(data.official_url ?? '').trim();
  const spelling = normalizeAuthorPinyin(data.pinyin);
  if (!/^\d{1,19}$/.test(id) || !name || name.length > 200 || aliases.length > 2000 || bio.length > 3000) {
    return { success: false, error: 'Проверьте имя, псевдонимы и описание автора' };
  }
  if (spelling === undefined) return { success: false, error: 'Введите пиньинь латиницей, с тонами или без них' };
  if (officialUrl) {
    let parsed;
    try { parsed = new URL(officialUrl); } catch { /* invalid URL */ }
    if (!parsed || !['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password || officialUrl.length > 2048) {
      return { success: false, error: 'Укажите ссылку на официальную страницу в формате https://…' };
    }
  }
  const db = options.dbRequest || supabaseRestRequest;
  const query = { author_id: `eq.${id}` };
  const [current] = await db('authors', { ...query, select: '*', limit: 1 }, options);
  if (!current) return { success: false, error: 'Автор не найден' };
  if (!Object.hasOwn(current, 'official_url')) return { success: false, error: 'Сохранение станет доступно после обновления базы данных' };
  if (name !== current.name) {
    const duplicate = await db('authors', { name: `eq.${name}`, author_id: `neq.${id}`, select: 'author_id', limit: 1 }, options);
    if (duplicate.length) return { success: false, error: 'Автор с таким именем уже существует' };
  }
  const body = { name, aliases, bio, pinyin: spelling || null, official_url: officialUrl || null };
  let uploaded;
  try {
    if (data.avatar_base64) {
      const image = parseNovelCoverDataUrl(data.avatar_base64);
      if (image.bytes.length > 2 * 1024 * 1024) return { success: false, error: 'Аватар должен быть не больше 2 МБ после обработки' };
      const parent = options.usersFolderId || process.env.GOOGLE_DRIVE_USERS_FOLDER_ID || GOOGLE_DRIVE_USERS_FOLDER_ID;
      const folder = await getOrCreateGoogleDriveFolder(parent, 'Author portraits', options);
      const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' }[image.mimeType];
      uploaded = await uploadGoogleDriveFileDirect({ parentId: folder.id, name: `author_${id}_${Date.now()}.${extension}`, ...image }, options);
      body.avatar_url = `https://lh3.googleusercontent.com/d/${uploaded.id}`;
    } else if (data.remove_avatar === true) {
      body.avatar_url = null;
    }
    const [updated] = await db('authors', query, { ...options, method: 'PATCH', body });
    if (!updated) throw new Error('Не удалось обновить сведения об авторе');
    return { success: true, author: mapAuthorProfile(updated) };
  } catch (error) {
    if (uploaded) await setGoogleDriveTrashedDirect(uploaded.id, true, options).catch(() => {});
    throw error;
  }
}

async function getAuthorSeriesDirect(data, user, options) {
  const id = String(data.author_id ?? '');
  if (!/^\d{1,19}$/.test(id)) return { success: false, error: 'Автор не найден' };
  const db = options.dbRequest || supabaseRestRequest;
  let row;
  try {
    [row] = await db('author_series', { author_id: `eq.${id}`, select: 'series', limit: 1 }, options);
  } catch (error) {
    if (/PGRST205|42P01/.test(error.message)) return { success: true, available: false, series: [] };
    throw error;
  }
  const series = row?.series || [];
  if (hasSitePermission(user, 'view_nonpublic_novels')) return { success: true, series };
  const publicIds = await findAuthorSeriesNovelIds(id, series, options, true);
  return {
    success: true,
    series: filterPublicAuthorSeries(series, publicIds),
    ...(canEditAuthor(user, 'edit_author_series') && {
      editor_series: series.filter(item => isPublicAuthorSeries(item, publicIds)), public_only: true
    })
  };
}

function isPublicAuthorSeries(item, publicIds) {
  return item.novel_ids.every(id => publicIds.has(String(id)));
}

function filterPublicAuthorSeries(series, publicIds) {
  return series.map(item => ({ ...item, novel_ids: item.novel_ids.filter(id => publicIds.has(String(id))) })).filter(item => item.novel_ids.length);
}

async function findAuthorSeriesNovelIds(authorId, series, options, publicOnly = false) {
  const ids = [...new Set(series.flatMap(item => item.novel_ids).map(String))];
  if (!ids.length) return new Set();
  const db = options.dbRequest || supabaseRestRequest;
  const rows = await db('novel_authors', {
    author_id: `eq.${authorId}`, novel_id: `in.(${ids.join(',')})`,
    select: 'novel_id,novels!inner(novel_id)', 'novels.is_deleted': 'eq.false',
    ...(publicOnly ? { 'novels.access_type': 'eq.public' } : {})
  }, options);
  return new Set(rows.map(row => String(row.novel_id)));
}

async function saveAuthorSeriesDirect(data, user, options) {
  const accessError = requireAuthorPermission(user, 'edit_author_series');
  if (accessError) return accessError;
  const id = String(data.author_id ?? '');
  if (!/^\d{1,19}$/.test(id) || !Array.isArray(data.series) || data.series.length > 30) {
    return { success: false, error: 'У автора может быть не больше 30 серий' };
  }
  const series = data.series.map(item => ({
    name: String(item?.name ?? '').trim(),
    novel_ids: Array.isArray(item?.novel_ids) ? item.novel_ids.map(String) : []
  }));
  const names = new Set(series.map(item => item.name.toLowerCase()));
  if (names.size !== series.length || series.some(item => !item.name || item.name.length > 150 ||
      !item.novel_ids.length || item.novel_ids.length > 100 || new Set(item.novel_ids).size !== item.novel_ids.length ||
      item.novel_ids.some(novelId => !/^\d{1,19}$/.test(novelId))) || new Set(series.flatMap(item => item.novel_ids)).size > 200) {
    return { success: false, error: 'У каждой серии должны быть уникальное название и список новелл без повторов' };
  }
  const publicOnly = !hasSitePermission(user, 'view_nonpublic_novels');
  const linked = await findAuthorSeriesNovelIds(id, series, options, publicOnly);
  if (series.some(item => item.novel_ids.some(novelId => !linked.has(novelId)))) {
    return { success: false, error: publicOnly ? 'В серию можно включать только публичные новеллы этого автора' : 'В серию можно включать только действующие новеллы этого автора' };
  }
  const db = options.dbRequest || supabaseRestRequest;
  try {
    if (publicOnly) {
      const [current] = await db('author_series', { author_id: `eq.${id}`, select: 'series', limit: 1 }, options);
      const existing = current?.series || [];
      const publicIds = await findAuthorSeriesNovelIds(id, existing, options, true);
      // Preserve series containing unavailable novels without exposing them in the editor.
      let next = 0;
      const storedSeries = existing.flatMap(item => {
        if (!isPublicAuthorSeries(item, publicIds)) return [item];
        return next < series.length ? [series[next++]] : [];
      });
      storedSeries.push(...series.slice(next));
      const storedNames = new Set(storedSeries.map(item => item.name.toLowerCase()));
      if (storedSeries.length > 30 || storedNames.size !== storedSeries.length ||
          new Set(storedSeries.flatMap(item => item.novel_ids).map(String)).size > 200) {
        return { success: false, error: 'Название серии занято или достигнут лимит серий и новелл автора' };
      }
      const visibleSeries = filterPublicAuthorSeries(storedSeries, new Set([...publicIds, ...linked]));
      await storeAuthorSeries(db, id, storedSeries, options);
      return { success: true, series: visibleSeries, editor_series: series, public_only: true };
    }
    await storeAuthorSeries(db, id, series, options);
  } catch (error) {
    if (/PGRST205|42P01/.test(error.message)) return { success: false, error: 'Сохранение серий станет доступно после обновления базы данных' };
    throw error;
  }
  return { success: true, series };
}

function storeAuthorSeries(db, id, series, options) {
  return db('author_series', { on_conflict: 'author_id' }, { ...options, method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal', body: { author_id: id, series } });
}

export async function handleDirectMutation(action, data = {}, options = {}) {
  if (ACCOUNT_LINK_ACTIONS.has(action)) return handleAccountLinkAction(action, data, { ...options, dbRequest: options.dbRequest || supabaseRestRequest, publicSessionUser });
  if (TELEGRAM_AUTH_ACTIONS.has(action)) return handleTelegramAuthAction(action, data, { ...options, dbRequest: options.dbRequest || supabaseRestRequest, publicSessionUser });
  if (action === 'loginWithEmail') return loginWithEmailDirect(data, options);
  if (action === 'registerWithEmail') return registerWithEmailDirect(data, options);
  if (ACCOUNT_EMAIL_ACTIONS.has(action)) return handleAccountEmailAction(action, data, { ...options, dbRequest: options.dbRequest || supabaseRestRequest });
  if (action === 'logout') return logoutDirect(data, options);

  const user = await resolveSessionUser(data, {
    ...options,
    withPermissions: action !== 'saveTranslationPlan',
    recordActivity: action === 'markChapterRead'
  });
  if (action === 'saveTranslationPlan') return saveTranslationPlan(data, user, options.dbRequest || supabaseRestRequest, options);
  if (action === 'saveHomeEditorial') return saveHomeEditorialDirect(data, user, options);
  if (action === 'updateHeaderBranding') {
    const blocked = requireSitePermission(user, 'access_admin') || requireSitePermission(user, 'view_site_branding') || requireSitePermission(user, 'manage_site_branding');
    if (blocked) return blocked;
    const db = options.dbRequest || supabaseRestRequest;
    return data.command?.startsWith?.('pair-') ? updateBrandPair(data, db, options) : updateBrandSlot(data, db, options);
  }
  if (action === 'createNovel') return createNovelDirect(data, user, options);
  if (action === 'updateNovel') return updateNovelDirect(data, user, options);
  if (action === 'setNovelVisibility') return setNovelVisibilityDirect(data, user, options);
  if (action === 'deleteNovel') return deleteNovelDirect(data, user, options);
  if (action === 'restoreNovel') return restoreNovelDirect(data, user, options);
  if (action === 'restoreFromTrash') return restoreFromTrashDirect(data, user, options);
  if (action === 'permanentDeleteNovel') return permanentDeleteNovelDirect(data, user, options);
  if (action === 'permanentDeleteChapter') return permanentDeleteChapterDirect(data, user, options);
  if (action === 'emptyTrash') return emptyTrashDirect(data, user, options);
  if (action === 'grantPermission') return grantPermissionDirect(data, user, options);
  if (action === 'revokePermission') return revokePermissionDirect(data, user, options);
  if (action === 'createAuthorSubmission') return createAuthorSubmissionDirect(data, user, options);
  if (action === 'createTagSubmission') return createTagSubmissionDirect(data, user, options);
  if (action === 'reviewSubmission') return submissionReviewDirect(action,data,user,options);
  if (action === 'reviewTagSubmission') return reviewTagSubmissionDirect(data, user, options);
  if (['submitGlossaryRequest','decideGlossaryRequest'].includes(action)) return glossaryRequestDirect(action, data, user, options);
  if (action === 'saveCommonGlossaryTerm') return saveCommonGlossaryTermDirect(data, user, options);
  if (['addNovelGlossaryTerm', 'updateNovelGlossaryTerm', 'deleteNovelGlossaryTerm'].includes(action)) {
    return changeNovelGlossaryTermDirect(action, data, user, options);
  }
  if (action === 'uploadNovelGalleryImage') return uploadNovelGalleryImageDirect(data, user, options);
  if (action === 'saveCommonGlossaryTopic') return saveCommonGlossaryTopicDirect(data, user, options);
  if (action === 'deleteCommonGlossaryTopic') return deleteCommonGlossaryTopicDirect(data, user, options);
  if (action === 'deleteCommonGlossaryTerm') return deleteCommonGlossaryTermDirect(data, user, options);
  if (action === 'setAuthorPinyin') return setAuthorPinyinDirect(data, user, options);
  if (action === 'updateAuthorProfile') return updateAuthorProfileDirect(data, user, options);
  if (action === 'saveAuthorSeries') return saveAuthorSeriesDirect(data, user, options);
  if (action === 'setUserPermissionOverrides') return getOrSetUserPermissionOverrides(data, user, options, true);
  if (action === 'uploadAvatar') return uploadAvatarDirect(data, user, options);
  if (action === 'deleteAvatar') return deleteAvatarDirect(data, user, options);
  if (action === 'updateUserRole') return updateUserRoleDirect(data, user, options);
  if (action === 'blockUser') return setUserBlockedDirect(data, user, true, options);
  if (action === 'unblockUser') return setUserBlockedDirect(data, user, false, options);
  if (action === 'deleteUser') return deleteUserDirect(data, user, options);
  if (action === 'setRoleTheme') return setRoleThemeDirect(data, user, options);
  if (action === 'setNovelDetailsLayout') return setNovelDetailsLayoutDirect(data, user, options);
  if (action === 'setGlobalLimits') return setGlobalLimitsDirect(data, user, options);
  if (action === 'addTag') return addTagDirect(data, user, options);
  if (action === 'updateTag') return updateTagDirect(data, user, options);
  if (action === 'deleteTag') return deleteTagDirect(data, user, options);
  if (action === 'addChapter') return addChapterDirect(data, user, options);
  if (action === 'updateChapter') return updateChapterDirect(data, user, options);
  if (action === 'deleteChapter') return deleteChapterDirect(data, user, options);
  if (action === 'deleteChaptersBulk') return deleteChaptersBulkDirect(data, user, options);
  if (action === 'addToReadingList') return addToReadingListDirect(data, user, options);
  if (action === 'removeFromReadingList') return removeFromReadingListDirect(data, user, options);
  if (action === 'setNovelChapterSubscription') return setNovelChapterSubscriptionDirect(data, user, options);
  if (action === 'markNotificationRead') return markNotificationReadDirect(data, user, options);
  if (action === 'markAllNotificationsRead') return markAllNotificationsReadDirect(data, user, options);
  if (action === 'deleteNotification') return deleteNotificationDirect(data, user, options);
  if (action === 'updateNotificationShelfSetting') {
    return updateNotificationShelfSettingDirect(data, user, options);
  }
  if (action === 'updateProfileBio') return updateProfileBioDirect(data, user, options);
  if (action === 'updateProfilePreferences') {
    return updateProfilePreferencesDirect(data, user, options);
  }
  if (action === 'touchPresence') return touchPresenceDirect(user, options);
  if (action === 'updateReadingProgress' || action === 'markChapterRead') {
    return updateReadingProgressDirectMutation(data, user, options);
  }
  if (action === 'markChapterUnread') return markChapterUnreadDirect(data, user, options);
  return { success: false, error: 'Это изменение ещё не перенесено на новый сервер' };
}

async function getNovelPermissionDirect(novel, user, options) {
  const rows = await supabaseRestRequest('novel_permissions', {
    user_id: `eq.${user.user_id}`,
    novel_id: `eq.${novel.novel_id}`,
    select: 'permission',
    limit: 1
  }, options);
  return rows[0]?.permission ?? null;
}

async function canReadNovel(novel, requestedId, user, options = {}, permissionRequest) {
  if (!novel || novel.deleted_at || novel.is_deleted === true) return false;
  if (!hasSitePermission(user, 'read_novel', true)) return false;
  const hasUser = user && user.user_id !== null && user.user_id !== undefined;
  if (hasUser && String(novel.creator_id) === String(user.user_id)) return true;
  if (hasUser && hasSitePermission(user, 'view_nonpublic_novels')) return true;
  if (novel.access_type === 'public') return true;

  if (hasUser) {
    const [permission, shelves] = await Promise.all([
      permissionRequest ?? getNovelPermissionDirect(novel, user, options),
      supabaseRestRequest('reading_lists', {
        user_id: `eq.${user.user_id}`,
        novel_id: `eq.${novel.novel_id}`,
        select: 'novel_id',
        limit: 1
      }, options)
    ]);
    if (permission || (novel.access_type === 'link_only' && shelves.length)) return true;
  }

  const requestedById = /^\d+$/.test(String(requestedId || ''));
  return novel.access_type === 'link_only' && (!requestedById || !novel.slug);
}

const NOVEL_GLOSSARY_SHEET = 'Термины';
const NOVEL_GLOSSARY_COLUMNS = ['term_id', 'term', 'original_text', 'alt_names', 'category', 'definition', 'original_language'];
const NOVEL_GLOSSARY_HEADERS = ['ID', 'Термин', 'Оригинал', 'Другие названия', 'Категория', 'Пояснение', 'Язык оригинала'];
const NOVEL_GLOSSARY_TERM_ID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

async function getNovelGlossaryContext(id, user, options) {
  const reference = String(id ?? '').trim();
  if (!reference) return null;
  const db = options.dbRequest || supabaseRestRequest;
  const [novel] = await db('novels', {
    ...(/^\d+$/.test(reference) ? { novel_id: `eq.${reference}` } : { slug: `eq.${reference}` }),
    select: 'novel_id,title,language,slug,creator_id,access_type,is_deleted,folder_id',
    limit: 1
  }, options);
  if (!novel || novel.is_deleted) return null;
  const managesNovel = canManageNovelDirect(novel, user);
  const permission = user.user_id != null && !managesNovel
    ? getNovelPermissionDirect(novel, user, options) : Promise.resolve(null);
  const [canRead, grant] = await Promise.all([canReadNovel(novel, reference, user, options, permission), permission]);
  if (!canRead) return null;
  const canAdd = Boolean(novel.folder_id && hasSitePermission(user, 'edit_chapter', true) &&
    (managesNovel || grant === 'edit' || grant === 'translate'));
  return { novel, canAdd };
}

function novelGlossaryValuesUrl(fileId, suffix = '', range = 'A:G') {
  const sheetRange = encodeURIComponent(`${NOVEL_GLOSSARY_SHEET}!${range}`);
  return `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(fileId)}/values/${sheetRange}${suffix}`;
}

async function readNovelGlossary(folderId, options) {
  if (!folderId) return { terms: [] };
  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.search = new URLSearchParams({
    q: `'${String(folderId).replaceAll("'", "\\'")}' in parents and trashed = false and appProperties has { key='novelLairGlossary' and value='1' }`,
    fields: 'files(id)', orderBy: 'createdTime', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true'
  });
  const { files = [] } = await googleJsonRequest(url, options);
  const sheets = await Promise.all(files.map(file => googleJsonRequest(novelGlossaryValuesUrl(file.id), options)));
  const terms = new Map();
  const locations = new Map();
  const deleted = new Set();
  for (const [index, { values = [] }] of sheets.entries()) {
    for (const [row, cells] of values.entries()) {
      const id = cells[0];
      if (!NOVEL_GLOSSARY_TERM_ID.test(id)) continue;
      if (!locations.has(id)) locations.set(id, []);
      locations.get(id).push({ fileId: files[index].id, row: row + 1 });
      if (!cells[1]) deleted.add(id);
      else if (!terms.has(id)) {
        terms.set(id, Object.fromEntries(NOVEL_GLOSSARY_COLUMNS.map((column, columnIndex) => [column, String(cells[columnIndex] ?? '')])));
      }
    }
  }
  for (const id of deleted) terms.delete(id);
  return {
    fileId: files[0]?.id, hasRows: Boolean(sheets[0]?.values?.length),
    hasLegacyHeader: sheets[0]?.values?.[0]?.[0] === 'ID' && !sheets[0].values[0][6],
    terms: [...terms.values()], locations, deleted
  };
}

async function createNovelGlossarySheet(folderId, options) {
  const { spreadsheetId } = await googleJsonRequest('https://sheets.googleapis.com/v4/spreadsheets?fields=spreadsheetId', {
    ...options, method: 'POST', body: { properties: { title: 'Глоссарий' }, sheets: [{ properties: { title: NOVEL_GLOSSARY_SHEET } }] }
  });
  if (!spreadsheetId) throw new Error('Google не вернул ID таблицы глоссария');
  const fileUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(spreadsheetId)}`;
  try {
    const { parents = [] } = await googleJsonRequest(`${fileUrl}?fields=parents&supportsAllDrives=true`, options);
    const query = new URLSearchParams({ addParents: folderId, supportsAllDrives: 'true' });
    if (parents.length) query.set('removeParents', parents.join(','));
    await googleJsonRequest(`${fileUrl}?${query}`, {
      ...options, method: 'PATCH', body: { appProperties: { novelLairGlossary: '1' } }
    });
    return spreadsheetId;
  } catch (error) {
    await googleJsonRequest(`${fileUrl}?supportsAllDrives=true`, { ...options, method: 'PATCH', body: { trashed: true } }).catch(() => {});
    throw error;
  }
}

async function changeNovelGlossaryTermDirect(action, data, user, options) {
  const context = await getNovelGlossaryContext(data.id, user, options);
  if (!context?.canAdd) return { success: false, error: 'У вас нет доступа к редактированию этого глоссария' };

  const values = NOVEL_GLOSSARY_COLUMNS.map(column => String(data[column] ?? '').trim());
  const [id, title, original, aliases, category, definition, language] = values;
  const deleting = action === 'deleteNovelGlossaryTerm';
  if (!NOVEL_GLOSSARY_TERM_ID.test(id) || (!deleting && (!title || !definition ||
      title.length > 160 || original.length > 300 || aliases.length > 300 || category.length > 80 ||
      definition.length > 3000 || language.length > 80))) {
    return { success: false, error: 'Проверьте название, пояснение и длину полей' };
  }
  const glossary = await readNovelGlossary(context.novel.folder_id, options);
  const existing = glossary.terms.find(term => term.term_id === id);
  const locations = glossary.locations.get(id) || [];
  if (language && glossary.hasLegacyHeader && (action === 'addNovelGlossaryTerm' ? !existing && !glossary.deleted.has(id) : existing)) {
    await googleJsonRequest(novelGlossaryValuesUrl(glossary.fileId, '?valueInputOption=RAW', 'G1'), {
      ...options, method: 'PUT', body: { values: [[NOVEL_GLOSSARY_HEADERS.at(-1)]] }
    });
  }
  if (action === 'addNovelGlossaryTerm') {
    if (existing) return { success: true, term: existing };
    if (glossary.deleted.has(id)) return { success: false, error: 'Этот термин уже удалён' };
    const fileId = glossary.fileId || await createNovelGlossarySheet(context.novel.folder_id, options);
    await googleJsonRequest(novelGlossaryValuesUrl(fileId, ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS'), {
      ...options, method: 'POST', body: { values: glossary.hasRows ? [values] : [NOVEL_GLOSSARY_HEADERS, values] }
    });
  } else {
    if (!locations.length || (!deleting && !existing)) return { success: false, error: 'Термин не найден' };
    // Preserve row identity after deletion so retries cannot recreate a deleted entry.
    const rowValues = deleting ? [id, ...NOVEL_GLOSSARY_COLUMNS.slice(1).map(() => '')] : values;
    await Promise.all(locations.map(({ fileId, row }) =>
      googleJsonRequest(novelGlossaryValuesUrl(fileId, '?valueInputOption=RAW', `A${row}:G${row}`), {
        ...options, method: 'PUT', body: { values: [rowValues] }
      })
    ));
  }
  if (deleting) return { success: true };
  return { success: true, term: Object.fromEntries(NOVEL_GLOSSARY_COLUMNS.map((column, index) => [column, values[index]])) };
}

const NOVEL_GALLERY_FOLDER = 'Иллюстрации';
const NOVEL_GALLERY_MAX_BYTES = 5 * 1024 * 1024;

async function findNovelGalleryFolder(novel, options) {
  if (!novel.folder_id) return null;
  const findFolder = async (parentId, name) => {
    const url = new URL('https://www.googleapis.com/drive/v3/files');
    const parent = String(parentId).replaceAll("'", "\\'");
    url.search = new URLSearchParams({
      q: `'${parent}' in parents and trashed = false and mimeType = 'application/vnd.google-apps.folder' and name = '${name}'`,
      fields: 'files(id)', orderBy: 'createdTime', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true'
    });
    const { files = [] } = await googleJsonRequest(url, options);
    return files[0] || null;
  };
  const images = await findFolder(novel.folder_id, 'Картинки');
  return images ? findFolder(images.id, NOVEL_GALLERY_FOLDER) : null;
}

async function getNovelGalleryDirect(params, options) {
  const user = await resolveSessionUser(params, { ...options, withPermissions: true });
  const context = await getNovelGlossaryContext(params.id, user, options);
  if (!context) return { success: false, error: 'Галерея недоступна' };
  const { novel, canAdd } = context;
  const response = {
    success: true, novel: { novel_id: novel.novel_id, title: novel.title },
    can_upload: canAdd, images: [], next_page: ''
  };
  const folder = await findNovelGalleryFolder(novel, options);
  if (!folder) return response;
  const url = new URL('https://www.googleapis.com/drive/v3/files');
  const imageTypes = [...NOVEL_IMAGE_MIME_TYPES].map(mimeType => `mimeType = '${mimeType}'`).join(' or ');
  url.search = new URLSearchParams({
    q: `'${folder.id}' in parents and trashed = false and (${imageTypes})`,
    fields: 'nextPageToken,files(id,name)', orderBy: 'createdTime desc', pageSize: '24',
    supportsAllDrives: 'true', includeItemsFromAllDrives: 'true'
  });
  if (params.cursor) url.searchParams.set('pageToken', String(params.cursor));
  const { files = [], nextPageToken = '' } = await googleJsonRequest(url, options);
  return { ...response, images: files, next_page: nextPageToken };
}

async function uploadNovelGalleryImageDirect(data, user, options) {
  const context = await getNovelGlossaryContext(data.id, user, options);
  if (!context?.canAdd) return { success: false, error: 'У вас нет доступа к загрузке в эту галерею' };
  const match = /^data:([^;,]+);base64,([a-z0-9+/=]+)$/i.exec(String(data.image_base64 || ''));
  const mimeType = match?.[1]?.toLowerCase();
  if (!NOVEL_IMAGE_MIME_TYPES.has(mimeType)) return { success: false, error: 'Поддерживаются JPG, PNG, GIF и WebP' };
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > NOVEL_GALLERY_MAX_BYTES) return { success: false, error: 'Размер изображения должен быть не больше 5 МБ' };
  const name = String(data.name || 'Иллюстрация').trim().slice(0, 160) || 'Иллюстрация';
  const images = await getOrCreateGoogleDriveFolder(context.novel.folder_id, 'Картинки', options);
  const gallery = await getOrCreateGoogleDriveFolder(images.id, NOVEL_GALLERY_FOLDER, options);
  const image = await uploadGoogleDriveFileDirect({ parentId: gallery.id, name, mimeType, bytes, publicRead: false }, options);
  return { success: true, image: { id: image.id, name: image.name } };
}

async function openNovelGalleryImage(params, options = {}) {
  const fileId = String(params.file || '');
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(fileId)) return null;
  const user = await resolveSessionUser(params, { ...options, withPermissions: true });
  const context = await getNovelGlossaryContext(params.id, user, options);
  if (!context) return null;
  const folder = await findNovelGalleryFolder(context.novel, options);
  if (!folder) return null;

  const url = new URL(`https://www.googleapis.com/drive/v3/files/${fileId}`);
  url.search = new URLSearchParams({ fields: 'parents,mimeType,trashed', supportsAllDrives: 'true' });
  const metadata = await googleJsonRequest(url, { ...options, allowNotFound: true });
  if (metadata?.trashed || !metadata?.parents?.includes(folder.id) || !NOVEL_IMAGE_MIME_TYPES.has(metadata.mimeType)) return null;
  url.searchParams.delete('fields');
  url.searchParams.set('alt', 'media');
  const token = await getGoogleAccessToken(options);
  const response = await (options.fetchImpl || fetch)(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok || !response.body) return null;
  return { body: response.body, mimeType: metadata.mimeType };
}

function galleryImageHeaders(mimeType) {
  return {
    'Content-Type': mimeType,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff'
  };
}

async function getNovelDirect(params, options = {}) {
  const requestedId = String(params.id || '').trim();
  if (!requestedId) return { success: false, code: 'NOVEL_NOT_FOUND', error: 'Новелла не найдена' };
  const lookup = /^\d+$/.test(requestedId)
    ? { novel_id: `eq.${Number(requestedId)}` }
    : { slug: `eq.${requestedId}` };

  const rows = await supabaseRestRequest('novels', {
    ...lookup,
    select: '*,creator:creator_id(user_id,username),novel_authors(authors(*)),novel_tags(tags(tag_id,name))',
    limit: 1
  }, options);
  if (!rows.length) return { success: false, code: 'NOVEL_NOT_FOUND', error: 'Новелла не найдена' };

  const novelDb = rows[0];
  const user = await resolveSessionUser(params, { ...options, withPermissions: true });
  const canManage = user.user_id != null && canManageNovelDirect(novelDb, user);
  const needsReadGrant = !hasSitePermission(user, 'view_nonpublic_novels') && String(novelDb.creator_id) !== String(user.user_id) && novelDb.access_type !== 'public';
  const permissionRequest = user.user_id != null && (!canManage || needsReadGrant) && !novelDb.is_deleted && !novelDb.deleted_at
    ? getNovelPermissionDirect(novelDb, user, options)
    : Promise.resolve(null);
  const [canRead, permission] = await Promise.all([
    canReadNovel(novelDb, requestedId, user, options, permissionRequest),
    permissionRequest
  ]);
  if (!canRead) {
    return { success: false, error: 'Доступ к этой новелле ограничен' };
  }

  const canReadChapters = hasSitePermission(user, 'read_chapter', true);
  const chapterPromise = canReadChapters ? supabaseRestRequest('chapters', {
    novel_id: `eq.${novelDb.novel_id}`,
    is_deleted: 'eq.false',
    select: 'chapter_id,novel_id,volume_name,volume_order,chapter_number,chapter_title,file_id,word_count,created_at,updated_at,publish_at',
    order: 'volume_order.asc,chapter_number.asc'
  }, options) : Promise.resolve([]);
  const shelfPromise = user.user_id === null
    ? Promise.resolve([])
    : supabaseRestRequest('reading_lists', {
        user_id: `eq.${user.user_id}`,
        novel_id: `eq.${novelDb.novel_id}`,
        select: 'list_type'
      }, options);
  const subscriptionPromise = user.user_id === null
    ? Promise.resolve([])
    : readNovelChapterSubscriptions(novelDb.novel_id, options, user.user_id);
  const [chapterRows, shelfRows, subscriptions] = await Promise.all([chapterPromise, shelfPromise, subscriptionPromise]);

  const maySeeFuture = hasSitePermission(user, 'view_scheduled_chapters', user.role === 'admin' ||
    String(user.user_id) === String(novelDb.creator_id));
  const now = new Date();
  const chapters = chapterRows
    .map(chapter => {
      const publishDate = chapter.publish_at ? new Date(chapter.publish_at) : null;
      const isFuture = Boolean(publishDate && publishDate > now);
      return { ...chapter, is_future: isFuture };
    })
    .filter(chapter => maySeeFuture || !chapter.is_future);

  const coverUrl = Array.isArray(novelDb.cover_urls) && novelDb.cover_urls.length
    ? novelDb.cover_urls[0]
    : (novelDb.cover_url || null);
  const authors = mapNovelAuthors(novelDb);
  const novel = {
    ...novelDb,
    cover_url: coverUrl,
    creator: novelDb.creator ? {
      user_id: novelDb.creator.user_id,
      username: novelDb.creator.username
    } : null,
    author: authors[0]?.name || 'Автор не указан',
    author_aliases: authors[0]?.aliases || '',
    authors,
    can_edit: canActOnNovel(user, 'edit_novel', canManage || permission === 'edit' || permission === 'translate'),
    can_manage_access: canManage,
    can_change_visibility: hasSitePermission(user, 'change_novel_visibility', canManage),
    can_delete_novel: canActOnNovel(user, 'delete_novel', canManage),
    can_view_novel_permissions: canActOnNovel(user, 'view_novel_permissions', canManage),
    can_grant_novel_permissions: canActOnNovel(user, 'grant_novel_permissions', canManage),
    can_revoke_novel_permissions: canActOnNovel(user, 'revoke_novel_permissions', canManage),
    can_add_chapters: canActOnNovel(user, 'create_chapter', canManage || permission === 'edit' || permission === 'translate'),
    can_edit_chapters: canActOnNovel(user, 'edit_chapter', canManage || permission === 'edit' || permission === 'translate'),
    can_delete_chapters: canActOnNovel(user, 'delete_chapter', canManage || permission === 'edit' || permission === 'translate'),
    can_bulk_delete_chapters: canActOnNovel(user, 'bulk_delete_chapters', canManage || permission === 'edit' || permission === 'translate'),
    can_read_chapters: canReadChapters,
    tags: Array.isArray(novelDb.novel_tags)
      ? novelDb.novel_tags.map(row => row.tags ? {
          id: row.tags.tag_id,
          name: row.tags.name
        } : null).filter(Boolean)
      : [],
    chapters,
    userShelves: shelfRows.map(item => item.list_type),
    chapter_notifications_subscribed: Boolean(subscriptions?.length),
    isOnShelf: shelfRows.length > 0
  };
  delete novel.novel_tags;
  delete novel.novel_authors;
  return { success: true, novel };
}

async function getNovelRecordDirect(reference, options = {}) {
  const value = String(reference || '').trim();
  if (!value) return null;
  const lookup = /^\d+$/.test(value)
    ? { novel_id: `eq.${Number(value)}` }
    : { slug: `eq.${value}` };
  const rows = await supabaseRestRequest('novels', {
    ...lookup,
    is_deleted: 'eq.false',
    select: '*,creator:creator_id(user_id,username),novel_authors(authors(name)),novel_tags(tags(tag_id,name))',
    limit: 1
  }, options);
  return rows[0] || null;
}

async function canEditNovelDirect(novel, user, options = {}, permissionKey = 'edit_chapter') {
  const hasUser = user && user.user_id !== null && user.user_id !== undefined;
  if (!hasUser || !novel) return false;
  if (!hasSitePermission(user, permissionKey, true)) return false;
  if (canManageNovelDirect(novel, user)) return true;
  const permission = await getNovelPermissionDirect(novel, user, options);
  return permission === 'edit' || permission === 'translate';
}

async function resolveChapterRecordDirect(params, options = {}) {
  if (params.id !== undefined && params.id !== '') {
    const rows = await supabaseRestRequest('chapters', {
      chapter_id: `eq.${Number(params.id)}`,
      is_deleted: 'eq.false',
      select: '*',
      limit: 1
    }, options);
    if (!rows.length) return null;
    const novel = await getNovelRecordDirect(rows[0].novel_id, options);
    return novel ? { chapter: rows[0], novel, requestedNovelReference: novel.novel_id } : null;
  }

  const novel = await getNovelRecordDirect(params.novel, options);
  const chapterNumber = Number(params.chapter);
  if (!novel || !Number.isFinite(chapterNumber)) return null;
  const rows = await supabaseRestRequest('chapters', {
    novel_id: `eq.${novel.novel_id}`,
    chapter_number: `eq.${chapterNumber}`,
    is_deleted: 'eq.false',
    select: '*',
    limit: 1
  }, options);
  return rows.length
    ? { chapter: rows[0], novel, requestedNovelReference: params.novel }
    : null;
}

function filterVisibleChapterRows(rows, novel, user, includeFuture = false) {
  const maySeeFuture = includeFuture || user.role === 'admin' || user.role === 'owner' ||
    String(user.user_id) === String(novel.creator_id);
  const now = new Date();
  return rows
    .map(row => ({
      ...row,
      is_future: Boolean(row.publish_at && new Date(row.publish_at) > now)
    }))
    .filter(row => maySeeFuture || !row.is_future);
}

function mapNovelForEditor(novel, chapters) {
  const authors = (novel.novel_authors || [])
    .map(link => link.authors?.name)
    .filter(Boolean);
  const mapped = {
    ...novel,
    cover_url: Array.isArray(novel.cover_urls) && novel.cover_urls.length
      ? novel.cover_urls[0]
      : (novel.cover_url || null),
    creator: novel.creator || {
      user_id: novel.creator_id,
      username: 'Неизвестен'
    },
    author: authors.join(', ') || 'Автор не указан',
    tags: (novel.novel_tags || [])
      .map(link => link.tags ? { id: link.tags.tag_id, name: link.tags.name } : null)
      .filter(Boolean),
    chapters
  };
  delete mapped.novel_authors;
  delete mapped.novel_tags;
  return mapped;
}

async function getChapterDirect(params, options = {}, forEdit = false) {
  const userPromise = resolveSessionUser(params, { ...options, withPermissions: true });
  const resolvedPromise = resolveChapterRecordDirect(params, options);
  const [user, resolved] = await Promise.all([userPromise, resolvedPromise]);
  if (!forEdit && (!hasSitePermission(user, 'read_chapter', true) || !hasSitePermission(user, 'read_novel', true))) {
    return { success: false, error: 'Доступ к этой новелле ограничен' };
  }
  if (!resolved) return { success: false, code: 'CHAPTER_NOT_FOUND', error: 'Глава не найдена' };
  const { chapter, novel, requestedNovelReference } = resolved;

  if (forEdit) {
    if (!await canEditNovelDirect(novel, user, options)) {
      return { success: false, error: 'У вас нет прав на редактирование этой главы' };
    }
  } else if (!await canReadNovel(novel, requestedNovelReference, user, options)) {
    return { success: false, error: 'Доступ к этой новелле ограничен' };
  }

  const chapterIsFuture = Boolean(chapter.publish_at && new Date(chapter.publish_at) > new Date());
  const maySeeFuture = forEdit || hasSitePermission(user, 'view_scheduled_chapters', user.role === 'admin' ||
    String(user.user_id) === String(novel.creator_id));
  if (chapterIsFuture && !maySeeFuture) return { success: false, code: 'CHAPTER_NOT_FOUND', error: 'Глава не найдена' };

  const publicChapter = novel.access_type === 'public' && !chapterIsFuture && Number.isSafeInteger(Number(novel.novel_id)) &&
    Number.isFinite(Number(chapter.chapter_number)) ? `${Number(novel.novel_id)} / ${Number(chapter.chapter_number)}` : null;
  if (!chapter.file_id && !forEdit) {
    throw Object.assign(new Error('У главы нет файла'), { code: 'CHAPTER_FILE_MISSING', incidentSubject: publicChapter });
  }

  const chapterRowsPromise = supabaseRestRequest('chapters', {
    novel_id: `eq.${novel.novel_id}`,
    is_deleted: 'eq.false',
    select: 'chapter_id,novel_id,volume_name,volume_order,chapter_number,chapter_title,file_id,word_count,created_at,updated_at,publish_at',
    order: 'volume_order.asc,chapter_number.asc'
  }, options);
  const progressPromise = user.user_id === null
    ? Promise.resolve([])
    : supabaseRestRequest('reading_progress', {
        user_id: `eq.${user.user_id}`,
        novel_id: `eq.${novel.novel_id}`,
        select: 'read_chapters',
        limit: 1
      }, options);
  const contentPromise = chapter.file_id
    ? readChapterGoogleDocument(chapter.file_id, options).catch(error => {
        if (publicChapter) error.incidentSubject = publicChapter;
        throw error;
      })
    : Promise.resolve({ content: '[Файл главы отсутствует]', content_rich: null });
  const [rawChapterRows, progressRows, extracted] = await Promise.all([
    chapterRowsPromise,
    progressPromise,
    contentPromise
  ]);
  const allChapters = filterVisibleChapterRows(rawChapterRows, novel, user, forEdit);
  const readChapterIds = new Set((progressRows[0]?.read_chapters || []).map(Number));
  const currentIndex = allChapters.findIndex(row => String(row.chapter_id) === String(chapter.chapter_id));
  const previous = currentIndex > 0 ? allChapters[currentIndex - 1] : null;
  const next = currentIndex >= 0 && currentIndex < allChapters.length - 1
    ? allChapters[currentIndex + 1]
    : null;
  const chapterResult = {
    ...chapter,
    ...extracted,
    isRead: readChapterIds.has(Number(chapter.chapter_id)),
    prevChapterId: previous?.chapter_id || null,
    nextChapterId: next?.chapter_id || null,
    prevChapterNumber: previous?.chapter_number ?? null,
    nextChapterNumber: next?.chapter_number ?? null,
    allChapters: allChapters.map(row => ({
      chapter_id: row.chapter_id,
      chapter_number: row.chapter_number,
      chapter_title: row.chapter_title,
      volume_name: row.volume_name,
      isRead: readChapterIds.has(Number(row.chapter_id))
    })),
    novel_title: novel.title,
    novel_slug: novel.slug || null,
    novel_access_type: novel.access_type || 'public'
  };

  if (forEdit) {
    return {
      success: true,
      chapter: chapterResult,
      novel: mapNovelForEditor(novel, allChapters)
    };
  }
  if (user.user_id != null) {
    try {
      await touchPresenceDirect(user, { ...options, chapterOpened: true });
    } catch (error) {
      console.warn('Не удалось обновить статус присутствия:', error.message);
    }
  }
  return { success: true, chapter: chapterResult };
}

export async function handleDirectQuery(action, params = {}, options = {}) {
  if (action === 'getHeaderBranding') {
    try { return await readPublicBrand(options.dbRequest || supabaseRestRequest, options); }
    catch { return { success: true, words: {} }; }
  }
  if (action === 'getHeaderBrandingForEdit') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    const blocked = requireSitePermission(user, 'access_admin') || requireSitePermission(user, 'view_site_branding');
    if (blocked) return blocked;
    const db = options.dbRequest || supabaseRestRequest;
    try {
      return { success: true, presets: await getBrandPresets(), states: await readBrandStates(db,options) };
    } catch (error) {
      if (/PGRST205|42P01/.test(error.message)) return { success:false, error:'Раздел станет доступен после обновления базы данных.' };
      throw error;
    }
  }
  if (action === 'getInitialData' && (params.scope === 'session' || params.scope === 'full')) {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true, recordActivity: true });

    if (params.scope === 'full') {
      const [novels, tags, roleTheme, novelDetailsLayout] = await Promise.all([
        getVisibleNovelsDirect(user, options),
        getTagsDirect(options),
        getRoleThemeDirect(options),
        getNovelDetailsLayoutDirect(options)
      ]);
      return {
        success: true,
        user,
        novels,
        config: CLIENT_CONFIG,
        tags,
        roleTheme,
        novelDetailsLayout,
        scope: 'full'
      };
    }

    const [roleTheme, novelDetailsLayout] = await Promise.all([
      getRoleThemeDirect(options), getNovelDetailsLayoutDirect(options)
    ]);
    return {
      success: true,
      user,
      novels: [],
      config: {},
      tags: [],
      roleTheme,
      novelDetailsLayout,
      scope: 'session'
    };
  }

  if (action === 'getNovel') {
    return getNovelDirect(params, options);
  }

  if (action === 'getSubmission') return submissionReviewDirect(action,params,await resolveSessionUser(params,{ ...options,withPermissions:true }),options);
  if (action === 'getMySubmissions') {
    const user = await resolveSessionUser(params, options);
    const auth = requireSignedInUser(user);
    if (auth) return auth;
    const db = options.dbRequest || supabaseRestRequest;
    const requests = [];
    const limit = 150;
    let cursor;
    for (;;) {
      const rows = await db('submissions', { created_by: `eq.${user.user_id}`,
        ...(cursor && { submission_id: `lt.${cursor}` }), order: 'submission_id.desc', limit,
        select: 'submission_id,submission_type,title,body,status,review_comment,created_at,kind:payload->>kind,request_id:payload->>request_id,latest:payload->messages->-1->>action' }, options);
      for (const row of rows) requests.push({ ...row, category: row.submission_type === 'other' && row.kind === 'glossary' ? 'glossary' : row.submission_type });
      if (rows.length < limit) break;
      cursor = rows.at(-1).submission_id;
    }
    return { success: true, requests };
  }
  if (action === 'getGlossaryRequests') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return glossaryRequestDirect(action, params, user, options);
  }
  if (action === 'resolveGlossaryRequests') {
    const ids = String(params.ids || '').split(',');
    if (ids.length > 50 || !ids.every(id => NOVEL_GLOSSARY_TERM_ID.test(id))) return { success: false, links: [] };
    const db = options.dbRequest || supabaseRestRequest;
    const rows = await db('submissions', { ...glossarySubmissionFilter, status: 'eq.approved', result_entity_type: 'eq.glossary_term',
      'payload->>request_id': `in.(${ids.join(',')})`, select: 'request_id:payload->>request_id,term_id:result_entity_id' }, options);
    return { success: true, links: rows };
  }

  if (action === 'getNovelGlossary') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    const context = await getNovelGlossaryContext(params.id, user, options);
    if (!context) return { success: false, error: 'Глоссарий недоступен' };
    const { novel, canAdd } = context;
    const { terms } = await readNovelGlossary(novel.folder_id, options);
    return { success: true, novel: { novel_id: novel.novel_id, title: novel.title, language: novel.language || '' }, can_add_terms: canAdd, terms };
  }

  if (action === 'getNovelGallery') return getNovelGalleryDirect(params, options);

  if (action === 'getChapter') {
    return getChapterDirect(params, options, false);
  }

  if (action === 'getChapterForEdit') {
    return getChapterDirect(params, options, true);
  }

  if (action === 'getReadingLists') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getReadingListsDirect(user, options);
  }

  if (action === 'getHomeReading') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true, recordActivity: true });
    const [editorial, reading] = await Promise.all([
      getHomeEditorialDirect(options),
      user.user_id == null ? {} : getHomeReadingDirect(user, options)
    ]);
    return { success: true, ...reading, editorial };
  }

  if (action === 'getHomeEditorialForEdit') {
    const user = await resolveSessionUser(params, options);
    const accessError = requireAdministrator(user, true);
    if (accessError) return accessError;
    const [editorial, novels] = await Promise.all([
      getHomeEditorialDirect(options),
      getVisibleNovelsDirect(anonymousUser(), options)
    ]);
    return { success: true, editorial, novels };
  }

  if (action === 'getProfilePreferences') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getProfilePreferencesDirect(user, options);
  }

  if (action === 'getReadingProgress') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getReadingProgressDirect(params, user, options);
  }

  if (action === 'getNotifications') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getNotificationsDirect(params, user, options);
  }

  if (action === 'getNotificationShelfSettings') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getNotificationShelfSettingsDirect(user, options);
  }

  if (action === 'getMyCreatedNovels') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getMyCreatedNovelsDirect(user, options);
  }

  if (action === 'getTrash') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getTrashDirect(user, options);
  }

  if (action === 'getNovelPermissions') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getNovelPermissionsDirect(params, user, options);
  }

  if (action === 'searchUserForPermission') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return searchUserForPermissionDirect(params, user, options);
  }

  if (action === 'getUserPublicProfile') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getUserPublicProfileDirect(params, user, options);
  }

  if (action === 'getSubmissions') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getSubmissionsDirect(params, user, options);
  }

  if (action === 'getCommonGlossary') return getCommonGlossaryDirect(params, options);

  if (action === 'getDashboardData') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getDashboardDataDirect(user, options, String(params.stats_only) === 'true');
  }

  if (action === 'getAdminPublicationCalendar' || action === 'getAdminErrors') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return action === 'getAdminPublicationCalendar'
      ? getAdminPublicationCalendarDirect(params, user, options)
      : getAdminErrorsDirect(params, user, options);
  }

  if (action === 'getAdminDriveConnection') return getAdminDriveConnection(params, options);
  if (action === 'getAdminResources') return getAdminResources(params, options);

  if (action === 'getAdminTranslationContext') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getAdminTranslationContextDirect(params, user, options);
  }

  if (action === 'getTranslationCalendar') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return readTranslationCalendar(params, user, options.dbRequest || supabaseRestRequest, options);
  }

  if (action === 'getAllUsers') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getAllUsersDirect(user, options);
  }

  if (action === 'getAdminContentList') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    if (!['authors', 'novels'].includes(params.kind)) return { success: false, error: 'Раздел не найден' };
    const accessError = requireSitePermission(user, params.kind === 'authors' ? 'view_admin_authors' : 'view_admin_novels');
    if (accessError) return accessError;
    const offset = Number(params.offset || 0);
    if (!Number.isSafeInteger(offset) || offset < 0) return { success: false, error: 'Неверный номер страницы' };
    const filter = String(params.query || '').slice(0, 120).replace(/[,()%_*"\\]/g, '').trim();
    const db = options.dbRequest || supabaseRestRequest;
    const authors = params.kind === 'authors';
    const pageSize = 30;
    const rows = await db(params.kind, {
      limit: pageSize + 1, offset,
      ...(authors ? {
        select: '*', order: 'name.asc,author_id.asc',
        ...(filter ? { or: `(name.ilike.*${filter}*,aliases.ilike.*${filter}*)` } : {})
      } : {
        select: 'novel_id,title,alt_titles,access_type,slug,year', order: 'title.asc,novel_id.asc', is_deleted: 'eq.false',
        ...(!hasSitePermission(user, 'view_nonpublic_novels') && { access_type: 'eq.public' }),
        ...(filter ? { or: `(title.ilike.*${filter}*,alt_titles.ilike.*${filter}*)` } : {})
      })
    }, options);
    return { success: true, items: rows.slice(0, pageSize).map(row => authors ? mapAuthor(row) : row), hasMore: rows.length > pageSize, pageSize };
  }

  if (action === 'searchUsers') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return searchUsersDirect(params, user, options);
  }

  if (action === 'getUserPermissionOverrides') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getOrSetUserPermissionOverrides(params, user, options);
  }

  if (action === 'getSetting') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getSettingDirect(params, user, options);
  }

  if (action === 'cleanupSessions') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return cleanupSessionsDirect(user, options);
  }

  if (action === 'getTags') {
    return {
      success: true,
      tags: await getTagsDirect(options)
    };
  }

  if (action === 'getAuthor') {
    const id = String(params.id || '').trim();
    const name = String(params.name || '').trim();
    if (id ? !/^\d{1,19}$/.test(id) : !name || name.length > 200) {
      return { success: false, error: 'Автор не найден' };
    }
    const db = options.dbRequest || supabaseRestRequest;
    const lookup = id ? { author_id: `eq.${id}` } : { name: `eq.${name}` };
    const [[author], user] = await Promise.all([
      db('authors', { ...lookup, select: '*', limit: 1 }, options),
      resolveSessionUser(params, { ...options, withPermissions: true })
    ]);
    return {
      success: true, author: author ? mapAuthorProfile(author) : null,
      can_edit_profile: canEditAuthor(user, 'edit_author_profile'),
      can_edit_series: canEditAuthor(user, 'edit_author_series'),
      can_open_profile: hasSitePermission(user, 'open_author_profile_editor', canEditAuthor(user, 'edit_author_profile')),
      can_open_series: hasSitePermission(user, 'open_author_series_editor', canEditAuthor(user, 'edit_author_series'))
    };
  }

  if (action === 'getAuthorSeries') {
    const user = await resolveSessionUser(params, { ...options, withPermissions: true });
    return getAuthorSeriesDirect(params, user, options);
  }

  if (action === 'searchAuthors') {
    const query = String(params.query || '').trim().replace(/[,%_\\*"()]/g, '');
    if (query.length < 2) return { success: true, authors: [] };
    const db = options.dbRequest || supabaseRestRequest;
    const rows = await db('authors', {
      or: `(name.ilike.*${query}*,aliases.ilike.*${query}*)`,
      select: '*',
      limit: 5
    }, options);
    const authors = rows.map(mapAuthor);
    if (/\p{Script=Latin}/u.test(query) && authors.length < 5) {
      const normalize = value => value.normalize('NFD').replace(/[\p{M}\s'’·-]/gu, '').toLowerCase();
      const normalizedQuery = normalize(query);
      const seen = new Set(authors.map(author => author.id));
      const batchSize = 100;
      for (let offset = 0; authors.length < 5; offset += batchSize) {
        const batch = await db('authors', { select: '*', order: 'author_id.asc', limit: batchSize, offset }, options);
        for (const row of batch) {
          if (seen.has(row.author_id)) continue;
          const author = mapAuthor(row);
          if (!normalize(author.pinyin).includes(normalizedQuery)) continue;
          authors.push(author);
          if (authors.length === 5) break;
        }
        if (batch.length < batchSize) break;
      }
    }
    return { success: true, authors };
  }

  if (action === 'getNextChapterNumber') {
    const novelId = Number(params.novel_id);
    if (!Number.isFinite(novelId)) return { success: false, error: 'Не передан ID новеллы' };

    const rows = await supabaseRestRequest('chapters', {
      novel_id: `eq.${novelId}`,
      is_deleted: 'eq.false',
      select: 'chapter_number',
      order: 'chapter_number.desc',
      limit: 1
    }, options);
    const maxNumber = rows.length ? Number(rows[0].chapter_number) || 0 : 0;
    return {
      success: true,
      next_number: Math.floor(maxNumber) + 1,
      max_existing: maxNumber
    };
  }

  if (action === 'checkChapterNumber') {
    const novelId = Number(params.novel_id);
    const chapterNumber = Number(params.chapter_number);
    if (!Number.isFinite(novelId) || !Number.isFinite(chapterNumber)) {
      return { success: false, error: 'Некорректные данные главы' };
    }

    const query = {
      novel_id: `eq.${novelId}`,
      chapter_number: `eq.${chapterNumber}`,
      is_deleted: 'eq.false',
      select: 'chapter_id,chapter_title',
      limit: 1
    };
    if (params.exclude_chapter_id) {
      query.chapter_id = `neq.${Number(params.exclude_chapter_id)}`;
    }
    const rows = await supabaseRestRequest('chapters', query, options);
    if (!rows.length) return { success: true, exists: false };
    return {
      success: true,
      exists: true,
      existing_chapter: {
        id: rows[0].chapter_id,
        title: rows[0].chapter_title
      }
    };
  }

  return { success: false, error: 'Этот запрос ещё не перенесён на новый сервер' };
}

export function getMutationLockKey(action, data = {}) {
  if (action === 'saveCommonGlossaryTerm' && !data.term_id) return 'common-glossary:create';
  if (['addNovelGlossaryTerm', 'updateNovelGlossaryTerm', 'deleteNovelGlossaryTerm'].includes(action) && data.id) {
    return `novel-glossary:${data.id}`;
  }
  if (action === 'uploadNovelGalleryImage' && data.id) return `novel-gallery:${data.id}`;
  if (action === 'reviewTagSubmission' && data.submission_id) return `tag-submission:${data.submission_id}`;
  if (action === 'addTag' && data.name) return `tag:${normalizeTagName(data.name).toLowerCase()}`;
  if (action === 'saveTranslationPlan' && data.novel_id) return `translation-plan:${data.novel_id}`;
  if (action === 'saveHomeEditorial') return 'home:editorial';
  if (action === 'updateHeaderBranding') return 'header-branding';
  if (action === 'registerWithEmail' && data.email) {
    const emailHash = crypto.createHash('sha256')
      .update(String(data.email).trim().toLowerCase())
      .digest('hex')
      .slice(0, 16);
    return `registration:${emailHash}`;
  }
  if (['setAuthorPinyin', 'updateAuthorProfile', 'saveAuthorSeries'].includes(action) && data.author_id) return `author:${data.author_id}`;
  if (action === 'setUserPermissionOverrides' && data.user_id) return `user-permissions:${data.user_id}`;
  if ([
    'logout',
    'addToReadingList',
    'removeFromReadingList',
    'setNovelChapterSubscription',
    'markNotificationRead',
    'markAllNotificationsRead',
    'deleteNotification',
    'updateNotificationShelfSetting',
    'updateReadingProgress',
    'markChapterRead',
    'markChapterUnread',
    'uploadAvatar',
    'deleteAvatar',
    'createAuthorSubmission',
    'createTagSubmission',
    'updateUserRole',
    'blockUser',
    'unblockUser',
    'deleteUser',
    'setRoleTheme',
    'setNovelDetailsLayout',
    'setGlobalLimits',
    'updateTag',
    'deleteTag'
  ].includes(action) && data.session_token) {
    const sessionHash = crypto.createHash('sha256')
      .update(String(data.session_token))
      .digest('hex')
      .slice(0, 16);
    const resourceId = data.novel_id || data.chapter_id || 'session';
    return `user:${sessionHash}:${resourceId}`;
  }
  if (action === 'updateChapter' && data.novel_id) {
    return `novel:${data.novel_id}:chapters`;
  }
  if (['updateChapter', 'deleteChapter'].includes(action) && (data.chapter_id || data.chapterId)) {
    return `chapter:${data.chapter_id || data.chapterId}`;
  }
  if (action === 'addChapter' && data.novel_id) {
    return `novel:${data.novel_id}:chapters`;
  }
  if (action === 'deleteChaptersBulk' && data.novel_id) {
    return `novel:${data.novel_id}:chapters`;
  }
  if (['updateNovel', 'setNovelVisibility', 'deleteNovel', 'restoreNovel', 'permanentDeleteNovel'].includes(action) && (data.novel_id || data.novelId)) {
    return `novel:${data.novel_id || data.novelId}`;
  }
  if (['permanentDeleteChapter'].includes(action) && (data.chapter_id || data.chapterId)) {
    return `chapter:${data.chapter_id || data.chapterId}`;
  }
  if (action === 'restoreFromTrash' && data.itemId) {
    return `${data.itemType === 'novel' ? 'novel' : 'chapter'}:${data.itemId}`;
  }
  if (action === 'emptyTrash') return 'trash:all';
  if (['grantPermission', 'revokePermission'].includes(action) && (data.novelId || data.novel_id)) {
    return `novel:${data.novelId || data.novel_id}:permissions`;
  }
  return null;
}

export function createRequestCoordinator(ttlMs = 5 * 60 * 1000) {
  const locks = new Map();
  const mutations = new Map();

  const prune = () => {
    const now = Date.now();
    for (const [id, entry] of mutations) {
      if (entry.expiresAt <= now) mutations.delete(id);
    }
  };

  const runLocked = (key, task) => {
    if (!key) return Promise.resolve().then(task);
    const previous = locks.get(key) || Promise.resolve();
    const current = previous.catch(() => {}).then(task);
    locks.set(key, current);
    const cleanup = () => {
      if (locks.get(key) === current) locks.delete(key);
    };
    current.then(cleanup, cleanup);
    return current;
  };

  return {
    run({ mutationId, lockKey, task, canReplay }) {
      prune();
      const saved = mutationId && mutations.get(mutationId);
      if (saved) {
        if (!canReplay) return saved.promise;
        return Promise.resolve(canReplay()).then(allowed => allowed ? saved.promise : runLocked(lockKey, task));
      }

      const promise = runLocked(lockKey, task);
      if (mutationId) {
        mutations.set(mutationId, {
          promise,
          expiresAt: Date.now() + ttlMs
        });
        promise.catch(() => {
          if (mutations.get(mutationId)?.promise === promise) mutations.delete(mutationId);
        });
      }
      return promise;
    }
  };
}

function runHttpMutation(coordinator, mutationAction, action, payload, requestOptions, options) {
  const data = payload.data || {};
  const nonce = typeof payload.mutation_id === 'string' ? payload.mutation_id.trim() : '';
  const token = typeof data.session_token === 'string' ? data.session_token : '';
  const canCache = nonce && nonce.length <= 128 && token && DIRECT_MUTATION_ACTIONS.has(action) &&
    !ACCOUNT_EMAIL_ACTIONS.has(action) && !TELEGRAM_AUTH_ACTIONS.has(action) && !ACCOUNT_LINK_ACTIONS.has(action) &&
    !['loginWithEmail', 'registerWithEmail', 'logout'].includes(action);
  const mutationId = canCache ? crypto.createHash('sha256').update(JSON.stringify([action, nonce, data])).digest('hex') : null;
  return coordinator.run({
    mutationId,
    lockKey: getMutationLockKey(action, data),
    task: () => mutationAction(action, data, requestOptions),
    canReplay: canCache ? async () => {
      const user = await resolveSessionUser({ session_token: token }, options);
      return user.user_id !== null && user.user_id !== undefined;
    } : undefined
  });
}

export function parseJsonp(text, callbackName) {
  const prefix = `${callbackName}(`;
  const trimmed = String(text || '').trim();
  if (!trimmed.startsWith(prefix) || !trimmed.endsWith(');')) {
    throw new Error('Apps Script вернул некорректный ответ статуса');
  }
  return JSON.parse(trimmed.slice(prefix.length, -2));
}

export async function forwardAppsScriptAction(action, data, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const scriptUrl = options.scriptUrl || process.env.APPS_SCRIPT_URL || DEFAULT_SCRIPT_URL;
  const timeoutMs = options.timeoutMs || 180000;
  const pollIntervalMs = options.pollIntervalMs || 1000;
  const requestId = `node_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const callbackName = `serverStatus_${crypto.randomBytes(6).toString('hex')}`;
  const controller = new AbortController();
  const deadline = Date.now() + timeoutMs;

  const form = new URLSearchParams({
    action,
    request_id: requestId,
    data: JSON.stringify(data || {})
  });

  let postError = null;
  const postRequest = fetchImpl(scriptUrl, {
    method: 'POST',
    body: form,
    redirect: 'follow',
    signal: controller.signal
  }).then(response => {
    if (!response.ok) throw new Error(`Apps Script отклонил POST: HTTP ${response.status}`);
  }).catch(error => {
    if (error.name !== 'AbortError') postError = error;
  });

  let lastStatus = 'not_found';
  try {
    while (Date.now() < deadline) {
      if (postError) throw postError;

      const statusUrl = new URL(scriptUrl);
      statusUrl.searchParams.set('action', 'getPostStatus');
      statusUrl.searchParams.set('request_id', requestId);
      statusUrl.searchParams.set('callback', callbackName);
      if (data?.session_token) statusUrl.searchParams.set('session_token', data.session_token);

      try {
        const response = await fetchImpl(statusUrl, {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const status = parseJsonp(await response.text(), callbackName);
        lastStatus = status.status || 'not_found';

        if (lastStatus === 'completed') return status.result;
        if (lastStatus === 'error') {
          const serverError = new Error(status.error || 'Apps Script не смог выполнить запрос');
          serverError.isAppsScriptResponse = true;
          throw serverError;
        }
      } catch (error) {
        if (error.name === 'AbortError') throw error;
        if (error.isAppsScriptResponse) throw error;
      }

      await sleep(pollIntervalMs);
    }
  } finally {
    controller.abort();
    await postRequest;
  }

  throw new Error(`Apps Script не завершил запрос за ${Math.round(timeoutMs / 1000)} секунд (последний статус: ${lastStatus})`);
}

export async function runMutationAction(action, data = {}, options = {}) {
  const directMutation = options.directMutation || handleDirectMutation;
  const forwardAction = options.forwardAction || forwardAppsScriptAction;
  const syncContents = options.syncContents || updateContentsDocumentDirect;
  let novelId = Number(data.novel_id);

  const deleteChapterId = data.chapter_id ?? data.chapterId;
  if (action === 'deleteChapter' && !Number.isFinite(novelId) && deleteChapterId) {
    const rows = await supabaseRestRequest('chapters', {
      chapter_id: `eq.${Number(deleteChapterId)}`,
      select: 'novel_id',
      limit: 1
    }, options);
    novelId = Number(rows[0]?.novel_id);
  }

  const isDirect = DIRECT_MUTATION_ACTIONS.has(action);
  let result;
  try {
    result = isDirect
      ? await directMutation(action, data, options)
      : await forwardAction(action, data, options);
  } catch (error) {
    if (['createAuthorSubmission', 'createTagSubmission', 'submitGlossaryRequest'].includes(action)) {
      const errors = {
        SUBMISSION_DUPLICATE: 'У вас уже есть такая заявка на рассмотрении.',
        SUBMISSION_HOURLY_LIMIT: 'Можно отправить до пяти заявок за час. Попробуйте позже.',
        SUBMISSION_PENDING_LIMIT: 'У вас уже десять заявок на рассмотрении. Дождитесь решения по одной из них.'
      };
      const code = Object.keys(errors).find(key => error.message?.includes(key));
      if (code) return { success: false, code, error: errors[code] };
    }
    throw error;
  }

  if (
    !isDirect &&
    action === 'addChapter' &&
    result?.success !== false &&
    result?.chapter_id &&
    !String(data.volume_name || '').trim()
  ) {
    await supabaseRestRequest('chapters', { chapter_id: `eq.${Number(result.chapter_id)}` }, {
      ...options,
      method: 'PATCH',
      body: {
        volume_name: '',
        volume_order: 1,
        updated_at: new Date().toISOString()
      }
    });
  }

  if (
    !isDirect &&
    result?.success !== false &&
    Number.isFinite(novelId) &&
    (action === 'addChapter' || action === 'deleteChapter')
  ) {
    try {
      const contentsResult = await syncContents(novelId, options);
      return { ...result, contents_updated: true, contents_chapter_count: contentsResult.chapter_count };
    } catch (error) {
      console.error(`[contents] Не удалось обновить содержание новеллы ${novelId}:`, error);
      return { ...result, contents_updated: false, contents_warning: error.message };
    }
  }
  return result;
}

function sendJson(response, statusCode, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store'
  });
  response.end(body);
}

async function readJsonBody(request, maxBytes = 8 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Содержимое главы превышает допустимый размер');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon'
};

async function serveStatic(request, response) {
  const requestUrl = new URL(request.url, 'http://localhost');
  let relativePath;
  try {
    relativePath = decodeURIComponent(requestUrl.pathname);
  } catch {
    return sendJson(response, 400, { success: false, error: 'Некорректный адрес' });
  }
  if (relativePath === '/') relativePath = '/index.html';
  relativePath = relativePath.replace(/^\/+/, '');

  if (!PUBLIC_ROOT_FILES.has(relativePath) && !PUBLIC_ASSET.test(relativePath)) {
    if (request.headers.accept?.includes('text/html') && !/^(?:js|css|assets|vendor)\//i.test(relativePath)) {
      const index = await readFile(path.join(ROOT_DIR, 'index.html'), 'utf8');
      const page = index.replace('<head>', '<head><base href="/"><meta name="lovo-not-found" content="1">');
      response.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(page);
      return;
    }
    sendJson(response, 404, { success: false, error: 'Файл не найден' });
    return;
  }

  const filePath = path.resolve(ROOT_DIR, relativePath);
  if (!filePath.startsWith(ROOT_DIR + path.sep)) {
    sendJson(response, 404, { success: false, error: 'Файл не найден' });
    return;
  }

  try {
    const fileStats = await stat(filePath);
    if (!fileStats.isFile()) throw new Error('Not a file');
    let content = await readFile(filePath);
    if (relativePath.toLowerCase() === 'js/config.js') {
      content = Buffer.concat([Buffer.from("window.LOVO_API_BASE = window.location.origin + '/api';\n"), content]);
    }
    response.writeHead(200, {
      'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': content.length
    });
    response.end(content);
  } catch {
    sendJson(response, 404, { success: false, error: 'Файл не найден' });
  }
}

function getEdgeCorsHeaders(request, options = {}) {
  const configuredOrigins = options.allowedOrigins ?? process.env.ALLOWED_ORIGINS ?? '*';
  const allowedOrigins = Array.isArray(configuredOrigins)
    ? configuredOrigins
    : String(configuredOrigins).split(',').map(value => value.trim()).filter(Boolean);
  const requestOrigin = request.headers.get('origin') || '';
  const allowAnyOrigin = configuredOrigins === '*' || allowedOrigins.includes('*');
  const allowedOrigin = allowAnyOrigin
    ? '*'
    : (allowedOrigins.includes(requestOrigin) ? requestOrigin : allowedOrigins[0] || '*');

  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-session-token',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Vary': 'Origin'
  };
}

function edgeJson(request, status, payload, options = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...getEdgeCorsHeaders(request, options),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function getEdgeApiRoute(pathname) {
  const functionMarker = '/functions/v1/api';
  const functionIndex = pathname.lastIndexOf(functionMarker);
  if (functionIndex !== -1) {
    return pathname.slice(functionIndex + functionMarker.length) || '/';
  }

  const apiMarker = '/api';
  const apiIndex = pathname.lastIndexOf(apiMarker);
  if (apiIndex !== -1) {
    return pathname.slice(apiIndex + apiMarker.length) || '/';
  }

  return pathname || '/';
}

const edgeRequestCoordinator = createRequestCoordinator();

export async function handleEdgeRequest(request, options = {}) {
  const requestUrl = new URL(request.url);
  const route = getEdgeApiRoute(requestUrl.pathname);
  const hostedDriveOAuth = getHostedDriveOAuth(options);
  if (hostedDriveOAuth) {
    let googleConfigPromise;
    options = { ...options, hostedDriveOAuth, getHostedGoogleConfig: () => {
      googleConfigPromise ??= readHostedDriveConfig(options);
      return googleConfigPromise;
    } };
  }
  const coordinator = options.coordinator || edgeRequestCoordinator;
  const directQuery = options.directQuery || handleDirectQuery;
  const forwardAction = options.forwardAction || forwardAppsScriptAction;
  const directMutation = options.directMutation || handleDirectMutation;
  const mutationAction = options.mutationAction || ((action, data, requestOptions) => runMutationAction(action, data, {
    ...options,
    ...requestOptions,
    forwardAction,
    directMutation
  }));

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: getEdgeCorsHeaders(request, options)
    });
  }

  if (request.method === 'POST' && route === '/google/oauth/start' && hostedDriveOAuth) return startHostedDriveOAuth(request, options);
  if (request.method === 'GET' && route === DRIVE_OAUTH_CALLBACK && hostedDriveOAuth) return finishHostedDriveOAuth(requestUrl, options);

  if (request.method === 'GET' && route === '/health') {
    const supabase = getSupabaseConfig();
    return edgeJson(request, 200, {
      success: true,
      service: 'novel-lair-edge-function',
      mode: 'supabase-edge',
      supabase_configured: supabase.configured
    }, options);
  }

  if (request.method === 'GET' && route === '/supabase/health') {
    try {
      return edgeJson(request, 200, await checkSupabaseConnection(options), options);
    } catch (error) {
      return edgeJson(request, 503, { success: false, error: error.message }, options);
    }
  }

  if (request.method === 'GET' && route === '/google/health') {
    try {
      const result = await checkGoogleDriveConnection(options);
      return edgeJson(request, result.success ? 200 : 503, result, options);
    } catch (error) {
      const config = getGoogleConfig();
      return edgeJson(request, 503, {
        success: false,
        credentials_configured: config.credentialsConfigured,
        connected: false,
        error: error.message
      }, options);
    }
  }

  if (request.method === 'GET' && route === '/novel-gallery-image') {
    try {
      const params = Object.fromEntries(requestUrl.searchParams);
      const image = await openNovelGalleryImage({ ...params, session_token: request.headers.get('x-session-token') }, options);
      if (!image) return edgeJson(request, 404, { success: false, error: 'Изображение недоступно' }, options);
      return new Response(image.body, {
        headers: { ...getEdgeCorsHeaders(request, options), ...galleryImageHeaders(image.mimeType) }
      });
    } catch (error) {
      const failure = await recordApiFailure('getGalleryImage', error, options);
      return edgeJson(request, failure.status, failure.payload, options);
    }
  }

  if (request.method === 'GET' && route === '/query') {
    try {
      const params = Object.fromEntries(requestUrl.searchParams.entries());
      params.session_token = request.headers.get('x-session-token') || params.session_token;
      const result = await directQuery(params.action, params, options);
      return edgeJson(request, result.success === false ? 400 : 200, result, options);
    } catch (error) {
      const failure = await recordApiFailure(requestUrl.searchParams.get('action'), error, options);
      return edgeJson(request, failure.status, failure.payload, options);
    }
  }

  if (request.method === 'POST' && route === '/browser-incident') {
    const data = await readJsonBody(request.body ?? [], 1024).catch(() => null);
    const success = await recordBrowserFailure(data, options);
    return edgeJson(request, success ? 200 : 400, { success }, options);
  }

  if (request.method === 'POST' && route === '/action') {
    const startedAt = Date.now();
    const payload = await request.json().catch(() => null);
    const action = String(payload?.action || '').trim();
    if (!action) return edgeJson(request, 400, { success: false, error: 'Не указано действие' }, options);
    try {
      const result = await runHttpMutation(coordinator, mutationAction, action, payload, {
        accountEmailSurface: { hosted: true, origin: request.headers.get('origin') }
      }, options);
      if (result?.[HANDLED_FAILURE]) throw result[HANDLED_FAILURE];
      return edgeJson(request, 200, {
        ...(result && typeof result === 'object' ? result : { success: true, result }),
        server_duration_ms: Date.now() - startedAt
      }, options);
    } catch (error) {
      const failure = await recordApiFailure(action, error, options);
      return edgeJson(request, failure.status, {
        ...failure.payload,
        server_duration_ms: Date.now() - startedAt
      }, options);
    }
  }

  return edgeJson(request, 404, { success: false, error: 'Маршрут не найден' }, options);
}

export function createServer(options = {}) {
  options = { incidentDbRequest: createLocalIncidentDb(path.join(ROOT_DIR, 'site-runtime-incidents.log')), ...options };
  const forwardAction = options.forwardAction || forwardAppsScriptAction;
  const directMutation = options.directMutation || handleDirectMutation;
  const mutationAction = options.mutationAction || ((action, data, requestOptions) => runMutationAction(action, data, {
    ...options,
    ...requestOptions,
    forwardAction,
    directMutation
  }));
  const coordinator = options.coordinator || createRequestCoordinator();

  return http.createServer(async (request, response) => {
    let requestUrl;
    try {
      requestUrl = new URL(request.url, 'http://localhost');
    } catch {
      return sendJson(response, 400, { success: false, error: 'Некорректный адрес' });
    }

    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, X-Session-Token',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
      });
      response.end();
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/api/health') {
      const supabase = getSupabaseConfig();
      sendJson(response, 200, {
        success: true,
        service: 'novel-lair-server',
        mode: 'hybrid-migration',
        supabase_configured: supabase.configured
      });
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/api/supabase/health') {
      try {
        const result = await checkSupabaseConnection();
        sendJson(response, 200, result);
      } catch (error) {
        sendJson(response, 503, { success: false, error: error.message });
      }
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/api/google/health') {
      try {
        const result = await checkGoogleDriveConnection();
        sendJson(response, result.success ? 200 : 503, result);
      } catch (error) {
        const config = getGoogleConfig();
        sendJson(response, 503, {
          success: false,
          credentials_configured: config.credentialsConfigured,
          connected: false,
          error: error.message
        });
      }
      return;
    }

    if (requestUrl.pathname === '/api/google/oauth/start') {
      if (request.method !== 'POST') return sendJson(response, 405, { success: false, error: 'Подключение запускается из админ-панели.' });
      const origin = getLocalOAuthOrigin(request);
      if (!origin || (request.headers.origin && request.headers.origin !== origin)) {
        return sendJson(response, 403, { success: false, error: 'Откройте локальную админ-панель.' });
      }
      try {
        const user = await resolveSessionUser({ session_token: request.headers['x-session-token'] }, options);
        const accessError = requireAdministrator(user, true);
        if (accessError) return sendJson(response, 403, accessError);
        const config = options.googleConfig || getGoogleConfig();
        if (!config.credentialsConfigured || !matchesLocalOAuthCallback(config, origin)) {
          return sendJson(response, 400, { success: false, error: 'Откройте админ-панель на порту, указанном для подключения Google.' });
        }
        return sendJson(response, 200, { success: true, authorizationUrl: createGoogleAuthorizationUrl(config, origin) });
      } catch {
        return sendJson(response, 503, { success: false, error: 'Не удалось начать подключение. Попробуйте ещё раз.' });
      }
    }

    if (request.method === 'GET' && requestUrl.pathname === '/api/google/oauth/callback') {
      if (!getLocalOAuthOrigin(request)) return sendJson(response, 403, { success: false, error: 'Подключение доступно только локально.' });
      try {
        const returnOrigin = await completeGoogleAuthorization(requestUrl, { ...options, googleSignal: AbortSignal.timeout(15000) });
        response.writeHead(303, { Location: `${returnOrigin}/?page=admin&section=stats&resource=drive&drive=connected`, 'Cache-Control': 'no-store' });
        response.end();
      } catch {
        response.writeHead(303, { Location: '/?page=admin&section=stats&resource=drive&drive=failed', 'Cache-Control': 'no-store' });
        response.end();
      }
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/api/novel-gallery-image') {
      try {
        const params = Object.fromEntries(requestUrl.searchParams);
        const image = await openNovelGalleryImage({ ...params, session_token: request.headers['x-session-token'] }, options);
        if (!image) return sendJson(response, 404, { success: false, error: 'Изображение недоступно' });
        response.writeHead(200, { 'Access-Control-Allow-Origin': '*', ...galleryImageHeaders(image.mimeType) });
        const stream = Readable.fromWeb(image.body);
        response.on('close', () => stream.destroy());
        stream.on('error', () => response.destroy()).pipe(response);
      } catch (error) {
        const failure = await recordApiFailure('getGalleryImage', error, options);
        sendJson(response, failure.status, failure.payload);
      }
      return;
    }

    if (request.method === 'GET' && requestUrl.pathname === '/api/query') {
      try {
        const params = Object.fromEntries(requestUrl.searchParams.entries());
        params.session_token = request.headers['x-session-token'] || params.session_token;
        const result = await handleDirectQuery(params.action, params, { ...options, localOAuthOrigin: getLocalOAuthOrigin(request) });
        sendJson(response, result.success === false ? 400 : 200, result);
      } catch (error) {
        const failure = await recordApiFailure(requestUrl.searchParams.get('action'), error, options);
        sendJson(response, failure.status, failure.payload);
      }
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/api/browser-incident') {
      const data = await readJsonBody(request, 1024).catch(() => null);
      const success = await recordBrowserFailure(data, options);
      sendJson(response, success ? 200 : 400, { success });
      return;
    }

    if (request.method === 'POST' && requestUrl.pathname === '/api/action') {
      const startedAt = Date.now();
      const payload = await readJsonBody(request).catch(() => null);
      const action = String(payload?.action || '').trim();
      if (!action) return sendJson(response, 400, { success: false, error: 'Не указано действие' });
      try {
        const result = await runHttpMutation(coordinator, mutationAction, action, payload, {
          accountEmailSurface: { origin: request.headers.origin, host: request.headers.host, port: request.socket.localPort }
        }, options);
        if (result?.[HANDLED_FAILURE]) throw result[HANDLED_FAILURE];
        sendJson(response, 200, {
          ...(result && typeof result === 'object' ? result : { success: true, result }),
          server_duration_ms: Date.now() - startedAt
        });
      } catch (error) {
        const failure = await recordApiFailure(action, error, options);
        sendJson(response, failure.status, {
          ...failure.payload,
          server_duration_ms: Date.now() - startedAt
        });
      }
      return;
    }

    if (request.method === 'GET' || request.method === 'HEAD') {
      await serveStatic(request, response);
      return;
    }

    sendJson(response, 404, { success: false, error: 'Маршрут не найден' });
  });
}

export function startServer(options = {}) {
  const port = Number(options.port ?? process.env.PORT ?? 3000);
  const host = options.host || process.env.HOST || '127.0.0.1';
  const server = createServer(options);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve(server);
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await startServer();
  const address = server.address();
  console.log(`Логово новелл: http://${address.address}:${address.port}`);
}

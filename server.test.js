import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
// Тестовый процесс не включает доставку по настройкам настоящего .env.
process.env.AUTH_EMAIL_ENABLED = 'false';
import {
  createRequestCoordinator,
  createServer,
  checkGoogleDriveConnection,
  buildChapterDocumentUpdateRequests,
  buildContentsDocumentUpdateRequests,
  extractChapterContentFromGoogleDocument,
  forwardAppsScriptAction,
  getGoogleConfig,
  getMutationLockKey,
  getSupabaseConfig,
  supabaseRestRequest,
  grantPermissionDirect,
  createChapterNotificationsDirect,
  getNotificationShelfSettingsDirect,
  updateNotificationShelfSettingDirect,
  markNotificationReadDirect,
  createNovelDirect,
  updateNovelDirect,
  setNovelVisibilityDirect,
  createAuthorSubmissionDirect,
  deleteAvatarDirect,
  deleteNovelDirect,
  deleteUserDirect,
  permanentDeleteChapterDirect,
  restoreNovelDirect,
  restoreFromTrashDirect,
  handleEdgeRequest,
  handleDirectQuery,
  handleDirectMutation,
  parseJsonp,
  runMutationAction,
  setNovelDetailsLayoutDirect,
  setUserBlockedDirect
} from './server.js';

test('удаление в общем глоссарии проверяет права, область термина и подтверждённые подтемы', async () => {
  const writes = [];
  const options = {
    config: { configured: true, url: 'https://example.invalid', key: 'test' },
    fetchImpl: async () => Response.json([{ expires_at: '2099-01-01', users: { user_id: 2, role: 'admin' } }]),
    forwardAction: () => assert.fail('Действие должно обрабатываться локально'),
    dbRequest: async (table, query, { method, body }) => {
      writes.push({ table, query, method, body });
      return table === 'glossary_terms' ? [{ term_id: 42 }] : true;
    }
  };
  for (const [action, data] of [
    ['deleteCommonGlossaryTerm', { term_id: 42 }],
    ['deleteCommonGlossaryTopic', { topic_id: 8, child_ids: [9] }]
  ]) {
    assert.equal((await runMutationAction(action, data, options)).success, false);
    assert.equal((await runMutationAction(action, { ...data, session_token: 'test' }, options)).success, true);
  }
  assert.deepEqual(writes, [
    { table: 'glossary_terms', query: { term_id: 'eq.42', novel_id: 'is.null', select: 'term_id' }, method: 'DELETE', body: undefined },
    { table: 'rpc/delete_common_glossary_topic', query: {}, method: 'POST', body: { p_topic_id: '8', p_child_ids: ['9'] } }
  ]);
});

test('права редактора глоссария и удаления учитывают роль и персональные исключения за одно чтение сессии', async () => {
  const accounts = [
    { role: 'owner', permissions: {}, edit: true, remove: true },
    { role: 'admin', permissions: {}, edit: true, remove: true },
    { role: 'admin', permissions: { manage_common_glossary: false }, edit: false, remove: false },
    { role: 'admin', permissions: { delete_common_glossary: false }, edit: true, remove: false },
    { role: 'creator', permissions: { manage_common_glossary: true }, edit: true, remove: false },
    { role: 'reader', permissions: { delete_common_glossary: true }, edit: false, remove: false },
    { role: 'reader', permissions: { manage_common_glossary: true, delete_common_glossary: true }, edit: true, remove: true }
  ];
  for (const { role, permissions, edit, remove } of accounts) {
    for (const [action, data, allowed] of [
      ['saveCommonGlossaryTerm', { term: 'Ци', definition: 'Энергия' }, edit],
      ['saveCommonGlossaryTopic', { title: 'Мир' }, edit],
      ['deleteCommonGlossaryTerm', { term_id: 1 }, remove],
      ['deleteCommonGlossaryTopic', { topic_id: 1, child_ids: [] }, remove]
    ]) {
      let reads = 0;
      let writes = 0;
      const result = await handleDirectMutation(action, { ...data, session_token: 'test' }, {
        config: { configured: true, url: 'https://example.invalid', key: 'test' },
        fetchImpl: async url => {
          assert.match(url.pathname, /\/sessions$/);
          assert.match(url.searchParams.get('select'), /user_permission_overrides\(permissions\)/);
          reads++;
          return Response.json([{ expires_at: '2099-01-01', users: { user_id: 12, role, user_permission_overrides: { permissions } } }]);
        },
        dbRequest: async table => {
          writes++;
          if (table === 'rpc/delete_common_glossary_topic') return true;
          return table === 'glossary_terms' ? [{ term_id: 1 }] : [{ topic_id: 1 }];
        }
      });
      assert.equal(result.success, allowed, `${action}, ${role}, ${JSON.stringify(permissions)}`);
      assert.equal(reads, 1);
      assert.equal(writes, Number(allowed));
    }
  }
});

test('обзор считает выпущенные главы за неделю отдельным запросом без ограничения ленты', async () => {
  const weekly = {};
  const result = await handleDirectQuery('getDashboardData', { session_token: 'test-session' }, {
    config: { configured: true, url: 'https://test.supabase.co', key: 'synthetic-key' },
    fetchImpl: async url => new Response(JSON.stringify([{
      expires_at: new Date(Date.now() + 60000).toISOString(),
      users: { user_id: 0, username: 'Владелец', role: 'owner' }
    }]), { headers: { 'Content-Type': 'application/json' } }),
    dbRequest: async (table, query, options) => {
      if (!options.countOnly) return [];
      if (query.or || query.and) {
        weekly[table] = query;
        return { novels: 2, chapters: 14, users: 0 }[table];
      }
      return 40;
    }
  });
  assert.deepEqual(result.stats.last7Days, { novels: 2, chapters: 14, users: 0 });
  assert.equal(result.stats.chapters, 40);
  assert.match(weekly.chapters.or, /publish_at\.gte\.[^,]+,publish_at\.lte\./);
  assert.match(weekly.chapters.or, /publish_at\.is\.null,created_at\.gte\.[^,]+,created_at\.lte\./);
  assert.equal(weekly.chapters['novels.is_deleted'], 'eq.false');
});

test('чтение Supabase повторяет сетевой сбой один раз, сохранение не повторяется', async () => {
  const config = { configured: true, url: 'https://test.supabase.co', key: 'synthetic-key' };
  let reads = 0;
  const rows = await supabaseRestRequest('settings', {}, { config, fetchImpl: async () => {
    if (++reads === 1) throw new TypeError('fetch failed');
    return { ok: true, text: async () => '[{"value":"default"}]' };
  } });
  assert.equal(reads, 2);
  assert.equal(rows[0].value, 'default');
  let writes = 0;
  await assert.rejects(supabaseRestRequest('settings', {}, { config, method: 'POST', body: {}, fetchImpl: async () => {
    writes++; throw new TypeError('fetch failed');
  } }), /fetch failed/);
  assert.equal(writes, 1);
});

test('зависшее чтение Supabase ограничено двумя попытками, HTTP ошибки не повторяются', async () => {
  const config = { configured: true, url: 'https://test.supabase.co', key: 'synthetic-key' };
  let attempts = 0;
  await assert.rejects(supabaseRestRequest('settings', {}, { config, supabaseReadTimeoutMs: 5,
    fetchImpl: (_, { signal }) => { attempts++; return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })); }
  }), /временно недоступна/);
  assert.equal(attempts, 2);
  let denied = 0;
  await assert.rejects(supabaseRestRequest('settings', {}, { config, fetchImpl: async () => {
    denied++; return { ok: false, status: 403, text: async () => 'Denied' };
  } }), /HTTP 403/);
  assert.equal(denied, 1);
});

test('parseJsonp извлекает ответ Apps Script', () => {
  assert.deepEqual(
    parseJsonp('callback({"status":"completed","result":{"success":true}});', 'callback'),
    { status: 'completed', result: { success: true } }
  );
});

test('переходный сервер дожидается завершения Apps Script', async () => {
  let statusChecks = 0;
  const fetchImpl = async (_url, options = {}) => {
    if (options.method === 'POST') {
      return new Response('OK', { status: 200 });
    }

    statusChecks += 1;
    const callback = new URL(_url).searchParams.get('callback');
    const status = statusChecks === 1
      ? { status: 'pending' }
      : { status: 'completed', result: { success: true, chapter_id: 27 } };
    return new Response(`${callback}(${JSON.stringify(status)});`, { status: 200 });
  };

  const result = await forwardAppsScriptAction('updateChapter', { chapter_id: 27 }, {
    fetchImpl,
    scriptUrl: 'https://example.test/exec',
    pollIntervalMs: 1,
    timeoutMs: 1000
  });

  assert.deepEqual(result, { success: true, chapter_id: 27 });
  assert.equal(statusChecks, 2);
});

test('HTTP-сервер отвечает на проверку здоровья и принимает действие', async t => {
  const server = createServer({
    forwardAction: async (action, data) => ({ success: true, action, value: data.value })
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));

  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const health = await fetch(`${baseUrl}/api/health`).then(response => response.json());
  assert.equal(health.success, true);

  const actionResponse = await fetch(`${baseUrl}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'example', data: { value: 42 } })
  }).then(response => response.json());

  assert.equal(actionResponse.success, true);
  assert.equal(actionResponse.action, 'example');
  assert.equal(actionResponse.value, 42);
});

test('Supabase Edge Function принимает GET и POST запросы', async () => {
  const queryResponse = await handleEdgeRequest(
    new Request('https://example-ref.supabase.co/functions/v1/api/query?action=getExample&value=17', {
      headers: { Origin: 'https://reader.example' }
    }),
    {
      allowedOrigins: ['https://reader.example'],
      directQuery: async (action, params) => ({ success: true, action, value: params.value })
    }
  );
  assert.equal(queryResponse.status, 200);
  assert.equal(queryResponse.headers.get('access-control-allow-origin'), 'https://reader.example');
  assert.deepEqual(await queryResponse.json(), {
    success: true,
    action: 'getExample',
    value: '17'
  });

  const actionResponse = await handleEdgeRequest(
    new Request('https://example-ref.supabase.co/functions/v1/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'saveExample', data: { value: 42 } })
    }),
    {
      mutationAction: async (action, data) => ({ success: true, action, value: data.value })
    }
  );
  assert.equal(actionResponse.status, 200);
  const result = await actionResponse.json();
  assert.equal(result.success, true);
  assert.equal(result.action, 'saveExample');
  assert.equal(result.value, 42);
  assert.equal(Number.isFinite(result.server_duration_ms), true);
});

test('Supabase Edge Function отвечает на предварительную CORS-проверку', async () => {
  const response = await handleEdgeRequest(
    new Request('https://example-ref.supabase.co/functions/v1/api/action', {
      method: 'OPTIONS',
      headers: { Origin: 'https://reader.example' }
    }),
    { allowedOrigins: ['https://reader.example'] }
  );

  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://reader.example');
  assert.match(response.headers.get('access-control-allow-headers'), /content-type/);
});

test('перенесённые изменения не вызывают мост Apps Script', async t => {
  let bridgeCalls = 0;
  let directCalls = 0;
  const server = createServer({
    forwardAction: async () => {
      bridgeCalls += 1;
      return { success: false };
    },
    directMutation: async (action, data) => {
      directCalls += 1;
      return { success: true, action, email: data.email };
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const address = server.address();
  const result = await fetch(`http://127.0.0.1:${address.port}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'loginWithEmail',
      data: { email: 'reader@example.test', password: 'secret' },
      mutation_id: 'direct-login-test'
    })
  }).then(response => response.json());

  assert.equal(result.success, true);
  assert.equal(directCalls, 1);
  assert.equal(bridgeCalls, 0);
});

test('одновременные сохранения одной главы выполняются по очереди', async () => {
  const coordinator = createRequestCoordinator();
  const events = [];

  const first = coordinator.run({
    mutationId: 'first',
    lockKey: 'chapter:27',
    task: async () => {
      events.push('first:start');
      await new Promise(resolve => setTimeout(resolve, 15));
      events.push('first:end');
      return 1;
    }
  });
  const second = coordinator.run({
    mutationId: 'second',
    lockKey: 'chapter:27',
    task: async () => {
      events.push('second:start');
      events.push('second:end');
      return 2;
    }
  });

  assert.deepEqual(await Promise.all([first, second]), [1, 2]);
  assert.deepEqual(events, ['first:start', 'first:end', 'second:start', 'second:end']);
});

test('повтор одного mutation_id не запускает сохранение дважды', async () => {
  const coordinator = createRequestCoordinator();
  let executions = 0;
  const task = () => coordinator.run({
    mutationId: 'same-request',
    lockKey: 'chapter:27',
    task: async () => {
      executions += 1;
      return { success: true };
    }
  });

  const [first, second] = await Promise.all([task(), task()]);
  assert.deepEqual(first, { success: true });
  assert.deepEqual(second, { success: true });
  assert.equal(executions, 1);
});

test('конфигурация Supabase принимает новый и старый серверные ключи', () => {
  const modern = getSupabaseConfig({
    SUPABASE_URL: 'https://example-ref.supabase.co',
    SUPABASE_SECRET_KEY: `sb_secret_${'x'.repeat(40)}`
  });
  assert.equal(modern.configured, true);
  assert.equal(modern.isLegacyKey, false);

  const legacy = getSupabaseConfig({
    SUPABASE_URL: 'https://example-ref.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(80)
  });
  assert.equal(legacy.configured, true);
  assert.equal(legacy.isLegacyKey, true);

  const hosted = getSupabaseConfig({
    SUPABASE_URL: 'https://example-ref.supabase.co',
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: `sb_secret_${'y'.repeat(40)}` })
  });
  assert.equal(hosted.configured, true);
  assert.equal(hosted.isLegacyKey, false);
});

test('конфигурация Google Диска не считает неполные ключи подключением', () => {
  const partial = getGoogleConfig({
    GOOGLE_CLIENT_ID: 'client-id',
    GOOGLE_CLIENT_SECRET: 'client-secret'
  });
  assert.equal(partial.credentialsConfigured, true);
  assert.equal(partial.connected, false);
  assert.equal(partial.redirectUri, 'http://127.0.0.1:3000/api/google/oauth/callback');

  const complete = getGoogleConfig({
    GOOGLE_CLIENT_ID: 'client-id',
    GOOGLE_CLIENT_SECRET: 'client-secret',
    GOOGLE_REFRESH_TOKEN: 'refresh-token'
  });
  assert.equal(complete.connected, true);
});

test('проверка Google Диска обновляет токен и видит корневую папку', async () => {
  const fetchImpl = async url => {
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'temporary-access-token' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    assert.match(String(url), /drive\/v3\/files\/root-folder/);
    return new Response(JSON.stringify({
      id: 'root-folder',
      name: 'Логово новелл',
      mimeType: 'application/vnd.google-apps.folder',
      trashed: false
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const result = await checkGoogleDriveConnection({
    fetchImpl,
    config: {
      clientId: 'client-id',
      clientSecret: 'client-secret',
      refreshToken: 'refresh-token',
      rootFolderId: 'root-folder',
      credentialsConfigured: true,
      connected: true
    }
  });

  assert.equal(result.success, true);
  assert.equal(result.folder.name, 'Логово новелл');
});

test('отозванное подключение Диска объясняется вместо невнятного Bad Request', async () => {
  let calls = 0;
  await assert.rejects(checkGoogleDriveConnection({
    googleConfig: { clientId: 'client', clientSecret: 'secret', refreshToken: 'revoked', rootFolderId: 'root', connected: true },
    fetchImpl: async url => {
      calls++;
      assert.equal(String(url), 'https://oauth2.googleapis.com/token');
      return new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Bad Request' }), { status: 400 });
    }
  }), error => error.code === 'GOOGLE_REAUTH_REQUIRED' && /повторного подключения/.test(error.message) && !/Bad Request/.test(error.message));
  assert.equal(calls, 1);
});

test('Google Docs преобразуется в формат редактора без потери оформления', () => {
  const extracted = extractChapterContentFromGoogleDocument({
    body: {
      content: [
        { paragraph: { elements: [{ textRun: { content: 'Глава 2\n' } }] } },
        {
          paragraph: {
            elements: [
              { textRun: { content: 'Обычный ' } },
              {
                textRun: {
                  content: 'жирный\n',
                  textStyle: {
                    bold: true,
                    foregroundColor: { color: { rgbColor: { red: 1, green: 0, blue: 0 } } },
                    fontSize: { magnitude: 14 }
                  }
                }
              }
            ]
          }
        },
        { paragraph: { elements: [{ horizontalRule: {} }] } },
        {
          paragraph: {
            paragraphStyle: { indentStart: { magnitude: 36 } },
            elements: [{ textRun: { content: 'Цитата\n', textStyle: { italic: true } } }]
          }
        }
      ]
    }
  });

  assert.equal(extracted.content, 'Обычный жирный\n\nЦитата');
  assert.equal(extracted.content_rich.blocks[0].runs[1].bold, true);
  assert.equal(extracted.content_rich.blocks[0].runs[1].color, '#ff0000');
  assert.equal(extracted.content_rich.blocks[0].runs[1].size, 14);
  assert.equal(extracted.content_rich.blocks[1].type, 'divider');
  assert.equal(extracted.content_rich.blocks[2].type, 'quote');
});

test('сохранение главы оставляет таблицу навигации и создаёт настоящую линию', () => {
  const requests = buildChapterDocumentUpdateRequests({
    body: {
      content: [
        { startIndex: 1, endIndex: 10, paragraph: { elements: [] } },
        { startIndex: 10, endIndex: 25, paragraph: { elements: [] } },
        { startIndex: 25, endIndex: 40, table: {} }
      ]
    }
  }, {
    chapter_number: 27,
    chapter_title: 'Название',
    content_rich: {
      version: 1,
      blocks: [
        { type: 'paragraph', runs: [{ text: 'Жирный', bold: true }] },
        { type: 'divider', runs: [] },
        { type: 'quote', runs: [{ text: 'Цитата', italic: true }] }
      ]
    }
  });

  assert.deepEqual(requests[0].deleteContentRange.range, { startIndex: 10, endIndex: 24 });
  assert.ok(!requests.some(request => request.deleteContentRange?.range.endIndex > 24));
  assert.ok(requests.some(request => request.updateParagraphStyle?.paragraphStyle.borderBottom));
  assert.ok(requests.some(request => request.updateTextStyle?.textStyle.bold === true));
  assert.ok(requests.some(request => request.updateTextStyle?.textStyle.italic === true));
});

test('текст новой главы вставляется до завершающего абзаца пустого Google Docs', () => {
  const requests = buildChapterDocumentUpdateRequests({
    body: { content: [{ startIndex: 1, endIndex: 2, paragraph: { elements: [] } }] }
  }, {
    chapter_number: 2,
    chapter_title: 'Новая',
    content: 'Текст главы'
  });
  const insertions = requests.filter(request => request.insertText);
  assert.equal(insertions.length, 2);
  assert.equal(insertions[1].insertText.location.index, 1 + 'Глава 2: Новая'.length);
  assert.ok(insertions[1].insertText.text.startsWith('\n'));
});

test('документ содержания получает тома, абзацы глав и ссылки', () => {
  const requests = buildContentsDocumentUpdateRequests({
    body: { content: [{ startIndex: 1, endIndex: 8, paragraph: { elements: [] } }] }
  }, { title: 'Тест 2' }, [
    {
      volume_name: 'Том 1', volume_order: 1, chapter_number: 1,
      chapter_title: 'Тест', file_id: 'chapter-one'
    },
    {
      volume_name: 'Том 2', volume_order: 2, chapter_number: 2,
      chapter_title: 'Дальше', file_id: 'chapter-two'
    }
  ], 'description-doc');

  assert.deepEqual(requests[0].deleteContentRange.range, { startIndex: 1, endIndex: 7 });
  assert.equal(
    requests[1].insertText.text,
    'Тест 2\nТом 1\nГлава 1: Тест\n\nТом 2\nГлава 2: Дальше'
  );
  const links = requests.filter(request => request.updateTextStyle?.textStyle.link);
  assert.equal(links.length, 3);
  assert.ok(links.some(request => request.updateTextStyle.textStyle.link.url.includes('chapter-one')));
  assert.ok(requests.some(request => (
    request.updateParagraphStyle?.paragraphStyle.namedStyleType === 'HEADING_1'
  )));
});

test('после создания главы мост запускает прямое обновление содержания', async () => {
  let directCalls = 0;
  let bridgeCalls = 0;
  const result = await runMutationAction('addChapter', { novel_id: 10 }, {
    directMutation: async () => {
      directCalls += 1;
      return { success: true, chapter_id: 50 };
    },
    forwardAction: async () => {
      bridgeCalls += 1;
      return { success: false };
    }
  });

  assert.equal(result.success, true);
  assert.equal(directCalls, 1);
  assert.equal(bridgeCalls, 0);
});

test('глава без тома не получает скрытое имя тома', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  let insertedChapter = null;
  const fetchImpl = async (url, options = {}) => {
    const parsedUrl = url instanceof URL ? url : new URL(url);
    const table = parsedUrl.pathname.split('/').at(-1);
    if (table === 'sessions') {
      return new Response(JSON.stringify([{
        expires_at: future,
        users: { user_id: 3, username: 'Создатель', role: 'creator' }
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'novels') {
      return new Response(JSON.stringify([{
        novel_id: 10,
        title: 'Тест 2',
        creator_id: 3,
        folder_id: 'novel-folder',
        is_deleted: false
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'chapters' && options.method === 'POST') {
      insertedChapter = { chapter_id: 53, ...JSON.parse(options.body) };
      return new Response(JSON.stringify([insertedChapter]), {
        status: 201,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (table === 'chapters') {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    throw new Error(`Неожиданный запрос ${parsedUrl}`);
  };
  const result = await handleDirectMutation('addChapter', {
    session_token: 'creator-token',
    novel_id: 10,
    volume_name: '',
    chapter_number: 1,
    chapter_title: 'Тест',
    content: 'Три тестовых слова'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    },
    resolveChapterParentFolder: async () => ({ id: 'chapters-folder' }),
    createChapterDocument: async () => 'google-doc-53',
    updateNovelStats: async () => {},
    updateNovelVolumeStructure: async () => {},
    syncContents: async () => ({ success: true, chapter_count: 1 }),
    syncNavigation: async () => ({ success: true, errors: [] }),
    createChapterNotifications: async () => ({ created: 0 })
  });

  assert.equal(result.success, true);
  assert.equal(insertedChapter.volume_name, '');
  assert.equal(insertedChapter.volume_order, 1);
  assert.equal(insertedChapter.word_count, 3);
});

test('прямое удаление главы скрывает её и обновляет соседей', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  let deletedPatch = null;
  let navigationIds = null;
  const fetchImpl = async (url, options = {}) => {
    const parsedUrl = url instanceof URL ? url : new URL(url);
    const table = parsedUrl.pathname.split('/').at(-1);
    if (table === 'sessions') {
      return new Response(JSON.stringify([{
        expires_at: future,
        users: { user_id: 3, username: 'Создатель', role: 'creator' }
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'novels') {
      return new Response(JSON.stringify([{
        novel_id: 10,
        title: 'Тест 2',
        creator_id: 3,
        folder_id: 'novel-folder',
        is_deleted: false
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'chapters' && options.method === 'PATCH') {
      deletedPatch = JSON.parse(options.body);
      return new Response(JSON.stringify([deletedPatch]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (table === 'chapters' && parsedUrl.searchParams.get('chapter_id')) {
      return new Response(JSON.stringify([{
        chapter_id: 53,
        novel_id: 10,
        chapter_number: 2,
        chapter_title: 'Вторая',
        file_id: 'google-doc-53',
        is_deleted: false
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'chapters') {
      return new Response(JSON.stringify([
        { chapter_id: 52, volume_order: 1, chapter_number: 1, file_id: 'doc-52' },
        { chapter_id: 53, volume_order: 1, chapter_number: 2, file_id: 'doc-53' },
        { chapter_id: 54, volume_order: 1, chapter_number: 3, file_id: 'doc-54' }
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`Неожиданный запрос ${parsedUrl}`);
  };
  const result = await handleDirectMutation('deleteChapter', {
    session_token: 'creator-token',
    chapterId: 53
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    },
    updateNovelStats: async () => {},
    updateNovelVolumeStructure: async () => {},
    trashChapterDocument: async () => {},
    syncContents: async () => ({ success: true }),
    syncNavigation: async (_novelId, ids) => {
      navigationIds = ids;
      return { success: true, errors: [] };
    }
  });

  assert.equal(result.success, true);
  assert.equal(deletedPatch.is_deleted, true);
  assert.deepEqual(navigationIds, [52, 54]);
});

test('групповое удаление глав обновляет новеллу один раз', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  let deletedPatch = null;
  let statsUpdates = 0;
  let contentsUpdates = 0;
  let navigationIds = null;
  const trashedDocuments = [];
  const fetchImpl = async (url, options = {}) => {
    const parsedUrl = url instanceof URL ? url : new URL(url);
    const table = parsedUrl.pathname.split('/').at(-1);
    if (table === 'sessions') {
      return new Response(JSON.stringify([{
        expires_at: future,
        users: { user_id: 3, username: 'Создатель', role: 'creator' }
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'novels') {
      return new Response(JSON.stringify([{
        novel_id: 10,
        title: 'Тест 2',
        creator_id: 3,
        is_deleted: false
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'chapters' && options.method === 'PATCH') {
      deletedPatch = JSON.parse(options.body);
      return new Response(JSON.stringify([{ chapter_id: 53 }, { chapter_id: 54 }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (table === 'chapters' && parsedUrl.searchParams.get('chapter_id')?.startsWith('in.')) {
      return new Response(JSON.stringify([
        { chapter_id: 53, novel_id: 10, volume_order: 1, chapter_number: 2, file_id: 'doc-53' },
        { chapter_id: 54, novel_id: 10, volume_order: 1, chapter_number: 3, file_id: 'doc-54' }
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'chapters') {
      return new Response(JSON.stringify([
        { chapter_id: 52, novel_id: 10, volume_order: 1, chapter_number: 1, file_id: 'doc-52' },
        { chapter_id: 53, novel_id: 10, volume_order: 1, chapter_number: 2, file_id: 'doc-53' },
        { chapter_id: 54, novel_id: 10, volume_order: 1, chapter_number: 3, file_id: 'doc-54' },
        { chapter_id: 55, novel_id: 10, volume_order: 1, chapter_number: 4, file_id: 'doc-55' }
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`Неожиданный запрос ${parsedUrl}`);
  };

  const result = await handleDirectMutation('deleteChaptersBulk', {
    session_token: 'creator-token',
    novel_id: 10,
    chapter_ids: [53, 54]
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    },
    updateNovelStats: async () => { statsUpdates += 1; },
    updateNovelVolumeStructure: async () => {},
    trashChapterDocument: async fileId => { trashedDocuments.push(fileId); },
    syncContents: async () => { contentsUpdates += 1; return { success: true }; },
    syncNavigation: async (_novelId, ids) => {
      navigationIds = ids;
      return { success: true, errors: [] };
    }
  });

  assert.equal(result.success, true);
  assert.equal(result.deleted_count, 2);
  assert.equal(deletedPatch.is_deleted, true);
  assert.equal(statsUpdates, 1);
  assert.equal(contentsUpdates, 1);
  assert.deepEqual(trashedDocuments.sort(), ['doc-53', 'doc-54']);
  assert.deepEqual(navigationIds, [52, 55]);
});

test('содержание не показывает заголовок для главы без тома', () => {
  const requests = buildContentsDocumentUpdateRequests({
    body: { content: [{ startIndex: 1, endIndex: 8, paragraph: { elements: [] } }] }
  }, { title: 'Тест 2' }, [{
    volume_name: '', volume_order: 1, chapter_number: 1,
    chapter_title: 'Тест', file_id: 'chapter-one'
  }], 'description-doc');

  assert.equal(requests[1].insertText.text, 'Тест 2\nГлава 1: Тест');
  assert.ok(!requests[1].insertText.text.includes('Основной том'));
  assert.ok(!requests.some(request => (
    request.updateParagraphStyle?.paragraphStyle.namedStyleType === 'HEADING_1'
  )));
});

test('страница чтения получает текст и навигацию без Apps Script', async () => {
  const fetchImpl = async url => {
    const parsedUrl = url instanceof URL ? url : new URL(url);
    if (parsedUrl.hostname === 'oauth2.googleapis.com') {
      return new Response(JSON.stringify({ access_token: 'google-access', expires_in: 3600 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (parsedUrl.hostname === 'docs.googleapis.com') {
      return new Response(JSON.stringify({
        body: {
          content: [
            { paragraph: { elements: [{ textRun: { content: 'Глава 2\n' } }] } },
            { paragraph: { elements: [{ textRun: { content: 'Текст главы\n', textStyle: { italic: true } } }] } }
          ]
        }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    const table = parsedUrl.pathname.split('/').at(-1);
    if (table === 'novels') {
      return new Response(JSON.stringify([{
        novel_id: 8,
        title: 'Новелла',
        slug: 'novel-slug',
        access_type: 'public',
        creator_id: 5,
        is_deleted: false
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'chapters' && parsedUrl.searchParams.has('chapter_number')) {
      return new Response(JSON.stringify([{
        chapter_id: 27,
        novel_id: 8,
        chapter_number: 2,
        chapter_title: 'Вторая',
        file_id: 'google-doc-27',
        is_deleted: false
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'chapters') {
      return new Response(JSON.stringify([
        { chapter_id: 26, novel_id: 8, chapter_number: 1, chapter_title: 'Первая' },
        { chapter_id: 27, novel_id: 8, chapter_number: 2, chapter_title: 'Вторая' },
        { chapter_id: 28, novel_id: 8, chapter_number: 3, chapter_title: 'Третья' }
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`Неожиданный запрос ${parsedUrl}`);
  };
  const result = await handleDirectQuery('getChapter', {
    novel: 'novel-slug',
    chapter: 2
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    },
    googleConfig: {
      clientId: 'client-id',
      clientSecret: 'client-secret',
      refreshToken: 'refresh-token',
      connected: true
    }
  });

  assert.equal(result.success, true);
  assert.equal(result.chapter.content, 'Текст главы');
  assert.equal(result.chapter.content_rich.blocks[0].runs[0].italic, true);
  assert.equal(result.chapter.prevChapterNumber, 1);
  assert.equal(result.chapter.nextChapterNumber, 3);
  assert.equal(result.chapter.novel_slug, 'novel-slug');
  assert.equal(result.chapter.novel_access_type, 'public');
});

test('обновление главы записывает документ, имя файла и Supabase напрямую', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  let docsBatch = null;
  let drivePatch = null;
  let chapterPatch = null;
  let contentsSyncNovelId = null;
  const fetchImpl = async (url, options = {}) => {
    const parsedUrl = url instanceof URL ? url : new URL(url);
    if (parsedUrl.hostname === 'oauth2.googleapis.com') {
      return new Response(JSON.stringify({ access_token: 'google-access', expires_in: 3600 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (parsedUrl.hostname === 'docs.googleapis.com' && parsedUrl.pathname.endsWith(':batchUpdate')) {
      docsBatch = JSON.parse(options.body);
      return new Response(JSON.stringify({ replies: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (parsedUrl.hostname === 'docs.googleapis.com') {
      return new Response(JSON.stringify({
        revisionId: 'revision-1',
        body: {
          content: [
            { startIndex: 1, endIndex: 10, paragraph: { elements: [] } },
            { startIndex: 10, endIndex: 25, paragraph: { elements: [] } },
            { startIndex: 25, endIndex: 40, table: {} }
          ]
        }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (parsedUrl.hostname === 'www.googleapis.com') {
      drivePatch = JSON.parse(options.body);
      return new Response(JSON.stringify({ id: 'google-doc-27', ...drivePatch }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const table = parsedUrl.pathname.split('/').at(-1);
    if (table === 'sessions') {
      return new Response(JSON.stringify([{
        expires_at: future,
        users: { user_id: 9, username: 'Создатель', role: 'creator' }
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'chapters' && options.method === 'PATCH') {
      chapterPatch = JSON.parse(options.body);
      return new Response(JSON.stringify([chapterPatch]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (table === 'chapters' && parsedUrl.searchParams.get('select') === 'word_count') {
      return new Response(JSON.stringify([{ word_count: 4 }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (table === 'chapters') {
      return new Response(JSON.stringify([{
        chapter_id: 27,
        novel_id: 8,
        chapter_number: 27,
        chapter_title: 'Старое название',
        file_id: 'google-doc-27',
        is_deleted: false
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'novels' && options.method === 'PATCH') {
      return new Response(options.body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'novels') {
      return new Response(JSON.stringify([{
        novel_id: 8,
        title: 'Новелла',
        creator_id: 9,
        access_type: 'private',
        is_deleted: false
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`Неожиданный запрос ${parsedUrl}`);
  };

  const result = await handleDirectMutation('updateChapter', {
    session_token: 'creator-token',
    chapter_id: 27,
    chapter_number: 27,
    chapter_title: 'Новое название',
    volume_name: 'Том 1',
    content: 'Новый текст из четырёх слов',
    content_rich: {
      version: 1,
      blocks: [{ type: 'paragraph', runs: [{ text: 'Новый текст из четырёх слов', bold: true }] }]
    },
    publish_at: ''
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    },
    googleConfig: {
      clientId: 'client-id',
      clientSecret: 'client-secret',
      refreshToken: 'refresh-token',
      connected: true
    },
    syncContents: async novelId => {
      contentsSyncNovelId = novelId;
      return { success: true, chapter_count: 1 };
    }
  });

  assert.equal(result.success, true);
  assert.equal(docsBatch.writeControl.requiredRevisionId, 'revision-1');
  assert.match(drivePatch.name, /Новое название/);
  assert.equal(chapterPatch.chapter_title, 'Новое название');
  assert.equal(chapterPatch.publish_at, null);
  assert.equal(chapterPatch.word_count, 5);
  assert.equal(contentsSyncNovelId, 8);
});

test('вход проверяет старый хеш пароля и создаёт сессию напрямую', async () => {
  const salt = 'existing-salt';
  const password = 'correct-password';
  const hash = crypto.createHash('sha256').update(`${salt}${password}`).digest('hex');
  let savedSession = null;
  const fetchImpl = async (url, options = {}) => {
    const table = url.pathname.split('/').at(-1);
    if (table === 'users') {
      return new Response(JSON.stringify([{
        user_id: 9,
        username: 'Читатель',
        email: 'reader@example.test',
        role: 'reader',
        password_hash: `${salt}:${hash}`
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'sessions') {
      assert.equal(options.method, 'POST');
      savedSession = JSON.parse(options.body);
      return new Response(JSON.stringify([savedSession]), {
        status: 201,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    throw new Error(`Неожиданная таблица ${table}`);
  };
  const result = await handleDirectMutation('loginWithEmail', {
    email: 'reader@example.test',
    password
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.equal(result.user.user_id, 9);
  assert.equal(savedSession.user_id, 9);
  assert.equal(result.session_token, savedSession.token);
});

test('заблокированная учётная запись не может войти', async () => {
  let sessionsTouched = false;
  const fetchImpl = async (url, options = {}) => {
    const table = url.pathname.split('/').at(-1);
    if (table === 'users') {
      return new Response(JSON.stringify([{
        user_id: 9,
        username: 'Заблокированный',
        email: 'blocked@example.test',
        role: 'reader',
        password_hash: 'salt:not-needed',
        is_banned: true
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'sessions') sessionsTouched = true;
    return new Response('[]', {
      status: options.method === 'POST' ? 201 : 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  const result = await handleDirectMutation('loginWithEmail', {
    email: 'blocked@example.test',
    password: 'secret'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, false);
  assert.equal(result.error, 'Неверный email или пароль');
  assert.equal(sessionsTouched, false);
});

test('сессия заблокированного пользователя считается гостевой', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const fetchImpl = async () => new Response(JSON.stringify([{
    expires_at: future,
    users: {
      user_id: 9,
      username: 'Заблокированный',
      role: 'reader',
      is_banned: true
    }
  }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const result = await handleDirectQuery('getInitialData', {
    scope: 'session',
    session_token: 'blocked-token'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.equal(result.user.user_id, null);
});

test('регистрация создаёт только роль читателя и не хранит открытый пароль', async () => {
  let insertedUser = null;
  const fetchImpl = async (url, options = {}) => {
    const table = url.pathname.split('/').at(-1);
    assert.equal(table, 'users');
    if (options.method === 'POST') {
      insertedUser = JSON.parse(options.body);
      return new Response(JSON.stringify([insertedUser]), {
        status: 201,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const result = await handleDirectMutation('registerWithEmail', {
    username: 'Новый читатель',
    email: 'new@example.test',
    password: 'secret-password'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.equal(insertedUser.role, 'reader');
  assert.notEqual(insertedUser.password_hash, 'secret-password');
  assert.match(insertedUser.password_hash, /^pbkdf2-sha256\$600000\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
});

test('добавление на полку выполняется одним безопасным upsert', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  let shelfRequest = null;
  const fetchImpl = async (url, options = {}) => {
    const table = url.pathname.split('/').at(-1);
    if (table === 'sessions') {
      return new Response(JSON.stringify([{
        expires_at: future,
        users: { user_id: 9, username: 'Читатель', role: 'reader' }
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    shelfRequest = { url, options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify([shelfRequest.body]), {
      status: 201,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  const result = await handleDirectMutation('addToReadingList', {
    session_token: 'reader-token',
    novel_id: 8,
    list_type: 'favorite'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.equal(shelfRequest.body.user_id, 9);
  assert.equal(shelfRequest.body.novel_id, 8);
  assert.equal(shelfRequest.url.searchParams.get('on_conflict'), 'user_id,novel_id');
  assert.match(shelfRequest.options.headers.Prefer, /merge-duplicates/);
});

test('уведомления о новой главе создаются только для включённых полок', async () => {
  let inserted = null;
  const dbRequest = async (table, query, options = {}) => {
    if (table === 'reading_lists') {
      return [
        { user_id: 2, list_type: 'reading' },
        { user_id: 3, list_type: 'want_to_read' },
        { user_id: 4, list_type: 'favorite' }
      ];
    }
    if (table === 'notification_preferences') {
      assert.equal(query.user_id, 'in.(2,3,4)');
      return [{ user_id: 3, want_to_read_enabled: true }];
    }
    if (table === 'notifications' && options.method === 'POST') {
      inserted = options.body;
      return options.body;
    }
    return [];
  };

  const result = await createChapterNotificationsDirect({
    chapter_id: 27,
    chapter_number: 2,
    chapter_title: 'Возвращение',
    publish_at: null
  }, {
    novel_id: 8,
    title: 'Тестовая новелла'
  }, { dbRequest });

  assert.equal(result.created, 3);
  assert.deepEqual(inserted.map(row => row.user_id), [2, 3, 4]);
  assert.ok(inserted.every(row => row.type === 'new_chapter'));
  assert.match(inserted[0].message, /Глава 2/);
});

test('пиньинь автора можно исправить только администратору и сбросить к автоматическому', async () => {
  const author = { author_id: 11, name: '糖丸丸', aliases: 'Tang Wanwan', pinyin: null };
  const sessionExpiry = new Date(Date.now() + 60_000).toISOString();
  let writes = 0;
  const options = {
    config: { url: 'https://example-ref.supabase.co', key: 'test-key', configured: true },
    fetchImpl: async (url, request) => {
      if (url.pathname.endsWith('/sessions')) {
        const role = url.searchParams.get('token') === 'eq.admin-token' ? 'admin' : 'reader';
        return Response.json([{ expires_at: sessionExpiry, users: { user_id: 9, role } }]);
      }
      assert.ok(url.pathname.endsWith('/authors'));
      if (request.method === 'PATCH') {
        assert.equal(url.searchParams.get('author_id'), 'eq.11');
        author.pinyin = JSON.parse(request.body).pinyin;
        writes += 1;
      }
      return Response.json([author]);
    }
  };
  const change = (session_token, pinyin) => handleDirectMutation('setAuthorPinyin', {
    author_id: 11, session_token, pinyin
  }, options);
  assert.equal((await change('reader-token', 'Tang Wanwan')).success, false);
  assert.equal((await change('admin-token', '糖丸丸')).success, false);
  assert.equal(writes, 0);
  assert.equal((await change('admin-token', 'Tang Wanwan')).author.pinyin, 'Tang Wanwan');
  assert.equal((await handleDirectQuery('getAuthor', { name: author.name }, options)).author.pinyin, 'Tang Wanwan');
  assert.equal((await change('admin-token', '')).author.pinyin, 'Tang Wan Wan');
  assert.equal(author.pinyin, null);
});

test('редактирование автора проверяет права и ссылку, аватар сохраняется через Диск', async () => {
  let author = { author_id: 11, name: '糖丸丸', pinyin: null, official_url: null, avatar_url: null };
  let uploaded = 0;
  const options = {
    config: { url: 'https://test.supabase.co', key: 'test', configured: true },
    googleConfig: { connected: true, clientId: 'test', clientSecret: 'test', refreshToken: 'test' },
    usersFolderId: 'test-users',
    fetchImpl: async (input, request) => {
      const url = new URL(input);
      if (url.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'test-token' });
      if (url.pathname.endsWith('/sessions')) {
        const role = url.searchParams.get('token') === 'eq.admin' ? 'admin' : 'reader';
        return Response.json([{ expires_at: new Date(Date.now() + 60000).toISOString(), users: { user_id: 9, role } }]);
      }
      if (url.pathname === '/drive/v3/files') return Response.json({ files: [{ name: 'Author portraits', mimeType: 'application/vnd.google-apps.folder', id: 'test-folder' }] });
      if (url.pathname === '/upload/drive/v3/files') {
        assert.match(request.body.toString(), /author_11_\d+\.png/);
        uploaded++;
        return Response.json({ id: 'test-image' });
      }
      if (url.pathname === '/drive/v3/files/test-image/permissions') return Response.json({ id: 'test-permission' });
      assert.match(url.pathname, /\/authors$/);
      if (request.method === 'PATCH') author = { ...author, ...JSON.parse(request.body) };
      return Response.json([author]);
    }
  };
  const save = (session_token, official_url) => handleDirectMutation('updateAuthorProfile', {
    author_id: 11, session_token, name: '糖丸丸', bio: 'Тестовое описание', official_url,
    avatar_base64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH1sAAAAASUVORK5CYII='
  }, options);
  assert.equal((await save('reader', 'https://example.org/author')).success, false);
  assert.equal((await save('admin', 'javascript:alert(1)')).success, false);
  assert.equal(uploaded, 0);
  const result = await save('admin', 'https://example.org/author');
  assert.equal(result.author.avatar_url, 'https://lh3.googleusercontent.com/d/test-image');
  assert.equal(result.author.official_url, 'https://example.org/author');
  assert.equal(result.author.pinyin, 'Tang Wan Wan');
  assert.equal(uploaded, 1);
});

test('серия хранит выбранный порядок и не раскрывает закрытые книги читателям', async () => {
  let saved = [];
  const options = {
    config: { url: 'https://test.supabase.co', key: 'test', configured: true },
    fetchImpl: async (url, request) => {
      if (url.pathname.endsWith('/sessions')) return Response.json([{ expires_at: new Date(Date.now() + 60000).toISOString(), users: { user_id: 9, role: 'admin' } }]);
      if (url.pathname.endsWith('/novel_authors')) {
        assert.equal(url.searchParams.get('author_id'), 'eq.11');
        assert.equal(url.searchParams.get('novels.is_deleted'), 'eq.false');
        return Response.json(url.searchParams.has('novels.access_type') ? [{ novel_id: 1 }] : [{ novel_id: 1 }, { novel_id: 2 }]);
      }
      assert.match(url.pathname, /\/author_series$/);
      if (request.method === 'POST') saved = JSON.parse(request.body).series;
      return Response.json([{ series: saved }]);
    }
  };
  const save = (novel_ids, session_token) => handleDirectMutation('saveAuthorSeries', {
    author_id: 11, session_token, series: [{ name: 'Серия', novel_ids }]
  }, options);
  assert.equal((await save([2, 1])).success, false);
  assert.equal((await save([2, 3], 'admin')).success, false);
  assert.equal((await save([1, 1], 'admin')).success, false);
  assert.equal(saved.length, 0);
  assert.equal((await save([2, 1], 'admin')).success, true);
  const get = session_token => handleDirectQuery('getAuthorSeries', { author_id: 11, session_token }, options);
  assert.deepEqual((await get('admin')).series[0].novel_ids, ['2', '1']);
  assert.deepEqual((await get()).series[0].novel_ids, ['1']);
});

test('календарь админки ограничивает диапазон и читает даты только для действующих глав', async () => {
  const calls = [];
  const options = {
    config: { url: 'https://test.supabase.co', key: 'test', configured: true },
    fetchImpl: async url => {
      assert.match(url.pathname, /\/sessions$/);
      const role = url.searchParams.get('token') === 'eq.admin' ? 'admin' : 'reader';
      return Response.json([{ expires_at: new Date(Date.now() + 60000).toISOString(), users: { user_id: 9, role } }]);
    },
    dbRequest: async (table, query) => {
      if (table === 'novel_permissions' || table === 'translation_plans') return [];
      if (table === 'novels') return [{ novel_id: 2, title: 'Тест', creator_id: 9 }];
      assert.equal(table, 'chapters');
      calls.push(query);
      return [{ chapter_id: 17, publish_at: '2026-11-10T10:00:00.000Z' }];
    }
  };
  const query = { start: '2026-11-01T00:00:00.000Z', end: '2026-12-01T00:00:00.000Z' };
  const read = (session_token, dates = query) => handleDirectQuery('getAdminPublicationCalendar', { session_token, ...dates }, options);
  assert.equal((await read('reader')).success, false);
  assert.equal((await read('admin', { ...query, end: '2027-01-01' })).success, false);
  assert.equal(calls.length, 0);
  assert.equal((await read('admin')).events[0].chapter_id, 17);
  assert.equal(calls[0].is_deleted, 'eq.false');
  assert.equal(calls[0].novel_id, 'in.(2)');
  assert.match(calls[0].or, /publish_at\.is\.null,created_at\.gte/);
  assert.match(calls[0].or, /publish_at\.lt\.2026-12-01T00:00:00\.000Z/);
});

test('только владелец настраивает персональные права; запрет и наследование проверяются на сервере', async () => {
  const accounts = {
    owner: { user_id: 0, role: 'admin' },
    admin: { user_id: 9, role: 'admin' },
    reader: { user_id: 10, role: 'reader' },
    banned: { user_id: 11, role: 'reader', is_banned: true }
  };
  const overrides = new Map([[11, { edit_author_profile: true }]]);
  const sessionRow = account => ({
    ...account, user_permission_overrides: overrides.has(account.user_id) ? { permissions: overrides.get(account.user_id) } : null
  });
  const author = { author_id: 1, name: 'Author', official_url: null };
  const options = {
    config: { url: 'https://test.supabase.co', key: 'test', configured: true },
    fetchImpl: async (url, request) => {
      if (url.pathname.endsWith('/sessions')) {
        const account = accounts[url.searchParams.get('token').slice(3)];
        return Response.json(account ? [{ expires_at: new Date(Date.now() + 60000), users: sessionRow(account) }] : []);
      }
      if (url.pathname.endsWith('/users')) {
        const id = Number(url.searchParams.get('user_id').slice(3));
        return Response.json(Object.values(accounts).filter(account => account.user_id === id).map(sessionRow));
      }
      if (url.pathname.endsWith('/user_permission_overrides')) {
        assert.equal(request.method, 'POST');
        const row = JSON.parse(request.body);
        overrides.set(Number(row.user_id), row.permissions);
        return new Response(null, { status: 204 });
      }
      assert.match(url.pathname, /\/authors$/);
      return Response.json([author]);
    }
  };
  const settings = (session_token, user_id) => handleDirectQuery('getUserPermissionOverrides', { session_token, user_id }, options);
  const change = (session_token, user_id, overrides) => handleDirectMutation('setUserPermissionOverrides', { session_token, user_id, overrides }, options);
  const save = session_token => handleDirectMutation('updateAuthorProfile', { session_token, author_id: 1, name: 'Author' }, options);
  const open = session_token => handleDirectQuery('getAuthor', { session_token, id: 1 }, options);
  assert.equal((await settings('admin', 10)).success, false);
  assert.equal((await settings('owner', 10)).role, 'reader');
  assert.equal((await change('reader', 10, { edit_author_profile: true })).success, false);
  assert.equal((await change('admin', 10, { edit_author_profile: true })).success, false);
  assert.equal((await change('owner', 0, { edit_author_profile: false })).success, false);
  assert.equal((await change('owner', 10, { change_roles: true })).success, false);
  assert.equal((await change('owner', 10, { edit_author_profile: 'true' })).success, false);
  assert.equal((await save('reader')).success, false);
  assert.equal((await save('banned')).success, false);
  assert.equal((await save('admin')).success, true);
  assert.equal((await change('owner', 10, { open_author_profile_editor: true })).success, true);
  assert.equal((await open('reader')).can_open_profile, true);
  assert.equal((await open('reader')).can_edit_profile, false);
  assert.equal((await save('reader')).success, false);
  assert.equal((await change('owner', 10, { edit_author_profile: true })).success, true);
  assert.deepEqual((await settings('owner', 10)).overrides, { edit_author_profile: true });
  assert.equal((await save('reader')).success, true);
  assert.equal((await open('reader')).can_edit_profile, true);
  assert.equal((await open('reader')).can_edit_series, false);
  assert.equal((await change('owner', 9, { edit_author_profile: false })).success, true);
  assert.equal((await save('admin')).success, false);
  assert.equal((await open('admin')).can_edit_profile, false);
  assert.equal((await open('admin')).can_edit_series, true);
  assert.equal((await change('owner', 9, {})).success, true);
  assert.equal((await save('admin')).success, true);
});

test('делегированный редактор серий не получает скрытые книги и не удаляет смешанные серии', async () => {
  const privateSeries = { name: 'Смешанная серия', novel_ids: ['1', '2'] };
  const publicSeries = { name: 'Открытая серия', novel_ids: ['1'] };
  let saved = [privateSeries, publicSeries];
  const options = {
    config: { url: 'https://test.supabase.co', key: 'test', configured: true },
    fetchImpl: async (url, request) => {
      if (url.pathname.endsWith('/sessions')) return Response.json([{
        expires_at: new Date(Date.now() + 60000),
        users: { user_id: 10, role: 'reader', user_permission_overrides: { permissions: { edit_author_series: true } } }
      }]);
      if (url.pathname.endsWith('/novel_authors')) {
        const ids = url.searchParams.get('novel_id').slice(4, -1).split(',');
        assert.equal(url.searchParams.get('novels.access_type'), 'eq.public');
        return Response.json(ids.includes('1') ? [{ novel_id: 1 }] : []);
      }
      assert.match(url.pathname, /\/author_series$/);
      if (request.method === 'POST') saved = JSON.parse(request.body).series;
      return Response.json([{ series: saved }]);
    }
  };
  const get = () => handleDirectQuery('getAuthorSeries', { author_id: 11, session_token: 'delegate' }, options);
  const change = series => handleDirectMutation('saveAuthorSeries', { session_token: 'delegate', author_id: 11, series }, options);
  const result = await get();
  assert.deepEqual(result.editor_series, [publicSeries]);
  assert.ok(result.series.every(item => !item.novel_ids.includes('2')));
  assert.equal((await change([privateSeries])).success, false);
  assert.equal((await change([{ ...publicSeries, name: privateSeries.name }])).success, false);
  assert.equal((await change([])).success, true);
  assert.deepEqual(saved, [privateSeries]);
});

test('личная подписка учитывает доступ к новелле и не дублирует уведомление с полки', async () => {
  const publishAt = new Date(Date.now() + 60_000).toISOString();
  let notifications;
  const result = await createChapterNotificationsDirect({ chapter_id: 3, chapter_number: 1, publish_at: publishAt }, {
    novel_id: 8, title: 'Закрытая новелла', creator_id: 2, access_type: 'private'
  }, {
    dbRequest: async (table, query, options) => {
      if (table === 'reading_lists') return [{ user_id: 2, list_type: 'reading' }];
      if (table === 'novel_chapter_subscriptions') return [{ user_id: 2 }, { user_id: 3 }, { user_id: 4 }];
      if (table === 'novel_permissions') return [{ user_id: 3 }];
      if (table === 'notification_preferences') return [];
      assert.equal(table, 'notifications');
      assert.equal(query.on_conflict, 'user_id,type,chapter_id');
      notifications = options.body;
      return [];
    }
  });
  assert.equal(result.created, 2);
  assert.deepEqual(notifications.map(row => [row.user_id, row.chapter_subscription_only, row.available_at]), [
    [2, false, publishAt], [3, true, publishAt]
  ]);
});

test('подписка на главы использует владельца сессии и доступную новеллу', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const writes = [];
  const options = {
    fetchImpl: async (url, request) => {
      const resource = url.pathname.split('/').at(-1);
      if (resource === 'sessions') return Response.json([{ expires_at: future, users: { user_id: 9, role: 'reader' } }]);
      if (resource === 'novels') return Response.json([{ novel_id: 8, access_type: 'public' }]);
      assert.equal(resource, 'set_novel_chapter_subscription');
      assert.equal(request.method, 'POST');
      writes.push(JSON.parse(request.body));
      return Response.json(null);
    },
    config: { url: 'https://example-ref.supabase.co', key: 'test-key', configured: true }
  };
  const guest = await handleDirectMutation('setNovelChapterSubscription', { novel: 8, subscribed: true }, options);
  assert.equal(guest.success, false);
  for (const subscribed of [true, false]) {
    const response = await handleDirectMutation('setNovelChapterSubscription', {
      session_token: 'reader-token', user_id: 42, novel: 8, subscribed
    }, options);
    assert.deepEqual(response, { success: true, subscribed });
  }
  assert.deepEqual(writes, [
    { p_user_id: 9, p_novel_id: 8, p_subscribed: true },
    { p_user_id: 9, p_novel_id: 8, p_subscribed: false }
  ]);
});

test('настройки уведомлений дополняют безопасные значения по умолчанию', async () => {
  const result = await getNotificationShelfSettingsDirect({ user_id: 9 }, {
    dbRequest: async table => {
      assert.equal(table, 'notification_preferences');
      return [{ reading_enabled: false }];
    }
  });

  assert.equal(result.success, true);
  assert.equal(result.settings.reading, false);
  assert.equal(result.settings.favorite, true);
  assert.equal(result.settings.want_to_read, false);
});

test('изменение настройки уведомлений сохраняется только для владельца сессии', async () => {
  let saved = null;
  const result = await updateNotificationShelfSettingDirect({
    list_type: 'completed',
    enabled: true
  }, { user_id: 9 }, {
    dbRequest: async (_table, _query, options) => {
      saved = options.body;
      return [options.body];
    }
  });

  assert.equal(result.success, true);
  assert.equal(saved.user_id, 9);
  assert.equal(saved.completed_enabled, true);
});

test('прочтение уведомления ограничено текущим пользователем', async () => {
  let filters = null;
  const result = await markNotificationReadDirect({ notification_id: 44 }, { user_id: 9 }, {
    dbRequest: async (_table, query) => {
      filters = query;
      return [];
    }
  });

  assert.equal(result.success, true);
  assert.equal(filters.notification_id, 'eq.44');
  assert.equal(filters.user_id, 'eq.9');
});

test('отметка прочитанной главы обновляет прогресс напрямую', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  let savedProgress = null;
  const fetchImpl = async (url, options = {}) => {
    const table = url.pathname.split('/').at(-1);
    let data = [];
    if (table === 'sessions') {
      data = [{ expires_at: future, users: { user_id: 9, username: 'Читатель', role: 'reader' } }];
    } else if (table === 'chapters' && url.searchParams.has('chapter_id')) {
      data = [{ chapter_id: 27, novel_id: 8, chapter_number: 2 }];
    } else if (table === 'chapters') {
      data = [
        { chapter_id: 26, chapter_number: 1, publish_at: null },
        { chapter_id: 27, chapter_number: 2, publish_at: null }
      ];
    } else if (table === 'reading_progress' && options.method === 'POST') {
      savedProgress = JSON.parse(options.body);
      data = [savedProgress];
    }
    return new Response(JSON.stringify(data), {
      status: options.method === 'POST' ? 201 : 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  const result = await handleDirectMutation('markChapterRead', {
    session_token: 'reader-token',
    chapter_id: 27
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.equal(result.progress, 50);
  assert.deepEqual(savedProgress.read_chapters, [27]);
  assert.equal(savedProgress.last_chapter_number, 2);
});

test('ручная отметка в оглавлении не меняет последнюю открытую главу', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  let savedProgress = null;
  const fetchImpl = async (url, options = {}) => {
    const table = url.pathname.split('/').at(-1);
    let data = [];
    if (table === 'sessions') {
      data = [{ expires_at: future, users: { user_id: 9, username: 'Читатель', role: 'reader' } }];
    } else if (table === 'chapters' && url.searchParams.has('chapter_id')) {
      data = [{ chapter_id: 27, novel_id: 8, chapter_number: 2 }];
    } else if (table === 'chapters') {
      data = [
        { chapter_id: 26, chapter_number: 1, publish_at: null },
        { chapter_id: 27, chapter_number: 2, publish_at: null }
      ];
    } else if (table === 'reading_progress' && options.method === 'POST') {
      savedProgress = JSON.parse(options.body);
      data = [savedProgress];
    } else if (table === 'reading_progress') {
      data = [{
        last_chapter_id: 26,
        last_chapter_number: 1,
        last_paragraph_index: 14,
        read_chapters: [26],
        progress_percent: 50
      }];
    }
    return new Response(JSON.stringify(data), {
      status: options.method === 'POST' ? 201 : 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };

  const result = await handleDirectMutation('markChapterRead', {
    session_token: 'reader-token',
    chapter_id: 27,
    novel_id: 8,
    preserve_last_chapter: true
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.deepEqual(savedProgress.read_chapters, [26, 27]);
  assert.equal(savedProgress.last_chapter_id, 26);
  assert.equal(savedProgress.last_chapter_number, 1);
  assert.equal(savedProgress.last_paragraph_index, 14);
});

test('повторное открытие прочитанной главы делает её последней открытой', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  let savedProgress = null;
  const fetchImpl = async (url, options = {}) => {
    const table = url.pathname.split('/').at(-1);
    let data = [];
    if (table === 'sessions') {
      data = [{ expires_at: future, users: { user_id: 9, username: 'Читатель', role: 'reader' } }];
    } else if (table === 'chapters' && url.searchParams.has('chapter_id')) {
      data = [{ chapter_id: 26, novel_id: 8, chapter_number: 1 }];
    } else if (table === 'chapters') {
      data = [
        { chapter_id: 26, chapter_number: 1, publish_at: null },
        { chapter_id: 27, chapter_number: 2, publish_at: null }
      ];
    } else if (table === 'reading_progress' && options.method === 'POST') {
      savedProgress = JSON.parse(options.body);
      data = [savedProgress];
    } else if (table === 'reading_progress') {
      data = [{
        last_chapter_id: 27,
        last_chapter_number: 2,
        read_chapters: [26, 27],
        progress_percent: 100
      }];
    }
    return new Response(JSON.stringify(data), {
      status: options.method === 'POST' ? 201 : 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };

  const result = await handleDirectMutation('updateReadingProgress', {
    session_token: 'reader-token',
    chapter_id: 26,
    novel_id: 8
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.equal(savedProgress.last_chapter_id, 26);
  assert.equal(savedProgress.last_chapter_number, 1);
  assert.deepEqual(savedProgress.read_chapters, [26, 27]);
  assert.equal(savedProgress.progress_percent, 100);
});

test('следующий номер главы читается напрямую из Supabase', async () => {
  const fetchImpl = async url => {
    assert.equal(url.searchParams.get('novel_id'), 'eq.8');
    assert.equal(url.searchParams.get('order'), 'chapter_number.desc');
    return new Response(JSON.stringify([{ chapter_number: 27 }]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  const result = await handleDirectQuery('getNextChapterNumber', { novel_id: 8 }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });
  assert.deepEqual(result, { success: true, next_number: 28, max_existing: 27 });
});

test('проверка номера главы возвращает найденную главу', async () => {
  const fetchImpl = async () => new Response(JSON.stringify([
    { chapter_id: 49, chapter_title: 'Проверочная глава' }
  ]), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
  const result = await handleDirectQuery('checkChapterNumber', {
    novel_id: 8,
    chapter_number: 27
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });
  assert.equal(result.success, true);
  assert.equal(result.exists, true);
  assert.equal(result.existing_chapter.id, 49);
});

test('сессионная загрузка возвращает авторизованного пользователя', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const fetchImpl = async url => {
    const table = url.pathname.split('/').at(-1);
    const data = table === 'sessions'
      ? [{
          expires_at: future,
          users: {
            user_id: 0,
            username: 'Владелец',
            email: 'owner@example.test',
            role: 'owner',
            avatar_url: null,
            telegram_id: null
          }
        }]
      : [{ value: url.searchParams.get('key') === 'eq.roleTheme' ? 'сянься' : 'adaptive' }];
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };

  const result = await handleDirectQuery('getInitialData', {
    scope: 'session',
    session_token: 'test-token'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.equal(result.user.role, 'owner');
  assert.equal(result.roleTheme, 'сянься');
  assert.ok(result.user.features.includes('admin_panel'));
});

test('полная загрузка для гостя возвращает только публичные новеллы', async () => {
  const fetchImpl = async url => {
    const table = url.pathname.split('/').at(-1);
    const data = {
      novels: [
        {
          novel_id: 1,
          title: 'Публичная',
          alt_titles: 'Другое название | 另一個名字',
          access_type: 'public',
          creator_id: 7,
          creator: { user_id: 7, username: 'Создатель' },
          cover_urls: ['cover-1'],
          novel_authors: [{ authors: { name: 'Автор' } }],
          novel_tags: [{ tags: { tag_id: 3, name: 'Фэнтези' } }]
        },
        { novel_id: 2, title: 'По ссылке', access_type: 'link_only', creator_id: 7 },
        { novel_id: 3, title: 'Приватная', access_type: 'private', creator_id: 7 }
      ],
      tags: [{ tag_id: 3, name: 'Фэнтези', description: null }],
      settings: [{ value: 'midnight' }]
    };
    return new Response(JSON.stringify(data[table] || []), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };

  const result = await handleDirectQuery('getInitialData', { scope: 'full' }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.deepEqual(result.novels.map(novel => novel.novel_id), [1]);
  assert.equal(result.novels[0].author, 'Автор');
  assert.equal(result.novels[0].alt_titles, 'Другое название | 另一個名字');
  assert.equal(result.novels[0].cover_url, 'cover-1');
  assert.equal(result.roleTheme, 'midnight');
  assert.equal(result.novelDetailsLayout, 'adaptive');
  assert.deepEqual(result.tags, [{ id: 3, name: 'Фэнтези', description: '' }]);
  assert.ok(result.config.languages.includes('Китайский'));
});

test('только администратор меняет общий макет страницы новеллы', async () => {
  const calls = [];
  const dbRequest = async (table, params, options = {}) => {
    calls.push({ table, params, method: options.method, body: options.body });
    return options.method === 'PATCH' ? [] : [{ key: 'novelDetailsLayout', value: 'fixed' }];
  };

  const saved = await setNovelDetailsLayoutDirect({ layout: 'fixed' }, {
    user_id: 1,
    role: 'admin'
  }, { dbRequest });
  const denied = await setNovelDetailsLayoutDirect({ layout: 'adaptive' }, {
    user_id: 2,
    role: 'reader'
  }, { dbRequest });

  assert.equal(saved.success, true);
  assert.equal(saved.layout, 'fixed');
  assert.deepEqual(calls.map(call => call.method), ['PATCH', 'POST']);
  assert.deepEqual(calls.at(-1).body, { key: 'novelDetailsLayout', value: 'fixed' });
  assert.equal(denied.success, false);
  assert.equal(calls.length, 2);
});

test('полная загрузка соблюдает список чтения и явные разрешения', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const fetchImpl = async url => {
    const table = url.pathname.split('/').at(-1);
    let data = [];
    if (table === 'sessions') {
      data = [{
        expires_at: future,
        users: { user_id: 9, username: 'Читатель', role: 'reader' }
      }];
    } else if (table === 'reading_lists') {
      data = [{ novel_id: 2 }, { novel_id: 4 }];
    } else if (table === 'novel_permissions') {
      data = [{ novel_id: 3 }];
    } else if (table === 'novels') {
      data = [
        { novel_id: 1, title: 'Публичная', access_type: 'public', creator_id: 7 },
        { novel_id: 2, title: 'По ссылке на полке', access_type: 'link_only', creator_id: 7 },
        { novel_id: 3, title: 'Приватная с доступом', access_type: 'private', creator_id: 7 },
        { novel_id: 4, title: 'Приватная только на полке', access_type: 'private', creator_id: 7 },
        { novel_id: 5, title: 'Чужая по ссылке', access_type: 'link_only', creator_id: 7 },
        { novel_id: 6, title: 'Своя приватная', access_type: 'private', creator_id: 9 }
      ];
    }
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };

  const result = await handleDirectQuery('getInitialData', {
    scope: 'full',
    session_token: 'reader-token'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.deepEqual(result.novels.map(novel => novel.novel_id), [1, 2, 3, 6]);
});

test('списки чтения загружаются напрямую для владельца сессии', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const fetchImpl = async url => {
    const table = url.pathname.split('/').at(-1);
    const data = table === 'sessions'
      ? [{ expires_at: future, users: { user_id: 9, username: 'Читатель', role: 'reader' } }]
      : [
          {
            novel_id: 2,
            list_type: 'reading',
            created_at: '2026-01-01',
            updated_at: '2026-01-03',
            notes: null,
            novel: { novel_id: 2, title: 'Первая', cover_urls: ['cover-2'], updated_at: '2026-01-04' }
          },
          {
            novel_id: 3,
            list_type: 'favorite',
            created_at: '2026-01-02',
            notes: 'Любимое',
            novel: { novel_id: 3, title: 'Вторая', cover_urls: [] }
          }
        ];
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  const result = await handleDirectQuery('getReadingLists', {
    session_token: 'reader-token'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.deepEqual(result.lists.reading.map(item => item.novel_id), [2]);
  assert.deepEqual(result.lists.favorite.map(item => item.novel_id), [3]);
  assert.deepEqual(result.lists.completed, []);
  assert.equal(result.lists.reading[0].novel.title, 'Первая');
  assert.equal(result.lists.reading[0].novel.cover_url, 'cover-2');
  assert.equal(result.lists.reading[0].added_at, '2026-01-01');
  assert.equal(result.lists.reading[0].novel.updated_at, '2026-01-04');
});

test('настройки ширины полок безопасно используют локальный режим до миграции', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const fetchImpl = async url => {
    const table = url.pathname.split('/').at(-1);
    if (table === 'sessions') {
      return new Response(JSON.stringify([{
        expires_at: future,
        users: { user_id: 9, username: 'Читатель', role: 'reader' }
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ code: 'PGRST205', message: "Could not find public.profile_preferences" }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  const result = await handleDirectQuery('getProfilePreferences', {
    session_token: 'reader-token'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.equal(result.synced, false);
  assert.equal(result.preferences.shelf_nav_width, 180);
});

test('описание профиля сохраняется только для владельца текущей сессии', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  let savedBody = null;
  const fetchImpl = async (url, options = {}) => {
    const table = url.pathname.split('/').at(-1);
    if (table === 'sessions') {
      return new Response(JSON.stringify([{
        expires_at: future,
        users: { user_id: 9, username: 'Читатель', role: 'reader' }
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'users' && options.method === 'PATCH') {
      savedBody = JSON.parse(options.body);
      assert.equal(url.searchParams.get('user_id'), 'eq.9');
      return new Response(JSON.stringify([{ user_id: 9 }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const result = await handleDirectMutation('updateProfileBio', {
    session_token: 'reader-token',
    bio: 'Перевожу истории и собираю любимые новеллы.'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.deepEqual(savedBody, { bio: 'Перевожу истории и собираю любимые новеллы.' });
});

test('сигнал присутствия обновляет активность только текущего пользователя', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  let savedBody = null;
  const fetchImpl = async (url, options = {}) => {
    const table = url.pathname.split('/').at(-1);
    if (table === 'sessions') {
      return new Response(JSON.stringify([{
        expires_at: future,
        users: { user_id: 9, username: 'Читатель', role: 'reader' }
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'users' && options.method === 'PATCH') {
      assert.equal(url.searchParams.get('user_id'), 'eq.9');
      savedBody = JSON.parse(options.body);
      return new Response(JSON.stringify([{ user_id: 9 }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const result = await handleDirectMutation('touchPresence', {
    session_token: 'reader-token'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.equal(result.is_online, true);
  assert.ok(!Number.isNaN(new Date(savedBody.last_active).getTime()));
});

test('публичный профиль сообщает только статус онлайна без точного времени активности', async () => {
  const fetchImpl = async url => {
    const table = url.pathname.split('/').at(-1);
    const data = table === 'users'
      ? [{
          user_id: 9,
          username: 'Читатель',
          avatar_url: null,
          bio: '',
          created_at: '2026-01-01T00:00:00.000Z',
          last_active: new Date().toISOString()
        }]
      : [];
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  const result = await handleDirectQuery('getUserPublicProfile', {
    userId: 9
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.success, true);
  assert.equal(result.user.is_online, true);
  assert.equal(Object.hasOwn(result.user, 'last_active'), false);
});

test('прогресс чтения учитывает только уже опубликованные главы', async () => {
  const futureSession = new Date(Date.now() + 60_000).toISOString();
  const futureChapter = new Date(Date.now() + 3_600_000).toISOString();
  const fetchImpl = async url => {
    const table = url.pathname.split('/').at(-1);
    let data = [];
    if (table === 'sessions') {
      data = [{ expires_at: futureSession, users: { user_id: 9, username: 'Читатель', role: 'reader' } }];
    } else if (table === 'reading_progress') {
      data = [{
        last_chapter_id: 27,
        last_chapter_number: 2,
        last_paragraph_index: 4,
        progress_percent: 50,
        read_chapters: [26, 27],
        updated_at: '2026-01-03'
      }];
    } else if (table === 'chapters') {
      data = [{ publish_at: null }, { publish_at: '2026-01-01' }, { publish_at: futureChapter }];
    }
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  const result = await handleDirectQuery('getReadingProgress', {
    novel_id: 8,
    session_token: 'reader-token'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.equal(result.total_chapters, 2);
  assert.equal(result.chapters_read, 2);
  assert.deepEqual(result.read_chapters, [26, 27]);
  assert.equal(result.last_paragraph_index, 4);
});

test('созданные пользователем новеллы сохраняют прежний формат карточек', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const fetchImpl = async url => {
    const table = url.pathname.split('/').at(-1);
    if (table === 'novels') {
      assert.doesNotMatch(url.searchParams.get('select'), /(^|,)cover_url(,|$)/);
    }
    const data = table === 'sessions'
      ? [{ expires_at: future, users: { user_id: 9, username: 'Создатель', role: 'creator' } }]
      : [{
          novel_id: 8,
          title: 'Новелла',
          cover_urls: ['cover-main', 'cover-alt'],
          chapter_count: 27,
          access_type: 'private',
          is_deleted: false,
          translation_status: 'Продолжается'
        }];
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  const result = await handleDirectQuery('getMyCreatedNovels', {
    session_token: 'creator-token'
  }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });

  assert.deepEqual(result.novels, [{
    novel_id: 8,
    title: 'Новелла',
    cover_url: 'cover-main',
    chapter_count: 27,
    access_type: 'private',
    is_deleted: false,
    translation_status: 'Продолжается'
  }]);
});

test('теги преобразуются в клиентский формат', async () => {
  const fetchImpl = async () => new Response(JSON.stringify([
    { tag_id: 3, name: 'Фэнтези', description: null }
  ]), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
  const result = await handleDirectQuery('getTags', {}, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });
  assert.deepEqual(result.tags, [{ id: 3, name: 'Фэнтези', description: '' }]);
});

test('публичная страница новеллы собирается вместе с главами', async () => {
  const fetchImpl = async url => {
    if (url.pathname.endsWith('/novels')) {
      return new Response(JSON.stringify([{
        novel_id: 8,
        title: 'Тестовая новелла',
        slug: 'test-novel',
        access_type: 'public',
        creator_id: 5,
        is_deleted: false,
        creator: { user_id: 5, username: 'Автор' },
        novel_authors: [{ authors: { name: 'Писатель' } }],
        novel_tags: [{ tags: { tag_id: 3, name: 'Фэнтези' } }]
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname.endsWith('/chapters')) {
      return new Response(JSON.stringify([{
        chapter_id: 27,
        novel_id: 8,
        chapter_number: 27,
        chapter_title: 'Глава',
        publish_at: null
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`Неожиданный путь ${url.pathname}`);
  };
  const result = await handleDirectQuery('getNovel', { id: 8 }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });
  assert.equal(result.success, true);
  assert.equal(result.novel.author, 'Писатель');
  assert.equal(result.novel.chapters.length, 1);
  assert.deepEqual(result.novel.tags, [{ id: 3, name: 'Фэнтези' }]);
  assert.equal(result.novel.can_edit, false);
  assert.equal(result.novel.can_manage_access, false);
});

test('право перевода открывает редактор без управления новеллой', async () => {
  for (const [userId, permission, canEdit, canManage] of [
    [5, null, true, true],
    [9, 'translate', true, false],
    [9, 'edit', true, false],
    [9, 'read', false, false]
  ]) {
    let permissionReads = 0;
    const result = await handleDirectQuery('getNovel', { id: 8, session_token: 'test-session' }, {
      config: { configured: true, url: 'https://test.supabase.co', key: 'synthetic-key' },
      fetchImpl: async url => {
        const table = url.pathname.split('/').at(-1);
        if (table === 'novel_permissions') permissionReads++;
        const data = table === 'novels' ? [{ novel_id: 8, creator_id: 5, access_type: 'private' }]
          : table === 'sessions' ? [{ expires_at: new Date(Date.now() + 60000).toISOString(), users: { user_id: userId, role: 'reader' } }]
          : table === 'novel_permissions' && permission ? [{ permission }] : [];
        return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
      }
    });
    assert.equal(result.success, true);
    assert.equal(result.novel.can_edit, canEdit);
    assert.equal(result.novel.can_manage_access, canManage);
    assert.equal(permissionReads, canManage ? 0 : 1);
  }
});

test('персональные запреты на чтение и действия применяются независимо от роли и доступа к проекту', async () => {
  const novel = { novel_id: 8, title: 'Публичная новелла', creator_id: 5, access_type: 'public' };
  let overrides = { read_chapter: false, edit_novel: false, grant_novel_permissions: false };
  let chapterReads = 0;
  let sessionReads = 0;
  const options = {
    config: { configured: true, url: 'https://test.supabase.co', key: 'test' },
    fetchImpl: async url => {
      const table = url.pathname.split('/').at(-1);
      if (table === 'novels') return Response.json([novel]);
      if (table === 'sessions') {
        sessionReads++;
        assert.match(url.searchParams.get('select'), /user_permission_overrides\(permissions\)/);
        return Response.json([{ expires_at: new Date(Date.now() + 60000), users: {
          user_id: 5, role: 'creator', user_permission_overrides: { permissions: overrides }
        } }]);
      }
      if (table === 'chapters') chapterReads++;
      return Response.json([]);
    }
  };
  const query = (action, params = {}) => handleDirectQuery(action, { ...params, id: 8, session_token: 'test-session' }, options);
  const result = await query('getNovel');
  assert.equal(result.success, true);
  assert.equal(result.novel.can_read_chapters, false);
  assert.equal(result.novel.can_edit, false);
  assert.equal(result.novel.can_add_chapters, true);
  assert.equal(result.novel.can_grant_novel_permissions, false);
  assert.equal(result.novel.can_revoke_novel_permissions, true);
  assert.equal(sessionReads, 1);
  assert.equal(chapterReads, 0);
  assert.match((await query('getChapter', { novel: 8, chapter: 1 })).error, /Доступ/);
  assert.equal((await query('searchUserForPermission', { novelId: 8, query: 'test' })).success, true);
  overrides.revoke_novel_permissions = false;
  assert.equal((await query('searchUserForPermission', { novelId: 8, query: 'test' })).success, false);
  overrides = { read_novel: false };
  assert.equal((await query('getNovel')).success, false);
});

test('персональные доступы ищут по нику и не раскрывают почту', async () => {
  const user = {
    user_id: 12, username: 'Редактор_12', email: 'private@example.invalid', avatar_url: 'https://images.example.invalid/avatar.png'
  };
  const lookups = [];
  const options = {
    config: { configured: true, url: 'https://test.supabase.co', key: 'test' },
    fetchImpl: async url => {
      const table = url.pathname.split('/').at(-1);
      if (table === 'sessions') {
        return Response.json([{ expires_at: new Date(Date.now() + 60000).toISOString(), users: { user_id: 5, role: 'creator' } }]);
      }
      if (table === 'novels') return Response.json([{ novel_id: 8, creator_id: 5, access_type: 'private' }]);
      if (table === 'novel_permissions') {
        assert.doesNotMatch(url.searchParams.get('select'), /email/);
        return Response.json([{ user_id: user.user_id, permission: 'edit', users: user }]);
      }
      if (table === 'users') {
        assert.equal(url.searchParams.has('email'), false);
        assert.equal(url.searchParams.get('select'), 'user_id,username,avatar_url');
        const query = url.searchParams.get('username');
        lookups.push(query);
        return Response.json(query.includes('Редактор') ? [user] : []);
      }
      return Response.json([]);
    }
  };
  const query = (action, params = {}) => handleDirectQuery(action, { ...params, novelId: 8, session_token: 'test-session' }, options);

  const list = await query('getNovelPermissions');
  assert.equal(list.success, true);
  assert.equal(list.permissions[0].username, user.username);
  assert.equal(list.permissions[0].avatar_url, user.avatar_url);
  assert.equal('email' in list.permissions[0], false);
  for (const nick of ['Редактор', user.username]) {
    assert.deepEqual(await query('searchUserForPermission', { query: nick }), {
      success: true, users: [{ user_id: user.user_id, username: user.username, avatar_url: user.avatar_url }]
    });
  }
  assert.deepEqual(await query('searchUserForPermission', { query: user.email }), { success: true, users: [] });
  assert.deepEqual(lookups, ['ilike.*Редактор*', 'eq.Редактор_12', 'ilike.*private@example.invalid*']);
});

test('link-only новелла не открывается по числовому ID', async () => {
  const fetchImpl = async () => new Response(JSON.stringify([{
    novel_id: 8,
    title: 'Скрытая новелла',
    slug: 'secret-link',
    access_type: 'link_only',
    creator_id: 5,
    is_deleted: false
  }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const result = await handleDirectQuery('getNovel', { id: 8 }, {
    fetchImpl,
    config: {
      url: 'https://example-ref.supabase.co',
      key: `sb_secret_${'x'.repeat(40)}`,
      configured: true,
      isLegacyKey: false
    }
  });
  assert.equal(result.success, false);
  assert.match(result.error, /ограничен/);
});

test('создание новеллы сохраняет базу и папку без Apps Script', async () => {
  const calls = [];
  const dbRequest = async (table, query = {}, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    calls.push({ table, query, method, body: options.body });
    if (table === 'users') return [{ custom_limit_personal: null, custom_limit_community: null }];
    if (table === 'novels' && method === 'POST') return [{ novel_id: 77 }];
    return [];
  };
  const result = await createNovelDirect({
    title: 'Тестовая новелла',
    description: 'Описание',
    access_type: 'public',
    tags: []
  }, {
    user_id: 12,
    username: 'creator',
    role: 'creator'
  }, {
    dbRequest,
    createNovelDriveResources: async novelId => ({
      folderId: `folder-${novelId}`,
      cover: { file_id: null, url: null },
      contentsId: 'contents',
      descriptionId: 'description'
    })
  });

  assert.equal(result.success, true);
  assert.equal(result.novel_id, 77);
  const insert = calls.find(call => call.table === 'novels' && call.method === 'POST');
  assert.equal(insert.body.storage_type, 'community');
  assert.equal(insert.body.creator_id, 12);
  const finalPatch = calls.find(call => call.table === 'novels' && call.method === 'PATCH');
  assert.equal(finalPatch.body.folder_id, 'folder-77');
  assert.equal(calls.some(call => call.table === 'novel_tags' && call.method === 'DELETE'), true);
});

test('ошибка Google Диска откатывает запись создаваемой новеллы', async () => {
  const calls = [];
  const dbRequest = async (table, query = {}, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    calls.push({ table, query, method, body: options.body });
    if (table === 'novels' && method === 'POST') return [{ novel_id: 78 }];
    return [];
  };
  const result = await createNovelDirect({ title: 'Сбой', tags: [] }, {
    user_id: 0,
    username: 'owner',
    role: 'owner'
  }, {
    dbRequest,
    createNovelDriveResources: async () => {
      throw new Error('Drive недоступен');
    }
  });

  assert.equal(result.success, false);
  assert.match(result.error, /Drive недоступен/);
  assert.equal(calls.some(call => call.table === 'novels' && call.method === 'DELETE'), true);
});

test('чужая личная новелла не блокирует публичную, личные дубли проверяются внутри владельца', async () => {
  for (const { access, existingPublic } of [
    { access: 'public', existingPublic: false },
    { access: 'public', existingPublic: true },
    { access: 'private', existingPublic: true },
    { access: 'link_only', existingPublic: true }
  ]) {
    let duplicateQuery;
    const existing = [
      { novel_id: 3, access_type: 'private', creator_id: 11 },
      ...(existingPublic ? [{ novel_id: 4, access_type: 'public', creator_id: 22 }] : [])
    ];
    const result = await createNovelDirect({ title: 'Книга', author: 'Автор', access_type: access, tags: [] },
      { user_id: 0, role: 'owner' }, {
        dbRequest: async (table, query, options = {}) => {
          if (table === 'authors') return [{ author_id: 1 }];
          if (table === 'novel_authors' && query.author_id) {
            duplicateQuery = query;
            return existing.filter(row => 'eq.' + row.access_type === query['novels.access_type'] &&
              (!query['novels.creator_id'] || 'eq.' + row.creator_id === query['novels.creator_id']));
          }
          if (table === 'novels' && options.method === 'POST') return [{ novel_id: 77 }];
          return [];
        },
        createNovelDriveResources: async () => ({ folderId: 'test-folder', cover: {} })
      });
    assert.equal(duplicateQuery['novels.access_type'], 'eq.' + access);
    assert.equal(duplicateQuery['novels.creator_id'], access === 'public' ? undefined : 'eq.0');
    assert.equal(result.success, access !== 'public' || !existingPublic);
  }
});

test('публичный дубль нельзя получить сменой доступа или названия личного проекта', async () => {
  for (const access of ['public', 'private', 'link_only', undefined]) {
    const writes = [];
    const result = await updateNovelDirect({ novel_id: 7, title: 'Книга', ...(access ? { access_type: access } : {}) }, { user_id: 9, role: 'creator' }, {
      dbRequest: async (table, query, options = {}) => {
        if (options.method) { writes.push(options); return []; }
        if (table === 'novels') return [{ novel_id: 7, creator_id: 9, access_type: 'private', novel_authors: [{ authors: { name: 'Автор' } }] }];
        if (table === 'authors') return [{ author_id: 3 }];
        if (table === 'novel_authors') {
          assert.equal(query.novel_id, 'neq.7');
          assert.equal(query['novels.access_type'], 'eq.public');
          return [{ novel_id: 8 }];
        }
        return [];
      }
    });
    assert.equal(result.success, access !== 'public');
    if (access === 'public') {
      assert.equal(writes.length, 0);
      assert.match(result.error, /обратитесь к администрации/);
    } else assert.equal(writes[0].body.access_type, access);
  }
});

test('автосохранение видимости меняет только доступ и не публикует дубликат', async () => {
  const user = { user_id: 9, role: 'creator' };
  const novel = { novel_id: 7, title: 'Книга', creator_id: 9, access_type: 'private', novel_authors: [{ authors: { name: 'Автор' } }] };
  const writes = [];
  const options = {
    dbRequest: async (table, query, request) => {
      if (request.method) {
        writes.push({ table, query, patch: request.body });
        return [{ access_type: request.body.access_type }];
      }
      if (table === 'novels') return [novel];
      if (table === 'authors') return [{ author_id: 3 }];
      if (table === 'novel_authors') return [{ novel_id: 8 }];
      throw new Error(`Unexpected table: ${table}`);
    }
  };
  const setVisibility = (access_type, actor = user) => setNovelVisibilityDirect({ novel_id: 7, access_type, title: 'Не сохранять' }, actor, options);
  assert.equal((await setVisibility('public')).success, false);
  assert.equal((await setVisibility('link_only', { ...user, permission_overrides: { change_novel_visibility: false } })).success, false);
  assert.equal(writes.length, 0);
  assert.deepEqual(await setVisibility('link_only'), { success: true, access_type: 'link_only' });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].table, 'novels');
  assert.deepEqual(writes[0].query, { novel_id: 'eq.7', select: 'access_type' });
  assert.deepEqual(Object.keys(writes[0].patch).sort(), ['access_type', 'updated_at']);
});

test('читатель не обходит запрет создания прямым запросом к серверу', async () => {
  const result = await createNovelDirect({ title: 'Книга' }, { user_id: 9, role: 'reader' }, {
    dbRequest: async () => { throw Error('Database must not be touched'); }
  });
  assert.equal(result.success, false);
  assert.match(result.error, /нет прав/);
});

test('старая запись на полке не сохраняет доступ к новелле, ставшей личной', async () => {
  const result = await handleDirectQuery('getNovel', { id: 7, session_token: 'test-session' }, {
    config: { configured: true, url: 'https://test.supabase.co', key: 'synthetic-key' },
    fetchImpl: async url => {
      const table = url.pathname.split('/').at(-1);
      const data = table === 'novels' ? [{ novel_id: 7, creator_id: 8, access_type: 'private' }]
        : table === 'sessions' ? [{ expires_at: new Date(Date.now() + 60000).toISOString(), users: { user_id: 9, role: 'reader' } }]
        : table === 'reading_lists' ? [{ novel_id: 7 }] : [];
      return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
    }
  });
  assert.equal(result.success, false);
  assert.match(result.error, /ограничен/);
});

test('мягкое удаление и восстановление новеллы не трогают Google Диск', async () => {
  const patches = [];
  const dbRequest = async (table, query = {}, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    if (table === 'novels' && method === 'GET') {
      return [{ novel_id: 10, creator_id: 12, is_deleted: false, folder_id: 'drive-folder' }];
    }
    if (table === 'novels' && method === 'PATCH') patches.push(options.body);
    return [];
  };
  const user = { user_id: 12, role: 'creator' };
  const deleted = await deleteNovelDirect({ novelId: 10, permanent: false }, user, { dbRequest });
  const restored = await restoreNovelDirect({ novelId: 10 }, user, { dbRequest });

  assert.equal(deleted.success, true);
  assert.equal(restored.success, true);
  assert.equal(patches[0].is_deleted, true);
  assert.equal(patches[1].is_deleted, false);
  assert.equal(patches[1].deleted_at, null);
});

test('блокировка новеллы принимает camelCase ID из интерфейса', () => {
  assert.equal(getMutationLockKey('deleteNovel', { novelId: 10 }), 'novel:10');
  assert.equal(getMutationLockKey('restoreNovel', { novelId: 10 }), 'novel:10');
});

test('восстановление главы возвращает документ из корзины Google Диска', async () => {
  const driveStates = [];
  let restored = false;
  const dbRequest = async (table, query = {}, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    if (table === 'chapters' && method === 'GET' && query.chapter_id) {
      return [{
        chapter_id: 49,
        novel_id: 10,
        chapter_number: 1,
        volume_order: 1,
        is_deleted: true,
        file_id: 'chapter-doc'
      }];
    }
    if (table === 'chapters' && method === 'PATCH') {
      restored = true;
      return [{ chapter_id: 49, novel_id: 10, chapter_number: 1, volume_order: 1 }];
    }
    if (table === 'chapters' && query.novel_id) {
      return restored ? [{ chapter_id: 49, chapter_number: 1, volume_order: 1 }] : [];
    }
    return [];
  };
  const result = await restoreFromTrashDirect({ itemType: 'chapter', itemId: 49 }, {
    user_id: 0,
    role: 'owner'
  }, {
    dbRequest,
    setDriveTrashed: async (fileId, value) => driveStates.push([fileId, value]),
    updateNovelStats: async () => {},
    updateNovelVolumeStructure: async () => {},
    syncContents: async () => {},
    syncNavigation: async () => ({ success: true, errors: [] })
  });

  assert.equal(result.success, true);
  assert.deepEqual(driveStates, [['chapter-doc', false]]);
});

test('окончательная очистка главы удаляет запись только после обработки файла', async () => {
  const events = [];
  const dbRequest = async (table, query = {}, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    if (table === 'chapters' && method === 'GET') {
      return [{ chapter_id: 49, novel_id: 10, is_deleted: true, file_id: 'chapter-doc' }];
    }
    if (table === 'novels' && method === 'GET') {
      return [{ novel_id: 10, creator_id: 12, is_deleted: false }];
    }
    if (table === 'chapters' && method === 'DELETE') events.push('database');
    return [];
  };
  const result = await permanentDeleteChapterDirect({ chapterId: 49 }, {
    user_id: 0,
    role: 'owner'
  }, {
    dbRequest,
    setDriveTrashed: async () => events.push('drive'),
    updateNovelStats: async () => {},
    updateNovelVolumeStructure: async () => {},
    syncContents: async () => {}
  });

  assert.equal(result.success, true);
  assert.deepEqual(events, ['drive', 'database']);
});

test('выдача права обновляет существующую запись без дублей', async () => {
  const calls = [];
  const dbRequest = async (table, query = {}, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    calls.push({ table, query, method, body: options.body });
    if (table === 'novels') return [{ novel_id: 10, creator_id: 12, is_deleted: false }];
    if (table === 'users') return [{ user_id: 25 }];
    if (table === 'novel_permissions' && method === 'PATCH') {
      return [{ novel_id: 10, user_id: 25, permission: options.body.permission }];
    }
    return [];
  };
  const result = await grantPermissionDirect({
    novelId: 10,
    targetUserId: 25,
    permission: 'edit'
  }, {
    user_id: 12,
    role: 'creator'
  }, { dbRequest });

  assert.equal(result.success, true);
  assert.equal(calls.some(call => call.table === 'novel_permissions' && call.method === 'PATCH'), true);
  assert.equal(calls.some(call => call.table === 'novel_permissions' && call.method === 'POST'), false);
});

test('заявка на автора сохраняет уникальные альтернативные имена', async () => {
  let submissionBody = null;
  const dbRequest = async (table, _query = {}, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    if (table === 'submissions' && method === 'POST') {
      submissionBody = options.body;
      return [{ submission_id: 91 }];
    }
    return [];
  };
  const result = await createAuthorSubmissionDirect({
    name: 'Автор',
    aliases: ['Псевдоним', 'псевдоним', 'Другой'],
    bio: 'Описание'
  }, { user_id: 12, role: 'reader' }, { dbRequest });

  assert.equal(result.success, true);
  assert.deepEqual(submissionBody.payload.aliases, ['псевдоним', 'Другой']);
  assert.equal(submissionBody.created_by, 12);
});

test('удаление аватара согласованно очищает файл и профиль', async () => {
  const events = [];
  const dbRequest = async (table, _query = {}, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    if (table === 'users' && method === 'GET') {
      return [{ avatar_url: 'https://lh3.googleusercontent.com/d/avatar-file' }];
    }
    if (table === 'users' && method === 'PATCH') {
      events.push(['database', options.body.avatar_url]);
      return [{ user_id: 12 }];
    }
    return [];
  };
  const result = await deleteAvatarDirect({}, { user_id: 12, role: 'reader' }, {
    dbRequest,
    setDriveTrashed: async (fileId, trashed) => events.push(['drive', fileId, trashed])
  });

  assert.equal(result.success, true);
  assert.deepEqual(events, [
    ['drive', 'avatar-file', true],
    ['database', null]
  ]);
});

test('блокировка пользователя завершает его активные сессии', async () => {
  const calls = [];
  const dbRequest = async (table, query, options = {}) => {
    calls.push({ table, query, method: options.method || 'GET', body: options.body });
    if (table === 'users' && !options.method) {
      return [{ user_id: 9, username: 'Читатель', role: 'reader', is_banned: false }];
    }
    if (table === 'users' && options.method === 'PATCH') {
      return [{ user_id: 9, is_banned: true }];
    }
    return [];
  };
  const result = await setUserBlockedDirect(
    { user_id: 9 },
    { user_id: 1, role: 'admin' },
    true,
    { dbRequest }
  );

  assert.equal(result.success, true);
  assert.equal(result.is_banned, true);
  assert.ok(calls.some(call => call.table === 'users' && call.method === 'PATCH' && call.body.is_banned === true));
  assert.ok(calls.some(call => call.table === 'sessions' && call.method === 'DELETE'));
});

test('полное удаление очищает личные записи и передаёт новеллы владельцу', async () => {
  const calls = [];
  const dbRequest = async (table, query, options = {}) => {
    calls.push({ table, query, method: options.method || 'GET', body: options.body });
    if (table === 'users' && !options.method) {
      return [{ user_id: 9, username: 'Создатель', role: 'creator', avatar_url: null }];
    }
    if (table === 'users' && options.method === 'DELETE') {
      return [{ user_id: 9 }];
    }
    return [];
  };
  const result = await deleteUserDirect(
    { user_id: 9 },
    { user_id: 1, role: 'owner' },
    { dbRequest }
  );

  assert.equal(result.success, true);
  assert.ok(calls.some(call => call.table === 'novels' && call.query.owner_id === 'eq.9' && call.body.owner_id === 1));
  assert.ok(calls.some(call => call.table === 'novels' && call.query.creator_id === 'eq.9' && call.body.creator_id === 1));
  for (const table of ['sessions', 'reading_lists', 'reading_progress', 'novel_permissions', 'comments']) {
    assert.ok(calls.some(call => call.table === table && call.method === 'DELETE'));
  }
  assert.ok(calls.some(call => call.table === 'users' && call.method === 'DELETE'));
});

test('администратор не может навсегда удалить пользователя', async () => {
  let dbTouched = false;
  const result = await deleteUserDirect(
    { user_id: 9 },
    { user_id: 2, role: 'admin' },
    { dbRequest: async () => { dbTouched = true; return []; } }
  );

  assert.equal(result.success, false);
  assert.match(result.error, /только владельцу/i);
  assert.equal(dbTouched, false);
});

test('в админ-панели нет раздела полной очистки', async () => {
  const source = await readFile(new URL('./js/admin.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /clearDatabaseConfirm|clearDriveFolderConfirm|clearAllDataExceptUsers/);
  assert.doesNotMatch(source, /admin-tab-database/);
  assert.match(source, /handleToggleUserBlock/);
  assert.match(source, /Удалить навсегда/);
});


test('локальный сервер отдаёт SVG-иконки как изображение, включая URL с версией', async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  for (const asset of ['/assets/icons.svg', '/assets/icons.svg?v=20260920b']) {
    const response = await fetch(baseUrl + asset);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^image\/svg\+xml(?:;|$)/);
    const body = await response.text();
    assert.match(body, /<symbol id="icon-bell"/);
    assert.match(body, /<symbol id="icon-book"/);
  }
});

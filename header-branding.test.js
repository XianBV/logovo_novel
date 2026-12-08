import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { once } from 'node:events';
import { runInNewContext } from 'node:vm';
import { activeBrandVariant, sanitizeBrandSvg } from './header-branding.js';
import { createServer } from './server.js';

const mark = '<svg viewBox="0 0 100 20"><path d="M 0 0 L 100 0 L 100 20 L 0 20 Z"/></svg>';
const path2 = '<svg viewBox="0 0 8 8"><path d="M0,0 L7,0 L7,7 Z"/></svg>';
const fakeTime = Date.parse('2026-12-31T10:00:00.000Z');
const starts = '2026-12-31T09:00:00.000Z';
const ends = '2027-01-02T12:00:00.000Z';
test('Базовые файлы невелики и состоят из безопасных контуров', async () => {
  for (const word of ['lair', 'novels']) {
    const asset = new URL('./assets/branding/' + word + '.svg', import.meta.url);
    assert.ok((await stat(asset)).size < 10_000);
    assert.match(sanitizeBrandSvg(await readFile(asset,'utf8')), /<path /);
  }
});

test('SVG: сервер пропускает только простые контуры без исполняемого или внешнего содержимого', () => {
  assert.match(sanitizeBrandSvg('<?xml version="1.0"?>' + mark), /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  const rejected = [
    '<svg viewBox="0 0 8 8"><text>Знак</text></svg>',
    '<svg viewBox="0 0 8 8"><path d="M0,0L1,1" href="relative.svg"/></svg>',
    mark.replace('<path ', '<path style="fill:red" '),
    mark.replace('<path ', '<path onclick="f()" '),
    mark.replace('<path ', '<path fill="url(#test)" '),
    mark.replace('<path ', '<path transform="scale(NaN)" '),
    mark.replace('<path ', '<path transform="scale(3) invalid" '),
    mark.replace('</svg>', '</svg>content'),
    mark.repeat(2),
    '<!DOCTYPE svg>' + mark,
    mark.replace('0 0 100 20', '0 0 0 20')
  ];
  for (const svg of rejected) assert.throws(() => sanitizeBrandSvg(svg), /SVG/);
});
test('Расписание включает вариант ровно с начала и прекращает в конце; более поздний старт получает приоритет', () => {
  const a = { id:'a',starts,ends };
  const b = { id:'b',starts:'2026-12-31T09:30:00.000Z', ends };
  const state = {mode:'auto',items:[a,b]};
  assert.equal(activeBrandVariant(state, Date.parse(starts)-1),null);
  assert.equal(activeBrandVariant(state, Date.parse(starts)),a);
  assert.equal(activeBrandVariant(state, fakeTime),b);
  assert.equal(activeBrandVariant(state, Date.parse(ends)),null);
  assert.equal(activeBrandVariant({...state,mode:'manual',manualId:'a'}, Date.parse(ends)),a);
  assert.equal(activeBrandVariant({...state,mode:'default'}, fakeTime),null);
});

test('Статус в админке совпадает с сайтом и пропускает границы без видимой смены', async () => {
  const code = await readFile(new URL('./js/header-branding.js', import.meta.url), 'utf8');
  const status = runInNewContext(code + '\nsummarizeBrandSchedule', { document: {addEventListener() {}} });
  const a = {id:'a', starts:'2026-12-31T09:00:00Z', ends:'2026-12-31T10:30:00Z'};
  const b = {id:'b', starts:'2026-12-31T09:30:00Z', ends:'2026-12-31T11:00:00Z'};
  const c = {id:'c', starts:'2026-12-31T11:00:00Z', ends:'2026-12-31T13:00:00Z'};
  const state = {mode:'auto', items:[a,b,c]};
  assert.equal(status(state, Date.parse(a.starts)-1).next.item,a);
  assert.equal(status(state, fakeTime).current,b);
  assert.equal(status(state, fakeTime).next.time,Date.parse(c.starts));
  assert.equal(status(state, fakeTime).next.item,c);
  assert.equal(status(state, Date.parse(c.starts)).next.item,null);
  assert.equal(status(state, Date.parse(c.ends)).next,null);
  for (const mode of ['auto','manual','default']) {
    const s = {...state,mode,manualId:'a'};
    assert.equal(status(s, fakeTime).current,activeBrandVariant(s,fakeTime));
    if (mode !== 'auto') assert.equal(status(s,fakeTime).next,null);
  }
});

test('Примерочная сочетает две строки, не меняя опубликованное состояние', async () => {
  const code = await readFile(new URL('./js/header-branding.js', import.meta.url), 'utf8');
  const { fitting, normalize } = runInNewContext(code + '\n({fitting:brandFittingWords,normalize:normalizeBrandPreview})',
    { document: {addEventListener() {}} });
  const a = { id:'a',starts,ends };
  const b = { id:'b',starts:ends,ends:'2027-01-05T10:00:00.000Z' };
  const states = {lair:{mode:'auto',items:[a]},novels:{mode:'auto',items:[b]}};
  const chosen = {lair:{id:'chosen'},novels:{id:'bottom'}};
  const drafts = {lair:{id:'draft'}};
  const live = fitting(states,'live',chosen,drafts,fakeTime);
  assert.equal(live.words.lair,a);
  assert.equal(live.words.novels,null);
  assert.equal(live.nextTime,Date.parse(ends));
  const next = fitting(states,'next',chosen,drafts,fakeTime);
  assert.equal(next.words.lair,null);
  assert.equal(next.words.novels,b);
  const trial = fitting(states,'fit',chosen,drafts,fakeTime);
  assert.equal(trial.words.lair,drafts.lair);
  assert.equal(trial.words.novels,chosen.novels);
  assert.equal(states.lair.items[0],a);
  assert.match(normalize(mark), /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.throws(() => normalize('not svg'), /SVG/);
});

function fixture(initial = []) {
  const rows = new Map(initial.map(row => [row.slot,row]));
  const users = {
    owner: {user_id:0,role:'owner'},
    reader: {user_id:11,role:'reader'},
    admin: {user_id:12,role:'admin'},
    view: {user_id:13,role:'reader',user_permission_overrides:{permissions:{access_admin:true,view_site_branding:true}}},
    manage: {user_id:14,role:'reader',user_permission_overrides:{permissions:{access_admin:true,view_site_branding:true,manage_site_branding:true}}},
    noAdmin: {user_id:15,role:'reader',user_permission_overrides:{permissions:{view_site_branding:true,manage_site_branding:true}}}
  };
  return {
    config:{ configured:true,url:'https://fixture.invalid',key:'test' },
    async fetchImpl(url, init) {
      assert.equal(url.hostname,'fixture.invalid');
      if (url.pathname.endsWith('/sessions')) {
        const name = url.searchParams.get('token').slice(3);
        return Response.json(users[name] ? [{expires_at:'2099-01-01T00:00:00Z',users:users[name]}] : []);
      }
      assert.ok(url.pathname.endsWith('/site_header_branding'));
      if (init.method === 'POST') {
        const payload = JSON.parse(init.body);
        for (const row of [payload].flat()) {
          assert.ok(['lair','novels'].includes(row.slot));
          rows.set(row.slot,row);
        }
        return new Response(null,{status:201});
      }
      const slot = url.searchParams.get('slot')?.slice(3);
      return Response.json(slot ? [rows.get(slot)].filter(Boolean) : [...rows.values()]);
    }
  };
}
test('Локальный HTTP: отдельные права, активные варианты без черновиков, возврат к базовому и два независимых слова', async t => {
  const server = createServer(fixture());
  t.after(() => { server.closeAllConnections(); server.close(); });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = async (action, token) => (await fetch(base + '/api/query?action=' + action, {headers: token ? {'X-Session-Token':token} : {}})).json();
  const post = async (token, data) => (await fetch(base + '/api/action', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'updateHeaderBranding',data:{session_token:token,...data}})})).json();
  for (const who of [undefined,'reader','admin','noAdmin']) {
    assert.equal((await get('getHeaderBrandingForEdit',who)).success,false);
  }
  assert.equal((await get('getHeaderBrandingForEdit','view')).success,true);
  assert.equal((await post('view',{slot:'lair',command:'default'})).success,false);
  assert.equal((await post('noAdmin',{slot:'lair',command:'default'})).success,false);

  const draft = await post('owner',{slot:'lair',command:'save',label:'Черновик',svg:mark});
  assert.equal(draft.success,true,JSON.stringify(draft));
  assert.equal((await get('getHeaderBranding')).words.lair,null);
  const id=draft.state.items[0].id;
  assert.equal((await post('owner',{slot:'lair',command:'save',id,label:'Зима',starts,ends})).success,true);
  const lower=await post('manage',{slot:'novels',command:'save',label:'Другой рисунок',svg:path2});
  assert.equal(lower.success,true);
  const lowerId=lower.state.items[0].id;
  assert.equal((await post('owner',{slot:'lair',command:'manual',id})).success,true);
  assert.equal((await post('manage',{slot:'novels',command:'manual',id:lowerId})).success,true);
  let display=await get('getHeaderBranding');
  assert.equal(display.words.lair,sanitizeBrandSvg(mark));
  assert.equal(display.words.novels,sanitizeBrandSvg(path2));
  assert.equal(JSON.stringify(display).includes('Зима'),false);
  assert.equal((await post('owner',{slot:'lair',command:'default'})).success,true);
  display=await get('getHeaderBranding');
  assert.equal(display.words.lair,null);
  assert.equal(display.words.novels,sanitizeBrandSvg(path2));
  assert.equal((await post('manage',{slot:'novels',command:'delete',id:lowerId})).success,true);
  assert.equal((await get('getHeaderBranding')).words.novels,null);
  assert.equal((await get('getHeaderBrandingForEdit','owner')).states.lair.items[0].label,'Зима');

  for (const s of ['lair','novels']) {
    const staticImage = await fetch(base + '/assets/branding/' + s + '.svg');
    assert.equal(staticImage.status,200);
    assert.match(staticImage.headers.get('content-type'), /svg/);
  }
});

test('Логотип админки сохраняется независимо и может применяться вместе с логотипом сайта', async t => {
  const server = createServer(fixture());
  t.after(() => server.close());
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const read = async () => (await fetch(base+'/api/query?action=getHeaderBranding')).json();
  const post = async (token,data) => (await fetch(base+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'updateHeaderBranding',data:{session_token:token,...data}})})).json();
  const draft = {slot:'admin',command:'save',label:'Админка',svg:mark};
  assert.equal((await post('view',draft)).success,false);
  const saved = await post('owner',draft);
  assert.equal(saved.success,true,JSON.stringify(saved));
  assert.equal((await read()).adminWord,undefined);
  const id = saved.state.items[0].id;
  const applied = await post('owner',{command:'pair-composition-enable',refs:{admin:id,lair:'preset:ink'}});
  assert.equal(applied.success,true,JSON.stringify(applied));
  const enabled = await read();
  assert.equal(enabled.adminWord,sanitizeBrandSvg(mark));
  assert.ok(enabled.words.lair);
  assert.equal(enabled.words.novels,null);
  const scheduled = await post('owner',{command:'pair-word-schedule',slot:'admin',ref:null,
    starts:'2098-01-01T00:00:00.000Z',ends:'2098-01-02T00:00:00.000Z'});
  assert.equal(scheduled.success,true,JSON.stringify(scheduled));
  assert.equal((await read()).adminWord,enabled.adminWord);
  assert.equal((await post('owner',{command:'default',slot:'lair'})).success,true);
  assert.equal((await read()).adminWord,enabled.adminWord);
  assert.equal((await post('owner',{command:'default',slot:'admin'})).success,true);
  assert.equal((await read()).adminWord,undefined);
});

test('Если БД вариантов недоступна, публичная шапка работает с базовыми файлами', async t => {
  const server = createServer({dbRequest: async () => { throw Error('PGRST205'); }});
  t.after(() => { server.closeAllConnections(); server.close(); });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const response = await fetch('http://127.0.0.1:'+server.address().port+'/api/query?action=getHeaderBranding');
  assert.deepEqual(await response.json(),{success:true,words:{}});
});

test('Пары логотипа: готовые образцы, сохранение без публикации, атомарное включение и расписание', async t => {
  const server = createServer(fixture());
  t.after(() => { server.closeAllConnections(); server.close(); });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const read = async action => (await fetch(base + '/api/query?action=' + action,{headers:{'X-Session-Token':'owner'}})).json();
  const post = async (token,data) => (await fetch(base + '/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'updateHeaderBranding',data:{session_token:token,...data}})})).json();
  const start = await read('getHeaderBrandingForEdit');
  assert.deepEqual(start.presets.map(p=>p.id),['base','moon','ribbon','ink','linear']);
  assert.equal((await post('view',{command:'pair-enable',id:'moon'})).success,false);
  const added = await post('owner',{command:'pair-save',label:'Моя пара',refs:{lair:'preset:moon',novels:null}});
  assert.equal(added.success,true,JSON.stringify(added));
  const id = added.states.lair.pairs.at(-1).id;
  assert.equal((await read('getHeaderBranding')).words.lair,null);
  const enabled = await post('owner',{command:'pair-enable',id});
  assert.equal(enabled.success,true,JSON.stringify(enabled));
  assert.equal(enabled.states.novels.mode,'default');
  assert.equal((await read('getHeaderBranding')).words.lair,start.presets[1].words.lair);
  const scheduled = await post('owner',{command:'pair-schedule',id:'ribbon',starts:'2098-01-01T00:00:00.000Z',ends:'2098-01-02T00:00:00.000Z'});
  assert.equal(scheduled.success,true,JSON.stringify(scheduled));
  assert.equal(scheduled.states.lair.items.at(-1).starts,scheduled.states.novels.items.at(-1).starts);
  assert.equal(scheduled.states.lair.mode,'auto');
  assert.equal(scheduled.states.novels.mode,'auto');
  assert.equal((await read('getHeaderBranding')).words.lair,start.presets[1].words.lair,'Текущая пара остаётся до даты смены');
  const removed = await post('owner',{command:'pair-delete',id});
  assert.equal(removed.success,true);
  assert.equal(removed.states.lair.pairs.length,0);
  assert.ok(removed.states.lair.items.length > 0);
});

test('Старый книжный стиль заменяется техническим, читательская шапка не меняется', async t => {
  const server = createServer(fixture([{slot:'lair',value:JSON.stringify({adminStyle:'classic'})}]));
  t.after(() => { server.closeAllConnections(); server.close(); });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const read = async () => (await fetch(base + '/api/query?action=getHeaderBranding')).json();
  const post = async (token,style) => (await fetch(base + '/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'updateHeaderBranding',data:{session_token:token,command:'pair-admin-style',style}})})).json();
  assert.equal((await read()).adminStyle,'tech');
  assert.equal((await post('view','tech')).success,false);
  assert.equal((await post('owner','missing')).success,false);
  assert.equal((await post('owner','classic')).success,false);
  const result = await read();
  assert.equal(result.adminStyle,'tech');
  assert.deepEqual(result.words,{lair:null,novels:null});
});


test('Карточки меняют только выбранную строку и сохраняют настройки второй строки', async t => {
  const server = createServer(fixture());
  t.after(() => { server.closeAllConnections(); server.close(); });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const read = async action => (await fetch(base + '/api/query?action=' + action,{headers:{'X-Session-Token':'owner'}})).json();
  const post = async (token,data) => (await fetch(base + '/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'updateHeaderBranding',data:{session_token:token,...data}})})).json();
  const options = await read('getHeaderBrandingForEdit');
  const features = {
    lair: options.presets.find(p => p.id === 'ink').words.lair,
    novels: options.presets.find(p => p.id === 'linear').words.novels
  };
  const lower = {command:'pair-word-enable',slot:'novels',ref:'preset:linear'};
  assert.equal((await post('view',lower)).success,false);
  assert.equal((await post('owner',{...lower,slot:'lair'})).success,false);
  assert.equal((await post('owner',lower)).success,true);
  assert.deepEqual((await read('getHeaderBranding')).words,{lair:null,novels:features.novels});
  const upper = {command:'pair-word-enable',slot:'lair',ref:'preset:ink'};
  assert.equal((await post('owner',upper)).success,true);
  assert.deepEqual((await read('getHeaderBranding')).words,features);
  const scheduled = await post('owner',{command:'pair-word-schedule',slot:'novels',ref:null,
    starts:'2098-01-01T00:00:00.000Z',ends:'2098-01-02T00:00:00.000Z'});
  assert.equal(scheduled.success,true,JSON.stringify(scheduled));
  assert.equal(scheduled.states.lair.mode,'manual');
  assert.equal(scheduled.states.novels.mode,'auto');
  assert.deepEqual((await read('getHeaderBranding')).words,features);
  assert.match((await fetch(base+'/assets/branding/admin-tech.svg')).headers.get('content-type'), /svg/);
});

test('Конструктор включает или планирует обе строки атомарно, не сохраняя пару', async t => {
  const server = createServer(fixture());
  t.after(() => { server.closeAllConnections(); server.close(); });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const read = async () => (await fetch(base+'/api/query?action=getHeaderBranding')).json();
  const post = async (token,data) => (await fetch(base+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'updateHeaderBranding',data:{session_token:token,...data}})})).json();
  const command = 'pair-composition-enable';
  const refs = {lair:'preset:ink',novels:'preset:linear'};
  assert.equal((await post('view',{command,refs})).success,false);
  assert.equal((await post('owner',{command,refs:{...refs,novels:'missing'}})).success,false);
  assert.deepEqual((await read()).words,{lair:null,novels:null});
  const applied = await post('owner',{command,refs});
  assert.equal(applied.success,true,JSON.stringify(applied));
  assert.equal(applied.states.lair.pairs.length,0);
  const live = (await read()).words;
  assert.ok(live.lair && live.novels);
  const scheduled = await post('owner',{command:'pair-composition-schedule',refs:{lair:null,novels:null},
    starts:'2098-01-01T00:00:00.000Z',ends:'2098-01-02T00:00:00.000Z'});
  assert.equal(scheduled.success,true,JSON.stringify(scheduled));
  assert.equal(scheduled.states.lair.items.at(-1).starts,scheduled.states.novels.items.at(-1).starts);
  assert.deepEqual((await read()).words,live);
  assert.equal(scheduled.states.lair.pairs.length,0);
});

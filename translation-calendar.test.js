import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { normalizeTranslationRule, readTranslationCalendar, saveTranslationPlan } from './translation-calendar.js';

const dates = { start: '2026-11-01T00:00:00Z', end: '2026-12-01T00:00:00Z' };
const rule = { mode: 'interval', interval: 7, lead: 2, note: 'Приватная заметка', weekdays: [] };

test('календарь ограничен проектами пользователя, включая администраторов', async () => {
  const calls = [];
  const db = async (table, query) => {
    calls.push([table, query]);
    if (table === 'novel_permissions') return [{ novel_id: 2 }];
    if (table === 'novels') {
      assert.equal(query.or, '(creator_id.eq.9,novel_id.in.(2))');
      assert.equal(query['latest.order'], 'chapter_number.desc,created_at.desc.nullslast');
      assert.match(query['released.or'], /publish_at.lte./);
      return [{ novel_id: 1, creator_id: 9, latest: [{ chapter_number: 10, created_at: '2026-11-10' }], released: [{ chapter_number: 9, created_at: '2026-11-03', publish_at: '2026-11-04' }] }, { novel_id: 2, creator_id: 7 }];
    }
    assert.equal(query.novel_id, 'in.(1,2)');
    if (table === 'translation_plans') return [{ novel_id: 2, rule, revision: 4 }];
    assert.equal(table, 'chapters');
    return [{ chapter_id: 4, novel_id: 2 }];
  };
  const result = await readTranslationCalendar(dates, { user_id: 9, role: 'admin' }, db);
  assert.equal(result.success, true);
  assert.equal(result.plans[2].note, rule.note);
  assert.equal(result.novels[0].last_chapter_number, 10);
  assert.equal(result.novels[0].last_added_at, '2026-11-10');
  assert.equal(result.novels[0].last_published_number, 9);
  assert.equal(result.novels[0].last_published_at, '2026-11-04');
  assert.equal(calls[0][1].permission, 'in.(edit,translate)');
  const guest = await readTranslationCalendar(dates, { user_id: null }, () => { throw Error('Unauthorized database access'); });
  assert.equal(guest.success, false);
});

test('пользователь без переводов не получает чужих событий и заметок', async () => {
  const result = await readTranslationCalendar(dates, { user_id: 6, role: 'reader' }, async table => {
    assert.ok(['novels', 'novel_permissions'].includes(table));
    return [];
  });
  assert.deepEqual(result.events, []);
  assert.deepEqual(result.plans, {});
  assert.deepEqual(result.novels, []);
});

test('сервер повторно проверяет права на запись, роль админа не выдаёт доступ к чужому графику', async () => {
  let writes = 0;
  const result = await saveTranslationPlan({ novel_id: 4, rule }, { user_id: 9, role: 'admin' }, async (table, query, options) => {
    if (options?.method) writes++;
    if (table === 'novels') return [{ novel_id: 4, creator_id: 7 }];
    if (table === 'novel_permissions') return [];
    throw Error('Unexpected table');
  });
  assert.equal(result.success, false);
  assert.equal(writes, 0);
});

test('общий график сохраняется с версией, устаревшее изменение не затирает запись', async () => {
  const user = { user_id: 6, role: 'reader' };
  let revision = 2;
  const db = async (table, query, options) => {
    if (table === 'novels') return [{ novel_id: 4, creator_id: 7 }];
    if (table === 'novel_permissions') return [{ novel_id: 4 }];
    assert.equal(table, 'translation_plans');
    assert.equal(options.method, 'PATCH');
    if (query.revision !== 'eq.' + revision) return [];
    revision = options.body.revision;
    return [{ revision }];
  };
  const save = () => saveTranslationPlan({ novel_id: 4, revision: 2, rule }, user, db);
  assert.equal((await save()).plan.revision, 3);
  const stale = await save();
  assert.equal(stale.success, false);
  assert.equal(stale.conflict, true);
});

test('проверяются границы графика, даты и дни недели', () => {
  assert.equal(normalizeTranslationRule({ ...rule, interval: 0 }), null);
  assert.equal(normalizeTranslationRule({ ...rule, interval: 91 }), null);
  assert.equal(normalizeTranslationRule({ ...rule, weekdays: ['7'] }), null);
  assert.equal(normalizeTranslationRule({ ...rule, firstDate: '2026-02-30' }), null);
  assert.equal(normalizeTranslationRule({ ...rule, mode: 'weekday', weekdays: [] }), null);
  assert.equal(normalizeTranslationRule({ ...rule, firstDate: '2026-02-28' }).firstDate, '2026-02-28');
  assert.equal(normalizeTranslationRule({ ...rule, time: '24:00' }), null);
  assert.equal(normalizeTranslationRule({ ...rule, time: '18:60' }), null);
  assert.equal(normalizeTranslationRule({ ...rule, time: '18:30' }).time, '18:30');
  assert.equal(normalizeTranslationRule({ ...rule, timeZone: 'Invalid/Zone' }), null);
  assert.equal(normalizeTranslationRule({ ...rule, timeZone: 'Asia/Qyzylorda' }).timeZone, 'Asia/Qyzylorda');
});

test('повторная загрузка младшей главы и редактирование старших не меняют номер следующей', async () => {
  const context = vm.createContext({});
  vm.runInContext(await readFile(new URL('./js/admin-translation-plans.js', import.meta.url), 'utf8'), context);
  const plans = { 7: rule };
  const novels = [{ novel_id: 7, last_chapter_number: 10, last_added_at: '2026-11-10T10:00:00Z', updated_at: '2026-11-15T10:00:00Z' }];
  const events = context.adminTranslationEvents(plans, novels, new Date(2026, 10, 12));
  assert.equal(events[0].row.next_chapter_number, 11);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'deadline');
  assert.equal(events[0].date.getDate(), 17);
});

test('отложенная глава не закрывает срок и не создаёт следующую задачу до публикации', async () => {
  const context = vm.createContext({});
  vm.runInContext(await readFile(new URL('./js/admin-translation-plans.js', import.meta.url), 'utf8'), context);
  const novels = [{ novel_id: 7, last_chapter_number: 10, last_added_at: '2026-11-10T10:00:00Z', last_scheduled_at: '2026-11-20T10:00:00Z', last_published_number: 9, last_published_at: '2026-11-10T10:00:00Z' }];
  const events = context.adminTranslationEvents({ 7: rule }, novels, new Date(2026, 10, 12));
  assert.equal(events.length, 1);
  assert.equal(events[0].row.next_chapter_number, 10);
  assert.equal(events[0].date.getDate(), 17);
  const overdue = context.adminTranslationEvents({ 7: rule }, novels, new Date(2026, 10, 18));
  assert.ok(overdue.every(event => event.overdue && event.row.next_chapter_number === 10));
  const afterPublication = context.adminTranslationEvents({ 7: rule }, [{ ...novels[0], last_published_number: 10, last_published_at: '2026-11-20T10:00:00Z' }], new Date(2026, 10, 21));
  assert.equal(afterPublication.length, 1);
  assert.equal(afterPublication[0].date.getDate(), 27);
  assert.equal(afterPublication[0].row.next_chapter_number, 11);
});

test('просроченная глава остаётся в исходном дне и напоминает сегодня, не накапливая новые главы', async () => {
  const context = vm.createContext({});
  vm.runInContext(await readFile(new URL('./js/admin-translation-plans.js', import.meta.url), 'utf8'), context);
  const novels = [{ novel_id: 7, last_chapter_number: 9, last_added_at: '2026-11-10T10:00:00Z' }];
  const events = context.adminTranslationEvents({ 7: { ...rule, time: '18:30' } }, novels, new Date(2026, 10, 29));
  assert.equal(events.length, 2);
  assert.equal(events[0].date.getDate(), 17);
  assert.equal(events[0].date.getHours(), 18);
  assert.equal(events[0].date.getMinutes(), 30);
  assert.equal(events[1].date.getDate(), 29);
  assert.equal(events[1].reminder, true);
  assert.ok(events.every(event => event.overdue && event.row.next_chapter_number === 10));
  const released = [{ ...novels[0], last_chapter_number: 10, last_added_at: '2026-11-29T10:00:00' }];
  const next = context.adminTranslationEvents({ 7: rule }, released, new Date(2026, 10, 29, 18));
  assert.equal(next.length, 1);
  assert.equal(next[0].row.next_chapter_number, 11);
  assert.equal(next[0].date.getMonth(), 11);
  assert.equal(next[0].date.getDate(), 6);
});

test('конец перевода останавливает график, дробная часть не выдаётся за полную главу', async () => {
  const context = vm.createContext({});
  vm.runInContext(await readFile(new URL('./js/admin-translation-plans.js', import.meta.url), 'utf8'), context);
  const novel = { novel_id: 7, original_chapter_count: 10, last_chapter_number: 10, last_added_at: '2026-11-10T10:00:00Z' };
  assert.equal(context.adminTranslationEvents({ 7: rule }, [novel], new Date(2026, 10, 11)).length, 0);
  const split = context.adminTranslationEvents({ 7: rule }, [{ ...novel, last_chapter_number: 10.1 }], new Date(2026, 10, 11));
  assert.equal(split.length, 1);
  assert.equal(split[0].row.next_chapter_number, null);
});

test('пропущенные дни недели не накапливают новые главы, после выхода выбирается следующий день', async () => {
  const context = vm.createContext({});
  vm.runInContext(await readFile(new URL('./js/admin-translation-plans.js', import.meta.url), 'utf8'), context);
  const weekly = { mode: 'weekday', weekdays: ['1', '5'], time: '18:30' };
  const novels = [{ novel_id: 7, last_published_number: 9, last_published_at: '2026-11-09T10:00:00' }];
  const events = context.adminTranslationEvents({ 7: weekly }, novels, new Date(2026, 10, 25));
  assert.equal(events[0].due.getDate(), 13);
  assert.ok(events.every(event => event.row.next_chapter_number === 10));
  const afterRelease = context.adminTranslationEvents({ 7: weekly }, [{ ...novels[0], last_published_number: 10, last_published_at: '2026-11-25T10:00:00' }], new Date(2026, 10, 25));
  assert.equal(afterRelease.length, 1);
  assert.equal(afterRelease[0].date.getDate(), 27);
  assert.equal(afterRelease[0].row.next_chapter_number, 11);
});

test('календарь отличает факты публикации, отложенные главы и сроки по графику', async () => {
  const context = vm.createContext({});
  for (const file of ['admin-translation-plans.js', 'admin-overview.js']) vm.runInContext(await readFile(new URL('./js/' + file, import.meta.url), 'utf8'), context);
  const novels = [{ novel_id: 7, last_chapter_number: 9, last_added_at: '2026-11-10T10:00:00Z' }];
  const rows = [{ novel_id: 8, chapter_number: 3, created_at: '2026-11-10T10:00:00Z' },
    { novel_id: 8, chapter_number: 4, created_at: '2026-11-10T10:00:00Z', publish_at: '2026-11-20T10:00:00Z' }];
  const events = context.adminCalendarEvents({ 7: rule }, novels, rows, new Date(2026, 10, 12));
  assert.deepEqual(Array.from(events, event => event.kind), ['published', 'deadline', 'scheduled']);
});

test('общий график сохраняет часовой пояс, даже когда локальная дата участника отличается', async () => {
  const context = vm.createContext({});
  vm.runInContext(await readFile(new URL('./js/admin-translation-plans.js', import.meta.url), 'utf8'), context);
  const weekly = { mode: 'interval', interval: 7, time: '18:30', timeZone: 'Asia/Qyzylorda' };
  const release = context.adminPlanRelease(weekly, new Date('2026-11-10T22:00:00Z'));
  assert.equal(release.toISOString(), '2026-11-18T13:30:00.000Z');
  const first = context.adminPlanRelease({ ...weekly, firstDate: '2026-11-18' }, null);
  assert.equal(first.toISOString(), '2026-11-18T13:30:00.000Z');
  const weekdays = context.adminPlanRelease({ ...weekly, mode: 'weekday', weekdays: ['1'] }, new Date('2026-11-12T23:00:00Z'));
  assert.equal(weekdays.toISOString(), '2026-11-16T13:30:00.000Z');
});

test('задачи обзора объединяются по датам, а общий список ограничен пятью записями', async () => {
  const context = vm.createContext({});
  vm.runInContext(await readFile(new URL('./js/admin-overview.js', import.meta.url), 'utf8'), context);
  const errors = [
    { novel_id: 1, created_at: '2026-11-18T10:00:00Z' },
    { novel_id: 2, created_at: '2026-11-18T08:00:00Z' }
  ];
  const submissions = [11, 9, 7, 6, 5].map(hour => ({ submission_id: hour, created_at: `2026-11-18T${String(hour).padStart(2, '0')}:00:00Z` }));
  const entries = context.adminAttentionEntries(errors, submissions);
  assert.equal(entries.length, 5);
  assert.deepEqual(Array.from(entries, entry => entry.id), [11, 1, 9, 2, 7]);
});

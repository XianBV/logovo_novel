const WEEKDAYS = new Set(['0', '1', '2', '3', '4', '5', '6']);
const NOVEL_COLUMNS = 'novel_id,title,creator_id,cover_urls,slug,access_type,original_chapter_count';

function signedIn(user) {
  return user?.user_id !== null && user?.user_id !== undefined;
}

function missingPlansTable(error) {
  return /translation_plans/i.test(error.message) && /PGRST205|42P01/.test(error.message);
}

export function normalizeTranslationRule(value) {
  if (!value || !['off', 'interval', 'weekday'].includes(value.mode)) return null;
  const interval = Number(value.interval ?? 7);
  const weekdays = [...new Set((Array.isArray(value.weekdays) ? value.weekdays : []).map(String))];
  const firstDate = String(value.firstDate || '');
  const note = String(value.note || '').trim();
  const time = String(value.time || '00:00');
  const timeZone = String(value.timeZone || '');
  if (timeZone) {
    try { new Intl.DateTimeFormat('en', { timeZone }); } catch { return null; }
  }
  if (!Number.isInteger(interval) || interval < 1 || interval > 90 ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
      note.length > 300 ||
      weekdays.some(day => !WEEKDAYS.has(day)) ||
      value.mode === 'weekday' && !weekdays.length) return null;
  if (firstDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDate)) return null;
    const parsed = new Date(firstDate + 'T12:00:00Z');
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== firstDate) return null;
  }
  return { mode: value.mode, interval, weekdays, firstDate, time, timeZone, note };
}

export async function getTranslationNovels(user, db, options = {}) {
  if (!signedIn(user)) return [];
  const permissions = await db('novel_permissions', {
    user_id: `eq.${user.user_id}`, permission: 'in.(edit,translate)', select: 'novel_id'
  }, options);
  const ids = [...new Set(permissions.map(row => String(row.novel_id)).filter(id => /^\d+$/.test(id)))];
  const filter = ids.length
    ? { or: `(creator_id.eq.${user.user_id},novel_id.in.(${ids.join(',')}))` }
    : { creator_id: `eq.${user.user_id}` };
  const novels = [];
  for (let offset = 0; ; offset += 200) {
    const rows = await db('novels', {
      ...filter, is_deleted: 'eq.false',
      select: `${NOVEL_COLUMNS},latest:chapters(chapter_number,created_at,publish_at),released:chapters(chapter_number,created_at,publish_at)`,
      'latest.is_deleted': 'eq.false', 'latest.order': 'chapter_number.desc,created_at.desc.nullslast',
      'latest.limit': 1,
      'released.is_deleted': 'eq.false', 'released.or': `(publish_at.is.null,publish_at.lte.${new Date().toISOString()})`,
      'released.order': 'chapter_number.desc,created_at.desc.nullslast', 'released.limit': 1,
      order: 'title.asc,novel_id.asc', limit: 200, offset
    }, options);
    novels.push(...rows.map(({ latest, released, cover_urls, ...novel }) => ({
      ...novel,
      cover_url: Array.isArray(cover_urls) ? cover_urls[0] || '' : '',
      last_added_at: latest?.[0]?.created_at || null,
      last_scheduled_at: latest?.[0]?.publish_at || null,
      last_chapter_number: latest?.[0]?.chapter_number ?? null,
      last_published_number: released?.[0]?.chapter_number ?? null,
      last_published_at: released?.[0]?.publish_at || released?.[0]?.created_at || null
    })));
    if (rows.length < 200) break;
  }
  return novels;
}

async function eligibleNovel(id, user, db, options) {
  const [novel] = await db('novels', {
    novel_id: `eq.${id}`, is_deleted: 'eq.false', select: 'novel_id,creator_id', limit: 1
  }, options);
  if (!novel) return false;
  if (String(novel.creator_id) === String(user.user_id)) return true;
  const permissions = await db('novel_permissions', {
    user_id: `eq.${user.user_id}`, novel_id: `eq.${id}`,
    permission: 'in.(edit,translate)', select: 'novel_id', limit: 1
  }, options);
  return permissions.length > 0;
}

export async function readTranslationCalendar(params, user, db, options = {}) {
  if (!signedIn(user)) return { success: false, error: 'Для календаря нужен вход в аккаунт' };
  const start = new Date(params.start || '');
  const end = new Date(params.end || '');
  const days = (end - start) / 86400000;
  if (!Number.isFinite(days) || days <= 0 || days > 32) {
    return { success: false, error: 'Выберите период до 32 дней' };
  }
  const novels = await getTranslationNovels(user, db, options);
  const plans = {};
  const events = [];
  let shared = true;
  for (let index = 0; index < novels.length; index += 100) {
    const ids = novels.slice(index, index + 100).map(novel => novel.novel_id).join(',');
    try {
      const rows = await db('translation_plans', {
        novel_id: `in.(${ids})`, select: 'novel_id,rule,revision'
      }, options);
      for (const row of rows) {
        const rule = normalizeTranslationRule(row.rule);
        if (rule) plans[row.novel_id] = { ...rule, revision: row.revision };
      }
    } catch (error) {
      if (!missingPlansTable(error)) throw error;
      shared = false;
    }
    const from = start.toISOString();
    const until = end.toISOString();
    for (let offset = 0; ; offset += 500) {
      const rows = await db('chapters', {
        novel_id: `in.(${ids})`, is_deleted: 'eq.false',
        or: `(and(publish_at.gte.${from},publish_at.lt.${until}),and(publish_at.is.null,created_at.gte.${from},created_at.lt.${until}))`,
        select: 'chapter_id,novel_id,chapter_number,chapter_title,publish_at,created_at',
        order: 'chapter_id.asc', limit: 500, offset
      }, options);
      const byId = new Map(novels.map(novel => [String(novel.novel_id), novel]));
      events.push(...rows.map(row => ({ ...row, novel: byId.get(String(row.novel_id)) })));
      if (rows.length < 500) break;
    }
  }
  return { success: true, novels, plans, events, shared };
}

export async function saveTranslationPlan(data, user, db, options = {}) {
  if (!signedIn(user)) return { success: false, error: 'Для календаря нужен вход в аккаунт' };
  const id = String(data.novel_id ?? '');
  const revision = Number(data.revision ?? 0);
  const rule = normalizeTranslationRule(data.rule);
  if (!/^[1-9]\d{0,18}$/.test(id) || !Number.isSafeInteger(revision) || revision < 0 || !rule) {
    return { success: false, error: 'Проверьте график, дни и заметку' };
  }
  if (!await eligibleNovel(id, user, db, options)) {
    return { success: false, error: 'Нет доступа к графику этого перевода' };
  }
  try {
    const body = {
      novel_id: id, rule, revision: revision + 1,
      updated_by: user.user_id, updated_at: new Date().toISOString()
    };
    const rows = revision
      ? await db('translation_plans', { novel_id: `eq.${id}`, revision: `eq.${revision}` }, { ...options, method: 'PATCH', body })
      : await db('translation_plans', { on_conflict: 'novel_id' }, {
        ...options, method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation', body
      });
    if (!rows.length) return { success: false, conflict: true, error: 'График изменил другой переводчик. Обновите календарь и сравните изменения.' };
    return { success: true, plan: { ...rule, revision: rows[0].revision } };
  } catch (error) {
    if (!missingPlansTable(error)) throw error;
    return { success: false, error: 'Общие графики станут доступны после подключения таблицы календаря' };
  }
}

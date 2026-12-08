import { randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';

const SITE_BRAND_SLOTS = ['lair', 'novels'];
const BRAND_SLOTS = [...SITE_BRAND_SLOTS, 'admin'];
export const BRAND_SVG_LIMIT = 48 * 1024;
const MAX_VARIANTS = 12;
const UUID = /^[a-f0-9-]{36}$/;
const VALUE_NUM = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?';
const numeric = new RegExp('^' + VALUE_NUM + '$', 'i');

function numberList(value) {
  return value.trim().split(/[\s,]+/).map(n => numeric.test(n) ? Number(n) : NaN);
}
function safeTransform(value) {
  const pieces = value.match(/(?:matrix|translate|scale|rotate|skewX|skewY)\([^()]*\)/g) || [];
  if (!pieces.length || pieces.length > 12 || value.replace(/(?:matrix|translate|scale|rotate|skewX|skewY)\([^()]*\)/g, '').replace(/[\s,]/g, '')) return false;
  const counts = { matrix: [6], translate: [1,2], scale: [1,2], rotate: [1,3], skewX: [1], skewY: [1] };
  return pieces.every(piece => {
    const [method, list] = piece.split('(');
    const values = numberList(list.slice(0,-1));
    return counts[method].includes(values.length) && values.every(n => Number.isFinite(n) && Math.abs(n) <= 1e6);
  });
}

// Parse a deliberately small graphics-only SVG format, and serialize from the
// whitelist instead of serving any part of the original upload as markup.
export function sanitizeBrandSvg(input) {
  if (typeof input !== 'string' || Buffer.byteLength(input) > BRAND_SVG_LIMIT) throw Error('Лимит одного SVG: 48 КБ.');
  const attrs = { svg: ['viewBox', 'width', 'height', 'xmlns', 'version', 'fill', 'fill-rule'], g: ['transform', 'fill', 'fill-rule'], path: ['d', 'transform', 'fill', 'fill-rule'] };
  const source = input.replace(/^\uFEFF?\s*(?:<\?xml\s+[^<>]*\?>)?/i, '').trim();
  const stack = [];
  const out = [];
  let root = false, paths = 0, count = 0, cursor = 0;
  const fail = () => { throw Error('Нужен простой SVG с контурами букв (path), без текста, стилей, ссылок и встроенных файлов.'); };
  for (const m of source.matchAll(/<([^<>]+)>/g)) {
    if (source.slice(cursor, m.index).trim() || ++count > 360) fail();
    cursor = m.index + m[0].length;
    const body = m[1].trim();
    if (body.startsWith('/')) {
      const name = body.slice(1).trim();
      if (stack.pop() !== name) fail();
      out.push('</' + name + '>');
      continue;
    }
    const start = /^(svg|g|path)(?=\s|\/|$)/.exec(body);
    if (!start || stack.at(-1) === 'path') fail();
    const name = start[1];
    const self = body.endsWith('/');
    if (name === 'svg') {
      if (root || stack.length || self) fail();
      root = true;
    } else if (!stack.length || stack.length > 12) fail();
    const raw = body.slice(name.length, self ? -1 : undefined);
    let end = 0;
    const values = Object.create(null);
    for (const a of raw.matchAll(/\s+([a-zA-Z][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const [, key, one, two] = a;
      const val = (one ?? two).trim();
      if (raw.slice(end, a.index).trim() || !attrs[name].includes(key) || Object.hasOwn(values, key)) fail();
      values[key] = val;
      end = a.index + a[0].length;
    }
    if (raw.slice(end).trim()) fail();
    for (const [key, v] of Object.entries(values)) {
      if (key === 'viewBox') {
        const n = numberList(v);
        if (n.length !== 4 || n.some(x => !Number.isFinite(x) || Math.abs(x) > 1e6) || n[2] <= 0 || n[3] <= 0) fail();
        values[key] = n.join(' ');
      } else if (key === 'd') {
        if (!/^[Mm][0-9eE.,+\sAacChHlLmMqQsStTvVzZ-]+$/.test(v)) fail();
      } else if (key === 'transform') {
        if (!safeTransform(v)) fail();
      } else if (key === 'fill') {
        if (!/^(?:none|(?:black|white)|#[\da-f]{3}|#[\da-f]{6})$/i.test(v)) fail();
        if (v !== 'none') values[key] = 'black';
      } else if (key === 'fill-rule') {
        if (!['evenodd','nonzero'].includes(v)) fail();
      } else if (key === 'xmlns') {
        if (v !== 'http://www.w3.org/2000/svg') fail();
      } else if (key === 'version') {
        if (!['1.0','1.1','2.0'].includes(v)) fail();
      } else if (!/^\d+(?:\.\d+)?(?:px)?$/.test(v)) fail();
    }
    if (name === 'svg') {
      if (!values.viewBox) fail();
      values.xmlns = 'http://www.w3.org/2000/svg';
      delete values.width;
      delete values.height;
      delete values.version;
    }
    if (name === 'path') {
      if (!values.d) fail();
      paths++;
    }
    out.push('<' + name + Object.entries(values).map(([key,v]) => ' ' + key + '="' + v + '"').join('') + (self ? '/>' : '>'));
    if (!self) stack.push(name);
  }
  if (stack.length || !paths || source.slice(cursor).trim()) fail();
  return out.join('');
}

const BRAND_PRESETS = {
  moon:['lair','Лунный камень'], ribbon:['lair','Лента'],
  ink:['lair','Тушь'], linear:['novels','Геометрия']
};

function normalizeBrandSlot(stored) {
  const items = (Array.isArray(stored?.items) ? stored.items : []).slice(0, MAX_VARIANTS);
  return { items, mode: ['default','manual'].includes(stored?.mode) ? stored.mode : 'auto', manualId: stored?.manualId || null, hold: stored?.hold || null };
}

async function readBrandSlot(slot, db, options) {
  const [row] = await db('site_header_branding', { slot: 'eq.' + slot, select: 'value', limit: 1 }, options);
  let stored;
  try { stored = JSON.parse(row?.value || '{}'); } catch { stored = {}; }
  return slot === 'lair' ? {
    ...normalizeBrandSlot(stored),
    pairs: Array.isArray(stored?.pairs) ? stored.pairs.slice(0,24) : [],
    adminStyle: 'tech',
    admin: normalizeBrandSlot(stored?.admin)
  } : normalizeBrandSlot(stored);
}

export async function readBrandStates(db, options) {
  const [{admin, ...lair}, novels] = await Promise.all(SITE_BRAND_SLOTS.map(slot => readBrandSlot(slot,db,options)));
  return {lair,novels,admin};
}

async function writeBrandStates(states, slots, db, options) {
  // Keep the independent admin settings in the existing row so a combined
  // update still commits together within the current database schema.
  const rows = [...new Set(slots.map(slot => slot === 'admin' ? 'lair' : slot))].map(slot => ({
    slot, value:JSON.stringify(slot === 'lair' ? {...states.lair,admin:states.admin} : states[slot])
  }));
  if (rows.some(row => new TextEncoder().encode(row.value).length > 640000)) {
    return {success:false,error:'Хранилище логотипов заполнено. Используй SVG меньшего размера.'};
  }
  await db('site_header_branding', {on_conflict:'slot'}, {
    ...options, method:'POST', prefer:'resolution=merge-duplicates,return=minimal',
    body:rows.length === 1 ? rows[0] : rows
  });
  return {success:true};
}

export function activeBrandVariant(state, now = Date.now()) {
  if (state.hold && now < Date.parse(state.hold.until)) return state.items.find(v => v.id === state.hold.variantId) || null;
  if (state.mode === 'default') return null;
  if (state.mode === 'manual') return state.items.find(v => v.id === state.manualId) || null;
  return state.items.filter(v => v.starts && v.ends && Date.parse(v.starts) <= now && now < Date.parse(v.ends))
    .sort((a,b) => Date.parse(b.starts) - Date.parse(a.starts) || a.id.localeCompare(b.id))[0] || null;
}

export async function readPublicBrand(db, options) {
  const now = Date.now();
  const states = await readBrandStates(db,options);
  const words = Object.fromEntries(SITE_BRAND_SLOTS.map(slot => {
    const svg = activeBrandVariant(states[slot], now)?.svg;
    try { return [slot, svg ? sanitizeBrandSvg(svg) : null]; } catch { return [slot, null]; }
  }));
  let adminWord = null;
  try {
    const svg = activeBrandVariant(states.admin, now)?.svg;
    if (svg) adminWord = sanitizeBrandSvg(svg);
  } catch {}
  const boundaries = Object.values(states).flatMap(s => s.mode === 'auto' ? [Date.parse(s.hold?.until), ...s.items.flatMap(v => [Date.parse(v.starts),Date.parse(v.ends)])] : []).filter(v => v > now);
  return { success: true, words, ...(adminWord && {adminWord}), adminStyle: states.lair.adminStyle, refreshInMs: boundaries.length ? Math.min(...boundaries)-now : null };
}

export async function updateBrandSlot(data, db, options) {
  const slot = data.slot;
  if (!BRAND_SLOTS.includes(slot)) return { success: false, error: 'Неизвестная строка логотипа.' };
  const states = await readBrandStates(db,options);
  const state = states[slot];
  const index = state.items.findIndex(item => item.id === data.id);
  try {
    switch (data.command) {
      case 'save': {
        if (data.id && index < 0) throw Error('Вариант уже удалён. Обнови раздел.');
        if (index < 0 && state.items.length >= MAX_VARIANTS) throw Error('Для одной строки можно сохранить до 12 вариантов.');
        const name = typeof data.label === 'string' ? data.label.trim() : '';
        if (!name || name.length > 70) throw Error('Укажи название варианта (до 70 символов).');
        const date = value => value ? (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value ? value : null) : null;
        const starts = date(data.starts), ends = date(data.ends);
        if ((data.starts || data.ends) && (!starts || !ends || starts >= ends)) throw Error('Укажи начало и конец. Конец должен быть позже начала.');
        const svg = sanitizeBrandSvg(data.svg ?? state.items[index]?.svg);
        const item = { id: index < 0 ? randomUUID() : state.items[index].id, label:name, starts, ends, svg };
        if (index < 0) state.items.push(item); else state.items[index] = item;
        break;
      }
      case 'manual':
        if (!UUID.test(data.id || '') || index < 0) throw Error('Выбери существующий вариант.');
        state.mode = 'manual'; state.manualId = data.id; state.hold = null;
        break;
      case 'default':
      case 'auto':
        state.mode = data.command; state.manualId = null; state.hold = null;
        break;
      case 'delete':
        if (index < 0) throw Error('Вариант уже удалён.');
        if (state.manualId === data.id) { state.mode = 'default'; state.manualId = null; }
        state.items.splice(index,1);
        break;
      default: throw Error('Неизвестное действие.');
    }
  } catch(error) { return { success: false, error: error.message }; }
  const result = await writeBrandStates(states,[slot],db,options);
  return result.success ? {success:true,state} : result;
}

let brandPresetCache;
export async function getBrandPresets() {
  if (!brandPresetCache) {
    brandPresetCache = import('node:fs/promises').then(async ({readFile}) => {
      const svg = file => readFile(new URL('./assets/branding/' + file + '.svg', import.meta.url), 'utf8').then(sanitizeBrandSvg);
      const base = { lair: await svg('lair'), novels: await svg('novels') };
      return [
        { id:'base', label:'Основной', refs:{lair:null,novels:null}, words:base },
        ...await Promise.all(Object.entries(BRAND_PRESETS).map(async ([id,[slot,label]]) => ({
          id, label, refs:{lair:null,novels:null,[slot]:'preset:' + id},
          words:{...base,[slot]:await svg(slot + '-' + id)}
        })))
      ];
    }).catch(error => { brandPresetCache = null; throw error; });
  }
  return brandPresetCache;
}

export async function updateBrandPair(data, db, options) {
  const states = await readBrandStates(db,options);
  const presets = await getBrandPresets();
  const pairs = states.lair.pairs;
  const resolve = (slot,ref) => {
    if (ref === null) return {svg:presets[0].words[slot], id:null};
    const preset = typeof ref === 'string' && ref.startsWith('preset:') && presets.find(p => p.refs[slot] === ref);
    if (preset) return {svg:preset.words[slot], id:null, label:preset.label};
    return states[slot].items.find(item => item.id === ref);
  };
  let changedSlots = ['lair'];
  try {
    if (data.command === 'pair-admin-style') {
      if (data.style !== 'tech') throw Error('Неизвестное написание.');
      states.lair.adminStyle = data.style;
    } else if (data.command === 'pair-save') {
      const label = typeof data.label === 'string' ? data.label.trim() : '';
      if (!label || label.length > 70) throw Error('Укажи название пары (до 70 символов).');
      if (pairs.length >= 24) throw Error('Можно сохранить до 24 пар.');
      const refs = Object.fromEntries(SITE_BRAND_SLOTS.map(slot => [slot,data.refs?.[slot]]));
      if (!SITE_BRAND_SLOTS.every(slot => resolve(slot,refs[slot]))) throw Error('Одна из строк больше не доступна.');
      pairs.push({id:randomUUID(),label,refs});
    } else if (data.command === 'pair-delete') {
      const index = pairs.findIndex(pair => pair.id === data.id);
      if (index < 0) throw Error('Пара уже удалена.');
      pairs.splice(index,1);
    } else if (['pair-enable','pair-schedule','pair-word-enable','pair-word-schedule','pair-composition-enable','pair-composition-schedule'].includes(data.command)) {
      const oneWord = data.command.startsWith('pair-word-');
      if (oneWord && !BRAND_SLOTS.includes(data.slot)) throw Error('Неизвестная строка логотипа.');
      const composition = data.command.startsWith('pair-composition-');
      changedSlots = oneWord ? [data.slot] : composition ? BRAND_SLOTS.filter(slot => Object.hasOwn(data.refs || {},slot)) : SITE_BRAND_SLOTS;
      if (composition && changedSlots.length < 2) throw Error('Выбери хотя бы два варианта.');
      const pair = oneWord ? { refs:{[data.slot]:data.ref}, label:resolve(data.slot,data.ref)?.label || 'Основной' }
        : composition ? {refs:data.refs, label:'Варианты логотипа'}
        : [...presets,...pairs].find(p => p.id === data.id);
      if (!pair) throw Error('Пара больше не доступна.');
      const schedule = data.command.endsWith('-schedule');
      const validDate = d => typeof d === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(d)
        && Number.isFinite(Date.parse(d)) && new Date(d).toISOString() === d;
      if (schedule && (!validDate(data.starts) || !validDate(data.ends) || data.starts >= data.ends)) throw Error('Укажи обе даты. Конец должен быть позже начала.');
      for (const slot of changedSlots) {
        const ref = pair.refs[slot];
        const selected = resolve(slot,ref);
        if (!selected) throw Error('Одна из строк пары была удалена. Собери пару заново.');
        const state = states[slot];
        if (!schedule) state.hold = null;
        else if (Date.parse(data.starts) > Date.now()) {
          if (state.mode !== 'auto') state.hold = {until:data.starts, variantId:state.mode === 'manual' ? state.manualId : null};
          else if (state.hold && data.starts < state.hold.until) state.hold.until = data.starts;
        } else state.hold = null;
        if (!schedule && ref === null) { state.mode = 'default'; state.manualId = null; continue; }
        const reusable = !schedule && (selected.id || state.items.find(i => i.pairSource === ref && !i.starts)?.id);
        if (!reusable) {
          if (state.items.length >= MAX_VARIANTS) throw Error('В одной из строк уже 12 вариантов. Удали ненужный.');
          state.items.push({
            id:randomUUID(), label:schedule && !composition ? pair.label : selected.label || (ref === null ? 'Основной' : pair.label),
            starts:schedule ? data.starts : null, ends:schedule ? data.ends : null,
            svg:slot === 'admin' && ref === null ? null : sanitizeBrandSvg(selected.svg), pairSource:ref
          });
        }
        state.mode = schedule ? 'auto' : 'manual';
        state.manualId = schedule ? null : reusable || state.items.at(-1).id;
      }
    } else throw Error('Неизвестное действие.');
  } catch (error) { return { success:false,error:error.message }; }
  const result = await writeBrandStates(states,changedSlots,db,options);
  return result.success ? {success:true,states} : result;
}


const adminTagDrafts = new Map();
const adminTagCollator = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });

function normalizeAdminTagName(value) {
    return String(value || '')
        .normalize('NFC')
        .trim()
        .replace(/\s+/g, ' ');
}

function foldAdminTag(value) {
    return normalizeAdminTagName(value).toLocaleLowerCase('ru').replaceAll('ё', 'е');
}

function setupAdminTagDictionary(root) {
    const canCreate = hasUserPermission('create_tag');
    const canEdit = hasUserPermission('edit_tag');
    const canHide = hasUserPermission('delete_tag');
    const account = String(STATE.currentUser?.user_id ?? '');
    const storageKey = 'novel_lair_admin_tags_view_' + account;
    const query = (sel) => root.querySelector(sel);
    const icon = renderUiIcon;
    const h = (value) => catalogAttribute(String(value ?? ''));
    const key = (id) => account + ':' + id;
    const pageSize = 12;
    const loader =
        '<span class="admin-tag-loader" aria-hidden="true"><span class="admin-tag-loader-window">' +
        icon('tag-mark') +
        '</span></span>';
    const btn = (action, label, cls = '', attrs = '') =>
        '<button type="button" class="' + cls + '" data-at="' + action + '" ' + attrs + '>' + label + '</button>';
    const arrow = (action, name, label, disabled = false) =>
        btn(
            action,
            icon(name),
            'at-icon',
            'aria-label="' + h(label) + '" ' + adminHint(label) + (disabled ? ' disabled' : '')
        );
    const currentUrl = new URL(location.href);
    const requested = currentUrl.searchParams.get('return_tag');
    let view = {};
    try {
        view = JSON.parse(sessionStorage.getItem(storageKey)) || {};
    } catch {}
    let tags = [],
        ready = false,
        owner = false,
        writing = false;
    let scope = view.scope || 'all',
        sort = view.sort || 'popular',
        page = view.page || 0;
    let selected = requested || view.id || '',
        reading = !!requested,
        editing = '',
        confirm = '';
    let scrollY = 0,
        original = '',
        mediaTimer,
        mediaTicket = 0;
    const collections = new Map();
    const workPageSize = 20;
    const workPages = new Map();
    const workOffset = (position) => position - (position % workPageSize);
    const find = (id) => tags.find((t) => String(t.id) === id);
    const total = (tag) => tag.visibleWorkCount;
    const canDelete = (tag) => owner && Number.isSafeInteger(tag.workCount);
    const filters = [
        ['all', 'Все', () => true],
        ['visible', 'Видимые', (t) => t.visible],
        ['blank', 'Без описания', (t) => !t.description.trim()],
        ['unused', 'Без новелл', (t) => t.workCount === 0],
        ['hidden', 'Скрытые', (t) => !t.visible]
    ];
    root.className = 'admin-tag-dictionary';
    root.innerHTML = `<div class="at-tools">
        <div class="at-search">${icon('search')}<input type="text" placeholder="Поиск по названию или описанию" aria-label="Поиск по названию или описанию" autocomplete="off">
        ${btn('clear', icon('close'), 'at-icon', 'aria-label="Очистить поиск" hidden')}</div>
        ${canCreate ? btn('new', icon('plus') + 'Добавить<span>тег</span>', 'at-primary', 'aria-label="Добавить тег" disabled') : ''}
        </div><div class="at-filters" role="group" aria-label="Отбор тегов"></div>
        <div class="at-layout"><div class="at-index"></div><section class="at-desk" aria-label="Тег" hidden></section></div>`;
    setupAdminOverviewHints(root, 'admin-tags-tip');
    const input = query('.at-search input'),
        index = query('.at-index'),
        desk = query('.at-desk');
    const filterBox = query('.at-filters'),
        add = query('[data-at=new]');
    input.value = view.term || '';
    const compact = () => root.clientWidth < 690;
    function fit() {
        input.placeholder = root.clientWidth < 555 ? 'Найти тег' : 'Поиск по названию или описанию';
        root.classList.toggle('at-reading', compact() && reading && !desk.hidden);
    }
    function remember() {
        try {
            sessionStorage.setItem(storageKey, JSON.stringify({ id: selected, scope, sort, page, term: input.value }));
        } catch {}
    }
    function list() {
        const term = foldAdminTag(input.value);
        const matches = term ? tags.filter((t) => foldAdminTag(t.name + ' ' + t.description).includes(term)) : tags;
        const options = filters.filter(([id]) => id !== 'unused' || owner);
        if (!options.some(([id]) => id === scope)) scope = 'all';
        filterBox.innerHTML = options
            .map(([id, label, fn]) =>
                btn(
                    'filter',
                    label + '<small>' + matches.filter(fn).length + '</small>',
                    '',
                    'data-filter="' + id + '" aria-pressed="' + (scope === id) + '"'
                )
            )
            .join('');
        const test = options.find(([id]) => id === scope)[2];
        return matches.filter(test).sort((a, b) => {
            const names = adminTagCollator.compare(a.name, b.name);
            if (sort === 'az' || sort === 'za') return sort === 'az' ? names : -names;
            return ((total(a) ?? 0) - (total(b) ?? 0)) * (sort === 'rare' ? 1 : -1) || names;
        });
    }
    function row(t) {
        const id = String(t.id);
        const status = [
            !t.visible ? 'Скрыт' : '',
            !t.description.trim() ? 'Без описания' : '',
            adminTagDrafts.has(key(id)) && editing !== id ? 'Черновик' : ''
        ].filter(Boolean);
        return btn(
            'select',
            '<span>' +
                h(t.name) +
                (status.length ? '<small>' + status.join(' · ') + '</small>' : '') +
                '</span>' +
                '<span class="at-count">' +
                (Number.isSafeInteger(total(t)) ? total(t) : '') +
                icon('chevron-down') +
                '</span>',
            'at-row',
            'data-id="' + h(id) + '" aria-current="' + (id === selected && editing !== 'new') + '"'
        );
    }
    function message(text, action = '') {
        return '<div class="admin-tag-state"><div><p role="status">' + h(text) + '</p>' + action + '</div></div>';
    }
    let ordered = [];
    let listKey = '', listTop = 0;
    function paint(reveal = false) {
        query('[data-at=clear]').hidden = !input.value;
        if (!ready) return;
        ordered = list();
        const at = ordered.findIndex((t) => String(t.id) === selected);
        if (reveal && at >= 0) page = Math.floor(at / pageSize);
        const last = Math.max(0, Math.ceil(ordered.length / pageSize) - 1);
        page = Math.max(0, Math.min(last, page));
        const start = page * pageSize,
            part = ordered.slice(start, start + pageSize);
        if (!part.includes(find(selected))) selected = String(part[0]?.id ?? '');
        const sorting = (text, type, active) =>
            btn(
                type,
                text + icon(active ? 'chevron-down' : 'sort'),
                active ? 'at-sorted ' + (['az', 'rare'].includes(sort) ? 'at-up' : '') : '',
                'aria-label="' + text + ' — изменить порядок"'
            );
        const nextKey = JSON.stringify([scope, sort, page, input.value]);
        const oldRows = query('.at-rows');
        if (listKey !== nextKey) listTop = 0;
        else if (oldRows?.clientHeight) listTop = oldRows.scrollTop;
        listKey = nextKey;
        index.innerHTML = part.length
            ? `<div class="at-columns">${sorting('Название', 'alpha', ['az', 'za'].includes(sort))}
            ${Number.isSafeInteger(total(part[0])) ? sorting('Новелл', 'count', ['popular', 'rare'].includes(sort)) : ''}</div>
            <div class="at-rows" role="group" aria-label="Список тегов">${part.map(row).join('')}</div>
            <div class="at-pages"><small role="status">${start + 1}–${start + part.length} из ${ordered.length}</small>
            ${last ? '<div>' + arrow('prev', 'chevron-down', 'Предыдущая страница', !page) + arrow('next', 'chevron-down', 'Следующая страница', page === last) + '</div>' : ''}</div>`
            : message(
                  input.value ? 'Теги не найдены' : scope === 'all' ? 'Тегов пока нет' : 'В этой группе нет тегов',
                  input.value || scope !== 'all' ? btn('reset', 'Сбросить фильтры', 'at-link') : ''
              );
        remember();
        panel();
        const rows = query('.at-rows');
        if (rows?.clientHeight) {
            rows.scrollTop = listTop;
            const current = rows.querySelector('[aria-current=true]');
            if (current) {
                const bounds = rows.getBoundingClientRect();
                const rect = current.getBoundingClientRect();
                if (rect.top < bounds.top) rows.scrollTop += rect.top - bounds.top;
                else if (rect.bottom > bounds.bottom) rows.scrollTop += rect.bottom - bounds.bottom;
            }
        }
    }
    function panel() {
        clearTimeout(mediaTimer);
        ++mediaTicket;
        desk.scrollTop = 0;
        const t = find(selected);
        desk.hidden = (!editing && !t) || (!reading && compact());
        fit();
        if (desk.hidden) {
            desk.replaceChildren();
            return;
        }
        if (editing) {
            editor();
            return;
        }
        const back = arrow('back', 'arrow-left', 'К списку тегов');
        const status = t.visible ? 'Доступен для выбора' : 'Скрыт из выбора';
        const resume = adminTagDrafts.has(key(selected));
        desk.innerHTML = `<div class="at-heading">${back}<h2>${h(t.name)}</h2>
            ${canEdit ? btn('edit', icon('edit') + '<span>' + (resume ? 'Черновик' : 'Изменить') + '</span>', 'at-link', 'aria-label="Редактировать тег"') : ''}</div>
            <span class="at-status ${t.visible ? '' : 'at-off'}">${status}</span>
            <div class="at-description">${t.description.trim() ? h(t.description) : canEdit ? btn('edit', icon('plus') + 'Добавить описание', 'at-link') : 'Описание пока не добавлено.'}</div>
            <div class="at-gallery"></div><div class="at-actions"></div>`;
        actions(t);
        if (!Number.isSafeInteger(total(t))) return;
        const area = query('.at-gallery');
        if (!total(t)) {
            area.innerHTML =
                '<p class="at-muted">' +
                (t.workCount === 0 ? 'Этот тег пока не используется.' : 'Нет доступных новелл с этим тегом.') +
                '</p>';
            return;
        }
        const cached = collections.get(selected);
        if (cached) gallery(t, cached);
        else {
            area.innerHTML = '<div class="at-wait" role="status" aria-label="Загрузка обложек">' + loader + '</div>';
            mediaTimer = setTimeout(() => fetchWorks(t), 100);
        }
    }
    function actions(t) {
        const box = query('.at-actions');
        const label = t.visible ? 'Скрыть из выбора' : 'Вернуть в выбор';
        if (!confirm) {
            box.innerHTML =
                (canHide ? btn('visibility', icon(t.visible ? 'archive' : 'undo') + label, 'at-quiet') : '') +
                (canDelete(t) ? btn('remove', icon('trash') + 'Удалить', 'at-danger') : '');
            return;
        }
        const remove = confirm === 'remove';
        const effect = remove
            ? 'Тег будет удалён навсегда. ' +
              (t.workCount
                  ? 'Он исчезнет из всех связанных новелл, включая корзину. Всего связей — ' +
                    t.workCount +
                    '. Сами новеллы и главы останутся.'
                  : 'Связей с новеллами нет.')
            : t.visible
              ? 'Тег исчезнет из списка выбора. Все связи с новеллами сохранятся.'
              : 'Тег снова можно будет выбирать для новелл.';
        box.innerHTML =
            '<p>«' +
            h(t.name) +
            '». ' +
            effect +
            '</p>' +
            btn('cancel', 'Отмена', 'at-quiet') +
            btn('apply', remove ? 'Удалить навсегда' : label, remove ? 'at-danger' : 'at-link');
        query('[data-at=cancel]').focus();
    }
    // Соседние обложки и переход на страницу используют один и тот же запрос.
    function workPage(t, offset) {
        const id = String(t.id);
        const key = id + ':' + offset;
        if (workPages.has(key)) return workPages.get(key);
        const request = apiRequest('getAdminTagWorks', { id, with_cover: 1, with_related: 1, offset }, true)
            .then((res) => {
                if (!res.success || res.restricted || !Array.isArray(res.works)) throw new Error();
                return res;
            })
            .catch((error) => {
                if (workPages.get(key) === request) workPages.delete(key);
                throw error;
            });
        workPages.set(key, request);
        if (workPages.size > 4) workPages.delete(workPages.keys().next().value);
        return request;
    }
    async function fetchWorks(t, offset = 0, grid = false, index = 0, focus = false) {
        const id = String(t.id),
            ticket = ++mediaTicket;
        const area = query('.at-gallery');
        area.setAttribute('aria-busy', 'true');
        try {
            const res = await workPage(t, offset);
            if (!area.isConnected || mediaTicket !== ticket) return;
            if (!res.works.length && offset) return fetchWorks(t, 0, grid);
            const data = {
                works: res.works,
                offset,
                more: res.hasMore,
                grid,
                index: Math.min(index, res.works.length - 1)
            };
            collections.set(id, data);
            if (collections.size > 18) collections.delete(collections.keys().next().value);
            gallery(t, data);
            if (focus) query('.at-caption a,.at-wall a')?.focus({ preventScroll: true });
            if (grid) {
                const dy = area.getBoundingClientRect().top - desk.getBoundingClientRect().top;
                if (dy < 0) desk.scrollTop += dy;
                else if (area.getBoundingClientRect().top < 65)
                    area.scrollIntoView({ block: 'start', behavior: 'instant' });
            }
        } catch {
            if (ticket !== mediaTicket || !area.isConnected) return;
            area.innerHTML = message(
                'Не удалось загрузить новеллы',
                btn('retryWorks', icon('refresh') + 'Повторить', 'at-link')
            );
        } finally {
            if (ticket === mediaTicket) area.removeAttribute('aria-busy');
        }
    }
    function ref(work) {
        const id = work.access_type !== 'public' && work.slug ? work.slug : work.novel_id;
        return '?page=novel-details&amp;id=' + encodeURIComponent(id);
    }
    function cover(work, i) {
        let src = '';
        try {
            const url = new URL(work.cover_url, location.origin);
            if (work.cover_url && ['http:', 'https:'].includes(url.protocol)) src = url.href;
        } catch {}
        const initial = Array.from(work.title.trim())[0] || '';
        return (
            '<span class="at-art" aria-hidden="true" style="--tone:' +
            (((Number(work.novel_id) || i) * 61) % 360) +
            '">' +
            '<span>' +
            h(initial) +
            '</span>' +
            (src ? '<img loading="lazy" decoding="async" alt="" src="' + h(src) + '">' : '') +
            '</span>'
        );
    }
    function gallery(t, data) {
        const area = query('.at-gallery');
        const fan = area.querySelector('.at-fan');
        const { works, grid, offset, more } = data;
        if (!works.length) {
            area.innerHTML = '<p class="at-muted">Нет доступных новелл.</p>';
            return;
        }
        const multi = total(t) > 1;
        const related = new Map();
        for (const w of works)
            for (const id of new Set(w.related_ids || [])) {
                const other = find(String(id));
                if (other && other !== t) related.set(other, (related.get(other) || 0) + 1);
            }
        const pairs = [...related].sort((a, b) => b[1] - a[1]).slice(0, 3);
        const controls = multi
            ? arrow('grid', grid ? 'stacked-cards' : 'grid', grid ? 'Веер обложек' : 'Сетка обложек')
            : '';
        const map =
            '<a class="at-link" href="?page=admin&amp;section=tags&amp;resource=tag-star&amp;tag=' +
            encodeURIComponent(t.id) +
            '">' +
            icon('link') +
            'Карта связей</a>';
        area.innerHTML = `<div class="at-gallery-head"><h3>Новеллы с тегом · ${total(t)}</h3><div>${controls}${map}</div></div>
            ${grid ? '<div class="at-wall">' + works.map((w, i) => '<a href="' + ref(w) + '">' + cover(w, i) + '<span>' + h(w.title) + '</span></a>').join('') + '</div>' : '<div class="at-fan" role="group" aria-label="Обложки новелл"></div>'}
            <div class="at-caption" aria-live="polite"></div>
            ${
                pairs.length
                    ? '<div class="at-pairs"><h3>' +
                      (offset || more ? 'Другие теги на этой странице' : 'Встречаются вместе') +
                      '</h3><div>' +
                      pairs
                          .map(([other, n]) =>
                              btn(
                                  'related',
                                  h(other.name) + '<small>· ' + n + '</small>',
                                  'at-link',
                                  'data-id="' + h(other.id) + '" ' + adminHint('Общих новелл — ' + n)
                              )
                          )
                          .join('') +
                      '</div></div>'
                    : ''
            }`;
        if (grid)
            query('.at-caption').innerHTML =
                offset || more
                    ? arrow('left', 'chevron-down', 'Предыдущие обложки', !offset) +
                      '<small>' +
                      (offset + 1) +
                      '–' +
                      (offset + works.length) +
                      ' из ' +
                      total(t) +
                      '</small>' +
                      arrow('right', 'chevron-down', 'Следующие обложки', !more)
                    : '';
        else {
            if (fan) query('.at-fan').replaceWith(fan);
            arrange(t, data);
        }
        area.querySelectorAll('a').forEach((link) => (link.onclick = onWorkClick));
    }
    function arrange(t, data) {
        const { works, index: at, offset } = data;
        const fan = query('.at-fan'),
            size = total(t),
            position = offset + at,
            active = works[at];
        fan.dataset.size = size;
        fan.dataset.position = position;
        const shown = new Set();
        const before = size === 2 ? at : Math.min(2, Math.floor((size - 1) / 2)),
            after = Math.min(2, size - before - 1);
        function place(slot, i, work) {
            if (!fan.isConnected || Number(fan.dataset.position) !== position) return;
            const front = slot === 0;
            let item = fan.querySelector('[data-work="' + i + '"]');
            if (!item) {
                if (!work) return;
                item = document.createElement('a');
                item.dataset.work = i;
                item.dataset.title = work.title;
                item.onclick = onWorkClick;
                item.href = ref(work).replace('&amp;', '&');
                item.innerHTML = cover(work, i);
                fan.append(item);
            }
            item.dataset.slot = slot;
            item.setAttribute('aria-label', (front ? 'Открыть новеллу «' : 'Выбрать обложку «') + item.dataset.title + '»');
            item.style.setProperty('--slot', slot);
            item.style.setProperty('--depth', Math.abs(slot));
            shown.add(item);
            return true;
        }
        for (let slot = -before; slot <= after; slot++) {
            const i = (position + slot + size) % size;
            const start = workOffset(i);
            if (start === offset) place(slot, i, works[i - start]);
            else if (!place(slot, i)) {
                // Сбой фоновой подгрузки не закрывает текущую книгу. При переходе запрос повторится.
                workPage(t, start).then((res) => place(slot, i, res.works[i - start]), () => {});
            }
        }
        for (const item of [...fan.children]) if (!shown.has(item)) item.remove();
        const multi = total(t) > 1;
        query('.at-caption').innerHTML =
            (multi ? arrow('left', 'chevron-down', 'Предыдущая новелла') : '') +
            '<div><a href="' +
            ref(active) +
            '">' +
            h(active.title) +
            '</a>' +
            (multi ? '<small>' + (offset + at + 1) + ' из ' + total(t) + '</small>' : '') +
            '</div>' +
            (multi ? arrow('right', 'chevron-down', 'Следующая новелла') : '');
        query('.at-caption a').onclick = onWorkClick;
    }
    function selectWork(position, focus) {
        const data = collections.get(selected);
        const t = find(selected);
        const offset = workOffset(position);
        if (offset !== data.offset) {
            void fetchWorks(t, offset, false, position - offset, focus);
            return;
        }
        data.index = position - offset;
        arrange(t, data);
    }
    function move(direction, focus = true) {
        const data = collections.get(selected),
            t = find(selected);
        if (!data || total(t) < 2 || query('.at-gallery').hasAttribute('aria-busy')) return;
        if (data.grid) {
            if (direction === 1 ? data.more : data.offset > 0)
                void fetchWorks(t, data.offset + direction * workPageSize, true, 0, focus);
            return;
        }
        const next = (data.offset + data.index + direction + total(t)) % total(t);
        selectWork(next, focus);
        if (focus && workOffset(next) === data.offset)
            query(direction === 1 ? '[data-at=right]' : '[data-at=left]').focus({ preventScroll: true });
    }
    let wheel;
    desk.addEventListener('wheel', (e) => {
        if (writing || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
        const fan = query('.at-fan');
        if (!fan || Number(fan.dataset.size) < 2 || Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.4) return;
        if (!fan.contains(e.target)) {
            const box = fan.getBoundingClientRect();
            if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return;
        }
        if (e.cancelable) e.preventDefault();
        const dx = e.deltaX * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? fan.clientWidth : 1);
        const sign = Math.sign(dx);
        const strength = Math.abs(dx);
        const now = e.timeStamp;
        // Новый взмах часто начинается на спаде инерции, без паузы между событиями.
        const renewed = wheel?.moved && now - wheel.step >= 85 &&
            wheel.low <= Math.max(5, wheel.peak * .45) && strength >= Math.max(6, wheel.low * 1.9);
        if (!wheel || wheel.id !== selected || now - wheel.time > 95 ||
            (wheel.sign !== sign && strength >= 2) || renewed) {
            wheel = { id: selected, sign, distance: 0, peak: 0, moved: false };
        }
        if (wheel.sign !== sign) return;
        wheel.time = now;
        if (strength > wheel.peak) wheel.peak = wheel.low = strength;
        else wheel.low = Math.min(wheel.low, strength);
        if (wheel.moved) return;
        wheel.distance += strength;
        if (wheel.distance < 30 || query('.at-gallery').hasAttribute('aria-busy')) return;
        wheel.moved = true;
        wheel.step = now;
        move(sign, false);
    }, { passive: false });
    let swipe,
        ignoreClickUntil = 0;
    desk.addEventListener('pointerdown', (e) => {
        swipe =
            e.isPrimary && e.pointerType === 'touch' && e.target.closest('.at-fan')
                ? { x: e.clientX, y: e.clientY, id: e.pointerId }
                : null;
    });
    desk.addEventListener('pointercancel', () => {
        swipe = null;
    });
    desk.addEventListener('pointerup', (e) => {
        if (!swipe || e.pointerId !== swipe.id) return;
        const dx = e.clientX - swipe.x,
            dy = e.clientY - swipe.y;
        swipe = null;
        if (Math.abs(dx) < Math.max(35, Math.abs(dy) * 1.4)) return;
        ignoreClickUntil = performance.now() + 300;
        move(dx < 0 ? 1 : -1);
    });
    root.addEventListener(
        'error',
        (e) => {
            if (e.target.matches?.('.at-art img')) e.target.remove();
        },
        true
    );
    function onWorkClick(e) {
        if (e.detail && performance.now() < ignoreClickUntil) {
            e.preventDefault();
            return;
        }
        const a = e.currentTarget;
        if (!a || writing) return;
        if (a.dataset.work !== undefined && a.dataset.slot !== '0' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
            e.preventDefault();
            if (query('.at-gallery').hasAttribute('aria-busy')) return;
            selectWork(Number(a.dataset.work), true);
            a.focus({ preventScroll: true });
            return;
        }
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) handleLinkClick(e);
    }
    function editor() {
        const fresh = editing === 'new',
            t = find(editing);
        const values = adminTagDrafts.get(key(editing)) ||
            t || { name: normalizeAdminTagName(input.value), description: '' };
        const advance = !fresh && scope === 'blank' && ordered.length > 1;
        desk.innerHTML = `<form class="at-form"><div class="at-heading">
            <h2>${fresh ? 'Новый тег' : 'Правка тега'}</h2>${arrow('close', 'close', 'Закрыть и оставить черновик')}</div>
            <label>Название<input name="name" autocomplete="off" required maxlength="${Math.max(80, t?.name.length || 0)}"></label>
            <div class="at-suggest" role="status" hidden></div>
            <label>Описание<textarea name="description" rows="5" placeholder="Когда стоит выбирать этот тег?"></textarea></label>
            <p class="at-feedback" role="alert"></p>
            <div class="at-actions">${btn('discard', 'Отменить', 'at-quiet')}
            <button type="submit" class="${advance ? 'at-link' : 'at-primary'}">${icon('check')}${fresh ? 'Добавить тег' : 'Сохранить'}</button>
            ${advance ? btn('advance', 'Сохранить и дальше', 'at-primary') : ''}</div></form>`;
        query('[name=name]').value = values.name;
        query('textarea').value = values.description || '';
        suggest();
    }
    function fields() {
        return Object.fromEntries(new FormData(query('form')));
    }
    function suggest() {
        const values = fields();
        const term = foldAdminTag(values.name);
        const exact = tags.find((t) => String(t.id) !== editing && foldAdminTag(t.name) === term);
        const words = term
            .split(' ')
            .filter((w) => w.length >= 4)
            .map((w) => w.slice(0, 4));
        const matches = exact
            ? [exact]
            : term.length < 2
              ? []
              : tags
                    .filter((t) => {
                        const name = foldAdminTag(t.name);
                        return (
                            String(t.id) !== editing &&
                            (name.includes(term) || words.some((w) => name.split(' ').some((n) => n.startsWith(w))))
                        );
                    })
                    .slice(0, 3);
        const box = query('.at-suggest');
        box.hidden = !matches.length;
        box.innerHTML = matches.length
            ? '<small>' +
              (exact ? 'Такой тег уже есть' : 'Похожие названия') +
              '</small><div>' +
              matches
                  .map((t) =>
                      btn('related', h(t.name) + (t.visible ? '' : ' · скрыт'), 'at-link', 'data-id="' + h(t.id) + '"')
                  )
                  .join('') +
              '</div>'
            : '';
        query('[type=submit]').disabled = !term || !!exact;
        const next = query('[data-at=advance]');
        if (next) next.disabled = !term || !!exact || !values.description.trim();
    }
    desk.addEventListener('input', () => {
        if (!editing) return;
        adminTagDrafts.set(key(editing), fields());
        query('.at-feedback').textContent = '';
        suggest();
    });
    function edit(id) {
        if (id === 'new' ? !canCreate : !canEdit) return;
        original = selected;
        editing = id;
        confirm = '';
        reading = true;
        paint();
        query(id === 'new' ? '[name=name]' : 'textarea').focus({ preventScroll: true });
        showPanel();
    }
    function showPanel() {
        const top = desk.getBoundingClientRect().top;
        if (top < 65 || top > innerHeight * 0.7)
            desk.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
    function returnToList() {
        reading = false;
        confirm = '';
        editing = '';
        paint();
        document.body.scrollTop = scrollY;
        (index.querySelector('[aria-current=true]') || input).focus({ preventScroll: true });
    }
    function dismiss(discard = false) {
        if (discard) adminTagDrafts.delete(key(editing));
        if (editing === 'new') {
            selected = original;
            returnToList();
            return;
        }
        editing = '';
        paint();
        query('[data-at=edit]')?.focus({ preventScroll: true });
    }
    function go(id) {
        selected = id;
        if (!list().includes(find(id))) {
            scope = 'all';
            input.value = '';
        }
        reading = true;
        editing = '';
        confirm = '';
        paint(true);
    }
    async function mutate(action, payload, advance = false) {
        if (writing) return;
        const id = selected,
            t = find(id),
            position = ordered.indexOf(t);
        const draftId = editing;
        const trigger = document.activeElement;
        writing = true;
        root.inert = true;
        desk.setAttribute('aria-busy', 'true');
        try {
            const result = await apiPostRequest(action, payload);
            if (!result?.success) throw new Error(result?.error || 'Не удалось сохранить изменения.');
            if (action === 'addTag') {
                const created = {
                    id: result.tag_id,
                    name: result.name || payload.name,
                    description: payload.description,
                    visible: true,
                    workCount: owner ? 0 : null,
                    visibleWorkCount: hasUserPermission('view_admin_novels') ? 0 : null
                };
                tags.push(created);
            } else if (action === 'updateTag') Object.assign(t, payload);
            else if (action === 'setTagVisibility') t.visible = payload.visible;
            else if (action === 'removeCatalogTag') {
                tags = tags.filter((row) => row !== t);
                adminTagDrafts.delete(key(id));
                collections.clear();
                workPages.clear();
            }
            if (draftId) adminTagDrafts.delete(key(draftId));
            STATE.tags = tags.filter((row) => row.visible);
            clearCache();
            const notices = {
                addTag: 'Тег добавлен',
                updateTag: 'Тег обновлён',
                removeCatalogTag: 'Тег удалён',
                setTagVisibility: payload.visible ? 'Тег возвращён в выбор' : 'Тег скрыт'
            };
            showToast(notices[action], 'success');
            if (!root.isConnected) return;
            editing = '';
            confirm = '';
            const remaining = list();
            root.inert = false;
            if (action === 'addTag') go(String(result.tag_id));
            else if (remaining.includes(t)) go(id);
            else if (advance && remaining.length) {
                selected = String(remaining[Math.min(position, remaining.length - 1)].id);
                page = Math.floor(remaining.indexOf(find(selected)) / pageSize);
                edit(selected);
                return;
            } else {
                reading = false;
                selected = String(remaining[Math.min(position, remaining.length - 1)]?.id ?? '');
                paint(true);
            }
            (desk.hidden
                ? index.querySelector('[aria-current=true]') || input
                : query('[data-at=edit]') || input
            ).focus({ preventScroll: true });
        } catch (error) {
            const feedback = query('.at-feedback');
            if (feedback) feedback.textContent = error.message;
            else showToast(error.message, 'error');
            root.inert = false;
            trigger?.focus({ preventScroll: true });
        } finally {
            root.inert = false;
            writing = false;
            desk.removeAttribute('aria-busy');
        }
    }
    function save(advance) {
        if (!editing || query('[type=submit]').disabled) return;
        const values = fields();
        const payload = { name: normalizeAdminTagName(values.name), description: values.description.trim() };
        if (advance && !payload.description) return;
        if (editing === 'new' && canCreate) void mutate('addTag', payload);
        else if (canEdit) void mutate('updateTag', { id: find(editing).id, ...payload }, advance);
    }
    desk.addEventListener('submit', (e) => {
        e.preventDefault();
        save(false);
    });
    function refresh() {
        editing = selected = confirm = '';
        reading = false;
        page = 0;
        paint();
    }
    input.addEventListener('input', refresh);
    root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-at]');
        if (!b || writing) return;
        const { at, id, filter } = b.dataset;
        const tag = find(selected);
        switch (at) {
            case 'retry':
                void load();
                return;
            case 'retryWorks':
                void fetchWorks(tag);
                return;
            case 'select':
                scrollY = document.body.scrollTop;
                go(id);
                if (scope === 'blank' && canEdit) edit(id);
                else {
                    if (compact()) query('[data-at=back]').focus({ preventScroll: true });
                    else index.querySelector('[aria-current=true]')?.focus({ preventScroll: true });
                    showPanel();
                }
                return;
            case 'related':
                go(id);
                showPanel();
                return;
            case 'filter':
                scope = filter;
                refresh();
                query('[data-filter="' + filter + '"]')?.focus({ preventScroll: true });
                return;
            case 'clear':
            case 'reset':
                input.value = '';
                if (at === 'reset') scope = 'all';
                refresh();
                input.focus({ preventScroll: true });
                return;
            case 'alpha':
            case 'count':
                sort = at === 'alpha' ? (sort === 'az' ? 'za' : 'az') : sort === 'popular' ? 'rare' : 'popular';
                refresh();
                query('[data-at="' + at + '"]').focus({ preventScroll: true });
                return;
            case 'prev':
            case 'next':
                page += at === 'prev' ? -1 : 1;
                selected = editing = confirm = '';
                reading = false;
                paint();
                index.querySelector('[data-id]')?.focus();
                return;
            case 'new':
                scrollY = document.body.scrollTop;
                edit('new');
                return;
            case 'edit':
                edit(selected);
                return;
            case 'close':
            case 'discard':
                dismiss(at === 'discard');
                return;
            case 'back':
                returnToList();
                return;
            case 'advance':
                save(true);
                return;
            case 'visibility':
            case 'remove':
                confirm = at;
                actions(tag);
                return;
            case 'cancel': {
                const old = confirm;
                confirm = '';
                actions(tag);
                query('[data-at="' + old + '"]')?.focus({ preventScroll: true });
                return;
            }
            case 'apply':
                if (confirm === 'remove' && canDelete(tag))
                    void mutate('removeCatalogTag', {
                        id: tag.id,
                        confirmed: true,
                        expectedName: tag.name,
                        expectedWorks: tag.workCount
                    });
                else if (confirm === 'visibility' && canHide)
                    void mutate('setTagVisibility', { id: tag.id, visible: !tag.visible });
                return;
            case 'left':
            case 'right':
                move(at === 'left' ? -1 : 1);
                return;
            case 'grid': {
                const data = collections.get(selected);
                if (query('.at-gallery').hasAttribute('aria-busy')) return;
                data.grid = !data.grid;
                gallery(tag, data);
                query('[data-at=grid]').focus({ preventScroll: true });
                return;
            }
        }
    });
    root.addEventListener('keydown', (e) => {
        if (writing || e.defaultPrevented) return;
        if (e.key === 'Escape') {
            if (!query('#admin-tags-tip').hidden) return;
            if (confirm) query('[data-at=cancel]').click();
            else if (editing) dismiss();
            else if (reading && compact()) returnToList();
            else if (input.value) query('[data-at=clear]').click();
            return;
        }
        if (e.target.closest('.at-gallery') && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
            e.preventDefault();
            move(e.key === 'ArrowRight' ? 1 : -1);
            return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
        const rows = [...index.querySelectorAll('.at-row')],
            at = rows.indexOf(e.target);
        if (at === -1) return;
        e.preventDefault();
        const pos =
            e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? rows.length - 1
                  : Math.min(rows.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)));
        rows[pos].focus();
    });
    async function load() {
        ready = false;
        if (add) add.disabled = true;
        index.setAttribute('aria-busy', 'true');
        index.innerHTML =
            '<div class="admin-tag-state" role="status" aria-label="Загрузка тегов"><div>' + loader + '</div></div>';
        try {
            const res = await apiRequest('getAdminTagDirectory', {}, true);
            if (!root.isConnected) return;
            if (!res?.success || !Array.isArray(res.tags)) throw new Error();
            tags = res.tags;
            owner = res.canRemoveUnused === true;
            if (!tags.some((t) => Number.isSafeInteger(total(t)))) sort = 'az';
            ready = true;
            STATE.tags = tags.filter((t) => t.visible);
            if (add) add.disabled = false;
            if (requested && find(requested)) go(requested);
            else paint(true);
        } catch {
            ready = false;
            index.innerHTML = message(
                'Не удалось загрузить теги.',
                btn('retry', icon('refresh') + 'Повторить', 'at-link')
            );
        } finally {
            index.removeAttribute('aria-busy');
        }
    }
    let small = compact();
    const observer = new ResizeObserver(() => {
        if (!root.isConnected) {
            observer.disconnect();
            return;
        }
        if (!root.clientWidth) return;
        const tab = document.getElementById('admin-nav-tags'),
            nav = tab?.closest('.admin-tabs');
        if (nav && nav.scrollWidth > nav.clientWidth) {
            const rect = tab.getBoundingClientRect(),
                bounds = nav.getBoundingClientRect();
            if (rect.left < bounds.left || rect.right > bounds.right)
                nav.scrollLeft += rect.left - bounds.left - (bounds.width - rect.width) / 2;
        }
        fit();
        if (small !== compact()) {
            small = compact();
            if (ready && !editing && !writing) panel();
        }
    });
    observer.observe(root);
    fit();
    void load();
}

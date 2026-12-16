// Черновик принадлежит настройкам. Поиск, страница и раскрытая книга — только редактору.
function setupHomePicks(root, catalog, draft, saved, group, changed) {
    const groups = [['recommendations','Рекомендации'], ...HOME_COLLECTIONS];
    const books = new Map(catalog.novels.map(b => [String(b.novel_id), b]));
    const h = catalogAttribute, icon = renderUiIcon;
    const get = selector => root.querySelector(selector);
    const current = () => draft.shelves[group];
    const fits = id => books.get(id).topics.includes(group);
    const scope = () => group === 'recommendations' ? 'all' : 'fit';
    const initial = () => current().auto ? 'next' : scope();
    const selected = () => current().auto ? current().pins : current().manual;
    const number = value => Number(value).toLocaleString('ru');
    const pageSize = 12;
    const views = new Map();
    let view = initial(), sort = 'opens', page = 0, list = [], swap, detail, anchor, message = '';
    root.innerHTML = `<div class="prefs-mode"><h3>Подборки</h3>
        <label><input type="checkbox" data-auto>Автоматический выбор</label></div>
        <div class="prefs-shelves" role="group" aria-label="Подборка">${groups.map(([key,name]) =>
            `<button type="button" data-shelf="${key}">${name}</button>`).join('')}</div>
        <div class="pick-swap" hidden><span role="status"></span>
            <button data-random>${icon('refresh')}Подобрать за меня</button><button data-stop>Отмена</button></div>
        <div class="pick-controls"><div class="pick-views" role="group" aria-label="Показать новеллы"></div>
            <small role="status"></small></div>
        <div class="pick-tools"><label class="prefs-search">${icon('search')}<input type="search" autocomplete="off"
            aria-label="Поиск по названию или автору" placeholder="Название или автор"></label>
            <button data-sort></button></div>
        <p class="pick-note"></p><p class="pick-message" role="status"></p>
        <div class="pick-grid"></div><div class="pick-pages"></div>`;
    const grid = get('.pick-grid'), search = get('input[type=search]'), auto = get('[data-auto]');
    const strip = get('.prefs-shelves');
    function showActiveShelf() {
        const button = strip.querySelector('[aria-pressed=true]');
        if (!button || !strip.clientWidth) return;
        const outer = strip.getBoundingClientRect(), inner = button.getBoundingClientRect();
        if (inner.left < outer.left) strip.scrollLeft += inner.left - outer.left - 8;
        else if (inner.right > outer.right) strip.scrollLeft += inner.right - outer.right + 8;
    }
    strip.addEventListener('wheel', event => {
        if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY || !event.cancelable) return;
        const before = strip.scrollLeft;
        strip.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1);
        if (strip.scrollLeft !== before) event.preventDefault();
    }, {passive:false});
    strip.onkeydown = event => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        const buttons = [...strip.children];
        const index = buttons.indexOf(event.target);
        if (index < 0) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
            index + (event.key === 'ArrowRight' ? 1 : -1);
        const button = buttons[next];
        if (button) { button.focus({preventScroll:true}); button.click(); }
    };
    const browse = () => view === 'fit' || view === 'all';
    const visibleIds = () => list.slice(page*pageSize,(page+1)*pageSize);
    const suggest = () => catalog.order[group].find(id => !current().plan.includes(id));
    const cover = b => `<span class="prefs-cover novel-cover">${renderNovelCover(b)}</span>`;
    const focus = el => el?.focus({preventScroll:true});
    function reveal(el) {
        if (!el) return;
        const bottom = root.closest('.site-prefs').querySelector('.prefs-save').getBoundingClientRect().top;
        const rect = el.getBoundingClientRect();
        const top = (document.getElementById('main-header')?.getBoundingClientRect().bottom || 0) + 12;
        if (rect.top < top || rect.bottom > bottom) {
            window.scrollBy({top:rect.top < top ? rect.top - top : Math.min(rect.top - top, rect.bottom - bottom + 12),behavior:'instant'});
        }
    }
    function results() {
        if (view === 'today') return catalog.today[group].filter(id => books.has(id));
        if (view === 'next') return current().plan;
        if (view === 'chosen') return current().manual;
        const term = search.value.trim().toLocaleLowerCase('ru');
        const pool = [...books.keys()].filter(id =>
            (!swap || !current().plan.includes(id)) && (view === 'all' || fits(id)) &&
            (!term || getCatalogSearchMatch(books.get(id),term)));
        return pool.sort((a,b) => {
            const first = books.get(a), second = books.get(b);
            if (sort === 'opens' && catalog.statsAvailable) {
                const diff = second.openings[0] - first.openings[0];
                if (diff) return diff;
            }
            return first.title.localeCompare(second.title,'ru');
        });
    }
    function actions(id, expanded = false) {
        if (view === 'today') return '';
        const title = h(books.get(id).title);
        const button = (name, text, disabled = false) =>
            `<button data-${name}="${id}" aria-label="${text} · ${title}" ${disabled?'disabled':''}>${text}</button>`;
        if (swap) return button('use','Выбрать');
        const on = selected().includes(id);
        if (on) return button('pick',current().auto?'Открепить':'Убрать');
        const full = selected().length >= HOME_SHELF_LIMIT;
        const toggle = button('pick',full?'Нет мест':current().auto?'Закрепить':'Добавить',full);
        if (view !== 'next') return toggle;
        return (expanded ? toggle : '') + button('swap','Заменить');
    }
    function card(id) {
        const b = books.get(id), title = h(b.title);
        const pos = view === 'today' ? 0 : selected().indexOf(id) + 1;
        return `<div class="pick-book${pos?' picked':''}">
            <button class="pick-open" data-book="${id}" aria-expanded="${detail === id}" aria-label="Подробнее · ${title}">
            ${cover(b)}${pos?`<b>${pos}</b>`:''}<span class="pick-title">${title}</span>
            <span class="pick-meta">${b.openings ? icon('chart-bars') + number(b.openings[0]) : ''}
            ${!fits(id)?'<span>Вне темы</span>':view==='next' && current().fixed.includes(id)?'<span>На день</span>':''}</span></button>
            ${view==='chosen'?`<div class="pick-order">
            ${[-1,1].map(dir=>`<button data-move="${dir}" data-id="${id}" aria-label="${dir===1?'Позже':'Раньше'} · ${title}"
              ${(dir<0?pos===1:pos===list.length)?'disabled':''}>${icon('arrow-left')}</button>`).join('')}</div>`:''}
            ${actions(id)}</div>`;
    }
    function details() {
        const b = books.get(detail);
        const el = document.createElement('section');
        el.className = 'pick-details';
        el.setAttribute('aria-label',b.title);
        const [n,old] = b.openings || [];
        const delta = old ? Math.round((n/old - 1)*100) : null;
        const tags = [b.era,b.orientation,...b.tags.map(t=>t.name)].filter(Boolean);
        const date = Date.parse(b.updated_at);
        const line = [b.author, b.chapter_count != null ? number(b.chapter_count)+' гл.' : '', b.translation_status,
            Number.isFinite(date) ? 'Обновлено '+new Date(date).toLocaleDateString('ru',{timeZone:'Asia/Qyzylorda'}) : ''].filter(Boolean);
        const desc = window.NovelDescription?.novelDescriptionText(b.description) ?? b.description;
        el.innerHTML = `<button data-close aria-label="Закрыть подробности">${icon('close')}</button>
            ${cover(b)}<div><h4><a href="?page=novel-details&amp;id=${encodeURIComponent(novelDetailsReference(b))}"
                target="_blank" rel="noopener" aria-label="${h(b.title)} · Открыть в новой вкладке">${h(b.title)}</a></h4><small>${h(line.join(' · '))}</small>
            <p>${h(tags.join(' · '))}</p><div class="pick-desc">${h(desc?.trim() || 'Аннотация пока не добавлена.')}</div>
            ${b.openings?`<div>Открытия глав за 30 дней · <strong>${number(n)}</strong>
            ${delta==null?'':`<strong>${delta>0?'+':''}${number(delta)}%</strong>`}</div>
            <small>За предыдущие 30 дней · ${number(old)}</small>`:''}
            ${!fits(detail)?'<p>Вне темы. Ручной выбор не изменит теги новеллы.</p>':''}
            <div class="pick-actions">${list.length>1?`<div><button data-step="-1" aria-label="Предыдущая новелла">${icon('arrow-left')}</button>
                <small>${list.indexOf(detail)+1} из ${list.length}</small>
                <button data-step="1" aria-label="Следующая новелла">${icon('arrow-left')}</button></div>`:''}
                ${actions(detail,true)}</div></div>`;
        return el;
    }
    function positionDetails() {
        if (!detail || !grid.clientWidth) return;
        const cards = [...grid.querySelectorAll('.pick-book')];
        const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
        const row = Math.floor(visibleIds().indexOf(anchor) / columns);
        const end = cards[Math.min((row+1)*columns,cards.length)-1];
        const info = get('.pick-details') || details();
        if (end && end.nextElementSibling !== info) end.after(info);
    }
    function render() {
        const s = current();
        list = results();
        page = Math.max(0,Math.min(page,Math.ceil(list.length/pageSize)-1));
        const ids = visibleIds();
        if (!ids.includes(detail)) detail = anchor = null;
        if (!ids.includes(anchor)) anchor = detail;
        auto.checked = s.auto;
        for (const button of root.querySelectorAll('[data-shelf]')) {
            const key = button.dataset.shelf;
            const dirty = JSON.stringify(saved.shelves[key]) !== JSON.stringify(draft.shelves[key]);
            button.classList.toggle('edited',dirty);
            button.setAttribute('aria-pressed',group === key);
            button.setAttribute('aria-label',button.textContent+(dirty?', есть изменения':''));
        }
        auto.setAttribute('aria-label','Автоматический выбор · '+groups.find(([key])=>key===group)[1]);
        get('.pick-controls small').textContent = s.auto
            ? view==='today' ? 'Сегодня · '+list.length : 'Завтра · '+s.plan.length+(s.pins.length?' · Закреплено '+s.pins.length:'')
            : 'Выбрано · '+s.manual.length+' из '+HOME_SHELF_LIMIT;
        get('.pick-swap').hidden = !swap;
        if (swap) {
            get('.pick-swap span').textContent = 'На завтра вместо «'+books.get(swap.id).title+'»';
            get('[data-random]').hidden = !suggest();
        }
        const modes = s.auto && !swap ? [['today','Сегодня'],['next','Завтра']] : [];
        if (scope()==='fit') modes.push(['fit','По теме']);
        modes.push(['all','Весь каталог']);
        if (!s.auto) modes.push(['chosen','Выбранные']);
        get('.pick-views').innerHTML = modes.map(([key,name]) =>
            `<button data-view="${key}" aria-pressed="${key===view}">${name}</button>`).join('');
        get('.pick-tools').hidden = !browse();
        get('[data-sort]').hidden = !catalog.statsAvailable;
        get('[data-sort]').textContent = sort === 'opens' ? 'По открытиям' : 'По названию';
        const notes = [];
        if (s.auto && !browse()) {
            if (group==='recommendations') notes.push('Пример для гостя');
            notes.push(view==='today'?'Уже на главной':'Обновление в 00:00');
        }
        if (browse()) notes.push('Найдено '+list.length);
        notes.push(catalog.statsAvailable?'Открытия глав за 30 дней':'Статистика временно недоступна');
        get('.pick-note').textContent = notes.join(' · ');
        get('.pick-message').textContent = message || (swap?'Замена действует один день.':
            view==='chosen'?'Порядок показа на главной':
            !s.auto && !s.manual.length?'Пустая подборка будет скрыта.':'');
        grid.classList.toggle('pick-short',list.length <= 9);
        grid.innerHTML = ids.map(card).join('');
        if (!ids.length) {
            const text = browse() ? swap && !search.value ? 'Других подходящих новелл нет' : 'Ничего не найдено'
                : view==='chosen'?'Пока ничего не выбрано':'В подборке пока нет новелл';
            const action = view==='fit'?'Искать во всём каталоге':!browse()?'Открыть каталог':search.value?'Сбросить поиск':'';
            grid.innerHTML = `<div class="pick-empty" role="status">${text}${action?`<button data-clear>${action}</button>`:''}</div>`;
        }
        positionDetails();
        get('.pick-pages').innerHTML = list.length<=pageSize ? '' :
            `<button data-page="-1" aria-label="Предыдущая страница" ${page?'':'disabled'}>${icon('arrow-left')}</button>
            <small>${page*pageSize+1}–${page*pageSize+ids.length} из ${list.length}</small>
            <button data-page="1" aria-label="Следующая страница" ${(page+1)*pageSize>=list.length?'disabled':''}>${icon('arrow-left')}</button>`;
    }
    function closeDetails() {
        const id = anchor;
        detail = anchor = null;
        render();
        focus(get(`[data-book="${id}"]`));
    }
    function leaveSwap() {
        if (!swap) return;
        search.value = swap.text;
        swap = null;
        view = 'next';
        page = 0;
    }
    function replace(id) {
        const s = current(), index = s.plan.indexOf(swap.id);
        if (index === -1 || !id || s.plan.includes(id)) return;
        s.plan[index] = id;
        s.fixed = s.fixed.filter(n=>n!==swap.id).concat(id);
        message = 'Только на завтра · «'+books.get(id).title+'»';
        leaveSwap();
    }
    function toggle(id) {
        const s = current(), ids = selected();
        if (ids.includes(id)) {
            ids.splice(ids.indexOf(id),1);
            if (s.auto) message = 'Закрепление снято. На завтра новелла остаётся в подборке.';
        } else if (ids.length < HOME_SHELF_LIMIT) {
            if (s.auto && !s.plan.includes(id)) {
                if (s.plan.length === HOME_SHELF_LIMIT) {
                    const index = s.plan.findLastIndex(n=>!ids.includes(n) && !s.fixed.includes(n));
                    if (index<0) {
                        message = 'Все места заняты ручными правками. Сначала снимите закрепление или замените книгу.';
                        return;
                    }
                    s.plan.splice(index,1);
                }
                s.plan.unshift(id);
            }
            ids.push(id);
            message = s.auto ? 'С завтрашнего дня до снятия закрепления.' : !fits(id)?'Добавлено вручную · вне темы':'';
        }
    }
    function changeView(next) {
        view = next;
        detail = anchor = null;
        page = 0;
    }
    auto.onchange = () => {
        leaveSwap();
        current().auto = auto.checked;
        message = '';
        changeView(initial());
        render();
        changed(group);
    };
    search.oninput = () => {
        message = '';
        changeView(view);
        render();
    };
    root.onclick = event => {
        const b = event.target.closest('button');
        if (!b || b.disabled) return;
        const d = b.dataset;
        const inside = b.closest('.pick-details');
        let target, move = false, edited = false;
        message = '';
        if ('close' in d || (d.book && detail===d.book)) return closeDetails();
        if (!inside) detail = anchor = null;
        if (d.shelf) {
            leaveSwap();
            views.set(group,{view,page,text:search.value});
            group = d.shelf;
            const last = views.get(group);
            view = last?.view || initial();
            page = last?.page || 0;
            search.value = last?.text || '';
            changed(group);
        } else if (d.view) {
            changeView(d.view);
            target = `[data-view="${view}"]`;
        } else if ('sort' in d) {
            sort = sort==='opens'?'title':'opens';
            page = 0;
        } else if ('clear' in d) {
            if (view==='fit') changeView('all');
            else { search.value=''; changeView(browse()?'all':scope()); }
            target = 'input[type=search]';
        } else if (d.page) {
            page += Number(d.page);
            move = true;
            target = '[data-book]';
        } else if (d.book) {
            anchor = detail = d.book;
            target = '[data-close]';
        } else if (d.step) {
            const index = (list.indexOf(detail)+Number(d.step)+list.length)%list.length;
            detail = list[index];
            page = Math.floor(index/pageSize);
            target = `[data-step="${d.step}"]`;
        } else if (d.swap) {
            swap = {id:d.swap,text:search.value};
            search.value = '';
            changeView(scope());
            target = '[data-stop]';
            move = true;
        } else if ('stop' in d || 'random' in d || d.use) {
            const id = swap.id;
            const use = d.use || ('random' in d && suggest());
            if (use) { replace(use); edited = true; }
            else leaveSwap();
            detail = anchor = null;
            target = `[data-book="${use || id}"]`;
            move = true;
        } else if (d.pick) {
            toggle(d.pick);
            edited = true;
            target = (inside?'.pick-details ':'.pick-book ')+`[data-pick="${d.pick}"]`;
        } else if (d.move) {
            const m = current().manual, i = m.indexOf(d.id), j = i+Number(d.move);
            [m[i],m[j]] = [m[j],m[i]];
            edited = true;
            target = (j + Number(d.move) >= 0 && j + Number(d.move) < m.length)
                ? `[data-move="${d.move}"][data-id="${d.id}"]` : `[data-book="${d.id}"]`;
        }
        render();
        if (d.shelf) showActiveShelf();
        if (edited) changed(group);
        if (target) focus(get(target) || get('[data-view][aria-pressed=true]'));
        if (detail) reveal(get('.pick-details'));
        else if (move) reveal(swap ? get('.pick-swap') : get(target));
    };
    function outside(event) {
        if (detail && !event.composedPath().includes(root) && !root.closest('[hidden]')) {
            detail = anchor = null;
            render();
        }
    }
    root.onkeydown = event => {
        if (event.key !== 'Escape') return;
        if (detail) closeDetails();
        else if (swap) get('[data-stop]').click();
        else return;
        event.preventDefault();
    };
    const observer = new ResizeObserver(entries => {
        if (!root.isConnected) destroy();
        else {
            if (entries.some(entry => entry.target === strip)) showActiveShelf();
            positionDetails();
        }
    });
    function destroy() {
        observer.disconnect();
        document.removeEventListener('click',outside);
    }
    document.addEventListener('click',outside);
    observer.observe(grid);
    observer.observe(strip);
    render();
    return {
        destroy,
        markSaved(value) { saved = value; message = ''; render(); }
    };
}

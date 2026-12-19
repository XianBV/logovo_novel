// The collection is private. Dates edited by the reader never change completion.
const readingDiaryDrafts = new Map();
const diarySections = { finished:'Прочитано', started:'Начатые', later:'Отложено', dropped:'Брошено' };

function diarySection(row) {
    if (row.finished) return 'finished';
    if (row.shelf === 'dropped') return 'dropped';
    return row.shelf === 'want_to_read' ? 'later' : 'started';
}

function diaryDay(value) {
    const date = new Date(value);
    return new Date(date.getTime() - date.getTimezoneOffset()*60000).toISOString().slice(0,10);
}

function diaryDate(value, correction, withTime = true) {
    if (!value) return '';
    const stamp = new Date(correction ? correction + 'T12:00:00' : value);
    const day = stamp.toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric'});
    return withTime && !correction ? day + ' · ' + stamp.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}) : day;
}

function diaryDuration(row) {
    // Opening and completion are wall-clock times, not a sum of active sessions.
    if (!row.finished || !row.last || row.start_date || row.finish_date) return '';
    const ms = Date.parse(row.finished)-Date.parse(row.started);
    if (!(ms > 0)) return '';
    const minutes = Math.floor(ms/60000);
    return [Math.floor(minutes/1440) && Math.floor(minutes/1440)+' дн.',
        Math.floor(minutes/60)%24 && Math.floor(minutes/60)%24+' ч',
        minutes%60 && minutes%60+' мин'].filter(Boolean).join(' ') || 'Меньше минуты';
}

function showCollectionStartup(container) {
    container.innerHTML = `<div class="page-content diary-page">
        <div class="diary-heading"><a ${profileReturnLink('collection')} aria-label="Вернуться в профиль">${renderUiIcon('arrow-left')}</a>
            <h1>Коллекция</h1></div>
        <div class="diary-body" aria-busy="true">
            <div class="diary-loading" role="status" aria-label="Загрузка коллекции">
                <div class="skeleton"></div><div class="skeleton"></div>
                <div class="diary-grid">${'<span class="skeleton"></span>'.repeat(6)}</div>
            </div>
        </div></div>`;
}

// Local preview uses catalogue titles, links and covers. Only dates and shelves are simulated.
async function sampleReadingDiary() {
    const data = await apiRequest('getCatalogPage',{offset:0,limit:15,sort:'added',order:'desc'},true);
    if (!data.success) return data;
    const count = Math.max(1,data.novels.length-4);
    const entries = data.novels.map((novel,i) => {
        const end = Date.now() - (i*5+1)*86400000;
        const start = end - (i ? i*90000000 : 8220000);
        const finished = i<count;
        return {...novel,started:new Date(start).toISOString(),finished:finished?new Date(end).toISOString():null,
            last:new Date(end-60000).toISOString(),rereads:i===1?2:0,
            shelf:finished?'completed':['reading','want_to_read','dropped','reading'][i-count],
            artwork:i===1?'lake':null};
    });
    return {success:true,entries};
}

async function renderReadingCollection(container,params={}) {
    const owner = STATE.currentUser?.user_id;
    if (owner == null) return;
    const demo = IS_LOCAL_SITE && params.demo === '1';
    const page = container.querySelector('.diary-page');
    const body = page.querySelector('.diary-body');
    const current = () => page.isConnected && owner===STATE.currentUser?.user_id &&
        new URLSearchParams(location.search).get('page')==='collection';
    const draftKey = row => [owner,demo,row.novel_id].join('/');
    if (demo) page.querySelector('.diary-heading').insertAdjacentHTML('beforeend',
        '<a class="diary-example" href="?page=collection" onclick="handleLinkClick(event)">Пример · Вернуться к своим записям</a>');
    const live = (request, ...args) => demo ? Promise.resolve({success:true}) : apiPostRequest(request,...args);
    let entries;
    try {
        const response = demo ? await sampleReadingDiary() : await apiRequest('getReadingDiary',{},true);
        if (!current()) return;
        if (!response.success) throw new Error();
        entries=response.entries;
    } catch {
        if (!current()) return;
        body.removeAttribute('aria-busy');
        body.innerHTML='<div class="diary-empty" role="alert">Не удалось загрузить коллекцию<button type="button">Повторить</button></div>';
        body.querySelector('button').onclick=()=>{showCollectionStartup(container);renderReadingCollection(container,params);};
        return;
    }
    body.removeAttribute('aria-busy');
    if (!entries.length) {
        body.innerHTML=`<div class="diary-empty"><h2>Пока нет записей</h2>
            <p>Здесь появятся новеллы, когда вы начнёте читать или отметите главу прочитанной.</p>
            <a href="?page=catalog" onclick="handleLinkClick(event)">Перейти в каталог</a>
            ${IS_LOCAL_SITE && !demo ? '<a href="?page=collection&amp;demo=1" onclick="handleLinkClick(event)">Посмотреть пример</a>' : ''}</div>`;
        return;
    }
    const saved = history.state?.diary;
    const list = section => entries.filter(row=>diarySection(row)===section);
    const firstSection = () => Object.keys(diarySections).find(section=>list(section).length);
    let section = Object.hasOwn(diarySections,saved?.section) ? saved.section : firstSection();
    let selected = list(section).find(row=>row.novel_id===saved?.id) || list(section)[0];
    let editing = false, busy = false;
    const remember = () => {
        if (current()) {
            // A direct visit (including a reload) may not have a router state yet.
            history.replaceState({...history.state,page:'collection',params,diary:{section,id:selected?.novel_id}},'');
        }
    };
    const href = row => '?page=novel-details&amp;id=' + encodeURIComponent(novelDetailsReference(row));
    const cover = row => `<span class="diary-cover novel-cover">${renderNovelCover(row)}</span>`;
    const formatRow = (label,value) => value ? `<div><dt>${label}</dt><dd>${value}</dd></div>` : '';
    const dateInputs = row => ({
        start_date:row.start_date || diaryDay(row.started),
        finish_date:row.finished ? row.finish_date || diaryDay(row.finished) : '',
        rereads:String(row.rereads || 0)
    });
    function renderTools(row) {
        if (row.finished || ['favorite','completed'].includes(row.shelf)) return '';
        const choices = {reading:'Вернуть в чтение',want_to_read:'Отложить',dropped:'Бросить'};
        return '<div class="diary-moves">'+Object.entries(choices)
            .filter(([shelf])=>shelf!==(row.shelf || 'reading'))
            .map(([shelf,label])=>`<button type="button" data-move="${shelf}">${label}</button>`).join('')+'</div>';
    }
    function renderFeature() {
        const row = selected;
        const feature = body.querySelector('.diary-feature');
        if (!row) { feature.hidden=true;return; }
        feature.hidden=false;
        const link = `href="${href(row)}" onclick="handleLinkClick(event)"`;
        const showTime = Boolean(row.last);
        const elapsed = diaryDuration(row);
        const art = row.artwork === 'lake' ? '<span class="diary-art" data-profile-art="lake" aria-hidden="true"></span>' : '';
        feature.innerHTML = `${art}<a class="diary-main-cover" ${link} aria-label="Открыть новеллу «${catalogAttribute(row.title)}»">${cover(row)}</a>
            <div class="diary-record">
                <div class="diary-title"><h2><a ${link}>${escapeHtml(row.title)}</a></h2>
                    <button type="button" data-edit aria-label="Изменить запись" data-tooltip="Изменить запись" aria-expanded="false">${renderUiIcon('edit')}</button></div>
                <dl>
                ${formatRow('Начало',diaryDate(row.started,row.start_date,showTime))}
                ${formatRow('Окончание',diaryDate(row.finished,row.finish_date,showTime))}
                ${formatRow('Последнее чтение',diaryDate(row.last))}
                ${formatRow('Перечитываний',row.rereads)}
                </dl>
                ${elapsed?`<div class="diary-elapsed">${renderUiIcon('clock')} От начала до конца <strong>${elapsed}</strong></div>`:''}
                ${renderTools(row)}
            </div>`;
        if (editing) openEditor();
        initTooltips();
    }
    function render() {
        const rows = list(section);
        body.innerHTML = `<nav class="diary-tabs" aria-label="Статус чтения">${Object.entries(diarySections).map(([key,name])=>
            `<button type="button" data-section="${key}" aria-pressed="${section===key}">${name} <span>${list(key).length}</span></button>`).join('')}</nav>
            <article class="diary-feature"></article>
            ${!rows.length?'<div class="diary-empty" role="status">В этом разделе пока нет новелл</div>':''}
            <div class="diary-grid">${rows.length>1?rows.map((row,i)=>
                `<div class="diary-item"><button type="button" data-pick="${i}" aria-pressed="${row===selected}" aria-label="Показать запись «${catalogAttribute(row.title)}»">
                    ${cover(row)}</button><a class="diary-label" href="${href(row)}" onclick="handleLinkClick(event)">${escapeHtml(row.title)}</a>
                    <small>${diaryDate(row.finished || row.last || row.started,row.finished?row.finish_date:null,false)}</small>
                </div>`).join(''):''}</div>`;
        renderFeature();
        remember();
    }
    function openEditor() {
        const row = selected;
        const feature = body.querySelector('.diary-feature');
        const form = document.createElement('form');
        form.className='diary-form';
        const edit = feature.querySelector('[data-edit]');
        edit.setAttribute('aria-expanded','true');
        const day = (key,label)=>`<label>${label}<input name="${key}" type="date" max="${diaryDay(Date.now())}" required></label>`;
        form.innerHTML = day('start_date','Начало')+(row.finished?
            day('finish_date','Окончание')+'<label>Перечитываний<input type="number" name="rereads" min="0" max="99999" step="1" required></label>':'')+
            '<p role="alert"></p><div><button type="button">Отмена</button><button type="submit">Сохранить</button></div>';
        const draft = readingDiaryDrafts.get(draftKey(row)) || dateInputs(row);
        for (const field of form.querySelectorAll('input')) field.value=draft[field.name];
        feature.append(form);
        form.querySelector('input').focus();
        form.oninput=()=>readingDiaryDrafts.set(draftKey(row),Object.fromEntries(new FormData(form)));
        function close() {
            editing=false;
            form.remove();
            edit.setAttribute('aria-expanded','false');
            edit.focus({preventScroll:true});
        }
        form.querySelector('[type="button"]').onclick=()=>{readingDiaryDrafts.delete(draftKey(row));close();};
        form.onkeydown=event=>{if(event.key==='Escape'&&!busy)close();};
        form.onsubmit=async event=>{
            event.preventDefault();
            if (busy || !current()) return;
            const data=Object.fromEntries(new FormData(form));
            const message=form.querySelector('[role=alert]');
            if (data.finish_date && data.finish_date<data.start_date) {
                message.textContent='Окончание не может быть раньше начала.';
                return;
            }
            const values={
                start_date:data.start_date===diaryDay(row.started)?null:data.start_date,
                finish_date:row.finished && data.finish_date!==diaryDay(row.finished)?data.finish_date:null,
                rereads:Number(data.rereads || 0)
            };
            busy=true;
            for (const field of form.elements) field.disabled=true;
            try {
                const response=await live('saveReadingDiary',{novel_id:row.novel_id,...values,offset_minutes:new Date().getTimezoneOffset()});
                if (!response.success) throw new Error(response.error);
                if (!current()) return;
                Object.assign(row,values);
                readingDiaryDrafts.delete(draftKey(row));
                editing=false;
                render();
                body.querySelector('[data-edit]').focus({preventScroll:true});
            } catch(error) {
                message.textContent=error.message || 'Не удалось сохранить запись';
                for (const field of form.elements) field.disabled=false;
            } finally {busy=false;}
        };
    }
    body.onclick=async event=>{
        const btn=event.target.closest('button');
        if (!btn || busy || !current()) return;
        const {pick,section:next,move}=btn.dataset;
        if (next) {
            if (section===next) return;
            section=next;selected=list(section)[0];editing=false;
            render();
            body.querySelector('[data-section="'+section+'"]').focus({preventScroll:true});
        } else if (pick!==undefined) {
            selected=list(section)[Number(pick)];editing=false;
            for(const el of body.querySelectorAll('[data-pick]')) el.setAttribute('aria-pressed',String(el===btn));
            renderFeature();remember();
            const title=body.querySelector('.diary-title a');
            title.focus({preventScroll:true});
            if (title.getBoundingClientRect().top<60) body.querySelector('.diary-tabs').scrollIntoView({block:'start'});
        } else if (btn.hasAttribute('data-edit')) {
            editing=!editing;renderFeature();
            if (!editing) body.querySelector('[data-edit]').focus({preventScroll:true});
        } else if (move) {
            busy=true;btn.disabled=true;
            try {
                const result=await live('addToReadingList',{novel_id:selected.novel_id,list_type:move,move_existing:Boolean(selected.shelf)});
                if (!result.success) throw new Error(result.error);
                if (!demo) clearCache();
                if (!current()) return;
                selected.shelf=move;section=diarySection(selected);editing=false;
                render();
                body.querySelector('[data-section="'+section+'"]').focus({preventScroll:true});
                showToast(demo?'Изменено в примере':'На полке «'+READING_SHELF_TYPES[move].title+'»','success');
            } catch(error) {
                btn.disabled=false;
                showToast(error.message || 'Не удалось сменить полку','error');
            } finally {busy=false;}
        }
    };
    render();
}

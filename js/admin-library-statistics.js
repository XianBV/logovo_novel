const libraryStatDay = 86400000;
const libraryStatNumber = new Intl.NumberFormat('ru-RU');
const libraryStatDates = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const libraryStatTicks = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const libraryStatTotals = [
    ['novels','Новеллы'], ['chapters','Главы'], ['users','Пользователи'], ['tags','Теги'],
    ['authors','Авторы'], ['terms','Термины'], ['submissions','Заявки'], ['errors','Ошибки']
];
const libraryStatMetrics = [
    ['openings','Открытия глав', 'Все успешные открытия опубликованных глав публичных новелл. Повторные открытия считаются.'],
    ['publishers','Публиковали главы','Аккаунты, выпустившие или запланировавшие главы, которые вышли в этот период. Это не оригинальные авторы новелл.'],
    ['novels','Новые новеллы','Новеллы, добавленные в библиотеку и не удалённые на момент замера.'],
    ['chapters','Вышло глав','По дате выхода; если она не задана, по дате добавления главы. Главы, удалённые к моменту замера, не учитываются.'],
    ['users','Регистрации','Аккаунты, созданные за период и не удалённые на момент замера.'],
    ['terms','Новые термины','Термины, добавленные в общий глоссарий и глоссарии доступных новелл.'],
    ['submitted','Поступило заявок','Заявки по дате создания.'],
    ['reviewed','Рассмотрено заявок','Заявки по дате решения, независимо от даты поступления.'],
    ['errors','Ошибки сайта','Записи журнала сбоев. Журнал хранит данные за последние 90 дней.']
];
function libraryStatDayKey(time) {
    return new Date(time).toISOString().slice(0,10);
}
function libraryStatDateText(start, end, format = libraryStatDates) {
    const first = Date.parse(start + 'T00:00:00Z');
    const last = Date.parse(end + 'T00:00:00Z');
    if (!(Number.isFinite(first) && Number.isFinite(last) && first <= last)) return '';
    return format.formatRange(first,last).replace(/\sг\./g,'');
}
function libraryStatValue(value) {
    return Number.isSafeInteger(value) && value >= 0 ? libraryStatNumber.format(value) : '—';
}
function adminLibraryCountingRules() {
    const rows=[
        ['Новеллы и главы','Итог включает записи, которые не удалены, в том числе главы с будущей датой. «Вышло глав» включает только главы с файлом, дата выхода которых уже наступила. Если дата не задана, берётся дата добавления главы.'],
        ['Авторы и публикации','В числе авторов идут оригинальные авторы произведений. «Публиковали главы» считает отдельно аккаунты, ответственные за выкладку. История доступна только с начала её записи.'],
        ['Пользователи, теги и термины','В итогах все сохранённые аккаунты, активные теги, термины общего глоссария и доступных новелл. Для тегов и оригинальных авторов нет дат добавления, поэтому показываются только итоги.'],
        ['Чтение и рейтинг','Считаются все успешные открытия опубликованных глав публичных новелл, включая повторные. Аккаунты не привязываются к счётчику. Свежие данные хранятся по дням, старые — по полным месяцам.'],
        ['Заявки и ошибки','Заявки считаются по дате подачи или решения. «Ошибки» — записи журнала сбоев, который хранится 90 дней.'],
        ['Периоды','Даты по времени сайта (UTC+5), последний день включён. Прочерк означает, что данных нет, а не ноль.']
    ];
    return `<details class="admin-library-extras admin-library-rules">
        <summary>Что учтено в статистике ${renderUiIcon('chevron-down')}</summary>
        <dl>${rows.map(([key,text])=>`<div><dt>${escapeHtml(key)}</dt><dd>${escapeHtml(text)}</dd></div>`).join('')}</dl>
    </details>`;
}

function adminLibraryEntryHref(entry,key) {
    const link=params=>`?${escapeHtml(new URLSearchParams(params).toString())}`;
    if(key==='chapters' && entry.novel!=null && entry.chapter!=null)return link({page:'chapter-read',novel:entry.novel,chapter:entry.chapter});
    if(key==='terms' && entry.id!=null) {
        return entry.novel!=null
            ? link({page:'novel-glossary',id:entry.novel,term:entry.id,termName:entry.title||''})
            : link({page:'glossary',term:entry.id});
    }
    if(key==='users' && entry.id!=null)return link({page:'creator',id:entry.id});
    if(['submitted','reviewed'].includes(key) && entry.id!=null)return link({page:'admin',section:'submissions',submission:entry.id});
    if(key==='errors' && /^[a-f0-9]{16}$/.test(entry.id||''))return link({page:'admin',section:'errors',incident:entry.id});
    return entry.novel!=null ? link({page:'novel-details',id:entry.novel}) : '';
}

function adminLibraryEntryMarkup(entry,key) {
    const at=new Date(entry.at);
    const displayDate=Number.isFinite(at.getTime())?new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Qyzylorda'}).format(at).replace(/\sг\./g,''):'';
    const title=key==='errors'?adminRuntimeIncidentTitle(entry.title):entry.title;
    const context=key==='errors'?entry.title:entry.context;
    const path=adminLibraryEntryHref(entry,key);
    const label=escapeHtml(title || 'Без названия');
    return `<li><div>${path?`<a href="${path}">${label}</a>`:`<strong>${label}</strong>`}${context?`<small>${escapeHtml(context)}</small>`:''}</div>
        ${displayDate?`<time datetime="${at.toISOString()}">${escapeHtml(displayDate)}</time>`:''}</li>`;
}

function renderAdminLibraryStatistics() {
    return `<section class="admin-overview-card admin-library-card" data-admin-library>
        <div class="admin-runtime-header">
            <h3>${renderUiIcon('chart-bars')} Библиотека сейчас</h3>
            <button type="button" class="admin-overview-shortcut admin-library-toggle" data-library-toggle
                aria-expanded="false" aria-controls="admin-library-detail"><span>Подробнее</span>${renderUiIcon('chevron-down')}</button>
        </div>
        <dl class="admin-library-totals">${libraryStatTotals.map(([key,label]) =>
            `<div data-library-total="${key}"><dt>${label}</dt><dd>—</dd></div>`).join('')}</dl>
        <div class="admin-library-summary-note" data-library-summary-note hidden>
            <p role="status">Не удалось загрузить общие цифры.</p>
            <button type="button" class="admin-overview-shortcut" data-library-summary-retry>Повторить</button>
        </div>
        <div id="admin-library-detail" hidden>
            <div class="admin-library-period">
                <h4>За период</h4>
                <div class="admin-library-period-options" role="group" aria-label="Период статистики">
                    ${[7,30,90].map(n => `<button type="button" data-library-preset="${n}" aria-pressed="${n===30}">${n} дней</button>`).join('')}
                    <button type="button" data-library-custom aria-expanded="false" aria-controls="admin-library-custom-period">Свой период</button>
                </div>
            </div>
            <form id="admin-library-custom-period" class="admin-library-dates" hidden>
                <label>С <input type="date" name="start" required min="1900-01-01"></label>
                <label>По <input type="date" name="end" required min="1900-01-01"></label>
                <button type="submit" class="admin-overview-shortcut">Показать</button>
                <p data-library-date-error role="alert"></p>
            </form>
            <div class="admin-library-period-readout" data-library-range></div>
            ${adminLibraryCountingRules()}
            <div data-library-result aria-live="polite"></div>
        </div>
    </section>`;
}

function adminLibraryCoverage(data, key) {
    if (key === 'errors') return data.coverage?.errors ?? null;
    if (key === 'publishers') return data.coverage?.publishers ?? null;
    if (key === 'openings') return data.coverage?.reading ?? null;
    return null;
}
function adminLibraryRangeText(data) {
    return `<strong>${escapeHtml(libraryStatDateText(data.period.start,data.period.end))}</strong>
        ${data.period.end === libraryStatDayKey(Date.now()+5*3600000) ? '<span>· Сегодняшний день ещё не закончился</span>' : ''}`;
}
function adminLibraryGraph(data,key) {
    const metric = libraryStatMetrics.find(([name])=>name===key);
    if (!metric) return '';
    const [,label,hint] = metric;
    const coverage = adminLibraryCoverage(data,key);
    const buckets = Array.isArray(data.buckets) ? data.buckets : [];
    const value = bucket => Number.isSafeInteger(bucket.current?.[key]) ? bucket.current[key] : null;
    const visible = buckets.some(b => value(b) != null);
    let body;
    if (!visible) {
        body = `<div class="admin-library-placeholder"><p>${escapeHtml(coverage
            ? `За эти даты данных нет. Учёт доступен с ${libraryStatDateText(coverage,coverage)}.`
            : 'За эти даты данных ещё нет.')}</p></div>`;
    } else {
        const width=460, left=38, right=447, bottom=132, top=12;
        const highest=Math.max(2,...buckets.map(b=>value(b)??0));
        const base=Math.pow(10,Math.floor(Math.log10(highest/2)));
        const step=Math.ceil(highest/2/base)*base;
        const max=step*2;
        const x=i=>buckets.length===1 ? (left+right)/2 : left+(right-left)*i/(buckets.length-1);
        const y=v=>bottom-(bottom-top)*v/max;
        const path=read=>{
            let open=false;
            return buckets.map((b,i)=>{
                const v=read(b);
                if(v==null){open=false;return '';}
                const cmd=open?'L':'M';
                open=true;
                return `${cmd}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
            }).join(' ');
        };
        const plot=(read,className)=>`<g class="${className}"><path d="${path(read)}"/>${
            buckets.map((b,i)=>read(b)==null?'':`<circle cx="${x(i)}" cy="${y(read(b))}" r="${buckets.length>12?'2':'2.8'}"/>`).join('')}</g>`;
        const ticks = Array.from(new Set([0,Math.floor((buckets.length-1)/2),buckets.length-1]));
        const labelNumber = new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1});
        body = `<svg class="admin-library-chart" viewBox="0 0 ${width} 158" role="img" aria-label="${escapeHtml(label)} за выбранный период">
            <g class="admin-library-chart-scale">
                ${[0,step,max].map(v=>`<line x1="${left}" x2="${right}" y1="${y(v)}" y2="${y(v)}"/><text x="${left-6}" y="${y(v)+4}" text-anchor="end">${escapeHtml(labelNumber.format(v))}</text>`).join('')}
                ${ticks.map(i=>`<text x="${x(i)}" y="151" text-anchor="${buckets.length===1?'middle':i===0?'start':i===buckets.length-1?'end':'middle'}">${escapeHtml(libraryStatDateText(buckets[i].start,buckets[i].start,libraryStatTicks))}</text>`).join('')}
            </g>
            ${plot(value,'is-current')}
            ${buckets.map((b,i)=>{
                const from=i===0?left:(x(i-1)+x(i))/2;
                const to=i===buckets.length-1?right:(x(i)+x(i+1))/2;
                const stamp=libraryStatDateText(b.start,b.end,libraryStatTicks);
                return `<rect ${adminHint(stamp, [[label,libraryStatValue(value(b))]])}
                    x="${from}" y="4" width="${to-from}" height="134" fill="transparent"/>`;
            }).join('')}
        </svg>
        <details class="admin-library-table">
            <summary>Данные графика</summary>
            <table><thead><tr><th scope="col">Даты</th><th scope="col">Значение</th></tr></thead>
            <tbody>${buckets.map(b=>`<tr><th scope="row">${escapeHtml(libraryStatDateText(b.start,b.end,libraryStatTicks))}</th><td>${libraryStatValue(value(b))}</td></tr>`).join('')}</tbody></table>
        </details>`;
    }
    const archiveNote=key==='openings'&&data.coverage?.partialArchive
        ? '<p class="admin-library-explanation">Неполные архивные месяцы не учтены. Чтобы увидеть их открытия, выбери месяцы целиком.</p>'
        : key==='openings'&&data.coverage?.monthly ? '<p class="admin-library-explanation">График сгруппирован по месяцам: архив не содержит разбивки по дням.</p>' : '';
    return `<h4>${escapeHtml(label)}</h4><p class="admin-library-explanation">${escapeHtml(hint)}</p>${archiveNote}${body}${
        coverage && data.period.start < coverage && visible ? `<p class="admin-library-explanation">За часть периода данных нет. Учёт доступен с ${escapeHtml(libraryStatDateText(coverage,coverage))}.</p>` : ''}`;
}
function adminLibraryTop(data) {
    const items = Array.isArray(data.top) ? data.top.filter(item=>Number.isSafeInteger(item.novel_id)&&item.novel_id>0) : [];
    if (!items.length) return `<div class="admin-library-placeholder"><p>${!Number.isSafeInteger(data.current.openings)
        ? 'Рейтинг появится, когда начнут записываться открытия глав.' : 'За этот период открытий глав не было.'}</p></div>`;
    return `<div class="admin-library-top-labels"><span>Новелла</span><span>Открытия</span></div>
        <ol>${items.map((item,index)=>{
            const ref=item.slug || item.novel_id;
            return `<li><a href="?page=novel-details&amp;id=${encodeURIComponent(ref)}">
                <span><small>${index+1}</small>${escapeHtml(item.title || 'Новелла')}</span>
                <strong aria-label="${libraryStatValue(item.openings)} открытий">${libraryStatValue(item.openings)}</strong>
            </a></li>`;
        }).join('')}</ol>`;
}
function setupAdminLibraryGestures(panel, isExpanded, setExpanded) {
    const zone = '.admin-runtime-header, .admin-library-totals';
    const control = 'button, a, input, select, textarea, summary, [contenteditable]';
    const canStart = target => Boolean(target?.closest?.(zone) && !target.closest(control));
    const atTop = () => {
        for (let node = panel.parentElement; node && node !== document.documentElement; node = node.parentElement) {
            if (['auto','scroll'].includes(getComputedStyle(node).overflowY) &&
                (node === document.body || node.scrollHeight > node.clientHeight + 1 || node.scrollTop > 0)) {
                return node.scrollTop <= 12;
            }
        }
        return (document.scrollingElement?.scrollTop || 0) <= 12;
    };
    let touch = null, distance = 0, lastWheel = 0, lockedUntil = 0;
    const canToggle = expand => isExpanded() !== expand && (!expand || atTop());
    function apply(expand, wheel = false) {
        if (Date.now() < lockedUntil || !canToggle(expand)) return;
        lockedUntil = Date.now() + 560;
        distance=0;
        if (wheel && typeof suppressProfileWheelTail === 'function') suppressProfileWheelTail();
        setExpanded(expand);
    }
    panel.addEventListener('wheel', event=>{
        if (!canStart(event.target) || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey ||
            Math.abs(event.deltaX)>Math.abs(event.deltaY) || event.deltaY===0) return;
        const expand=event.deltaY<0;
        if (!canToggle(expand)) return;
        if (event.cancelable) event.preventDefault();
        const now=Date.now();
        if (now-lastWheel>180 || Math.sign(distance)!==Math.sign(event.deltaY)) distance=0;
        lastWheel=now;
        distance+=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?innerHeight:1);
        if (distance>52 || distance< -68) apply(expand,true);
    }, {passive:false});
    panel.addEventListener('touchstart', event=>{
        touch=null;
        if (event.touches.length!==1 || !canStart(event.target) || Date.now()<lockedUntil) return;
        const point=event.touches[0];
        touch={ id:point.identifier, x:point.clientX, y:point.clientY };
    }, {passive:true});
    function travel(point) {
        const dx=point.clientX-touch.x, dy=point.clientY-touch.y;
        if (Math.abs(dx)>14 && Math.abs(dx)>Math.abs(dy)*1.6) {touch=null;return null;}
        return dy;
    }
    panel.addEventListener('touchmove', event=>{
        if (!touch) return;
        const point=event.touches[0];
        if (event.touches.length!==1 || point.identifier!==touch.id) {touch=null;return;}
        const dy=travel(point);
        if (dy!==null && Math.abs(dy)>4 && canToggle(dy>0) && event.cancelable) event.preventDefault();
    }, {passive:false});
    panel.addEventListener('touchend', event=>{
        if (!touch) return;
        const point=[...event.changedTouches].find(item=>item.identifier===touch.id);
        const dy=point && !event.touches.length ? travel(point) : null;
        touch=null;
        if (dy!==null && Math.abs(dy)>36) apply(dy>0);
    }, {passive:true});
    panel.addEventListener('touchcancel', ()=>{touch=null;}, {passive:true});
}

function setupAdminLibraryStatistics(root) {
    const panel=root.querySelector('[data-admin-library]');
    if (!panel) return;
    const toggle=panel.querySelector('[data-library-toggle]');
    const detail=panel.querySelector('#admin-library-detail');
    const form=panel.querySelector('.admin-library-dates');
    const custom=panel.querySelector('[data-library-custom]');
    const result=panel.querySelector('[data-library-result]');
    const range=panel.querySelector('[data-library-range]');
    const note=panel.querySelector('[data-library-summary-note]');
    const dateError=form.querySelector('[data-library-date-error]');
    const todayTime=Math.floor((Date.now()+5*3600000)/libraryStatDay)*libraryStatDay;
    const today=libraryStatDayKey(todayTime);
    let dates={start:libraryStatDayKey(todayTime-29*libraryStatDay),end:today};
    for(const input of form.querySelectorAll('input')){input.max=today;input.value=dates[input.name];}
    let summaryPending=false, summaryLoaded=false, currentData, selected='openings', requestId=0, pending=false;
    let detailsTrigger, detailsPanel;
    const observer=new ResizeObserver(()=>{
        if(!panel.isConnected){observer.disconnect();return;}
        placeMetricDetails();
    });
    observer.observe(result);
    async function loadSummary() {
        if (summaryPending || summaryLoaded) return;
        summaryPending=true;
        note.hidden=true;
        try {
            const response=await apiRequest('getAdminLibraryStatistics',{},true);
            if (!response?.success || !response.data) throw Error();
            for(const box of panel.querySelectorAll('[data-library-total]')){
                const key=box.dataset.libraryTotal;
                box.querySelector('dd').textContent=libraryStatValue(response.data[key]);
                box.hidden=response.data[key] === null && ['submissions','errors'].includes(key);
            }
            summaryLoaded=true;
        } catch { note.hidden=false; }
        finally {summaryPending=false;}
    }
    function selectMetric(key) {
        if(!currentData || !Object.hasOwn(currentData.current,key))return;
        selected=key;
        for(const button of result.querySelectorAll('[data-library-metric]')) {
            button.setAttribute('aria-pressed',String(button.dataset.libraryMetric===key));
        }
        const graph=result.querySelector('[data-library-graph]');
        graph.innerHTML=adminLibraryGraph(currentData,key);
    }
    function closeMetricDetails(restoreFocus=false) {
        detailsTrigger?.setAttribute('aria-expanded','false');
        if(restoreFocus)detailsTrigger?.focus({preventScroll:true});
        detailsPanel?.remove();
        detailsPanel=null;
        detailsTrigger=null;
    }
    function placeMetricDetails() {
    const card=detailsTrigger?.closest('[data-library-metric-card]');
    const grid=card?.parentElement;
    if(!grid || !detailsPanel?.isConnected)return;
    const cards=[...grid.querySelectorAll('[data-library-metric-card]')];
    const columns=Number(getComputedStyle(grid).getPropertyValue('--library-metric-columns')) || 1;
    const index=cards.indexOf(card);
    const last=cards[Math.min(cards.length-1, Math.floor(index/columns)*columns+columns-1)];
    if(last?.nextElementSibling!==detailsPanel){
        const focus=detailsPanel.contains(document.activeElement) ? document.activeElement : null;
        last?.after(detailsPanel);
        focus?.focus({preventScroll:true});
    }
}
    function toggleMetricDetails(trigger) {
    if(!currentData)return;
    if(detailsTrigger===trigger && detailsPanel?.isConnected){
        closeMetricDetails();
        return;
    }
    closeMetricDetails();
    const key=trigger.dataset.libraryMetric;
    const metric=libraryStatMetrics.find(([name])=>name===key);
    if(!metric)return;
    detailsTrigger=trigger;
    detailsTrigger.setAttribute('aria-expanded','true');
    const titles={novels:'Добавленные новеллы',chapters:'Вышедшие главы',users:'Новые аккаунты',terms:'Добавленные термины',
        submitted:'Поступившие заявки',reviewed:'Рассмотренные заявки',errors:'Записи журнала'};
    const [,label,hint]=metric;
    const records=Object.hasOwn(titles,key);
    const coverage=adminLibraryCoverage(currentData,key);
    detailsPanel=document.createElement('section');
    detailsPanel.id='admin-library-metric-details';
    detailsPanel.className='admin-library-metric-details';
    detailsPanel.setAttribute('aria-labelledby','admin-library-metric-heading');
    detailsPanel.innerHTML=`<div class="admin-library-detail-heading">
        <h4 id="admin-library-metric-heading">${escapeHtml(records?titles[key]:label)}</h4>
        <button type="button" data-library-close-details aria-label="Свернуть подробности">${renderUiIcon('close')}</button>
    </div>
    <p class="admin-library-explanation">${escapeHtml(hint)}</p>
    ${coverage && currentData.period.start < coverage
        ? `<p class="admin-library-explanation">Полные данные доступны не за весь выбранный период. Учёт доступен с ${escapeHtml(libraryStatDateText(coverage,coverage))}.</p>`:''}
    ${records?'<div data-library-entries aria-live="polite"></div>':''}`;
    trigger.closest('[data-library-metric-card]').after(detailsPanel);
    placeMetricDetails();
    if(records){
        detailsPanel.dataset.libraryRecords=key;
        void loadEntries(detailsPanel);
    }
}
    async function loadPeriod() {
        closeMetricDetails();
        const id=++requestId;
        pending=true;
        range.textContent=libraryStatDateText(dates.start,dates.end);
        result.setAttribute('aria-busy','true');
        result.innerHTML='<div class="admin-library-placeholder"><p role="status">Загружаем статистику…</p></div>';
        try {
            const response=await apiRequest('getAdminLibraryStatistics',dates,true);
            if (id!==requestId || !panel.isConnected) return;
            const data=response?.data;
            if(!response?.success || !data?.period || !data?.current)throw Error();
            if(!currentData && selected==='openings' && data.current.openings == null)selected='chapters';
            currentData=data;
            if(!Object.hasOwn(data.current,selected))selected='chapters';
            range.innerHTML=adminLibraryRangeText(data);
            result.innerHTML=`<p class="admin-library-explanation admin-library-metric-help" id="admin-library-metric-help">Нажми на выбранный показатель ещё раз, чтобы раскрыть детали.</p><div class="admin-library-metric-picker" role="group" aria-label="Показатель графика">
                ${libraryStatMetrics.filter(([key])=>Object.hasOwn(data.current,key)).map(([key,label])=>`<div class="admin-library-metric-card" data-library-metric-card>
                    <button type="button" data-library-metric="${key}" aria-pressed="${selected===key}" aria-expanded="false"
                        aria-controls="admin-library-metric-details" aria-describedby="admin-library-metric-help">
                        <span>${label}</span><strong>${libraryStatValue(data.current[key])}</strong>
                    </button>
                </div>`).join('')}
                </div>
                <div class="admin-library-analysis">
                    <section class="admin-library-graph" data-library-graph></section>
                    <section class="admin-library-top"><h4>Чаще открывали</h4><p class="admin-library-explanation">Публичные новеллы · по открытиям глав</p>${data.coverage?.partialArchive?'<p class="admin-library-explanation">Неполные архивные месяцы не входят в рейтинг.</p>':''}${adminLibraryTop(data)}</section>
                </div>`;
            selectMetric(selected);
        } catch {
            if(id!==requestId || !panel.isConnected)return;
            result.innerHTML='<div class="admin-library-placeholder"><p role="status">Не удалось загрузить статистику за период.</p><button type="button" class="admin-overview-shortcut" data-library-retry>Повторить</button></div>';
        } finally {
            if(id===requestId){pending=false;result.removeAttribute('aria-busy');}
        }
    }
    root.addEventListener('admin-library-open',()=>void loadSummary());
    function setExpanded(next) {
        if(next===!detail.hidden)return;
        if(!next && detail.contains(document.activeElement))toggle.focus({preventScroll:true});
        detail.hidden=!next;
        toggle.setAttribute('aria-expanded',String(next));
        toggle.querySelector('span').textContent=next?'Свернуть':'Подробнее';
        if(next&&!currentData&&!pending)void loadPeriod();
    }
    toggle.addEventListener('click',()=>setExpanded(detail.hidden));
    setupAdminLibraryGestures(panel,()=>!detail.hidden,setExpanded);
    panel.querySelector('[data-library-summary-retry]').addEventListener('click',()=>{
        toggle.focus();
        void loadSummary();
    });
    function selectPreset(selectedButton) {
        for (const button of panel.querySelectorAll('[data-library-preset]'))button.setAttribute('aria-pressed',String(button===selectedButton));
    }
    custom.addEventListener('click',()=>{
        form.hidden=!form.hidden;
        custom.setAttribute('aria-expanded',String(!form.hidden));
        if(!form.hidden)form.elements.start.focus();
    });
    for(const button of panel.querySelectorAll('[data-library-preset]')){
        button.addEventListener('click',()=>{
            selectPreset(button);
            form.hidden=true;
            dateError.textContent='';
            custom.setAttribute('aria-expanded','false');
            dates={start:libraryStatDayKey(todayTime-(Number(button.dataset.libraryPreset)-1)*libraryStatDay),end:today};
            for(const input of form.querySelectorAll('input'))input.value=dates[input.name];
            void loadPeriod();
        });
    }
    form.addEventListener('submit',event=>{
        event.preventDefault();
        const start=form.elements.start.value,end=form.elements.end.value;
        dateError.textContent=!start || !end || start>end?'Начало периода должно быть не позже конца.':'';
        if(dateError.textContent){form.elements.start.focus();return;}
        selectPreset(null);
        dates={start,end};
        void loadPeriod();
    });
    async function loadEntries(disclosure) {
        if (disclosure.dataset.libraryState==='loading' || disclosure.dataset.libraryState==='loaded' || !currentData) return;
        const entries=disclosure.querySelector('[data-library-entries]');
        const metric=disclosure.dataset.libraryRecords;
        const {start,end}=currentData.period;
        disclosure.dataset.libraryState='loading';
        entries.innerHTML='<p class="admin-library-entries-message">Загружаем записи…</p>';
        try {
            const response=await apiRequest('getAdminLibraryStatDetails',{metric,start,end},true);
            if (!disclosure.isConnected) return;
            if (!response?.success || !Array.isArray(response.entries)) throw Error();
            disclosure.dataset.libraryState='loaded';
            entries.innerHTML=response.limited
                ? '<p class="admin-library-entries-message">Для просмотра записей нужны дополнительные права.</p>'
                : response.entries.length
                    ? `<ul class="admin-library-entry-list">${response.entries.map(entry=>adminLibraryEntryMarkup(entry,metric)).join('')}</ul>
                        ${response.hasMore?'<p class="admin-library-explanation">Показаны последние 12 записей за выбранный период.</p>':''}`
                    : '<p class="admin-library-entries-message">За этот период записей нет.</p>';
        } catch {
            if (!disclosure.isConnected) return;
            disclosure.dataset.libraryState='error';
            entries.innerHTML='<div class="admin-library-entries-message"><p>Не удалось загрузить записи.</p><button type="button" class="admin-overview-shortcut" data-library-retry-entries>Повторить</button></div>';
        }
    }
    result.addEventListener('keydown',event=>{
        if(event.key==='Escape' && detailsPanel && (detailsPanel.contains(event.target) || event.target===detailsTrigger)) {
            event.stopPropagation();
            closeMetricDetails(true);
        }
    });
    result.addEventListener('click',event=>{
        const trigger=event.target.closest('[data-library-metric]');
        if(trigger) {
            const key=trigger.dataset.libraryMetric;
            if(key===selected)toggleMetricDetails(trigger);
            else {closeMetricDetails();selectMetric(key);}
        }
        else if(event.target.closest('[data-library-close-details]'))closeMetricDetails(true);
        else if(event.target.closest('[data-library-retry-entries]')) {
            const disclosure=event.target.closest('[data-library-records]');
            detailsTrigger?.focus({preventScroll:true});
            void loadEntries(disclosure);
        }
        else if(event.target.closest('[data-library-retry]')){toggle.focus();void loadPeriod();}
    });
    setupAdminOverviewHints(panel);
}

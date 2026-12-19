const HEADER_BRAND_SLOTS = { lair:'Логово', novels:'новелл', admin:'Админ-панель' };
let brandRefreshTimer;
let brandRequestSequence = 0;
let brandSchedule;
const HEADER_BRAND_CACHE = "logovo:header-schedule:v1";
function brandSvgUrl(value) {
    return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(value).replaceAll("'", '%27') + '")';
}
function normalizeBrandPreview(svg) {
    const tag = svg.match(/<svg(?=[\s>])[^>]*>/i)?.[0];
    if (!tag) throw Error('Не удалось прочитать SVG.');
    return /\sxmlns\s*=/.test(tag) ? svg : svg.replace(tag, () => tag.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"'));
}
function brandFittingWords(states, mode, chosen, drafts, now = Date.now()) {
    const timings = Object.values(states).map(state => summarizeBrandSchedule(state, now).next?.time).filter(Number.isFinite);
    const nextTime = timings.length ? Math.min(...timings) : null;
    const time = mode === 'next' && nextTime !== null ? nextTime : now;
    const words = Object.fromEntries(Object.entries(states).map(([slot,state]) => [
        slot, mode === 'fit' && (drafts[slot] || chosen[slot])
            ? drafts[slot] || chosen[slot]
            : summarizeBrandSchedule(state, time).current
    ]));
    return { words, nextTime };
}
function setBrandWord(element, url) {
    if (url) element.style.setProperty('--brand-override', url);
    else element.style.removeProperty('--brand-override');
    element.toggleAttribute?.('data-brand-custom', Boolean(url));
}
function drawScheduledHeaderBrand() {
    clearTimeout(brandRefreshTimer);
    if (!brandSchedule) return;
    const seq = ++brandRequestSequence;
    const now = Date.now();
    const { entries, images } = brandSchedule;
    const current = entries.findLast(entry => entry[0] <= now) || entries[0];
    const pending = [...document.querySelectorAll('#main-header [data-brand-word], #main-header [data-admin-brand-label]')].map(word => {
        const slot = word.hasAttribute('data-admin-brand-label') ? 3 : word.dataset.brandWord === 'lair' ? 1 : 2;
        const index = current[slot];
        const svg = Number.isSafeInteger(index) && typeof images[index] === 'string' ? images[index] : null;
        const url = svg ? brandSvgUrl(svg) : null;
        return { word, svg, url, unchanged: (word.style.getPropertyValue('--brand-override') || null) === url, valid: true };
    });
    const loading = pending.filter(change => !change.unchanged && change.svg);
    let remaining = loading.length;
    const commit = () => {
        if (seq !== brandRequestSequence) return;
        // Keep the previous complete frame until the next one is ready.
        if (loading.some(change => !change.valid)) return;
        for (const change of pending) if (!change.unchanged) setBrandWord(change.word, change.url);
    };
    if (!remaining) commit();
    else for (const change of loading) {
        const check = new Image();
        const complete = valid => {
            change.valid = valid;
            if (--remaining === 0) commit();
        };
        check.onload = () => complete(true);
        check.onerror = () => complete(false);
        check.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(change.svg);
    }
    const next = entries.find(entry => entry[0] > now);
    if (next) brandRefreshTimer = setTimeout(drawScheduledHeaderBrand, Math.min(2147483647, Math.max(25, next[0] - now + 5)));
}

function applyHeaderBrandSchedule(schedule, persist = true) {
    if (!schedule || !Array.isArray(schedule.entries) || !schedule.entries.length || !Array.isArray(schedule.images) ||
        !schedule.entries.every(entry => Array.isArray(entry) && entry.length === 4 && Number.isFinite(entry[0]))) return;
    brandSchedule = schedule;
    if (persist) { try { localStorage.setItem(HEADER_BRAND_CACHE, JSON.stringify(schedule)); } catch {} }
    drawScheduledHeaderBrand();
}

function restoreHeaderBrandSchedule() {
    try { applyHeaderBrandSchedule(JSON.parse(localStorage.getItem(HEADER_BRAND_CACHE)), false); } catch {}
}

document.addEventListener('visibilitychange', () => { if (!document.hidden) drawScheduledHeaderBrand(); });

function brandLocalDate(value) {
    if (!value) return '';
    const d = new Date(value);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0,16);
}
function summarizeBrandSchedule(state, now = Date.now()) {
    if (state.mode === 'manual') {
        return { current: state.items.find(v => v.id === state.manualId) || null, next: null };
    }
    if (state.mode !== 'auto') return { current: null, next: null };
    const timed = state.items
        .map(item => ({ item, start: Date.parse(item.starts), end: Date.parse(item.ends) }))
        .filter(v => v.start < v.end)
        .sort((a,b) => b.start - a.start || a.item.id.localeCompare(b.item.id));
    const holdUntil = Date.parse(state.hold?.until);
    const held = state.items.find(item => item.id === state.hold?.variantId) || null;
    const at = time => time < holdUntil ? held : timed.find(v => v.start <= time && time < v.end)?.item || null;
    const current = at(now);
    const boundaries = [...new Set([holdUntil,...timed.flatMap(v => [v.start, v.end])])].filter(t => t > now).sort((a,b) => a-b);
    for (const time of boundaries) {
        const item = at(time);
        if (item !== current) return { current, next: { time, item } };
    }
    return { current, next: null };
}
function showBrandingSkeleton(content, template) {
    content.replaceChildren(template.content.cloneNode(true));
    content.setAttribute('aria-busy','true');
    const root = content.querySelector('.admin-branding');
    root.setAttribute('inert','');
    root.setAttribute('aria-hidden','true');
    root.classList.add('is-loading');
    for (const strip of root.querySelectorAll('[data-word-list]')) {
        const count = {lair:5,novels:2,admin:1}[strip.dataset.wordList];
        strip.classList.add('brand-ring');
        strip.dataset.ringSize = count;
        for (let i=0;i<count;i++) {
            const tile = document.createElement('span');
            tile.className = 'brand-sample brand-skeleton-tile';
            strip.append(tile);
        }
    }
    const status = document.createElement('span');
    status.className = 'brand-sr-only';
    status.setAttribute('role','status');
    status.textContent = 'Загружаются варианты логотипа';
    content.append(status);
}
function makeAdminProof(track) {
    const slide = track.firstElementChild.cloneNode(true);
    const header = slide.querySelector('.brand-proof-header');
    header.classList.add('brand-proof-header-admin');
    header.setAttribute('aria-label','Пример логотипа в шапке админ-панели');
    const word = document.createElement('span');
    word.dataset.adminLogo = 'tech';
    word.textContent = 'Админ-панель';
    header.querySelector('.brand-link').replaceChildren(word);
    const actions = header.querySelector('.header-actions');
    const back = actions.firstElementChild.cloneNode(true);
    back.querySelector('use').setAttribute('href','assets/icons.svg?v=20261210-site-home#icon-site-home');
    actions.insertBefore(back,actions.lastElementChild);
    track.append(slide);
    return header;
}
async function setupAdminBranding(content) {
    const template = document.getElementById('admin-branding-template');
    showBrandingSkeleton(content,template);
    let result;
    try { result = await apiRequest('getHeaderBrandingForEdit', {}, true); }
    catch { result = null; }
    if (!content.isConnected) return;
    content.removeAttribute('aria-busy');
    if (!result?.success) {
        const error = document.createElement('p');
        error.setAttribute('role','alert');
        error.textContent = result?.error || 'Не удалось загрузить варианты логотипа.';
        content.replaceChildren(error);
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-secondary';
        retry.textContent = 'Попробовать снова';
        retry.addEventListener('click', () => setupAdminBranding(content));
        content.append(retry);
        return;
    }
    const canEdit = hasUserPermission('manage_site_branding', false);
    content.replaceChildren(template.content.cloneNode(true));
    const grid = content.querySelector('[data-branding-slots]');
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const displayDate = new Intl.DateTimeFormat('ru', { day:'numeric', month:'short', timeZone:tz });
    const displayDatedYear = new Intl.DateTimeFormat('ru', { day:'numeric', month:'short', year:'numeric', timeZone:tz });
    const displayTime = new Intl.DateTimeFormat('ru', { hour:'2-digit', minute:'2-digit', timeZone:tz });
    const labelFor = item => item ? '«' + item.label + '»' : 'Базовый вариант';

    const states = {admin:{mode:'default',items:[]},...result.states}, chosen = {}, drafts = {};
    const findBrand = selector => content.querySelector(selector);
    const stage = findBrand('[data-fit-stage]');
    const previewFrame = stage.closest('.brand-preview-frame');
    const proofTrack = findBrand('[data-proof-track]');
    const readerProof = proofTrack.querySelector('.brand-proof-header');
    const adminProof = makeAdminProof(proofTrack);
    const previewArrow = findBrand('[data-preview-cycle]');
    const clearFits = [...stage.querySelectorAll('[data-fit-clear]')];
    const presets = result.presets || [];
    const dock = findBrand('[data-brand-dock]');
    const scheduleForm = findBrand('[data-pair-schedule]');
    const scheduleDialog = scheduleForm.closest('[role="dialog"]');
    const rangeCalendar = findBrand('[id="brand-range-calendar"]');
    const scheduleError = findBrand('[data-brand-schedule-error]');
    const schedulePickers = [...scheduleForm.querySelectorAll('[data-date-picker]')]
        .map(field => setupTranslationDatePicker(field,{smartPlacement:true}));
    const scheduleBtn = findBrand('[data-pair-dates]');
    const addFont = findBrand('[data-brand-new]');
    const newFontForm = findBrand('[data-brand-new-form]');
    const workbench = findBrand('[data-brand-workbench]');
    const pairFeedback = findBrand('[data-pair-feedback]');
    const enable = findBrand('[data-pair-enable]');
    const slotRenders = [];
    const rings = {};
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let previewView = 'reader', lastWord = null, pairBusy = false;
    findBrand('[data-brand-add-row]').hidden = !canEdit;
    findBrand('[data-pair-timezone]').textContent = 'Часовой пояс: ' + tz;

    function paintHeader(target, words) {
        target.querySelectorAll('[data-brand-word]').forEach(word => {
            const svg = words[word.dataset.brandWord]?.svg;
            setBrandWord(word, svg ? brandSvgUrl(svg) : null);
        });
    }
    function paintFitting() {
        const { words } = brandFittingWords(states, 'fit', chosen, drafts);
        const visible = {...words,...chosen};
        paintHeader(readerProof, visible);
        setBrandWord(adminProof.querySelector('[data-admin-logo]'), visible.admin?.svg ? brandSvgUrl(visible.admin.svg) : null);
        content.querySelectorAll('[data-brand-preview]').forEach(view => paintHeader(view, words));
        for (const button of clearFits) button.disabled = pairBusy || !Object.keys(chosen).length;
    }
    function showPreview(view) {
        previewView = view;
        previewFrame.dataset.proofView = view;
        for (const [header,active] of [[readerProof,view === 'reader'],[adminProof,view === 'admin']]) {
            const slide = header.closest('.brand-proof-slide');
            slide.inert = !active;
            slide.setAttribute('aria-hidden',String(!active));
        }
        previewArrow.setAttribute('aria-label', view === 'reader' ? 'Показать шапку админ-панели' : 'Показать шапку сайта');
        syncChoices();
    }
    function turnPreview(direction) {
        const view = direction > 0 ? 'admin' : 'reader';
        if (!pairBusy && previewView !== view) showPreview(view);
    }
    previewArrow.addEventListener('click',() => turnPreview(previewView === 'reader' ? 1 : -1));

    function addSwipe(el, action, surface, repeatWheel = false) {
        let start, suppressClick = false;
        const ignored = event => event.target.closest('button:not(.brand-sample)');
        function begin(point,id) {
            suppressClick = false;
            start = {id,x:point.clientX,y:point.clientY,axis:null,offset:0};
        }
        function updateSwipe(point) {
            const dx = point.clientX - start.x, dy = point.clientY - start.y;
            if (!start.axis && Math.max(Math.abs(dx), Math.abs(dy)) >= 8) {
                if (Math.abs(dx) > Math.abs(dy) * 1.15) start.axis = 'x';
                else if (Math.abs(dy) > Math.abs(dx) * 1.15) start.axis = 'y';
            }
            if (start.axis !== 'x') return false;
            start.offset = dx;
            return true;
        }
        function showDrag() {
            surface.classList.add('is-swiping');
            surface.style.setProperty('--brand-swipe-offset', Math.max(-56, Math.min(56, start.offset * .7)) + 'px');
        }
        function finish(point) {
            if (point) updateSwipe(point);
            const {axis,offset} = start;
            start = null;
            surface.classList.remove('is-swiping');
            if (axis === 'x') {
                suppressClick = true;
                if (point && Math.abs(offset) >= 24) action(offset < 0 ? 1 : -1);
            }
            surface.style.removeProperty('--brand-swipe-offset');
        }
        // Track the original touch independently of the card beneath the finger.
        el.addEventListener('touchstart', event => {
            if (start) finish();
            suppressClick = false;
            if (event.touches.length !== 1 || ignored(event)) return;
            const point = event.touches[0];
            begin(point,point.identifier);
        }, {passive:true});
        el.addEventListener('touchmove', event => {
            if (!start || event.touches[0]?.identifier !== start.id || event.touches.length !== 1) return;
            if (!updateSwipe(event.touches[0])) return;
            if (event.cancelable) event.preventDefault();
            showDrag();
        }, {passive:false});
        el.addEventListener('touchend', event => {
            if (!start) return;
            const point = Array.from(event.changedTouches).find(touch => touch.identifier === start.id);
            if (point) finish(point);
        });
        el.addEventListener('touchcancel', () => { if (start) finish(); });
        el.addEventListener('pointerdown', event => {
            if (event.pointerType === 'touch' || !event.isPrimary || event.button !== 0) return;
            suppressClick = false;
            if (ignored(event)) return;
            begin(event,event.pointerId);
        });
        el.addEventListener('pointermove', event => {
            if (event.pointerType === 'touch' || start?.id !== event.pointerId || !updateSwipe(event)) return;
            if (!el.hasPointerCapture(event.pointerId)) el.setPointerCapture(event.pointerId);
            showDrag();
        });
        const clearPointer = event => { if (event.pointerType !== 'touch' && start?.id === event.pointerId) finish(); };
        el.addEventListener('pointercancel', clearPointer);
        el.addEventListener('lostpointercapture', clearPointer);
        el.addEventListener('pointerup', event => {
            if (event.pointerType !== 'touch' && start?.id === event.pointerId) finish(event);
        });
        el.addEventListener('click', event => {
            if (!suppressClick || event.detail === 0) return;
            suppressClick = false;
            event.preventDefault();
            event.stopPropagation();
        }, true);

        let wheelAt = -Infinity, wheelDistance = 0, wheelMoved = false, wheelSign = 0;
        let wheelStepAt = -Infinity, wheelPeak = 0, wheelPrevious = 0;
        el.addEventListener('wheel', event => {
            if (event.ctrlKey || !event.deltaX || Math.abs(event.deltaX) < Math.abs(event.deltaY)) return;
            if (event.cancelable) event.preventDefault();
            const delta = event.deltaX * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientWidth : 1);
            const sign = Math.sign(delta);
            const strength = Math.abs(delta);
            // Trackpads can start a new stroke in the same direction before inertia stops.
            const renewed = repeatWheel && wheelMoved && sign === wheelSign && event.timeStamp - wheelStepAt >= 90 &&
                wheelPrevious <= Math.max(8, wheelPeak * .4) && strength >= Math.max(12, wheelPrevious * 2.25);
            if (event.timeStamp - wheelAt > 180 || (wheelSign !== sign && strength >= 12) || renewed) {
                wheelDistance = 0;
                wheelMoved = false;
                wheelSign = sign;
                wheelPeak = 0;
            }
            if (sign === wheelSign) {
                wheelPrevious = strength;
                wheelPeak = Math.max(strength,wheelPeak);
            }
            wheelAt = event.timeStamp;
            if (wheelMoved) return;
            wheelDistance += delta;
            if (Math.abs(wheelDistance) < 36) return;
            const direction = wheelDistance > 0 ? 1 : -1;
            wheelDistance = 0;
            wheelMoved = true;
            wheelStepAt = event.timeStamp;
            action(direction);
        }, { passive: false });
    }
    addSwipe(previewFrame,turnPreview,stage);

    function resetFit() {
        if (pairBusy) return;
        const previous = selectedCard();
        for (const key of Object.keys(chosen)) delete chosen[key];
        lastWord = null;
        pairFeedback.textContent = '';
        closeSchedule();
        showPreview('reader');
        paintFitting();
        (previous || previewArrow).focus({preventScroll:true});
    }
    for (const button of clearFits) button.addEventListener('click',resetFit);

    function pairWord(slot,ref) {
        if (ref === null) return { svg:presets[0]?.words[slot], label:slot === 'admin' ? 'Техническое' : 'Основной' };
        const p = presets.find(item => item.refs[slot] === ref);
        if (p) return {svg:p.words[slot], label:p.label};
        return states[slot].items.find(item => item.id === ref) || null;
    }
    function selectedCard() {
        return lastWord && [...rings[lastWord].strip.children]
            .find(el => el.dataset.wordRef === (chosen[lastWord]?.ref ?? ''));
    }
    function activeWordRef(slot) {
        const current = summarizeBrandSchedule(states[slot]).current;
        return current ? (Object.hasOwn(current,'pairSource') ? current.pairSource : current.id) : null;
    }
    function selectWord(slot,ref,item) {
        if (pairBusy) return;
        if (ref === activeWordRef(slot)) delete chosen[slot];
        else chosen[slot] = {...item,ref};
        lastWord = slot;
        closeSchedule();
        pairFeedback.textContent = '';
        const ring = rings[slot];
        const index = ring.entries.findIndex(entry => entry[0] === ref);
        if (index >= 0 && index !== ring.center) {
            const tiles = [...ring.strip.children];
            const direction = Math.sign(tiles.findIndex(el => el.dataset.wordRef === (ref ?? '')) -
                tiles.findIndex(el => el.hasAttribute('data-ring-center')));
            ring.center = index;
            drawRing(slot,direction);
        }
        showPreview(slot === 'admin' ? 'admin' : 'reader');
        paintFitting();
    }
    const moduloBrand = (index,n) => ((index % n) + n) % n;
    function installCarousel(slot) {
        const strip = findBrand('[data-word-list="' + slot + '"]');
        const nav = findBrand('[data-word-nav="' + slot + '"]');
        rings[slot] = {strip,nav,entries:[],center:0};
        function rotate(direction) {
            const ring = rings[slot];
            if (pairBusy || ring.entries.length < 2) return;
            ring.center = moduloBrand(ring.center + direction, ring.entries.length);
            drawRing(slot,direction);
            syncChoices();
        }
        for (const control of nav.querySelectorAll('button')) control.addEventListener('click',() => rotate(Number(control.dataset.stripDir)));
        addSwipe(strip.closest('.brand-library-row'),rotate,strip,true);
        strip.addEventListener('keydown',event => {
            if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
            event.preventDefault();
            rotate(event.key === 'ArrowLeft' ? -1 : 1);
            strip.querySelector('[data-ring-center]')?.focus({preventScroll:true});
        });
    }
    Object.keys(HEADER_BRAND_SLOTS).forEach(installCarousel);
    function drawRing(slot, direction = 0) {
        const {strip,nav,entries,center} = rings[slot];
        const animate = direction && !reducedMotion.matches;
        const oldTiles = [...strip.children];
        const activeTile = oldTiles.find(tile => tile === document.activeElement);
        const focusedRef = activeTile?.dataset.wordRef;
        const oldPositions = animate ? new Map(oldTiles.filter(tile => tile.hasAttribute('data-word-ref'))
            .map(tile => [tile.dataset.wordRef,tile.getBoundingClientRect().left])) : null;
        for (const tile of oldTiles) tile.getAnimations().forEach(animation => animation.cancel());
        strip.style.removeProperty('--brand-swipe-offset');
        const n = entries.length;
        const offsets = n < 3 ? Array.from({length:n},(_,i) => i) : n === 3 ? [-1,0,1] : [-2,-1,0,1,2];
        strip.classList.add('brand-ring');
        strip.dataset.ringSize = offsets.length;
        nav.hidden = n < 2;
        const nodes = offsets.map((offset,position) => {
            const index = moduloBrand(center + offset,n);
            const [ref,label,item] = entries[index];
            const clone = n === 4 && offset === 2;
            const tag = clone ? 'SPAN' : 'BUTTON';
            const old = oldTiles[position]?.tagName === tag ? oldTiles[position] : null;
            const sample = old || document.createElement(clone ? 'span' : 'button');
            sample.className = 'brand-sample';
            if (!old) {
                const word = document.createElement('span');
                word.className = 'brand-word';
                word.dataset.brandWord = slot;
                word.setAttribute('aria-hidden','true');
                const title = document.createElement('span');
                title.className = 'brand-sample-name';
                sample.append(word,title);
                if (clone) sample.setAttribute('aria-hidden','true');
                else {
                    sample.type = 'button';
                    sample.addEventListener('click',() => {
                        const selectedRef = sample.dataset.wordRef || null;
                        const current = pairWord(slot,selectedRef);
                        if (current) selectWord(slot,selectedRef,current);
                    });
                }
            }
            setBrandWord(sample.firstElementChild,item.svg ? brandSvgUrl(item.svg) : null);
            sample.lastElementChild.textContent = label;
            sample.toggleAttribute('data-ring-far',n > 3 && Math.abs(offset) === 2);
            sample.toggleAttribute('data-ring-center',index === center);
            sample.toggleAttribute('data-ring-echo',clone);
            if (!clone) {
                sample.dataset.wordRef = ref ?? '';
                sample.setAttribute('aria-label',label + ' (' + HEADER_BRAND_SLOTS[slot] + ')');
            }
            return sample;
        });
        // Keep the hit targets in the document while a trackpad wheel sequence
        // is active. Replacing a tile invalidates Chromium's latched target.
        if (nodes.length !== oldTiles.length || nodes.some((tile,index) => tile !== oldTiles[index])) {
            strip.replaceChildren(...nodes);
        }
        if (focusedRef !== undefined) {
            (nodes.find(tile => tile.dataset.wordRef === focusedRef) ||
                nodes.find(tile => tile.hasAttribute('data-ring-center')))?.focus({preventScroll:true});
        }
        if (oldPositions) {
            const moves = nodes.map(tile => {
                const old = oldPositions.get(tile.dataset.wordRef);
                return {tile, incoming:old === undefined, offset:old === undefined ? direction * 24 : old - tile.getBoundingClientRect().left};
            });
            for (const {tile,incoming,offset} of moves) {
                const opacity = getComputedStyle(tile).opacity;
                tile.animate(
                    [{transform:`translateX(${offset}px)`,opacity:incoming ? 0 : opacity},{transform:'none',opacity}],
                    {duration:240,easing:'cubic-bezier(.2,.7,.25,1)'}
                );
            }
        }
    }
    function drawWords() {
        for (const slot of Object.keys(HEADER_BRAND_SLOTS)) {
            const ring = rings[slot];
            const previous = ring.entries[ring.center]?.[0];
            ring.entries = [[null,slot === 'admin' ? 'Техническое' : 'Основной'],...presets.filter(p=>p.refs[slot]).map(p=>[p.refs[slot],p.label]),
                ...states[slot].items.filter(item=>!Object.hasOwn(item,'pairSource')).map(item=>[item.id,item.label])]
                .flatMap(([ref,label]) => { const item = pairWord(slot,ref); return item ? [[ref,label,item]] : []; });
            const activeRef = activeWordRef(slot);
            const index = ring.entries.findIndex(([ref]) => ref === (previous === undefined ? activeRef : previous));
            ring.center = Math.max(index,0);
            drawRing(slot);
        }
        syncChoices();
    }
    function syncChoices() {
        const slots = Object.keys(chosen);
        dock.hidden = !canEdit;
        enable.disabled = scheduleBtn.disabled = pairBusy || !slots.length;
        const actionTarget = findBrand('[data-brand-action-target]');
        const siteChanged = slots.some(slot => slot !== 'admin');
        const adminChanged = slots.includes('admin');
        actionTarget.hidden = !(siteChanged && previewView === 'admin' || adminChanged && previewView === 'reader');
        actionTarget.textContent = siteChanged && adminChanged ? 'Сайт и админ-панель' : adminChanged ? 'Логотип админ-панели' : 'Логотип сайта';
        for (const el of content.querySelectorAll('[data-word-ref]')) {
            const slot = el.parentElement.dataset.wordList;
            const fitted = chosen[slot];
            const activeRef = activeWordRef(slot);
            const pressed = fitted && (fitted.ref ?? '') === el.dataset.wordRef;
            el.setAttribute('aria-pressed',String(Boolean(pressed)));
            const active = (activeRef ?? '') === el.dataset.wordRef;
            el.toggleAttribute('data-ring-current',active);
            if (active) el.setAttribute('aria-current','true');
            else el.removeAttribute('aria-current');
            el.disabled = pairBusy;
        }
    }
    function closeSchedule() {
        if (scheduleDialog.matches(':popover-open')) scheduleDialog.hidePopover();
    }
    function trackBrandPopover(panel, getAnchor, onClose) {
        function position() {
            const anchor = getAnchor();
            if (!panel.isConnected || !anchor?.isConnected) {
                if (panel.matches(':popover-open')) panel.hidePopover();
                tracking?.abort();
                return;
            }
            const { top, bottom, right } = anchor.getBoundingClientRect();
            const { clientWidth:width, clientHeight:height } = document.documentElement;
            const gap = 8;
            const above = top - gap * 2, below = height - bottom - gap * 2;
            const desiredHeight = panel.scrollHeight + 2;
            const placeAbove = above >= desiredHeight || above > below;
            panel.style.maxHeight = Math.max(0, placeAbove ? above : below) + 'px';
            panel.style.top = Math.max(gap, placeAbove ? top - gap - panel.offsetHeight : bottom + gap) + 'px';
            panel.style.left = Math.max(gap, Math.min(right - panel.offsetWidth, width - panel.offsetWidth - gap)) + 'px';
            panel.dispatchEvent(new Event('translation-window-change'));
        }
        let tracking;
        panel.addEventListener('toggle',event => {
            tracking?.abort();
            if (event.newState === 'closed') return onClose();
            tracking = new AbortController();
            window.addEventListener('resize',position,{signal:tracking.signal});
            window.addEventListener('scroll',event => { if (event.target !== panel) position(); },
                {capture:true,passive:true,signal:tracking.signal});
            position();
        });
        return position;
    }
    async function applyComposition(kind, dates = {}) {
        const slots = Object.keys(chosen);
        if (pairBusy || !canEdit || !slots.length) return;
        const slot = slots[0], combined = slots.length > 1;
        const fields = combined ? {refs:Object.fromEntries(slots.map(key=>[key,chosen[key].ref]))} : {slot,ref:chosen[slot].ref};
        const cmd = (combined ? 'pair-composition-' : 'pair-word-') + kind;
        const previousSlot = lastWord;
        const previousRef = chosen[previousSlot]?.ref ?? '';
        pairBusy = true;
        const controls = [...content.querySelectorAll('.brand-library button,.brand-action-dock button,.brand-schedule-dialog :is(button,input),.admin-branding-hero button')]
            .filter(el=>!el.disabled && !el.hasAttribute('data-brand-schedule-close'));
        controls.forEach(el=>el.disabled=true);
        paintFitting();
        pairFeedback.textContent = '';
        try {
            const response = await apiPostRequest('updateHeaderBranding',{command:cmd,...fields,...dates,brand_schedule:"1"});
            if (!response?.success) throw Error(response?.error || 'Не удалось сохранить.');
            Object.assign(states,response.states);
            slots.forEach(key=>delete chosen[key]);
            for (const redraw of slotRenders) redraw();
            closeSchedule();
            applyHeaderBrandSchedule(response.header_brand_schedule);
            showToast(kind === 'schedule' ? 'Расписание сохранено.' : combined ? 'Обе строки включены.' : 'Вариант включён.', 'success');
        } catch (error) {
            (scheduleDialog.matches(':popover-open') && kind === 'schedule' ? scheduleError : pairFeedback).textContent = error.message || 'Не удалось сохранить.';
        } finally {
            pairBusy = false;
            controls.forEach(el=>el.disabled=false);
            drawWords();
            paintFitting();
            if (previousSlot) [...rings[previousSlot].strip.children].find(e => e.dataset.wordRef === previousRef)?.focus({preventScroll:true});
        }
    }
    const newFontError = newFontForm.querySelector('[data-brand-new-error]');
    const newFontPreview = newFontForm.querySelector('[data-brand-new-preview]');
    const newFontFileName = newFontForm.querySelector('[data-brand-new-file]');
    let newFontPreviewRevision = 0;
    let savingFont = false;
    function closeNewFont() {
        newFontForm.hidden = true;
        workbench.hidden = false;
        addFont.focus();
    }
    addFont.addEventListener('click', () => {
        if (!canEdit || pairBusy) return;
        newFontForm.reset();
        newFontError.textContent = '';
        newFontForm.elements.slot.value = lastWord || 'lair';
        newFontPreviewRevision++;
        newFontPreview.dataset.brandWord = newFontForm.elements.slot.value;
        setBrandWord(newFontPreview,null);
        newFontFileName.textContent = 'SVG до 48 КБ';
        workbench.hidden = true;
        newFontForm.hidden = false;
        newFontForm.elements.slot.focus({preventScroll:true});
        content.scrollIntoView({block:'start'});
    });
    findBrand('[data-brand-back]').addEventListener('click',closeNewFont);
    newFontForm.elements.slot.addEventListener('change', () => {
        newFontPreview.dataset.brandWord = newFontForm.elements.slot.value;
    });
    newFontForm.elements.svgFile.addEventListener('change',async () => {
        const revision = ++newFontPreviewRevision;
        const input = newFontForm.elements.svgFile;
        const picked = input.files[0];
        newFontError.textContent = '';
        setBrandWord(newFontPreview,null);
        newFontFileName.textContent = picked?.name || 'SVG до 48 КБ';
        if (!picked) return;
        try {
            if (picked.size > 49152) throw Error('SVG должен быть не больше 48 КБ.');
            const svg = normalizeBrandPreview(await picked.text());
            if (revision === newFontPreviewRevision) setBrandWord(newFontPreview,brandSvgUrl(svg));
        } catch (error) {
            if (revision === newFontPreviewRevision) {
                newFontError.textContent = error.message;
                input.value = '';
                newFontFileName.textContent = 'SVG до 48 КБ';
            }
        }
    });
    newFontForm.addEventListener('submit',async event => {
        event.preventDefault();
        if (!canEdit || savingFont) return;
        const {slot:category,label,svgFile} = newFontForm.elements;
        const slot = category.value;
        const picked = svgFile.files[0];
        newFontError.textContent = '';
        if (!label.value.trim() || !picked || picked.size > 49152) {
            newFontError.textContent = !label.value.trim() ? 'Укажи название шрифта.' :
                picked ? 'SVG должен быть не больше 48 КБ.' : 'Выбери файл SVG.';
            (!label.value.trim() ? label : svgFile).focus();
            return;
        }
        savingFont = true;
        const controls = [...newFontForm.querySelectorAll('button,input,select')];
        controls.forEach(control => { control.disabled = true; });
        try {
            const response = await apiPostRequest('updateHeaderBranding',{
                slot, command:'save', label:label.value.trim(), svg:await picked.text()
            });
            if (!response.success) throw Error(response.error || 'Не удалось сохранить шрифт.');
            const saved = response.state.items.find(item => !states[slot].items.some(previous => previous.id === item.id));
            states[slot] = response.state;
            for (const redraw of slotRenders) redraw();
            drawWords();
            closeNewFont();
            if (saved) selectWord(slot,saved.id,saved);
            showToast('Шрифт добавлен.', 'success');
        } catch (error) {
            newFontError.textContent = error.message || 'Не удалось сохранить шрифт.';
        } finally {
            savingFont = false;
            controls.forEach(control => { control.disabled = false; });
        }
    });
    enable.addEventListener('click',() => applyComposition('enable'));
    findBrand('[data-brand-schedule-close]').addEventListener('click',closeSchedule);
    trackBrandPopover(scheduleDialog,() => scheduleBtn,() => {
        scheduleBtn.setAttribute('aria-expanded','false');
        scheduleForm.reset();
        scheduleError.textContent = '';
        schedulePickers.forEach(picker => picker.update());
        if (!scheduleBtn.disabled && document.activeElement === document.body) scheduleBtn.focus({preventScroll:true});
    });
    scheduleDialog.addEventListener('toggle',event => {
        if (event.newState !== 'open') return;
        scheduleBtn.setAttribute('aria-expanded','true');
        scheduleForm.querySelector('[data-date-toggle]').focus({preventScroll:true});
    });
    scheduleForm.addEventListener('submit',event => {
        event.preventDefault();
        const fields = scheduleForm.elements;
        const starts = new Date(fields.starts.value + 'T' + fields.startsTime.value);
        const ends = new Date(fields.ends.value + 'T' + fields.endsTime.value);
        if (!(starts < ends)) {
            scheduleError.textContent = !fields.starts.value || !fields.ends.value
                ? 'Выбери обе даты.' : 'Конец должен быть позже начала.';
            return;
        }
        scheduleError.textContent = '';
        applyComposition('schedule',{starts:starts.toISOString(),ends:ends.toISOString()});
    });

    let rangeAnchor, range, rangeMonth;
    const positionRange = trackBrandPopover(rangeCalendar,() => rangeAnchor,() => {
        rangeAnchor?.setAttribute('aria-expanded','false');
        if (document.activeElement === document.body) rangeAnchor?.focus({preventScroll:true});
        rangeAnchor = null;
    });
    function drawRange() {
        rangeCalendar.innerHTML = renderAdminDateCalendar(rangeMonth,{range});
    }
    function showRange(anchor, item, date) {
        if (rangeAnchor === anchor && rangeCalendar.matches(':popover-open')) {
            rangeCalendar.hidePopover();
            return;
        }
        rangeAnchor?.setAttribute('aria-expanded','false');
        rangeAnchor = anchor;
        range = {start:adminPlanDateInput(new Date(item.starts)),end:adminPlanDateInput(new Date(item.ends))};
        rangeMonth = new Date(date);
        drawRange();
        rangeCalendar.showPopover({source:anchor});
        positionRange();
        anchor.setAttribute('aria-expanded','true');
        rangeCalendar.querySelector('button').focus({preventScroll:true});
    }
    rangeCalendar.addEventListener('click',event => {
        const button = event.target.closest('[data-date-month]');
        if (!button) return;
        const direction = button.dataset.dateMonth;
        rangeMonth = new Date(rangeMonth.getFullYear(),rangeMonth.getMonth() + Number(direction),1);
        drawRange();
        positionRange();
        rangeCalendar.querySelector(`[data-date-month="${direction}"]`).focus({preventScroll:true});
    });

    for (const [slot, name] of Object.entries(HEADER_BRAND_SLOTS)) {
        const pane = document.getElementById('admin-brand-slot-template').content.firstElementChild.cloneNode(true);
        grid.append(pane);
        const find = selector => pane.querySelector(selector);
        const heading = find('h3');
        heading.firstElementChild.textContent = name;
        const headingWord = heading.lastElementChild;
        headingWord.dataset.brandWord = slot;
        heading.tabIndex = -1;
        pane.setAttribute('aria-label', name);
        const nextStatus = find('[data-brand-next]');
        const message = find('[data-brand-message]');
        const library = find('[data-brand-library]');
        const list = find('[data-brand-list]');
        const modeActions = find('[data-brand-mode-actions]');
        const resume = find('[data-brand-command="auto"]');
        const reset = find('[data-brand-command="default"]');
        const form = find('form');
        const formTitle = find('[data-brand-editor-title]');
        const formMessage = find('[data-brand-editor-message]');
        const preview = find('[data-brand-preview]');
        if (slot === 'admin') {
            const proof = adminProof.cloneNode(true);
            proof.removeAttribute('aria-hidden');
            proof.querySelector('[data-admin-logo]').dataset.brandWord = 'admin';
            preview.querySelector('.brand-proof-header').replaceWith(proof);
        }
        const fileName = find('[data-brand-file-name]');
        const editNote = find('[data-brand-edit-note]');
        const cancel = find('[data-brand-cancel]');
        const remove = find('[data-brand-delete]');
        const details = form.querySelector('details');
        const file = form.elements.svgFile;
        const datesLabel = find('[data-brand-editor-dates]');
        find('[data-branding-zone]').textContent = 'Часовой пояс: ' + tz + '. Если расписания пересекутся, победит более позднее начало.';
        let state = states[slot];
        let editingId = null;
        let editing = false;
        let busy = false;
        let previewRevision = 0;
        let statusTimer;
        let displayedId;
        let displayedSchedule;

        function showDraft(svg) {
            if (svg) {
                drafts[slot] = { svg, label: form.elements.label.value.trim() || 'Новый вариант' };
                showPreview(slot === 'admin' ? 'admin' : 'reader');
                mode = 'fit';
            } else delete drafts[slot];
            preview.hidden = !svg;
            paintFitting();
        }
        function openEditor(item) {
            if (busy || !canEdit) return;
            editing = true;
            editingId = item?.id || null;
            previewRevision++;
            message.textContent = '';
            formMessage.textContent = '';
            form.reset();
            formTitle.textContent = item ? 'Редактирование: ' + labelFor(item) : 'Новый вариант: ' + name;
            find('[data-brand-file-label]').textContent = item ? 'Заменить SVG' : 'Выбрать SVG';
            fileName.textContent = item ? 'Используется сохранённый SVG' : 'Файл не выбран';
            editNote.textContent = item && summarizeBrandSchedule(state).current?.id === item.id
                ? 'Этот вариант сейчас на сайте. Сохранённые изменения увидят читатели.'
                : 'Примерка не меняет шапку на сайте.';
            form.elements.label.value = item?.label || '';
            form.elements.starts.value = brandLocalDate(item?.starts);
            form.elements.ends.value = brandLocalDate(item?.ends);
            datesLabel.textContent = item?.starts && item?.ends ? ' · задано' : ' · необязательно';
            details.open = !!(item?.starts || item?.ends);
            remove.hidden = !item;
            showDraft(item?.svg);
            render();
            form.elements.label.focus();
        }
        form.elements.label.addEventListener('input', () => {
            if (!drafts[slot]) return;
            drafts[slot].label = form.elements.label.value.trim() || 'Новый вариант';
            paintFitting();
        });
        function focusLibrary(id) {
            const edit = [...list.querySelectorAll('[data-brand-edit]')].find(button => button.dataset.brandEdit === id);
            if (edit) library.open = true;
            (edit || heading).focus();
        }
        function closeEditor(focusId = editingId) {
            editing = false;
            editingId = null;
            previewRevision++;
            form.reset();
            delete drafts[slot];
            formMessage.textContent = '';
            render(true);
            focusLibrary(focusId);
        }
        function makeButton(text, onClick, ariaLabel = text) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn btn-secondary';
            button.textContent = text;
            button.setAttribute('aria-label', ariaLabel);
            button.addEventListener('click', onClick);
            return button;
        }
        function drawVariants(current) {
            list.replaceChildren();
            for (const item of state.items) {
                const row = document.createElement('li');
                row.className = 'admin-branding-option';
                const thumb = document.createElement('span');
                thumb.className = 'admin-branding-thumb';
                thumb.setAttribute('aria-hidden', 'true');
                const word = document.createElement('span');
                word.className = 'brand-word';
                word.dataset.brandWord = slot;
                setBrandWord(word, item.svg ? brandSvgUrl(item.svg) : null);
                thumb.append(word);
                const meta = document.createElement('div');
                const title = document.createElement('strong');
                title.textContent = item.label;
                const schedule = document.createElement('small');
                schedule.textContent = item.id === current?.id ? 'Сейчас на сайте' :
                    item.starts && item.ends ? 'Есть расписание' : 'Только вручную';
                meta.append(title, schedule);
                row.append(thumb, meta);
                const actions = document.createElement('div');
                actions.className = 'admin-branding-option-actions';
                actions.append(makeButton('Примерить', () => {
                    selectWord(slot,item.id,item);
                    clearFit.focus();
                }, 'Примерить ' + labelFor(item)));
                if (canEdit) {
                    const edit = makeButton('Изменить', () => openEditor(item), 'Изменить ' + labelFor(item));
                    edit.dataset.brandEdit = item.id;
                    actions.append(edit);
                    if (state.mode !== 'manual' || item.id !== current?.id) {
                        actions.append(makeButton('Включить сейчас', () => commit('manual', item.id),
                            'Включить сейчас ' + labelFor(item) + ' и поставить расписание на паузу'));
                    }
                }
                row.append(actions);
                list.append(row);
            }
        }
        function showScheduledFont(item) {
            const ref = Object.hasOwn(item,'pairSource') ? item.pairSource : item.id;
            const ring = rings[slot];
            const index = ring.entries.findIndex(([entry]) => entry === ref);
            if (index < 0) {
                focusLibrary(item.id);
                return;
            }
            ring.center = index;
            drawRing(slot);
            syncChoices();
            const card = ring.strip.querySelector('[data-ring-center]');
            card.scrollIntoView({block:'nearest',behavior:reducedMotion.matches ? 'instant' : 'smooth'});
            card.focus({preventScroll:true});
        }
        function scheduleDate(item, key, label) {
            const value = item[key];
            const date = new Date(value);
            const button = makeButton(displayDate.format(date),() => showRange(button,item,value),
                label + ' ' + displayDatedYear.format(date) + ' ' + displayTime.format(date));
            button.className = 'brand-schedule-date';
            button.setAttribute('aria-haspopup','dialog');
            button.setAttribute('aria-controls',rangeCalendar.id);
            button.setAttribute('aria-expanded','false');
            const time = document.createElement('time');
            time.dateTime = value;
            time.textContent = (date.getFullYear() === new Date().getFullYear() ? displayDate : displayDatedYear).format(date);
            button.replaceChildren(time);
            return button;
        }
        function drawSchedule(scheduled) {
            const signature = JSON.stringify([state.mode,...scheduled.map(({item,start,end}) => [item.id,item.label,start,end])]);
            if (signature === displayedSchedule) return;
            displayedSchedule = signature;
            if (rangeAnchor && nextStatus.contains(rangeAnchor)) rangeCalendar.hidePopover();
            nextStatus.replaceChildren();
            if (!scheduled.length) {
                nextStatus.textContent = 'Смен не запланировано';
                return;
            }
            const entries = document.createElement('ul');
            entries.className = 'brand-schedule-list';
            for (const {item} of scheduled) {
                const row = document.createElement('li');
                const dates = document.createElement('span');
                dates.className = 'brand-schedule-dates';
                dates.append(scheduleDate(item,'starts','Начало'), ' — ', scheduleDate(item,'ends','Окончание'));
                const word = makeButton(item.label,() => showScheduledFont(item), 'Показать шрифт «' + item.label + '»');
                word.className = 'brand-schedule-font';
                row.append(dates,word);
                entries.append(row);
            }
            nextStatus.append(entries);
            if (state.mode !== 'auto') {
                const paused = document.createElement('p');
                paused.textContent = 'Расписание на паузе';
                nextStatus.append(paused);
            }
        }
        function render(redraw = false) {
            clearTimeout(statusTimer);
            if (!pane.isConnected) return;
            const now = Date.now();
            const { current, next } = summarizeBrandSchedule(state,now);
            const scheduled = state.items.map(item => ({item,start:Date.parse(item.starts),end:Date.parse(item.ends)}))
                .filter(({start,end}) => start < end && end > now).sort((a,b) => a.start - b.start);
            const currentId = current?.id || null;
            if (redraw || currentId !== displayedId) {
                displayedId = currentId;
                drawVariants(current);
            }
            paintFitting();
            setBrandWord(headingWord,current?.svg ? brandSvgUrl(current.svg) : null);
            drawSchedule(scheduled);
            reset.hidden = state.mode === 'default' || (!current && !next);
            resume.hidden = state.mode === 'auto' || (!scheduled.length && !current);
            modeActions.hidden = !canEdit || editing || (reset.hidden && resume.hidden);
            library.hidden = editing || !state.items.length;
            form.hidden = !editing;
            pane.querySelectorAll('button, input, select').forEach(el => { el.disabled = busy; });
            const boundary = Math.min(next?.time ?? Infinity,...scheduled.map(entry => entry.end));
            if (Number.isFinite(boundary)) statusTimer = setTimeout(render, Math.min(2147483647, boundary - now + 50));
        }

        async function commit(command, id = '', fields = {}) {
            if (!canEdit || busy) return;
            busy = true;
            message.textContent = '';
            formMessage.textContent = '';
            render();
            try {
                const response = await apiPostRequest('updateHeaderBranding', { slot, command, id, ...fields, brand_schedule:"1" });
                if (!response.success) throw Error(response.error || 'Не удалось сохранить.');
                state = states[slot] = response.state;
                if (chosen[slot]?.id) {
                    const replacement = state.items.find(v => v.id === chosen[slot].id);
                    if (replacement) chosen[slot] = {...replacement,ref:replacement.id};
                    else {
                        delete chosen[slot];
                        if (lastWord === slot) lastWord = Object.keys(chosen).at(-1);
                    }
                }
                busy = false;
                if (editing) closeEditor(command === 'delete' ? null : id || state.items.at(-1)?.id);
                else {
                    render(true);
                    if (command === 'manual') focusLibrary(id);
                    else (command === 'auto' ? heading : !resume.hidden ? resume : heading).focus();
                }
                message.textContent = ({save:'Вариант сохранён.', manual:'Включён сейчас. Расписание на паузе.',
                    default:'Базовый вариант возвращён. Расписание на паузе.', auto:'Расписание возобновлено.',
                    delete:'Вариант удалён.'})[command];
                drawWords();
                applyHeaderBrandSchedule(response.header_brand_schedule);
            } catch (error) {
                (editing ? formMessage : message).textContent = error.message || 'Не удалось сохранить.';
            } finally {
                busy = false;
                render();
            }
        }

        reset.addEventListener('click', () => commit('default'));
        resume.addEventListener('click', () => commit('auto'));
        cancel.addEventListener('click', () => closeEditor());
        remove.addEventListener('click', () => {
            if (editingId && confirm('Удалить этот вариант логотипа?')) commit('delete', editingId);
        });
        file.addEventListener('change', async () => {
            const rev = ++previewRevision;
            const picked = file.files[0];
            formMessage.textContent = '';
            const saved = state.items.find(v => v.id === editingId)?.svg;
            fileName.textContent = picked?.name || (saved ? 'Используется сохранённый SVG' : 'Файл не выбран');
            if (!picked || picked.size > 49152) {
                showDraft(saved);
                if (picked) formMessage.textContent = 'SVG должен быть не больше 48 КБ.';
                return;
            }
            try {
                const svg = normalizeBrandPreview(await picked.text());
                if (rev === previewRevision) showDraft(svg);
            } catch {
                if (rev === previewRevision) {
                    showDraft(saved);
                    formMessage.textContent = 'Не удалось прочитать SVG.';
                }
            }
        });
        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (!canEdit || !editing || busy) return;
            formMessage.textContent = '';
            const id = editingId || '';
            const start = form.elements.starts.value;
            const end = form.elements.ends.value;
            const label = form.elements.label.value.trim();
            const picked = file.files[0];
            if (!label) {
                formMessage.textContent = 'Укажи название варианта.';
                form.elements.label.focus();
                return;
            }
            if ((!id && !picked) || picked?.size > 49152) {
                formMessage.textContent = picked ? 'SVG должен быть не больше 48 КБ.' : 'Выбери SVG для нового варианта.';
                file.focus();
                return;
            }
            if ((start || end) && (!start || !end || Date.parse(start) >= Date.parse(end))) {
                details.open = true;
                formMessage.textContent = 'Укажи обе даты. Конец должен быть позже начала.';
                (start ? form.elements.ends : form.elements.starts).focus();
                return;
            }
            try {
                const rev = previewRevision;
                const fields = { label, starts:start ? new Date(start).toISOString() : null, ends:end ? new Date(end).toISOString() : null };
                if (picked) fields.svg = await picked.text();
                if (rev === previewRevision) await commit('save', id, fields);
            } catch { formMessage.textContent = 'Не удалось открыть файл.'; }
        });
        slotRenders.push(() => { state = states[slot]; render(true); });
        render(true);
    }
    drawWords();
    showPreview('reader');
    paintFitting();
}

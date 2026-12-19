// Time is monotonic. Wall-clock timestamps are based on the server's chapter response.
function readingSession(limits) {
    let elapsed = 0, previous = null, started = false, finished = false;
    let passedText = false, readBeforeEnd = false;
    return function sample(now, { active, end, fits, position, next }) {
        if (finished) return;
        const delta = previous == null ? 0 : now - previous;
        previous = active ? now : null;
        if (!active) return;
        // A suspended tab or a sleeping laptop must not contribute the whole gap.
        if (delta > 0 && delta < 4000) elapsed += delta;
        if (position > 0.01 && !end && elapsed >= 1000) passedText = true;
        if (!end && elapsed >= limits.start * 500) readBeforeEnd = true;
        const reachedEnd = end && (fits || passedText || readBeforeEnd);
        const done = elapsed >= limits.finish * 1000 && (next || reachedEnd);
        if (!done && (started || elapsed < limits.start * 1000 || !(passedText || reachedEnd || next))) return;
        const first = !started;
        started = true;
        finished = done;
        return { event:done ? 'finish' : 'start', active_ms:Math.floor(elapsed), first_confirmation:first };
    };
}

async function sendReadingEvent(data, entryId, chapter) {
    const mutationId = window.crypto?.randomUUID?.();
    const session = localStorage.getItem('session_token');
    for (const delay of [0, 2000, 10000]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        if (session !== localStorage.getItem('session_token')) return;
        try {
            const result = await apiPostRequest('updateReadingProgress', data, {keepalive:true, mutationId});
            if (!result.success) {
                console.warn('Учёт чтения:', result.error);
                return;
            }
            if (data.event === 'finish' && data.reader_id != null && history.state?.readerEntryId === entryId) {
                chapter.isRead = true;
                if (!window.readChapterIds.includes(chapter.chapter_id)) window.readChapterIds.push(chapter.chapter_id);
                updateMarkReadUnreadButtons(chapter.chapter_id);
            }
            return;
        } catch (error) {
            if (delay === 10000) console.warn('Не удалось сохранить чтение:',error);
        }
    }
}

function trackOpenedChapter(chapter, entryId, restored = false) {
    const limits = chapter.reading;
    const text = document.getElementById('chapter-text');
    const root = text?.closest('.chapter-read-page');
    if (!root || !limits || chapter.managerPreview || !(chapter.content || chapter.content_rich)) return;
    const sample = readingSession(limits);
    const controller = new AbortController();
    const {signal} = controller;
    const clock = () => performance.now();
    const loaded = clock();
    let lastInput = loaded, opened = null, waiting = restored;
    const cleanup = STATE.readerCleanup;
    let timer;
    function stop() {
        controller.abort();
        clearInterval(timer);
    }
    STATE.readerCleanup = () => { stop(); cleanup?.(); };

    function tick(next = false) {
        if (!root.isConnected || history.state?.readerEntryId !== entryId) return stop();
        const now = clock();
        const active = !waiting && !document.hidden && document.hasFocus() && now-lastInput < 120000 &&
            !root.querySelector('dialog[open]');
        if (!active) return sample(now,{active:false});
        if (opened == null) opened = limits.issued + Math.floor(now-loaded);
        const rect = text.getBoundingClientRect();
        const height = window.innerHeight;
        const remaining = rect.bottom - height;
        const range = Math.max(0,rect.height-height);
        const result = sample(now, {
            active, next, fits:range <= 1, end:remaining <= 1,
            position:range ? Math.max(0, Math.min(1, 1-remaining/range)) : 0
        });
        if (!result) return;
        void sendReadingEvent({
            ...result, opened_at:opened, reader_id:limits.reader_id,
            chapter_id:chapter.chapter_id, novel_id:chapter.novel_id, reference:getChapterNovelReference(chapter)
        }, entryId, chapter);
        if (result.event === 'finish' || limits.reader_id == null) stop();
    }
    const refresh = () => tick();
    const activity = () => { lastInput = clock(); waiting = false; };
    for (const type of ['keydown','wheel','pointerdown','touchstart']) {
        document.addEventListener(type, activity, {signal,passive:true});
    }
    document.addEventListener('scroll', () => {
        if (!waiting) { activity(); tick(); }
    }, {signal,capture:true,passive:true});
    document.addEventListener('visibilitychange',refresh,{signal});
    window.addEventListener('blur',refresh,{signal});
    window.addEventListener('focus',refresh,{signal});
    window.addEventListener('pagehide',() => sample(clock(),{active:false}),{signal});
    root.addEventListener('click',event => {
        if (event.target.closest('a.rd-next')) tick(true);
    },{signal,capture:true});
    timer = setInterval(refresh, 1000);
    tick();
}

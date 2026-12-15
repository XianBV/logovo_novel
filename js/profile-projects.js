// Personal workspace. The translation calendar owns schedule calculation.
const PROJECT_DUE_DAYS = 7;
const PROJECT_FILTERS = {
    all: ['Все', ''],
    active: ['В работе', 'По срокам и давности'],
    paused: ['Пауза', 'По году выпуска'],
    finished: ['Завершены', 'По году выпуска']
};

function projectStatus(status) {
    const normalized = String(status || '').toLowerCase().replaceAll('ё', 'е');
    if (/приостанов|пауз|заморож|заброш|перерыв|hiatus|paused|suspended|dropped/.test(normalized)) return 'paused';
    if (/завершен|закончен|completed|finished/.test(normalized)) return 'finished';
    return 'active';
}

function prepareProjects(result, local, now = new Date()) {
    const plans = { ...local, ...result.plans };
    const deadlines = new Map(adminTranslationEvents(plans, result.novels, now)
        .filter(event => !event.reminder).map(event => [String(event.row.novel_id), event.due]));
    const threshold = adminPlanDate(now, PROJECT_DUE_DAYS + 1);
    return result.novels.map(novel => {
        const id = String(novel.novel_id);
        const status = projectStatus(novel.translation_status);
        const created = Date.parse(novel.created_at) || 0;
        const release = Date.parse(novel.last_release) || 0;
        const due = status === 'active' ? deadlines.get(id) : null;
        const queued = novel.next_release && !String(novel.next_release.publish_at || '').startsWith('9999-12-31')
            ? new Date(novel.next_release.publish_at) : null;
        const late = Boolean(queued && due && queued > due);
        const urgent = Boolean(due && due < threshold && (!queued || late));
        const group = urgent ? 0 : queued ? 2 : 1;
        const sortTime = urgent ? +due : queued ? +queued : release || created;
        const ref = ['private', 'link_only'].includes(novel.access_type) && novel.slug || id;
        const number = Number(novel.last_chapter_number ?? 0);
        const next = Number.isInteger(number) ? number + 1 : null;
        return { ...novel, id, ref, status, created, release, due, queued, late, urgent, group, sortTime, next };
    });
}

function sortProjects(projects, filter = 'all', search = '') {
    const query = search.toLocaleLowerCase('ru').trim();
    return projects.filter(p => (filter === 'all' || p.status === filter) &&
        (!query || (p.title + ' ' + p.author).toLocaleLowerCase('ru').includes(query)))
        .sort((a, b) => {
            const byCreation = b.created - a.created || Number(b.id) - Number(a.id);
            if (filter === 'active') return a.group - b.group || a.sortTime - b.sortTime || byCreation;
            if (filter === 'all') return byCreation;
            return (Number(b.year) || 0) - (Number(a.year) || 0) || byCreation;
        });
}

function projectDate(value, time = false) {
    const date = new Date(value);
    if (!Number.isFinite(+date)) return 'Без даты';
    const today = new Date();
    const label = time && +adminPlanDate(date) === +adminPlanDate(today) ? 'сегодня'
        : time && +adminPlanDate(date) === +adminPlanDate(today, 1) ? 'завтра'
        : date.toLocaleDateString('ru', { day: 'numeric', month: 'short',
            ...(date.getFullYear() !== today.getFullYear() && { year: 'numeric' }) });
    return time ? label + ' в ' + date.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' }) : label;
}

function projectPublication(p) {
    if (!p.publication_required && !p.publication) return '';
    return ({ pending: 'На проверке', revise: 'На доработке', rejected: 'Публикация отклонена', approved: 'Публикация одобрена', withdrawn: 'Черновик · заявка отозвана' })[p.publication?.status] || 'Черновик публикации';
}

function projectReason(p) {
    if (p.status !== 'active') return p.status === 'paused' ? 'Перевод на паузе' : 'Перевод завершён';
    const due = p.due ? (p.due < new Date() ? 'Срок прошёл · ' : 'По графику · ') + projectDate(p.due, true) : '';
    if (p.queued) {
        const next = 'Глава ' + p.next_release.chapter_number + ' выйдет ' + projectDate(p.queued, true);
        return p.late ? due + '. ' + next : next;
    }
    if (p.urgent) return due;
    if (!p.release) return due || 'Пока нет глав';
    const days = Math.round((adminPlanDate(new Date()) - adminPlanDate(new Date(p.release))) / 86400000);
    return days > 0 ? formatProfileDays(days) + ' без обновлений' : 'Обновлено сегодня';
}

function projectCover(p) {
    const src = p.cover_url && p.cover_url !== 'null' ? escapeHtml(p.cover_url).replaceAll('"', '&quot;') : '';
    return `<span class="project-cover" aria-hidden="true">${renderUiIcon('book-open')}
        ${src ? `<img loading="lazy" alt="" src="${src}" onerror="this.hidden=true">` : ''}</span>`;
}

function projectLink(page, params, label, cls = '') {
    const href = new URLSearchParams({ page, ...params }).toString().replaceAll('&', '&amp;');
    return `<a class="${cls}" href="?${href}" onclick="handleLinkClick(event)">${label}</a>`;
}

function projectChapterLink(p, number, label, cls = '') {
    const params = { novel: p.ref, chapter: number };
    if (p.can_edit_chapters) return projectLink('edit-chapter', { ...params, returnTo: 'projects' }, label, cls);
    if (p.can_read_chapters) return projectLink('chapter-read', params, label, cls);
    return '';
}

function projectDraft(p) {
    if (!p.can_add_chapters) return '';
    try {
        const draft = JSON.parse(localStorage.getItem(getChapterDraftKey(p.id, null)));
        if (!draft?.data?.content?.trim()) return '';
        const number = draft.data.chapter_number;
        const label = number ? 'Черновик главы ' + escapeHtml(String(number)) : 'Черновик';
        return projectLink('add-chapter', { novelId: p.id, returnTo: 'projects' }, label + ' в этом браузере', 'project-draft');
    } catch { return ''; }
}

function projectFeature(p, primary) {
    const access = getAccessLabel(p.access_type);
    const meta = [p.author, p.is_shared && 'Совместный проект', access].filter(Boolean).join(' · ');
    const add = p.status === 'active' && p.can_add_chapters;
    const main = p.late && p.can_edit_chapters
        ? projectChapterLink(p, p.next_release.chapter_number, 'Проверить дату выхода', 'btn btn-primary')
        : add ? projectLink('add-chapter', { novelId: p.id, returnTo: 'projects' },
            renderUiIcon('plus') + 'Добавить главу' + (p.next ? ' ' + p.next : ''), 'btn btn-primary')
        : p.last_published_number != null ? projectChapterLink(p, p.last_published_number,
            'Открыть главу ' + escapeHtml(String(p.last_published_number)), 'btn btn-primary') : '';
    return `<article class="project-feature">
        ${projectCover(p)}
        <div class="project-info">
            <div>
                <div class="project-meta">${escapeHtml(meta)}
                    ${primary && primary !== p ? '<button type="button" data-priority>К приоритетной новелле</button>' : ''}
                </div>
                <h2>${projectLink('novel-details', { id: p.ref }, escapeHtml(p.title))}</h2>
                <p class="project-reason${p.urgent ? ' is-due' : ''}">${escapeHtml(projectReason(p))}</p>
                ${projectPublication(p) ? `<p class="project-reason"><strong>${escapeHtml(projectPublication(p))}</strong>${p.publication?.reason ? ' · ' + escapeHtml(p.publication.reason) : ''}</p>` : ''}
            </div>
            <div class="project-actions">${main}
                ${p.publication_required && canOpenNovelEditor(p) ? projectLink('edit-novel', { id: p.id, publication: p.publication?.access_type || 'public' }, p.publication?.status === 'pending' ? 'Посмотреть заявку' : 'К публикации') : ''}
                ${projectLink('novel-glossary', { id: p.ref }, 'Глоссарий')}
                ${canOpenNovelEditor(p) ? projectLink('edit-novel', { id: p.id }, 'Настройки') : ''}
            </div>
            ${projectDraft(p)}
        </div>
        ${(p.can_read_chapters || p.can_edit_chapters) && (p.chapter_count || (p.due && add)) ? `<section class="project-history" aria-label="История глав">
            <div class="project-history-head">
                <strong>Главы · ${Number(p.chapter_count)}</strong>
                <button type="button" data-latest hidden>К последней</button>
                <button type="button" data-step="-1" aria-label="Предыдущие главы" disabled>${renderUiIcon('chevron-down')}</button>
                <button type="button" data-step="1" aria-label="Следующие главы" disabled>${renderUiIcon('chevron-down')}</button>
            </div>
            <div class="project-rail" aria-busy="true"><span class="skeleton"></span></div>
        </section>` : ''}
    </article>`;
}

function projectToolbar() {
    return `<div class="project-tools">
        <label>${renderUiIcon('search')}<input type="search" aria-label="Найти проект по названию или автору" placeholder="Найти проект"></label>
        ${projectLink('translation-calendar', {}, renderUiIcon('calendar') + 'Календарь')}
        ${checkUserPermission('create') ? projectLink('add-novel', {}, renderUiIcon('plus') + 'Новая новелла', 'project-add') : ''}
    </div>`;
}

function projectSkeleton() {
    return `<div class="project-placeholder" role="status" aria-label="Загрузка проектов">
        <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>
    </div>`;
}

function projectLoadingMarkup() {
    return `<div class="profile-projects">${projectToolbar()}${projectSkeleton()}</div>`;
}

function projectChapterItem(p, chapter) {
    const number = chapter.chapter_number;
    const date = chapter.publish_at || chapter.created_at;
    const future = Date.parse(date) > Date.now();
    const label = 'Глава ' + escapeHtml(String(number));
    const held = String(chapter.publish_at || '').startsWith('9999-12-31');
    const info = held ? 'Черновик' : future ? 'В очереди' : projectDate(date);
    const element = document.createElement('div');
    element.className = 'project-step' + (future ? ' is-queued' : '');
    element.dataset.number = number;
    element.innerHTML = projectChapterLink(p, number, label + '<small>' + info + '</small>');
    const link = element.querySelector('a');
    if (link) {
        const hint = [chapter.chapter_title, future && !held && projectDate(date, true)].filter(Boolean).join(' · ');
        if (hint) {
            link.setAttribute('aria-label', [label, info, hint].join(' · '));
            link.dataset.overviewHint = adminHintValue(hint);
        }
    }
    return element;
}

async function mountProjectHistory(root, p, restoreNumber) {
    const rail = root.querySelector('.project-rail');
    if (!rail) return;
    const prev = root.querySelector('[data-step="-1"]');
    const next = root.querySelector('[data-step="1"]');
    const last = root.querySelector('[data-latest]');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let more = false, loading = false;
    const atEnd = () => rail.scrollLeft >= rail.scrollWidth - rail.clientWidth - 2;
    function update() {
        prev.disabled = !more && rail.scrollLeft < 2;
        next.disabled = atEnd();
        last.hidden = next.disabled;
    }
    function jump(left) {
        rail.scrollTo({ left, behavior: reduced ? 'instant' : 'smooth' });
    }
    async function fetchPage(initial = false) {
        if (loading || !rail.isConnected) return;
        loading = true;
        const before = initial ? null : rail.querySelector('[data-number]')?.dataset.number;
        rail.setAttribute('aria-busy', 'true');
        try {
            const response = p.chapter_count
                ? await apiRequest('getProfileProjects', {
                    scope: 'chapters', novel_id: p.id, ...(before != null && { before })
                }, true)
                : { success: true, chapters: [] };
            if (!rail.isConnected) return;
            if (!response.success) throw Object.assign(Error(response.error), { code: response.code });
            if (p.chapter_count) Object.assign(p, { can_edit_chapters: response.can_edit_chapters, can_read_chapters: response.can_read_chapters });
            more = response.more && response.chapters.length > 0;
            const oldWidth = rail.scrollWidth, oldX = rail.scrollLeft;
            if (initial) rail.replaceChildren();
            rail.prepend(...response.chapters.map(c => projectChapterItem(p, c)));
            if (initial && p.due && !p.queued && p.can_add_chapters) {
                const slot = document.createElement('div');
                slot.className = 'project-step is-due';
                slot.innerHTML = projectLink('add-chapter', { novelId: p.id, returnTo: 'projects' },
                    (p.next ? 'Глава ' + p.next : 'Новая глава') + '<small>По графику</small>');
                rail.append(slot);
            }
            if (!rail.childElementCount) rail.innerHTML = '<span>Пока нет глав</span>';
            rail.scrollLeft = initial ? rail.scrollWidth : oldX + rail.scrollWidth - oldWidth;
            update();
        } catch (error) {
            if (!rail.isConnected) return;
            if (error.code === 'PROJECT_UNAVAILABLE') {
                STATE.rememberProject?.();
                void renderProfileCreatedNovels();
                return;
            }
            console.warn('Не удалось загрузить историю глав', error);
            if (initial) rail.replaceChildren();
            more = false;
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.textContent = 'Загрузить главы ещё раз';
            retry.onclick = () => { retry.remove(); void fetchPage(initial); };
            rail.prepend(retry);
            update();
        } finally {
            loading = false;
            rail.setAttribute('aria-busy', 'false');
        }
    }

    prev.onclick = async () => {
        if (rail.scrollLeft < 2 && more) await fetchPage();
        jump(rail.scrollLeft - rail.clientWidth);
    };
    next.onclick = () => jump(rail.scrollLeft + rail.clientWidth);
    last.onclick = () => jump(rail.scrollWidth);
    rail.addEventListener('keydown', async event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        const item = event.target.closest('.project-step');
        if (!item) return;
        event.preventDefault();
        if (event.key === 'ArrowLeft' && !item.previousElementSibling && more) await fetchPage();
        const target = { ArrowLeft: item.previousElementSibling, ArrowRight: item.nextElementSibling,
            Home: rail.firstElementChild, End: rail.lastElementChild }[event.key];
        target?.querySelector('a')?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    await fetchPage(true);
    if (!rail.isConnected) return;
    if (restoreNumber != null) {
        while (more && rail.isConnected && Number(rail.firstElementChild.dataset.number) > restoreNumber) await fetchPage();
        const anchor = Array.from(rail.children).find(child => child.dataset.number === String(restoreNumber));
        if (anchor) rail.scrollLeft = anchor.offsetLeft;
    }
    rail.addEventListener('scroll', () => {
        update();
        if (more && rail.scrollLeft < rail.clientWidth / 2) void fetchPage();
    }, { passive: true });
    root.syncHistory = update;
    update();
}

async function mountProfileProjects(container, isCurrent) {
    const userId = STATE.currentUser.user_id;
    const saved = history.state?.projects;
    const restore = saved?.userId === userId ? saved : {};
    let filter = Object.hasOwn(PROJECT_FILTERS, restore.filter) ? restore.filter : 'all';
    let selected = restore.selected;
    const root = document.createElement('section');
    root.className = 'profile-projects';
    root.setAttribute('aria-label', 'Рабочая область переводчика');
    root.innerHTML = projectToolbar() + '<div class="project-body">' + projectSkeleton() + '</div>';
    container.replaceChildren(root);
    const q = selector => root.querySelector(selector);
    const body = q('.project-body'), search = q('input');
    const active = () => isCurrent() && root.isConnected && STATE.currentUser?.user_id === userId;
    search.value = restore.term || '';
    let projects, primary, current, refreshTimer;
    const resize = new ResizeObserver(() => root.syncHistory?.());
    resize.observe(root);
    STATE.projectCleanup = () => {
        resize.disconnect();
        clearTimeout(refreshTimer);
        STATE.rememberProject = null;
        STATE.projectCleanup = null;
    };

    function remember() {
        if (!active()) return;
        const rail = q('.project-rail');
        const anchor = rail && rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 2
            ? Array.from(rail.children).find(el => el.offsetLeft + el.offsetWidth > rail.scrollLeft + 2) : null;
        const link = document.activeElement?.closest('a');
        const projects = { userId, selected, filter, term: search.value, y: window.scrollY,
            number: anchor?.dataset.number, focus: root.contains(link) ? link.getAttribute('href') : null };
        history.replaceState({ ...history.state, projects }, '');
    }
    STATE.rememberProject = remember;
    const focusBack = () => {
        if (!active()) return;
        if (restore.focus) Array.from(root.querySelectorAll('a')).find(a => a.getAttribute('href') === restore.focus)?.focus({ preventScroll: true });
        if (Number.isFinite(restore.y)) window.scrollTo(0, restore.y);
    };
    function renderList() {
        const items = sortProjects(projects, filter, search.value);
        q('.project-total').textContent = (search.value.trim() ? 'Найдено' : 'Новеллы') + ' · ' + items.length;
        const order = q('.project-order');
        order.textContent = PROJECT_FILTERS[filter][1];
        order.hidden = !order.textContent;
        root.querySelectorAll('[data-project-filter]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.projectFilter === filter));
        q('.project-books').innerHTML = items.map(p => {
            const summary = filter === 'paused' || filter === 'finished'
                ? [p.year || 'Год неизвестен', p.created && 'Добавлена ' + projectDate(p.created)].filter(Boolean).join(' · ')
                : projectReason(p);
            return `<button type="button" class="project-book" data-book="${p.id}" aria-pressed="${current === p}">
                ${projectCover(p)}<span><strong>${escapeHtml(p.title)}</strong>
                <small class="${p.urgent ? 'is-due' : ''}">${escapeHtml(projectPublication(p) || summary)}</small></span></button>`;
        }).join('') || '<div class="project-empty"><p>Проекты не найдены</p><button type="button" data-reset>Сбросить фильтры</button></div>';
    }
    function showFeature(p, number) {
        current = p;
        q('.project-stage').innerHTML = projectFeature(p, primary);
        root.querySelectorAll('[data-book]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.book === p.id));
        return mountProjectHistory(root, p, number);
    }
    search.oninput = () => { if (projects?.length) renderList(); };
    root.addEventListener('click', event => {
        const btn = event.target.closest('button');
        if (!btn) return;
        if (btn.hasAttribute('data-retry')) { remember(); void renderProfileCreatedNovels(); return; }
        if (btn.hasAttribute('data-reset')) {
            search.value = ''; filter = 'all'; renderList(); search.focus();
        } else if (btn.dataset.projectFilter) {
            filter = btn.dataset.projectFilter; renderList();
        } else if (btn.dataset.book || btn.hasAttribute('data-priority')) {
            selected = btn.dataset.book || null;
            const p = projects.find(item => item.id === selected) || primary;
            if (p !== current) void showFeature(p);
            const stage = q('.project-stage');
            stage.querySelector('h2 a')?.focus({ preventScroll: true });
            if (stage.getBoundingClientRect().top < 70) stage.scrollIntoView({ block: 'start' });
        }
    });
    try {
        const result = await apiRequest('getProfileProjects', {}, true);
        if (!active()) return;
        if (!result.success || !Array.isArray(result.novels)) throw Error(result.error);
        const local = readAdminTranslationPlans('admin-translation-plans:' + userId);
        projects = prepareProjects(result, local);
        if (!projects.length) {
            body.innerHTML = '<div class="project-empty"><p>Здесь появятся ваши новеллы и совместные переводы.</p></div>';
            return;
        }
        primary = sortProjects(projects, 'active')[0] || sortProjects(projects)[0];
        body.innerHTML = `${result.calendarUnavailable ? '<p role="status">Не удалось загрузить график публикаций. <button type="button" data-retry>Повторить</button></p>' : ''}
            <div class="project-stage" aria-live="polite"></div>
            <div class="project-section">
                <div><strong class="project-total" aria-live="polite"></strong><small class="project-order"></small></div>
                <div class="project-filters">${Object.entries(PROJECT_FILTERS).map(([key, values]) =>
                    `<button type="button" data-project-filter="${key}">${values[0]}</button>`).join('')}</div>
            </div><div class="project-books"></div>`;
        const ready = showFeature(projects.find(p => p.id === selected) || primary, restore.number);
        renderList();
        // Only refresh at an actual transition, never poll while the tab is idle.
        const now = Date.now();
        const trigger = projects.flatMap(p => [p.due, p.queued]).map(Number).filter(t => t > now).sort((a, b) => a - b)[0];
        if (trigger && trigger - now < 2147480000) refreshTimer = setTimeout(() => {
            if (!active()) return;
            remember();
            void renderProfileCreatedNovels();
        }, trigger - now + 1000);
        if (Number.isFinite(restore.y)) {
            await ready;
            requestAnimationFrame(focusBack);
        }
    } catch (error) {
        if (!active()) return;
        console.warn('Ошибка загрузки проектов', error);
        body.innerHTML = '<div class="project-empty" role="alert"><p>Не удалось загрузить проекты.</p><button type="button" data-retry>Попробовать снова</button></div>';
    }
}

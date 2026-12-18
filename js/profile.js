/* ==========================================
   ЛОГОВО НОВЕЛЛ — ПРОФИЛЬ
   Профили, полки и общий доступ
   ========================================== */

console.log('📦 profile.js загружен');

const PROFILE_SHELF_SORT_FIELDS = Object.freeze({
    added: { label: 'Добавлено на полку', short: 'Добавление', order: 'desc' },
    chapters: { label: 'Обновление', short: 'Обновление', order: 'desc' },
    read: { label: 'Последнее чтение', short: 'Чтение', order: 'desc' },
    title: { label: 'Название', short: 'Название', order: 'asc' }
});
const PROFILE_SHELF_DEFAULT_SORT = 'added_desc';

function readProfileShelfSort(value) {
    const [field, order, extra] = String(value ?? '').split('_');
    return extra === undefined && Object.hasOwn(PROFILE_SHELF_SORT_FIELDS, field) && ['asc', 'desc'].includes(order)
        ? { field, order } : { field: 'added', order: 'desc' };
}

function getNextProfileShelfSort(value, field) {
    const config = Object.hasOwn(PROFILE_SHELF_SORT_FIELDS, field) && PROFILE_SHELF_SORT_FIELDS[field];
    if (!config) return null;
    const active = readProfileShelfSort(value);
    const order = active.field === field ? (active.order === 'asc' ? 'desc' : 'asc') : config.order;
    return field + '_' + order;
}

function profileShelfSortDirection(field, order) {
    if (field === 'title') return order === 'asc' ? 'А → Я' : 'Я → А';
    return order === 'desc' ? 'Сначала новые' : 'Сначала старые';
}

function loadProfileShelfSort() {
    try {
        const { field, order } = readProfileShelfSort(localStorage.getItem(getProfileStorageKey('shelf_sort')));
        return field + '_' + order;
    } catch {
        return PROFILE_SHELF_DEFAULT_SORT;
    }
}

const PROFILE_SHELF_VIEWS = new Set(['grid', 'list']);
const PROFILE_SHELF_WIDTH_DEFAULT = 180;
const PROFILE_SHELF_WIDTH_MIN = 64;
const PROFILE_SHELF_WIDTH_MAX = 320;
let activeProfileShelfType = 'all';
let activeProfileShelfSort = PROFILE_SHELF_DEFAULT_SORT;
let activeProfileShelfView = 'grid';
let profileShelfLists = {};
let profileHeroInteractionCleanup = null;
let profileShelfSearch = '';
let profileLibraryRequest = 0;
let profileHeroTransition = null;
let profileShelfWidthRevision = 0;
let profileScrollSpace = null;

function getProfileStorageKey(name) {
    return `profile_${STATE.currentUser?.user_id ?? 'guest'}_${name}`;
}

function renderProfileAvatarMarkup(url, alt = 'Аватар') {
    if (!url || url === 'null' || url === 'undefined') return renderAvatarFallbackStamp();
    return `<img src="${escapeHtml(url).replaceAll('"', '&quot;')}" alt="${escapeHtml(alt).replaceAll('"', '&quot;')}" class="profile-avatar-image" onerror="this.hidden=true; this.nextElementSibling.hidden=false;">${renderAvatarFallbackStamp({ hidden: true })}`;
}

function formatProfileDays(days) {
    const remainder100 = days % 100;
    const remainder10 = days % 10;
    if (remainder100 >= 11 && remainder100 <= 14) return `${days} дней`;
    if (remainder10 === 1) return `${days} день`;
    if (remainder10 >= 2 && remainder10 <= 4) return `${days} дня`;
    return `${days} дней`;
}

function updateProfilePresence(isOnline) {
    const presence = document.getElementById('profile-presence');
    if (!presence) return;
    const avatarPanel = presence.closest('.profile-avatar-panel');
    const label = presence.querySelector('.profile-presence-label');
    presence.classList.toggle('is-online', Boolean(isOnline));
    presence.classList.toggle('is-offline', !isOnline);
    avatarPanel?.classList.toggle('is-online', Boolean(isOnline));
    avatarPanel?.classList.toggle('is-offline', !isOnline);
    if (label) label.textContent = isOnline ? 'В сети' : 'Не в сети';
}

function updateProfileHeroDetails(user) {
    const bio = document.getElementById('profile-bio');
    if (bio) {
        const bioText = bio.querySelector('.profile-bio-text');
        if (bioText) {
            bioText.textContent = user.bio?.trim() || '';
        }
        bio.classList.toggle('is-empty', !user.bio?.trim());
        bio.hidden = !user.bio?.trim();
    }

    const membership = document.getElementById('profile-membership');
    if (membership) {
        const registeredAt = user.created_at ? new Date(user.created_at) : null;
        const hasValidDate = registeredAt && !Number.isNaN(registeredAt.getTime());
        membership.hidden = !hasValidDate;
        if (hasValidDate) {
            const registrationDate = registeredAt.toLocaleDateString('ru-RU', {
                day: 'numeric',
                month: 'long',
                year: 'numeric'
            });
            const registeredDay = Date.UTC(registeredAt.getFullYear(), registeredAt.getMonth(), registeredAt.getDate());
            const today = new Date();
            const currentDay = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
            const daysInLair = Math.max(1, Math.floor((currentDay - registeredDay) / 86400000) + 1);
            membership.innerHTML = `<span class="profile-membership-date">С нами с ${escapeHtml(registrationDate)}</span> <span class="profile-membership-days">· ${escapeHtml(formatProfileDays(daysInLair))}</span>`;
        }
    }

    const isOwnVisibleProfile = String(user.user_id) === String(STATE.currentUser?.user_id)
        && document.visibilityState === 'visible';
    updateProfilePresence(isOwnVisibleProfile || Boolean(user.is_online));
}

function getProfileScrollContainer(hero) {
    for (let element = hero.parentElement; element && element !== document.documentElement; element = element.parentElement) {
        if (['auto', 'scroll'].includes(getComputedStyle(element).overflowY) &&
            (element.scrollHeight > element.clientHeight + 1 || element.scrollTop > 0 || element === document.body)) return element;
    }
    return document.scrollingElement || document.documentElement;
}

function getProfileScrollTop(hero) {
    const container = getProfileScrollContainer(hero);
    return container === document.documentElement ? window.scrollY : container.scrollTop;
}

function clearProfileScrollSpace() {
    if (!profileScrollSpace) return;
    const { page, originalMinHeight, onScroll, target, releaseAnimation } = profileScrollSpace;
    releaseAnimation?.cancel();
    page.style.minHeight = originalMinHeight;
    target.removeEventListener('scroll', onScroll);
    profileScrollSpace = null;
}

function reserveProfileScrollSpace(hero) {
    const page = hero.closest?.('.profile-page');
    if (!page) return () => {};
    if (profileScrollSpace && profileScrollSpace.page !== page) clearProfileScrollSpace();
    const scrollContainer = getProfileScrollContainer(hero);
    const scrollTarget = scrollContainer === document.documentElement ? window : scrollContainer;
    const scrollTop = scrollTarget === window ? window.scrollY : scrollContainer.scrollTop;
    // Вверху страницы подвал следует за изменением высоты самой карточки.
    // Фиксация высоты здесь задерживала его до последнего кадра анимации.
    if (!profileScrollSpace && scrollTop <= 2) return () => {};
    if (!profileScrollSpace) {
        const container = getProfileScrollContainer(hero);
        const target = container === document.documentElement ? window : container;
        const pageHeight = page.getBoundingClientRect().height;
        const outsideHeight = container.scrollHeight - pageHeight;
        const state = { page, originalMinHeight: page.style.minHeight, outsideHeight, target, animating: true, pending: 0, onScroll: null };
        state.onScroll = () => {
            const scrollTop = target === window ? window.scrollY : container.scrollTop;
            if (!page.isConnected || scrollTop <= 2) { clearProfileScrollSpace(); return; }
            if (state.animating) return;
            state.releaseAnimation?.cancel();
            state.releaseAnimation = null;
            // Оставляем только место, нужное для текущей прокрутки. При движении
            // вверх оно уменьшается; вниз пустое пространство не наращивается.
            const viewportHeight = target === window ? window.innerHeight : container.clientHeight;
            const needed = Math.max(0, scrollTop + viewportHeight - state.outsideHeight);
            page.style.minHeight = `${needed}px`;
        };
        profileScrollSpace = state;
        target.addEventListener('scroll', state.onScroll, { passive: true });
    }
    const state = profileScrollSpace;
    state.releaseAnimation?.cancel();
    state.releaseAnimation = null;
    state.pending++;
    state.animating = true;
    page.style.minHeight = `${page.getBoundingClientRect().height}px`;
    return () => {
        if (profileScrollSpace !== state) return;
        state.pending--;
        state.animating = state.pending > 0;
        if (!state.animating) {
            const previousHeight = page.getBoundingClientRect().height;
            state.onScroll();
            if (profileScrollSpace !== state || typeof page.animate !== 'function' ||
                window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            const nextHeight = page.getBoundingClientRect().height;
            if (previousHeight <= nextHeight + 1) return;
            const animation = page.animate([{ minHeight: `${previousHeight}px` }, { minHeight: `${nextHeight}px` }], {
                duration: 320, easing: 'cubic-bezier(.22,.72,.18,1)'
            });
            state.releaseAnimation = animation;
            animation.finished.catch(() => {}).then(() => {
                if (state.releaseAnimation === animation) state.releaseAnimation = null;
            });
        }
    };
}

async function setProfileHeroExpanded(expanded) {
    const hero = document.getElementById('profile-hero');
    const button = document.getElementById('profile-hero-toggle');
    if (!hero || !button) return;
    if (profileHeroTransition?.hero === hero) {
        profileHeroTransition.desired = expanded;
        return profileHeroTransition.promise;
    }
    if (hero.classList.contains('is-expanded') === expanded) return;
    const state = { hero, desired: expanded, animations: [], promise: null };
    profileHeroTransition = state;
    const finishScrollSpace = reserveProfileScrollSpace(hero);
    const updateState = () => {
        hero.classList.toggle('is-expanded', expanded);
        button.setAttribute('aria-expanded', String(expanded));
        button.setAttribute('aria-label', expanded ? 'Свернуть профиль' : 'Развернуть профиль');
        button.removeAttribute('title');
    };
    state.promise = (async () => {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || typeof hero.animate !== 'function') {
            hero.classList.add('is-layout-measuring');
            updateState();
            hero.getBoundingClientRect();
            hero.classList.remove('is-layout-measuring');
            return;
        }
        const frame = hero.querySelector('.profile-avatar-frame');
        if (!frame) { updateState(); return; }
        const info = hero.querySelectorAll('.profile-info')[0];
        const infoParts = [...hero.querySelectorAll('.profile-identity-line, .profile-role-badge, .profile-bio')];
        const texts = [...hero.querySelectorAll('.profile-info, .profile-meta, .profile-presence'), ...infoParts];
        const visible = elements => elements.filter(element => getComputedStyle(element).visibility !== 'hidden' && element.getBoundingClientRect().height > 0);
        const startHero = hero.getBoundingClientRect();
        const startAvatar = frame.getBoundingClientRect();
        const flight = frame.cloneNode(true);
        flight.classList.add('profile-avatar-flight');
        flight.classList.toggle('is-online', frame.closest('.profile-avatar-panel')?.classList.contains('is-online'));
        flight.setAttribute('aria-hidden', 'true');
        flight.inert = true;
        const sourceStyle = getComputedStyle(frame.querySelector('.profile-avatar-display'));
        const sourceDisplayStyle = { borderWidth: sourceStyle.borderWidth, boxShadow: sourceStyle.boxShadow };
        const flightDisplay = flight.querySelector('.profile-avatar-display');
        flightDisplay.style.borderWidth = sourceDisplayStyle.borderWidth;
        flightDisplay.style.boxShadow = sourceDisplayStyle.boxShadow;
        flight.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
        const relative = rect => ({ left: rect.left - startHero.left - hero.clientLeft, top: rect.top - startHero.top - hero.clientTop, width: rect.width, height: rect.height });
        const start = relative(startAvatar);
        Object.assign(flight.style, Object.fromEntries(Object.entries(start).map(([key, value]) => [key, value + 'px'])));
        hero.classList.add('is-layout-measuring');
        hero.append(flight);
        frame.style.visibility = 'hidden';
        button.setAttribute('aria-busy', 'true');
        const duration = 260;
        const revealDuration = 100;
        const play = (element, keyframes, length, delay = 0) => {
            const animation = element.animate(keyframes, { duration: length, delay, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'both' });
            state.animations.push(animation);
            return animation.finished;
        };
        let settleTimer;
        try {
            // Фиксируем новое состояние по клику, не дожидаясь первого кадра анимации.
            texts.forEach(element => { element.style.opacity = '0'; });
            updateState();
            const endHeight = hero.getBoundingClientRect().height;
            const end = relative(frame.getBoundingClientRect());
            const rows = getComputedStyle(hero).gridTemplateRows;
            hero.style.gridTemplateRows = rows;
            hero.style.height = startHero.height + 'px';
            hero.classList.add('is-hero-animating');
            const scale = end.width / start.width;
            if (!Number.isFinite(scale) || scale <= 0 || !start.height || !end.height) return;
            const motions = [
                play(hero, [{ height: startHero.height + 'px' }, { height: endHeight + 'px' }], duration),
                play(flight, [
                    { transform: 'translate(0, 0) scale(1, 1)' },
                    { transform: `translate(${end.left - start.left}px, ${end.top - start.top}px) scale(${scale}, ${end.height / start.height})` }
                ], duration)
            ];
            const dot = flight.querySelector('.profile-presence-dot');
            if (dot) motions.push(play(dot, [{ transform: 'scale(1)' }, { transform: `scale(${1 / scale})` }], duration));
            const finalBorder = parseFloat(getComputedStyle(frame.querySelector('.profile-avatar-display')).borderWidth);
            motions.push(play(flightDisplay, [{ borderWidth: sourceDisplayStyle.borderWidth }, { borderWidth: (finalBorder / scale) + 'px' }], duration));
            // Текст не перекрывает аватар; браузер запускает проявление сам, без ожидания в JS.
            const contentsInfo = info && getComputedStyle(info).display === 'contents';
            const revealTexts = texts.filter(element => contentsInfo ? element !== info : !infoParts.includes(element));
            visible(revealTexts).forEach(element => motions.push(play(element, [{ opacity: 0 }, { opacity: 1 }], revealDuration, duration)));
            if (!contentsInfo) infoParts.forEach(element => element.style.removeProperty('opacity'));
            // Если браузер задержит finished, не оставляем карточку и кнопку в промежуточном состоянии.
            const settle = new Promise(resolve => { settleTimer = setTimeout(resolve, duration + revealDuration + 90); });
            await Promise.race([Promise.all(motions), settle]);
        } finally {
            clearTimeout(settleTimer);
            state.animations.forEach(animation => animation.cancel());
            flight.remove();
            frame.style.removeProperty('visibility');
            texts.forEach(element => element.style.removeProperty('opacity'));
            hero.style.removeProperty('height');
            hero.style.removeProperty('grid-template-rows');
            hero.classList.remove('is-hero-animating', 'is-layout-measuring');
            button.removeAttribute('aria-busy');
        }
    })();
    try { await state.promise; }
    catch (error) { console.warn('Не удалось завершить анимацию профиля:', error); updateState(); }
    finally {
        finishScrollSpace();
        if (profileHeroTransition === state) {
            profileHeroTransition = null;
            if (hero.isConnected && document.getElementById('profile-hero') === hero && state.desired !== expanded) {
                await setProfileHeroExpanded(state.desired);
            }
        }
    }
}

function toggleProfileHero() {
    const hero = document.getElementById('profile-hero');
    if (!hero) return;
    const desired = profileHeroTransition?.hero === hero ? profileHeroTransition.desired : hero.classList.contains('is-expanded');
    void setProfileHeroExpanded(!desired);
}

function setupProfileHeroAutoCollapse() {
    if (profileHeroInteractionCleanup) profileHeroInteractionCleanup();
    const hero = document.getElementById('profile-hero');
    if (!hero) return;

    let touchStartY = null;
    let touchStartX = null;
    const page = hero.closest('.profile-page');
    let wheel = null;
    let wheelResetTimer;
    let wheelAnchor = null;

    const isExpanded = () => profileHeroTransition?.hero === hero
        ? profileHeroTransition.desired : hero.classList.contains('is-expanded');

    const applyGestureState = expanded => {
        if (isExpanded() !== expanded) void setProfileHeroExpanded(expanded);
    };

    const isAtWheelAnchor = event => wheelAnchor &&
        Math.abs(event.clientX - wheelAnchor.x) <= 1 && Math.abs(event.clientY - wheelAnchor.y) <= 1;

    const clearMovedWheelAnchor = event => {
        if (!wheelAnchor || isAtWheelAnchor(event)) return;
        wheelAnchor = null;
        wheel = null;
        clearTimeout(wheelResetTimer);
    };

    const handleWheel = event => {
        if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
            event.target.closest?.('input, textarea, select, [contenteditable], .modal, [role="dialog"]') ||
            !event.deltaY || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
        clearMovedWheelAnchor(event);
        const sign = Math.sign(event.deltaY);
        const sameDirection = wheel?.sign === sign;
        if (!sameDirection || !wheel.handled) {
            const expanded = isExpanded();
            const shouldCollapse = expanded && sign > 0 && hero.contains(event.target);
            const shouldExpand = !expanded && sign < 0 && getProfileScrollTop(hero) <= 12 &&
                (hero.contains(event.target) || (isAtWheelAnchor(event) && page?.contains(event.target)));
            if (!shouldCollapse && !shouldExpand) return;
        }

        if (!sameDirection) wheel = { sign, distance: 0, handled: false };
        if (event.cancelable) event.preventDefault();
        event.stopPropagation();
        clearTimeout(wheelResetTimer);
        wheelResetTimer = setTimeout(() => { wheel = null; }, 160);
        if (wheel.handled) return;

        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
        wheel.distance += Math.abs(event.deltaY) * unit;
        if (wheel.distance < (sign > 0 ? 52 : 68)) return;
        wheel.handled = true;
        // Указатель может оказаться под карточкой после её сворачивания.
        if (sign > 0) wheelAnchor = { x: event.clientX, y: event.clientY };
        applyGestureState(sign < 0);
    };

    const handleTouchStart = event => {
        if (event.touches.length !== 1 || event.target.closest('button, a, input, textarea, select, .profile-bio')) {
            touchStartY = null;
            return;
        }
        touchStartY = event.touches[0]?.clientY ?? null;
        touchStartX = event.touches[0]?.clientX ?? null;
    };

    const handleTouchMove = event => {
        if (touchStartY === null) return;
        const currentY = event.touches[0]?.clientY ?? touchStartY;
        const distance = currentY - touchStartY;
        const dx = (event.touches[0]?.clientX ?? touchStartX) - touchStartX;
        if (event.touches.length !== 1 || Math.abs(dx) > Math.abs(distance) * 1.6 && Math.abs(dx) > 14) {
            touchStartY = null;
            return;
        }
        const hero = document.getElementById('profile-hero');
        if (!hero) return;
        const shouldCollapse = isExpanded() && distance < -4;
        const shouldExpand = !isExpanded() && getProfileScrollTop(hero) <= 12 && distance > 4;
        if (shouldCollapse || shouldExpand) event.preventDefault();
    };

    const handleTouchEnd = event => {
        if (touchStartY === null) return;
        const touchEndY = event.changedTouches[0]?.clientY ?? touchStartY;
        const distance = touchEndY - touchStartY;
        touchStartY = null;
        if (distance < -36) {
            applyGestureState(false);
        } else if (distance > 36 && getProfileScrollTop(hero) <= 12) {
            applyGestureState(true);
        }
    };

    document.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    document.addEventListener('pointermove', clearMovedWheelAnchor, { passive: true, capture: true });
    hero.addEventListener('touchstart', handleTouchStart, { passive: true });
    hero.addEventListener('touchmove', handleTouchMove, { passive: false });
    hero.addEventListener('touchend', handleTouchEnd, { passive: true });
    const handleTouchCancel = () => { touchStartY = null; touchStartX = null; };
    hero.addEventListener('touchcancel', handleTouchCancel, { passive: true });
    profileHeroInteractionCleanup = () => {
        clearTimeout(wheelResetTimer);
        document.removeEventListener('wheel', handleWheel, true);
        document.removeEventListener('pointermove', clearMovedWheelAnchor, true);
        hero.removeEventListener('touchstart', handleTouchStart);
        hero.removeEventListener('touchmove', handleTouchMove);
        hero.removeEventListener('touchend', handleTouchEnd);
        hero.removeEventListener('touchcancel', handleTouchCancel);
        profileHeroInteractionCleanup = null;
    };
}

function renderPublicProfileNavigation() {
    return `
        <div class="public-profile-nav">
            ${getBreadcrumbs('creator')}
            <button type="button" class="profile-icon-action" onclick="goBackInHistory()" aria-label="Назад" title="Назад">
                ${renderUiIcon('arrow-left')}
            </button>
        </div>
    `;
}

function showCreatorProfileStartup(container) {
    if (container.querySelector('.public-profile-startup')) return;
    container.innerHTML = `
        <div class="page-content public-profile-page public-profile-startup">
            <span class="visually-hidden" role="status">Загрузка профиля</span>
            ${renderPublicProfileNavigation()}
            <div class="public-profile-identity" aria-hidden="true">
                <div class="skeleton public-profile-avatar"></div>
                <div class="public-profile-description">
                    <span class="skeleton profile-loading-name"></span>
                    <span class="skeleton profile-loading-role"></span>
                </div>
            </div>
            <div class="public-profile-library" aria-hidden="true">
                <div class="public-profile-library-heading"><span class="skeleton profile-loading-role"></span></div>
                <div class="novels-grid">
                    ${Array.from({ length: 4 }, renderShelfSkeletonCard).join('')}
                </div>
            </div>
        </div>
    `;
}

async function renderCreatorPage(creatorId) {
    const container = document.getElementById('page-content-container');
    if (!container) return;
    showCreatorProfileStartup(container);

    try {
        const response = await apiRequest('getUserPublicProfile', { userId: creatorId }, true);
        if (!response.success) throw new Error(response.error);

        const { user, novels } = response;
        const visibleNovels = novels.filter(novel => !novel.deleted_at && !novel.is_deleted);
        const username = String(user.username || '').trim() || 'Пользователь';
        const name = escapeHtml(username);
        const initials = escapeHtml(Array.from(username)[0].toUpperCase());
        const avatarUrl = user.avatar_url && !['null', 'undefined'].includes(user.avatar_url)
            ? escapeHtml(user.avatar_url).replaceAll('"', '&quot;') : '';
        const bio = user.bio?.trim();
        const presence = user.is_online ? 'В сети' : ({
            recent: 'Последний визит недавно',
            hours: 'Последний визит несколько часов назад',
            days: 'Последний визит несколько дней назад',
            older: 'Последний визит больше недели назад'
        })[user.last_seen_period];
        setPageTitle(username);

        container.innerHTML = `
            <div class="page-content public-profile-page">
                ${renderPublicProfileNavigation()}
                <section class="public-profile-identity" aria-labelledby="public-profile-title">
                    <div class="public-profile-avatar" aria-hidden="true">
                        ${avatarUrl ? `<img src="${avatarUrl}" alt="" onerror="this.hidden=true; this.nextElementSibling.hidden=false;">` : ''}
                        <span${avatarUrl ? ' hidden' : ''}>${initials}</span>
                    </div>
                    <div class="public-profile-description">
                        <h1 id="public-profile-title">${name}</h1>
                        ${presence ? `<p class="public-profile-presence${user.is_online ? ' is-online' : ''}">${presence}</p>` : ''}
                    </div>
                    ${bio ? `<p class="public-profile-bio">${escapeHtml(bio)}</p>` : ''}
                </section>
                <section class="public-profile-library" aria-labelledby="public-profile-library-title">
                    <div class="public-profile-library-heading">
                        <h2 id="public-profile-library-title">Новеллы</h2>
                        ${visibleNovels.length ? `<span>${visibleNovels.length}</span>` : ''}
                    </div>
                    ${visibleNovels.length ? renderNovelCollection(visibleNovels) : '<p class="public-profile-empty">Пока нет доступных новелл</p>'}
                </section>
            </div>
        `;
    } catch (error) {
        renderReadingError(container, { title: 'Не удалось открыть профиль', description: error.message, illustrate: false });
    }
}

function updateAllAvatars(avatarUrl) {
    // Если аватарки нет, используем стандартную или генерируем красивую с инициалами
    const defaultAvatarUrl = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="%23ccc"/><text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" font-size="40" fill="%23fff">?</text></svg>';
    
    // Проверяем, что ссылка действительно есть и она не равна строкам "null" или "undefined"
    const finalUrl = (avatarUrl && avatarUrl !== 'null' && avatarUrl !== 'undefined') 
        ? avatarUrl 
        : defaultAvatarUrl;

    // Находим элементы (проверь, чтобы ID совпадали с твоими в index.html)
    const headerAvatar = document.getElementById('header-avatar'); // ID картинки в хедере
    const profileAvatar = document.getElementById('profile-avatar'); // ID картинки в профиле

    if (headerAvatar) headerAvatar.src = finalUrl;
    if (profileAvatar) profileAvatar.src = finalUrl;
}

function renderProfileShelvesSkeleton(view) {
    const localShelfWidth = clampProfileShelfWidth(localStorage.getItem(getProfileStorageKey('shelf_nav_width')));
    const placement = getProfileShelfPlacement();
    const isCompactShelfNav = placement === 'side' && localShelfWidth <= 104;
    const gridClass = getNovelGridClassName('shelves-content', view);

    return `
        <section class="profile-shelves profile-shelves-skeleton" aria-hidden="true">
            <div class="shelves-layout ${isCompactShelfNav ? 'is-compact' : ''}" data-placement="${placement}" style="--shelf-nav-width: ${localShelfWidth}px">
                <nav class="shelves-nav"><div class="shelf-nav-items">
                    ${Array.from({ length: Object.keys(READING_SHELF_TYPES).length }, () => `
                        <div class="shelf-nav-btn">
                            <span class="shelf-nav-icon skeleton skeleton-shelf-icon"></span>
                            <span class="shelf-nav-label skeleton skeleton-shelf-label"></span>
                            <span class="shelf-count skeleton skeleton-shelf-count"></span>
                        </div>
                    `).join('')}
                </div></nav>
                <div class="shelves-resizer"></div>
                <div class="shelves-main">
                    <div class="shelves-content-tools">
                        <span class="skeleton profile-loading-crumb"></span>
                        <div class="profile-shelf-tools">
                            <span class="skeleton profile-shelf-search"></span>
                            <span class="skeleton profile-library-control"></span><span class="skeleton profile-library-control"></span>
                        </div>
                    </div>
                    <div class="${gridClass}">
                        ${Array(6).fill(null).map(() => renderShelfSkeletonCard(view)).join('')}
                    </div>
                </div>
            </div>
        </section>
    `;
}

function renderProfileTabSkeleton(tab) {
    if (tab === 'requests') return profileRequestSkeleton();
    if (tab === "created") return projectLoadingMarkup();
    const savedView = localStorage.getItem(getProfileStorageKey("shelf_view"));
    return renderProfileShelvesSkeleton(PROFILE_SHELF_VIEWS.has(savedView) ? savedView : "grid");
}

function showProfileStartup(container, tab) {
    if (container.querySelector(".profile-startup")) return;
    container.innerHTML = `<div class="page-content profile-page profile-startup">
        <span class="visually-hidden" role="status">Загрузка профиля</span>
        <div aria-hidden="true">
            <div class="page-header profile-page-header">
                <span class="skeleton profile-loading-crumb"></span>
                <div class="profile-header-actions"><span class="skeleton profile-icon-action"></span><span class="skeleton profile-icon-action"></span></div>
            </div>
            <div class="profile-header profile-hero">
                <div class="profile-avatar-panel"><span class="skeleton profile-avatar-display"></span></div>
                <div class="profile-info"><span class="skeleton profile-loading-name"></span><span class="skeleton profile-loading-role"></span></div>
            </div>
            <div class="profile-library-bar">
                <div class="tabs"><span class="tab-btn"><span class="skeleton profile-loading-tab"></span></span><span class="tab-btn"><span class="skeleton profile-loading-tab is-wide"></span></span><span class="tab-btn"><span class="skeleton profile-loading-tab"></span></span></div>

            </div>
            ${renderProfileTabSkeleton(tab)}
        </div>
    </div>`;
}

async function renderProfilePage(tab) {
    const container = document.getElementById('page-content-container');
    if (!container) return;
    if (!STATE.currentUser) {
        container.innerHTML = `<div class="page-content profile-page"><p>Загрузка данных пользователя...</p></div>`;
        return;
    }

    document.body.classList.add('profile-page-open');
    const canCreate = ['creator', 'admin', 'owner'].includes(STATE.currentUser.role) || checkUserPermission('create');
    const showCreated = tab === 'created';
    const showRequests = tab === 'requests';
    profileShelfSearch = '';
    activeProfileShelfType = 'all';
    const breadcrumbs = getBreadcrumbs('profile');
    activeProfileShelfSort = loadProfileShelfSort();
    const savedView = localStorage.getItem(getProfileStorageKey('shelf_view'));
    activeProfileShelfView = PROFILE_SHELF_VIEWS.has(savedView) ? savedView : 'grid';

    const avatarContent = renderProfileAvatarMarkup(STATE.currentUser.avatar_url);

    const createdNovelsTabHtml = `<button class="tab-btn${showCreated ? ' active' : ''}" data-project-tab
        ${canCreate || showCreated ? '' : 'hidden'} aria-label="Проекты" onclick="switchProfileTab(this, 'created')">${renderUiIcon('edit')}<span>Проекты</span></button>`;

    const novelsContainerHTML = `
        <div class="profile-library-bar">
            <div class="tabs">
                <button class="tab-btn${showCreated || showRequests ? '' : ' active'}" aria-label="Полки" onclick="switchProfileTab(this, 'shelves')">${renderUiIcon('shelf')}<span>Полки</span></button>
                ${createdNovelsTabHtml}
                <button class="tab-btn${showRequests ? ' active' : ''}" aria-label="Заявки" onclick="switchProfileTab(this, 'requests')">${renderUiIcon('file-text')}<span>Заявки</span></button>
            </div>
        </div>
        <div class="reading-lists-container"></div>
    `;

    container.innerHTML = `
        <div class="page-content profile-page">
            <div class="page-header profile-page-header">
                 ${breadcrumbs}
                 <div class="profile-header-actions">
                     <button class="profile-icon-action" type="button" onclick="navigateTo('profile-settings')" aria-label="Настройки профиля">
                         ${renderUiIcon('sliders')}
                     </button>
                     <button class="profile-icon-action profile-logout-action" type="button" onclick="handleLogout()" aria-label="Выйти из аккаунта">
                         ${renderUiIcon('logout')}
                     </button>
                 </div>
            </div>
            <section class="profile-header profile-hero" id="profile-hero" aria-labelledby="profile-title">
                <div class="profile-hero-decoration" aria-hidden="true">${renderUiIcon('book-open')}</div>
                <div class="profile-avatar-panel">
                    <span class="profile-field-label">Аватар</span>
                    <div class="profile-avatar-frame">
                        <div class="profile-avatar-display">
                             ${avatarContent}
                        </div>
                        <span class="profile-presence-dot" aria-hidden="true"></span>
                    </div>
                    <p class="profile-presence is-online" id="profile-presence" role="status">
                        <span class="profile-presence-label">В сети</span>
                    </p>
                </div>
                <div class="profile-info">
                    <div class="profile-identity-line">
                        <div class="profile-name-block">
                            <h1 class="profile-username" id="profile-title">${escapeHtml(STATE.currentUser.username)}</h1>
                        </div>
                        <span class="profile-user-id profile-user-id-compact">ID ${STATE.currentUser.user_id}</span>
                    </div>
                    <p class="profile-role-badge">
                        <span class="profile-field-label">Роль</span>
                        <span>${escapeHtml(getDisplayRoleName(STATE.currentUser.role))}</span>
                    </p>
                    <p class="profile-bio" id="profile-bio">
                        <span class="profile-bio-text"></span>
                    </p>
                </div>
                <div class="profile-meta">
                    <span class="profile-user-id profile-user-id-expanded">ID ${STATE.currentUser.user_id}</span>
                    <p class="profile-membership" id="profile-membership" hidden></p>
                </div>
                <button class="profile-hero-toggle" id="profile-hero-toggle" type="button" onclick="toggleProfileHero()" aria-expanded="false" aria-controls="profile-bio" aria-label="Развернуть профиль">
                    ${renderUiIcon('chevron-down')}
                </button>
            </section>
            ${novelsContainerHTML}
        </div>
    `;

    updateProfileHeroDetails(STATE.currentUser);
    setupProfileHeroAutoCollapse();
    setupAdminOverviewHints(container.querySelector('.profile-page'), 'profile-control-hint', {
        hoverDelay: 1000, focusDelay: 1000, closeOnLeave: true
    });
    const renderedHero = document.getElementById('profile-hero');
    if (!canCreate && !showCreated) {
        const tabButton = container.querySelector('[data-project-tab]');
        apiRequest('getProfileProjects', { scope: 'available' }).then(result => {
            if (tabButton?.isConnected && result.available) tabButton.hidden = false;
        }).catch(error => console.warn('Не удалось проверить доступ к проектам', error));
    }
    const profileRequest = apiRequest('getUserPublicProfile', {
        userId: STATE.currentUser.user_id
    }, true).then(response => {
        if (!response.success || !response.user || document.getElementById('profile-hero') !== renderedHero) return;
        Object.assign(STATE.currentUser, {
            bio: response.user.bio || '',
            created_at: response.user.created_at || null,
            is_online: Boolean(response.user.is_online)
        });
        localStorage.setItem('currentUser', JSON.stringify(STATE.currentUser));
        updateProfileHeroDetails(STATE.currentUser);
    }).catch(error => console.warn('Не удалось обновить сведения профиля:', error));

    await Promise.all([showRequests ? renderProfileSubmissions() : showCreated ? renderProfileCreatedNovels() : loadAndRenderReadingLists(), profileRequest]);
}

function renderAvatarFallbackSetting() {
    const currentMode = getAvatarFallbackMode();
    const formats = [['initials', 'Инициалы'], ['silhouette', 'Силуэт']];
    return `<fieldset class="profile-avatar-fallback-setting" aria-describedby="avatar-fallback-help">
        <legend>Если нет фото</legend>
        <div class="profile-avatar-fallback-options">
            ${formats.map(([mode, label]) => `<label class="profile-avatar-fallback-option">
                <input type="radio" name="avatar-fallback" value="${mode}" ${mode === currentMode ? 'checked' : ''}
                    onchange="setProfileAvatarFallbackMode(this.value)">
                ${renderAvatarFallbackStamp({ mode })}
                <span>${label}</span>
            </label>`).join('')}
        </div>
        <p class="form-help" id="avatar-fallback-help">Фото останется на месте. Выбор запоминается в этом браузере.</p>
        <p class="visually-hidden" id="avatar-fallback-status" role="status"></p>
    </fieldset>`;
}

function setProfileAvatarFallbackMode(mode) {
    const key = getAvatarFallbackStorageKey();
    if (!key || !['initials', 'silhouette'].includes(mode)) return;
    const status = document.getElementById('avatar-fallback-status');
    try {
        localStorage.setItem(key, mode);
    } catch {
        const previous = document.querySelector(`input[name="avatar-fallback"][value="${getAvatarFallbackMode()}"]`);
        if (previous) previous.checked = true;
        if (status) status.textContent = 'Не удалось сохранить настройку';
        showToast('Не удалось сохранить настройку', 'error');
        return;
    }
    const headerButton = document.getElementById('profile-btn');
    if (headerButton?.querySelector('[data-avatar-fallback]')) renderHeaderAvatarFallback(headerButton);
    const placeholder = document.querySelector('#profile-avatar-preview > [data-avatar-fallback]');
    if (placeholder) placeholder.outerHTML = renderAvatarFallbackStamp({ mode, hidden: placeholder.hidden });
    if (status) status.textContent = mode === 'silhouette' ? 'Выбран силуэт' : 'Выбраны инициалы';
}

async function renderProfileSettingsPage() {
    if (profileHeroInteractionCleanup) profileHeroInteractionCleanup();
    const container = document.getElementById('page-content-container');
    if (!container || !STATE.currentUser) {
        navigateTo('catalog'); // Перенаправляем, если нет пользователя
        return;
    }

    const requestedTab = new URLSearchParams(window.location.search).get('tab');
    const initialTab = ['notifications', 'account', 'appearance', 'catalog'].includes(requestedTab) ? requestedTab : 'edit-profile';

    // Хлебные крошки для настроек
    const breadcrumbs = getBreadcrumbs('profile-settings'); // Нужно будет добавить case в getBreadcrumbs

    container.innerHTML = `
        <div class="page-content settings-page profile-settings-page">
            ${breadcrumbs}
            <div class="profile-settings-heading"><h1>Настройки профиля</h1></div>

            <div class="tabs settings-tabs">
                <button class="tab-btn ${initialTab === 'edit-profile' ? 'active' : ''}" onclick="switchSettingsTab(this, 'edit-profile')">Редактирование</button>
                <button class="tab-btn ${initialTab === 'appearance' ? 'active' : ''}" onclick="switchSettingsTab(this, 'appearance')">Вид профиля</button>
                <button class="tab-btn ${initialTab === 'catalog' ? 'active' : ''}" onclick="switchSettingsTab(this, 'catalog')">Каталог</button>
                <button class="tab-btn ${initialTab === 'account' ? 'active' : ''}" onclick="switchSettingsTab(this, 'account')">Аккаунт</button>
                <button class="tab-btn ${initialTab === 'notifications' ? 'active' : ''}" onclick="switchSettingsTab(this, 'notifications')">Уведомления</button>
                </div>

            <div class="settings-content-container">
                <div id="settings-tab-edit-profile" class="tab-content ${initialTab === 'edit-profile' ? 'active' : ''}">
                    <h3>Аватар</h3>
                    <div class="avatar-upload-section">
                        <div class="profile-avatar-container">
                             <div class="profile-avatar-display" id="profile-avatar-preview">
                                 </div>
                             <button type="button" onclick="document.getElementById('avatar-upload-input').click()" class="btn btn-secondary btn-sm change-avatar-btn" title="Изменить аватар" aria-label="Выбрать аватар">
                                 ${renderUiIcon('edit')}
                             </button>
                             <input type="file" id="avatar-upload-input" accept="image/jpeg,image/png,image/gif,image/webp" style="display: none;">
                             <button id="delete-avatar-btn" class="btn btn-danger btn-sm delete-avatar-btn" title="Удалить аватар" aria-label="Удалить аватар">
                                 ${renderUiIcon('trash')}
                             </button>
                        </div>
                        <div class="avatar-upload-controls">
                             <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('avatar-upload-input').click()">Выбрать изображение</button>
                             <small class="form-help">JPG, PNG, GIF или WebP · до 5 МБ</small>
                             <button id="upload-avatar-btn" class="btn btn-primary btn-sm upload-avatar-btn" style="display: none;">
                                 Сохранить аватар
                             </button>
                             <small id="avatar-upload-hint" class="form-help"></small>
                        </div>
                      </div>
                      ${renderAvatarFallbackSetting()}
                      <hr class="section-divider">
                      <div class="profile-bio-settings">
                          <div>
                              <h3><label for="profile-bio-input">Описание профиля</label></h3>
                          </div>
                          <textarea id="profile-bio-input" class="form-input" maxlength="500" rows="4" placeholder="Описание (необязательно)">${escapeHtml(STATE.currentUser.bio || '')}</textarea>
                          <div class="profile-bio-settings-footer">
                              <small id="profile-bio-counter-label"><span id="profile-bio-counter">${String(STATE.currentUser.bio || '').length}</span> / 500</small>
                              <button id="save-profile-bio-btn" class="btn btn-primary btn-sm" type="button" onclick="saveProfileBio()">Сохранить описание</button>
                          </div>
                      </div>
                </div>

                <div id="settings-tab-appearance" class="tab-content ${initialTab === 'appearance' ? 'active' : ''}">
                    <fieldset class="profile-shelf-placement-setting">
                        <legend>Расположение кнопок полок</legend>
                        <div class="profile-placement-options">
                            <label class="profile-placement-option">
                                <input type="radio" name="shelf-placement" value="side" ${getProfileShelfPlacement() === 'side' ? 'checked' : ''} onclick="setProfileShelfPlacement(this.value)">
                                <span class="profile-placement-preview preview-side" aria-hidden="true"><i></i><i></i><i></i><b></b></span>
                                <span>Слева</span>
                            </label>
                            <label class="profile-placement-option">
                                <input type="radio" name="shelf-placement" value="top" ${getProfileShelfPlacement() === 'top' ? 'checked' : ''} onclick="setProfileShelfPlacement(this.value)">
                                <span class="profile-placement-preview preview-top" aria-hidden="true"><i></i><i></i><i></i><b></b></span>
                                <span>Сверху</span>
                            </label>
                        </div>
                        <p class="form-help">Выбранный режим действует на всех размерах экрана. Сохраняется для этого аккаунта в этом браузере.</p>
                        <p class="form-help" id="profile-placement-status" role="status"></p>
                    </fieldset>
                </div>
                <div id="settings-tab-catalog" class="tab-content ${initialTab === 'catalog' ? 'active' : ''}">
                    <div class="form-group">
                        <label for="catalog-loading-mode">Как показывать каталог</label>
                        <select id="catalog-loading-mode" class="form-select" onchange="setCatalogLoadingMode(this.value)">
                            <option value="infinite" ${getCatalogLoadingMode() === 'infinite' ? 'selected' : ''}>Бесконечная прокрутка</option>
                            <option value="pages" ${getCatalogLoadingMode() === 'pages' ? 'selected' : ''}>По страницам · 50 новелл</option>
                        </select>
                        <small class="form-help">Бесконечная прокрутка включена по умолчанию. Выбор сохраняется в этом браузере.</small>
                    </div>
                </div>
                <div id="settings-tab-account" class="tab-content ${initialTab === 'account' ? 'active' : ''}">
                     <h3>Ваш аккаунт</h3>
                     <dl class="profile-account-details"><div><dt>Имя</dt><dd>${escapeHtml(STATE.currentUser.username)}</dd></div><div><dt>Email</dt><dd id="profile-account-email-value">${escapeHtml(STATE.currentUser.email || 'Не указан')}</dd></div><div><dt>ID</dt><dd>${escapeHtml(String(STATE.currentUser.user_id))}</dd></div><div><dt>Роль</dt><dd>${escapeHtml(getDisplayRoleName(STATE.currentUser.role))}</dd></div></dl>
                      ${renderAccountConnectionsMarkup()}
                      <button class="btn btn-danger" onclick="handleLogout()">Выйти из аккаунта</button>
                      </div>
                <div id="settings-tab-notifications" class="tab-content ${initialTab === 'notifications' ? 'active' : ''}">
                    ${renderNotificationSettingsMarkup()}
                </div>
            </div>
        </div>
    `;

    // Заполняем блок аватара текущим значением
    const previewContainer = document.getElementById('profile-avatar-preview');
    const deleteBtn = document.getElementById('delete-avatar-btn');
    if (previewContainer && deleteBtn) {
        let avatarUrl = STATE.currentUser.avatar_url || null;
        if (avatarUrl && avatarUrl.includes('drive.google.com/thumbnail')) {
            avatarUrl += '&t=' + new Date().getTime(); // Добавляем cache-buster
        }
        const avatarContent = renderProfileAvatarMarkup(avatarUrl);
        previewContainer.innerHTML = avatarContent;
        deleteBtn.style.display = STATE.currentUser.avatar_url ? 'inline-flex' : 'none'; // Показываем/скрываем кнопку удаления
    }

    // Запускаем настройку загрузки аватара
    setupAvatarUpload();
    const bioInput = document.getElementById('profile-bio-input');
    bioInput?.addEventListener('input', () => {
        const counter = document.getElementById('profile-bio-counter');
        if (counter) counter.textContent = String(bioInput.value.length);
    });
    loadAccountConnections();
    if (initialTab === 'notifications') loadNotificationShelfSettings();
}

async function saveProfileBio() {
    const input = document.getElementById('profile-bio-input');
    const button = document.getElementById('save-profile-bio-btn');
    if (!input || !button) return;
    const originalLabel = button.textContent;
    button.disabled = true;
    button.textContent = 'Сохраняю…';
    try {
        const response = await apiPostRequest('updateProfileBio', { bio: input.value });
        if (!response.success) throw new Error(response.error || 'Не удалось сохранить описание');
        STATE.currentUser.bio = response.bio || '';
        input.value = STATE.currentUser.bio;
        const counter = document.getElementById('profile-bio-counter');
        if (counter) counter.textContent = String(input.value.length);
        localStorage.setItem('currentUser', JSON.stringify(STATE.currentUser));
        showToast('Описание профиля сохранено', 'success');
    } catch (error) {
        showToast(`Не удалось сохранить описание: ${error.message}`, 'error');
    } finally {
        button.disabled = false;
        button.textContent = originalLabel;
    }
}

function switchSettingsTab(button, tabName) {
    // Убираем active со всех кнопок
    document.querySelectorAll('.settings-tabs .tab-btn').forEach(btn => btn.classList.remove('active'));
    // Добавляем active нажатой кнопке
    button.classList.add('active');

    // Прячем все контенты вкладок
    document.querySelectorAll('.settings-content-container .tab-content').forEach(content => {
        content.classList.remove('active'); // Используем класс active
    });
    // Показываем нужный контент
    const activeContent = document.getElementById(`settings-tab-${tabName}`);
    if (activeContent) {
        activeContent.classList.add('active'); // Показываем через класс
    }
    if (tabName === 'notifications') loadNotificationShelfSettings();
}

function setupAvatarUpload() {
    const fileInput = document.getElementById('avatar-upload-input');
    const previewContainer = document.getElementById('profile-avatar-preview');
    const uploadBtn = document.getElementById('upload-avatar-btn');
    const deleteBtn = document.getElementById('delete-avatar-btn');
    const uploadHint = document.getElementById('avatar-upload-hint');

    if (!fileInput || !previewContainer || !uploadBtn || !deleteBtn) {
        console.warn("Элементы управления аватаром не найдены.");
        return;
    }

    let currentBase64 = null; // Храним Base64 для отправки
    let selectionVersion = 0;

    // Обработка выбора файла
    fileInput.addEventListener('change', async (event) => {
        const version = ++selectionVersion;
        const file = event.target.files[0];
        currentBase64 = null;
        uploadBtn.style.display = 'none';
        if (uploadHint) uploadHint.textContent = '';
        previewContainer.innerHTML = renderProfileAvatarMarkup(STATE.currentUser?.avatar_url);
        if (!file) {
            currentBase64 = null;
            uploadBtn.style.display = 'none'; // Прячем кнопку сохранения
            // Восстанавливаем текущий аватар или заглушку
            const currentAvatarUrl = STATE.currentUser?.avatar_url;
            previewContainer.innerHTML = renderProfileAvatarMarkup(currentAvatarUrl);
            return;
        }

        // Валидация
        if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
            showToast('Выберите изображение JPG, PNG, GIF или WebP.', 'error');
            fileInput.value = ''; // Сбрасываем выбор файла
            return;
        }
        if (file.size > 5 * 1024 * 1024) { // Лимит 5MB для аватара
            showToast('Файл слишком большой (макс 5MB).', 'error');
            fileInput.value = '';
            return;
        }

        // Конвертация и предпросмотр
        try {
            // Используем fileToBase64 со сжатием (например, до 400px, качество 0.8)
            const converted = await fileToBase64(file, 400, 0.8);
            if (version !== selectionVersion || !previewContainer.isConnected) return;
            currentBase64 = converted;
            previewContainer.innerHTML = `<img src="${currentBase64}" alt="Предпросмотр" class="profile-avatar-image">`;
            uploadBtn.style.display = 'inline-block'; // Показываем кнопку сохранения
            if (uploadHint) uploadHint.textContent = `Выбран файл: ${file.name}`;
        } catch (error) {
            if (version !== selectionVersion || !previewContainer.isConnected) return;
            showToast('Ошибка обработки изображения: ' + error.message, 'error');
            fileInput.value = '';
            currentBase64 = null;
            uploadBtn.style.display = 'none';
            if (uploadHint) uploadHint.textContent = '';
        }
    });

    // Обработка клика "Сохранить аватар"
    uploadBtn.addEventListener('click', async () => {
        if (!currentBase64) {
            showToast('Сначала выберите файл', 'warning');
            return;
        }

        showLoading(true, { title: 'Загрузка аватара...' });
        uploadBtn.disabled = true;

        try {
            const response = await apiPostRequest('uploadAvatar', { avatar_base64: currentBase64 });
            if (response.success && response.avatar_url) {
                // Обновляем состояние и localStorage
                STATE.currentUser.avatar_url = response.avatar_url;
                localStorage.setItem('currentUser', JSON.stringify(STATE.currentUser));
                // Обновляем отображение (можно просто перезагрузить данные пользователя в шапке)
                updateUserDisplay(); // Обновит шапку
                // Обновляем превью на странице профиля на реальный URL
                previewContainer.innerHTML = renderProfileAvatarMarkup(response.avatar_url);
                currentBase64 = null; // Сбрасываем Base64
                uploadBtn.style.display = 'none'; // Прячем кнопку сохранения
                deleteBtn.style.display = 'inline-block'; // Показываем кнопку удаления
                fileInput.value = ''; // Сбрасываем input file
                if (uploadHint) uploadHint.textContent = ''; // ✨ Очищаем подсказку
            } else {
                throw new Error(response.error || 'Не удалось загрузить аватар');
            }
        } catch (error) {
            showToast('Ошибка загрузки: ' + error.message, 'error');
        } finally {
            showLoading(false);
            uploadBtn.disabled = false;
        }
    });

    // Обработка клика "Удалить аватар"
    deleteBtn.addEventListener('click', () => {
        showConfirmModal('Удалить аватар?', 'Вы уверены, что хотите удалить текущий аватар?', async () => {
            showLoading(true, { title: 'Удаление аватара...' });
            deleteBtn.disabled = true;
            try {
                const response = await apiPostRequest('deleteAvatar', {});
                if (response.success) {
                    // Обновляем состояние и localStorage
                    STATE.currentUser.avatar_url = null;
                    localStorage.setItem('currentUser', JSON.stringify(STATE.currentUser));
                    // Обновляем отображение
                    updateUserDisplay(); // Обновит шапку
                    previewContainer.innerHTML = renderAvatarFallbackStamp();
                    deleteBtn.style.display = 'none'; // Прячем кнопку удаления
                    fileInput.value = ''; // Сбрасываем input file
                    currentBase64 = null; // Сбрасываем Base64
                    uploadBtn.style.display = 'none'; // Прячем кнопку сохранения
                    if (uploadHint) uploadHint.textContent = ''; // ✨ Очищаем подсказку

                } else {
                    throw new Error(response.error || 'Не удалось удалить аватар');
                }
            } catch (error) {
                showToast('Ошибка удаления: ' + error.message, 'error');
            } finally {
                showLoading(false);
                deleteBtn.disabled = false;
            }
        });
    });
}

function renderShelfNovelCard(novel) {
    return `
        <a class="shelf-novel-item novel-card" href="?page=novel-details&amp;id=${encodeURIComponent(novel.novel_id)}" data-novel-id="${escapeHtml(String(novel.novel_id))}" aria-label="${escapeHtml(novel.title)}" ${adminHint(novel.title)}
             onclick="if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); navigateTo('novel-details', {id: this.dataset.novelId}); }">
            <div class="novel-cover">
                ${renderNovelCover(novel)}
            </div>
            <div class="novel-info"><h3 class="novel-title">${escapeHtml(novel.title)}</h3></div>
        </a>
    `;
}

function renderShelfSkeletonCard(view) {
    if (view === 'list') return renderNovelListSkeleton('shelf-novel-item');
    return `
        <div class="shelf-novel-item novel-card skeleton-card">
            <div class="novel-cover"><div class="skeleton skeleton-cover"></div></div>
            <div class="novel-info"><div class="skeleton skeleton-text short"></div></div>
        </div>
    `;
}

function getProfileShelfItems(shelfType) {
    if (shelfType !== 'all') return profileShelfLists[shelfType] || [];
    const unique = new Map();
    Object.keys(READING_SHELF_TYPES).filter(type => type !== 'all').forEach(type => {
        (profileShelfLists[type] || []).forEach(item => {
            const key = String(item.novel_id ?? item.novel?.novel_id ?? '');
            if (!key) return;
            const previous = unique.get(key);
            const previousDate = Date.parse(previous?.added_at || '') || 0;
            const currentDate = Date.parse(item.added_at || '') || 0;
            if (!previous || currentDate >= previousDate) unique.set(key, item);
        });
    });
    return [...unique.values()];
}

function sortProfileShelfEntries(items, choice) {
    const { field, order } = readProfileShelfSort(choice);
    const direction = order === 'asc' ? 1 : -1;
    return items.map(({ item, novel }) => {
        const date = field === 'chapters' ? novel.last_published_at
            : field === 'read' ? novel.last_read_at : item.added_at;
        const timestamp = field === 'title' ? null : Date.parse(date);
        const value = field === 'title' ? (String(novel.title ?? '').trim() || null)
            : Number.isFinite(timestamp) ? timestamp : null;
        return { novel, value };
    }).sort((left, right) => {
        if ((left.value === null) !== (right.value === null)) return left.value === null ? 1 : -1;
        const cmp = left.value === null ? 0 : field === 'title'
            ? left.value.localeCompare(right.value, 'ru', { sensitivity: 'base' }) : left.value - right.value;
        return cmp * direction || (Number(right.novel.novel_id) || 0) - (Number(left.novel.novel_id) || 0);
    }).map(({ novel }) => novel);
}

function getSortedProfileShelfNovels(shelfType) {
    const items = getProfileShelfItems(shelfType).map(item => ({
        item,
        novel: item.novel || STATE.novels.find(novel => String(novel.novel_id) === String(item.novel_id))
    })).filter(entry => entry.novel);
    return sortProfileShelfEntries(items, activeProfileShelfSort);
}

function renderActiveProfileShelf() {
    const contentContainer = document.querySelector('.shelves-content');
    if (!contentContainer) return;
    const allNovels = getSortedProfileShelfNovels(activeProfileShelfType);
    const query = profileShelfSearch.trim().toLocaleLowerCase('ru');
    const novels = allNovels.filter(novel => !query || novel.title.toLocaleLowerCase('ru').includes(query));
    contentContainer.innerHTML = novels.length
        ? novels.map(novel => activeProfileShelfView === 'list'
            ? renderNovelCard(novel, 'list', 'shelf-novel-item')
            : renderShelfNovelCard(novel)).join('')
        : `<div class="profile-empty-state">${renderUiIcon(query ? 'search' : 'book-open')}<h3>${query ? 'Ничего не найдено' : 'На полке пока нет новелл'}</h3><p>${query ? 'Попробуйте другое название или очистите поиск.' : 'Добавляйте новеллы на эту полку со страницы произведения.'}</p>${query ? '<button class="btn btn-secondary btn-sm" type="button" onclick="clearProfileShelfSearch()">Очистить поиск</button>' : '<button class="btn btn-secondary btn-sm" type="button" onclick="navigateTo(\'catalog\')">Найти новеллу</button>'}</div>`;

    const heading = document.getElementById('active-shelf-title');
    const count = document.getElementById('active-shelf-count');
    if (heading) heading.textContent = READING_SHELF_TYPES[activeProfileShelfType].title;
    if (count) count.textContent = query ? `${novels.length} из ${allNovels.length}` : `${allNovels.length} ${getNounEnding(allNovels.length, 'новелла', 'новеллы', 'новелл')}`;

    document.querySelectorAll('.shelf-nav-btn').forEach(button => {
        const isActive = button.dataset.shelfType === activeProfileShelfType;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
    });
}

function searchProfileShelves(value) {
    profileShelfSearch = value;
    renderActiveProfileShelf();
}

function clearProfileShelfSearch() {
    const input = document.getElementById('profile-shelf-search');
    if (input) { input.value = ''; input.focus(); }
    searchProfileShelves('');
}

function switchShelfView(shelfType) {
    if (!READING_SHELF_TYPES[shelfType]) return;
    activeProfileShelfType = shelfType;
    renderActiveProfileShelf();
}

function renderProfileShelfControls() {
    const nextView = activeProfileShelfView === 'grid' ? 'list' : 'grid';
    const label = nextView === 'grid' ? 'Показать сеткой' : 'Показать списком';
    const { field, order } = readProfileShelfSort(activeProfileShelfSort);
    const config = PROFILE_SHELF_SORT_FIELDS[field];
    return `<div class="profile-library-controls" aria-label="Настройки отображения полок">
        <div class="profile-shelf-sort" id="profile-shelf-sort-control">
            <button type="button" class="profile-library-control profile-shelf-sort-trigger" aria-expanded="false" aria-controls="profile-shelf-sort-popup"
                aria-label="Сортировка: ${config.label}. ${profileShelfSortDirection(field, order)}" data-direction="${order}">
                ${renderUiIcon('sort')}<span class="profile-shelf-sort-label">${config.short}</span><span class="profile-shelf-sort-arrow">${renderUiIcon('arrow-left')}</span>
            </button>
            <div class="sort-popup profile-shelf-sort-popup" id="profile-shelf-sort-popup" role="group" aria-labelledby="profile-shelf-sort-heading" hidden>
                <h4 id="profile-shelf-sort-heading">Сортировка</h4>
                <div class="sort-options">
                ${Object.entries(PROFILE_SHELF_SORT_FIELDS).map(([key, option]) => `<button type="button" class="sort-option${key === field ? ' active' : ''}" data-shelf-sort="${key}" aria-pressed="${key === field}">
                    <span>${option.label}</span><span class="sort-option-direction">${key === field ? profileShelfSortDirection(field, order) : ''}</span>
                </button>`).join('')}
                </div>
            </div>
        </div>
        <button class="profile-library-control" id="profile-shelf-view-toggle" type="button" onclick="toggleProfileShelfView()" aria-label="${label}" ${adminHint(label)}>${renderUiIcon(nextView)}</button>
    </div>`;
}

let profileSortDismissBound = false;
let profileShelfSortLabelAnimation;
function closeProfileShelfSortMenu(control, restoreFocus = false) {
    if (!control) return;
    control.querySelector('.sort-popup').hidden = true;
    const trigger = control.querySelector('.profile-shelf-sort-trigger');
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus({ preventScroll: true });
}

function positionProfileShelfSortMenu(control) {
    const popup = control?.querySelector('.sort-popup');
    if (!popup || popup.hidden) return;
    const rect = control.querySelector('.profile-shelf-sort-trigger').getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    if (!rect.width || rect.bottom < 0 || rect.top > clientHeight) return closeProfileShelfSortMenu(control);
    const gap = 8;
    const below = clientHeight - rect.bottom - 2 * gap;
    const above = rect.top - 2 * gap;
    popup.style.maxHeight = '';
    const useAbove = popup.offsetHeight > below && above > below;
    popup.style.maxHeight = Math.max(0, useAbove ? above : below) + 'px';
    popup.style.top = (useAbove ? rect.top - popup.offsetHeight - gap : rect.bottom + gap) + 'px';
    popup.style.left = Math.max(gap, Math.min(rect.right - popup.offsetWidth, clientWidth - popup.offsetWidth - gap)) + 'px';
}

function setupProfileShelfSortMenu(control) {
    if (!control) return;
    const trigger = control.querySelector('.profile-shelf-sort-trigger');
    const popup = control.querySelector('.sort-popup');
    const rows = [...control.querySelectorAll('[data-shelf-sort]')];
    const open = (row = control.querySelector('.sort-option.active')) => {
        popup.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        positionProfileShelfSortMenu(control);
        if (!popup.hidden) (row || rows[0])?.focus({ preventScroll: true });
    };
    if (!profileSortDismissBound) {
        profileSortDismissBound = true;
        const current = () => document.getElementById('profile-shelf-sort-control');
        document.addEventListener('pointerdown', event => {
            const sort = current();
            if (sort && !sort.contains(event.target)) closeProfileShelfSortMenu(sort);
        });
        window.addEventListener('resize', () => positionProfileShelfSortMenu(current()), { passive: true });
        window.addEventListener('scroll', () => positionProfileShelfSortMenu(current()), { passive: true, capture: true });
    }
    trigger.addEventListener('click', () => popup.hidden ? open() : closeProfileShelfSortMenu(control));
    rows.forEach(row => row.addEventListener('click', () => changeProfileShelfSort(row.dataset.shelfSort)));
    control.addEventListener('focusout', event => {
        if (event.relatedTarget && !control.contains(event.relatedTarget)) closeProfileShelfSortMenu(control);
    });
    control.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !popup.hidden) {
            event.preventDefault(); event.stopPropagation();
            closeProfileShelfSortMenu(control, true);
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const delta = event.key === 'ArrowDown' ? 1 : -1;
            if (popup.hidden) return open(delta > 0 ? rows[0] : rows.at(-1));
            const index = rows.indexOf(document.activeElement);
            rows[index < 0 ? (delta > 0 ? 0 : rows.length - 1) : (index + delta + rows.length) % rows.length]?.focus();
        } else if (!popup.hidden && (event.key === 'Home' || event.key === 'End')) {
            event.preventDefault();
            (event.key === 'Home' ? rows[0] : rows.at(-1))?.focus();
        }
    });
}

function changeProfileShelfSort(field) {
    const sortType = getNextProfileShelfSort(activeProfileShelfSort, field);
    if (!sortType) return;
    activeProfileShelfSort = sortType;
    const { order } = readProfileShelfSort(sortType);
    try { localStorage.setItem(getProfileStorageKey('shelf_sort'), sortType); } catch { /* Local ordering still works. */ }
    const control = document.getElementById('profile-shelf-sort-control');
    if (control) {
        const config = PROFILE_SHELF_SORT_FIELDS[field];
        const trigger = control.querySelector('.profile-shelf-sort-trigger');
        const label = trigger.querySelector('.profile-shelf-sort-label');
        const changed = label.textContent !== config.short;
        label.textContent = config.short;
        trigger.dataset.direction = order;
        trigger.setAttribute('aria-label', 'Сортировка: ' + config.label + '. ' + profileShelfSortDirection(field, order));
        if (changed) {
            profileShelfSortLabelAnimation?.cancel();
            if (label.getClientRects().length && label.animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                profileShelfSortLabelAnimation = label.animate(
                    [{ opacity: .2, transform: 'translateY(.45em)' }, { opacity: 1, transform: 'translateY(0)' }],
                    { duration: 210, easing: 'cubic-bezier(.19,.85,.31,1)' }
                );
            }
        }
        control.querySelectorAll('[data-shelf-sort]').forEach(button => {
            const active = button.dataset.shelfSort === field;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', String(active));
            button.querySelector('.sort-option-direction').textContent = active ? profileShelfSortDirection(field, order) : '';
        });
        closeProfileShelfSortMenu(control, true);
    }
    renderActiveProfileShelf();
}

function changeProfileShelfView(viewType) {
    if (!PROFILE_SHELF_VIEWS.has(viewType)) return;
    activeProfileShelfView = viewType;
    localStorage.setItem(getProfileStorageKey('shelf_view'), viewType);

    const shelves = document.querySelector('.shelves-content');
    if (shelves) {
        shelves.classList.toggle('list-view', viewType === 'list');
        renderActiveProfileShelf();
    }
    const toggle = document.getElementById('profile-shelf-view-toggle');
    if (toggle) {
        const nextView = viewType === 'grid' ? 'list' : 'grid';
        const nextLabel = nextView === 'grid' ? 'Показать сеткой' : 'Показать списком';
        toggle.innerHTML = renderUiIcon(nextView);
        toggle.dataset.overviewHint = adminHintValue(nextLabel);
        toggle.setAttribute('aria-label', nextLabel);
    }
}

function toggleProfileShelfView() {
    changeProfileShelfView(activeProfileShelfView === 'grid' ? 'list' : 'grid');
}

function clampProfileShelfWidth(width) {
    return Math.round(Math.min(PROFILE_SHELF_WIDTH_MAX, Math.max(PROFILE_SHELF_WIDTH_MIN, Number(width) || PROFILE_SHELF_WIDTH_DEFAULT)));
}

function getProfileShelfPlacement() {
    const saved = localStorage.getItem(getProfileStorageKey('shelf_nav_placement'));
    if (saved === 'top' || saved === 'side') return saved;
    return window.matchMedia('(max-width: 767px)').matches ? 'top' : 'side';
}

function setProfileShelfPlacement(placement) {
    if (!['side', 'top'].includes(placement)) return;
    localStorage.setItem(getProfileStorageKey('shelf_nav_placement'), placement);
    applyProfileShelfPlacement();
    const status = document.getElementById('profile-placement-status');
    if (status) status.textContent = 'Сохранено';
}

function applyProfileShelfPlacement() {
    const layout = document.querySelector('.shelves-layout');
    if (!layout) return;
    const top = getProfileShelfPlacement() === 'top';
    layout.dataset.placement = top ? 'top' : 'side';
    const normalized = clampProfileShelfWidth(parseFloat(layout.style.getPropertyValue('--shelf-nav-width')));
    const expanded = top || normalized > 104;
    layout.classList.toggle('is-compact', !expanded);
    const toggle = layout.querySelector('.shelf-nav-toggle');
    if (toggle) {
        toggle.hidden = top;
        toggle.disabled = top;
        toggle.tabIndex = top ? -1 : 0;
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.setAttribute('aria-label', expanded ? 'Свернуть названия полок' : 'Развернуть названия полок');
        toggle.removeAttribute('title');
    }
    const nav = layout.querySelector('.shelves-nav');
    if (nav) {
        nav.removeAttribute('title');
        nav.setAttribute('aria-description', top
            ? 'Влево и вправо — прокрутить полки.'
            : 'Жест влево — свернуть названия, вправо — развернуть');
    }
    const resizer = layout.querySelector('.shelves-resizer');
    if (resizer) { resizer.hidden = top; resizer.tabIndex = top ? -1 : 0; }
}

function updateProfileShelfOverflow(layout) {
    const items = layout?.querySelector('.shelf-nav-items');
    const nav = layout?.querySelector('.shelves-nav');
    if (!items || !nav) return;
    nav.dataset.overflowStart = String(items.scrollLeft > 2);
    nav.dataset.overflowEnd = String(items.scrollLeft + items.clientWidth < items.scrollWidth - 2);
}

function setupProfileShelfOverflow() {
    const layout = document.querySelector('.shelves-layout');
    const items = layout?.querySelector('.shelf-nav-items');
    if (!items) return;
    const update = () => updateProfileShelfOverflow(layout);
    items.addEventListener('scroll', update, { passive: true });
    if (typeof ResizeObserver === 'function') {
        const observer = new ResizeObserver(() => {
            if (items.isConnected) update();
            else observer.disconnect();
        });
        observer.observe(items);
    }
    update();
}

function applyProfileShelfWidth(width) {
    const layout = document.querySelector('.shelves-layout');
    if (!layout) return;
    const normalized = clampProfileShelfWidth(width);
    layout.style.setProperty('--shelf-nav-width', `${normalized}px`);
    applyProfileShelfPlacement();
    if (normalized > 104) localStorage.setItem(getProfileStorageKey('shelf_nav_expanded_width'), String(normalized));
    const resizer = layout.querySelector('.shelves-resizer');
    if (resizer) resizer.setAttribute('aria-valuenow', String(normalized));
    updateProfileShelfOverflow(layout);
}

function setProfileShelfCollapsed(collapsed) {
    const layout = document.querySelector('.shelves-layout');
    if (!layout || layout.dataset.placement === 'top' || layout.classList.contains('is-compact') === collapsed) return;
    const expandedWidth = Math.max(120, clampProfileShelfWidth(localStorage.getItem(getProfileStorageKey('shelf_nav_expanded_width'))));
    const width = collapsed ? PROFILE_SHELF_WIDTH_MIN : expandedWidth;
    const finishScrollSpace = reserveProfileScrollSpace(layout);
    applyProfileShelfWidth(width);
    layout.getBoundingClientRect();
    finishScrollSpace();
    void persistProfileShelfWidth(width);
}

function toggleProfileShelfCollapsed() {
    const layout = document.querySelector('.shelves-layout');
    if (layout) setProfileShelfCollapsed(!layout.classList.contains('is-compact'));
}

async function persistProfileShelfWidth(width) {
    const normalized = clampProfileShelfWidth(width);
    profileShelfWidthRevision++;
    localStorage.setItem(getProfileStorageKey('shelf_nav_width'), String(normalized));
    try {
        await apiPostRequest('updateProfilePreferences', { shelf_nav_width: normalized });
    } catch (error) {
        console.warn('Ширина полок сохранена только на этом устройстве:', error);
    }
}

function setupProfileShelfResizer() {
    const layout = document.querySelector('.shelves-layout');
    const resizer = layout?.querySelector('.shelves-resizer');
    if (!layout || !resizer) return;
    let currentWidth = clampProfileShelfWidth(parseFloat(getComputedStyle(layout).getPropertyValue('--shelf-nav-width')));

    const finishResize = event => {
        if (!resizer.hasPointerCapture?.(event.pointerId)) return;
        resizer.releasePointerCapture(event.pointerId);
        layout.classList.remove('is-resizing');
        persistProfileShelfWidth(currentWidth);
    };

    resizer.addEventListener('pointerdown', event => {
        event.preventDefault();
        currentWidth = clampProfileShelfWidth(parseFloat(getComputedStyle(layout).getPropertyValue('--shelf-nav-width')));
        resizer.setPointerCapture(event.pointerId);
        layout.classList.add('is-resizing');
    });
    resizer.addEventListener('pointermove', event => {
        if (!resizer.hasPointerCapture?.(event.pointerId)) return;
        const rect = layout.getBoundingClientRect();
        const availableMax = Math.max(PROFILE_SHELF_WIDTH_MIN, Math.min(PROFILE_SHELF_WIDTH_MAX, rect.width - 180));
        currentWidth = Math.round(Math.min(availableMax, Math.max(PROFILE_SHELF_WIDTH_MIN, event.clientX - rect.left)));
        applyProfileShelfWidth(currentWidth);
    });
    resizer.addEventListener('pointerup', finishResize);
    resizer.addEventListener('pointercancel', finishResize);
    resizer.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        currentWidth = clampProfileShelfWidth(parseFloat(getComputedStyle(layout).getPropertyValue('--shelf-nav-width')));
        currentWidth = clampProfileShelfWidth(currentWidth + (event.key === 'ArrowRight' ? 12 : -12));
        applyProfileShelfWidth(currentWidth);
        persistProfileShelfWidth(currentWidth);
    });
}

async function getInitialProfileShelfWidth() {
    const locallySaved = clampProfileShelfWidth(localStorage.getItem(getProfileStorageKey('shelf_nav_width')));
    const revision = profileShelfWidthRevision;
    const storageKey = getProfileStorageKey('shelf_nav_width');
    try {
        const response = await apiRequest('getProfilePreferences', {}, true);
        if (revision !== profileShelfWidthRevision || storageKey !== getProfileStorageKey('shelf_nav_width')) {
            return clampProfileShelfWidth(localStorage.getItem(getProfileStorageKey('shelf_nav_width')));
        }
        if (response.success && response.synced && response.preferences?.shelf_nav_width) {
            const remoteWidth = clampProfileShelfWidth(response.preferences.shelf_nav_width);
            localStorage.setItem(getProfileStorageKey('shelf_nav_width'), String(remoteWidth));
            return remoteWidth;
        }
    } catch (error) {
        console.warn('Используется локальная ширина полок:', error);
    }
    return revision === profileShelfWidthRevision && storageKey === getProfileStorageKey('shelf_nav_width')
        ? locallySaved : clampProfileShelfWidth(localStorage.getItem(getProfileStorageKey('shelf_nav_width')));
}

async function switchProfileTab(button, tabName) {
    STATE.projectCleanup?.();
    STATE.rememberRequests?.();
    STATE.requestCleanup?.();
    const url = new URL(window.location.href);
    if (url.searchParams.get('page') === 'profile') {
        url.searchParams.delete('submission');
        if (tabName !== 'shelves') url.searchParams.set('tab', tabName);
        else url.searchParams.delete('tab');
        const route = readPageRoute(url.searchParams);
        window.history.replaceState({ ...window.history.state, ...route }, '', url);
    }

    document.querySelectorAll('.profile-page .tab-btn').forEach(btn => btn.classList.remove('active'));
    button.classList.add('active');

    if (tabName === 'shelves') {
        // Вызываем ВАШУ существующую функцию
        await loadAndRenderReadingLists();
    } else if (tabName === 'requests') {
        await renderProfileSubmissions();
    } else if (tabName === 'created') {
        // Вызываем нашу новую функцию
        await renderProfileCreatedNovels();
    }
}

async function renderProfileSubmissions() {
    const container = document.querySelector('.reading-lists-container');
    if (!container) return;
    STATE.requestCleanup?.();
    const request = ++profileLibraryRequest;
    await mountProfileRequests(container, () => request === profileLibraryRequest && container.isConnected);
}

async function renderProfileCreatedNovels() {
    const container = document.querySelector('.reading-lists-container');
    if (!container) return;
    STATE.projectCleanup?.();
    const requestId = ++profileLibraryRequest;
    await mountProfileProjects(container, () => requestId === profileLibraryRequest && container.isConnected);
}

async function loadAndRenderReadingLists() {
    const container = document.querySelector('.reading-lists-container');
    if (!container) return;
    const requestId = ++profileLibraryRequest;
    const localShelfWidth = clampProfileShelfWidth(localStorage.getItem(getProfileStorageKey("shelf_nav_width")));
    container.innerHTML = renderProfileShelvesSkeleton(activeProfileShelfView);

    try {
        const syncedShelfWidth = getInitialProfileShelfWidth();
        const response = await apiRequest('getReadingLists', {}, true);
        if (requestId !== profileLibraryRequest || !container.isConnected) return;
        if (!response.success) throw new Error(response.error);

        const { lists } = response;
        window.userShelves = lists;
        profileShelfLists = lists;
        activeProfileShelfSort = loadProfileShelfSort();

        const navHtml = Object.entries(READING_SHELF_TYPES).map(([type, shelf], index) => {
            const count = getProfileShelfItems(type).length;
            return `<button class="shelf-nav-btn ${index === 0 ? 'active' : ''}"
                            type="button" data-shelf-type="${type}" data-count="${count}" onclick="switchShelfView('${type}')"
                            aria-pressed="${index === 0}" aria-label="${escapeHtml(shelf.title)}: ${count}">
                        <span class="shelf-nav-icon" aria-hidden="true">${renderUiIcon(shelf.icon)}</span>
                        <span class="shelf-nav-label">${escapeHtml(shelf.title)}</span>
                        <span class="shelf-count">${count}</span>
                    </button>`;
        }).join('');

        container.innerHTML = `
            <section class="profile-shelves" aria-label="Мои книжные полки">
                <div class="shelves-layout" data-placement="${getProfileShelfPlacement()}" style="--shelf-nav-width: ${localShelfWidth}px">
                    <nav class="shelves-nav" aria-label="Книжные полки">
                        <div class="shelf-nav-header"><span class="shelf-nav-heading">Полки</span><button class="shelf-nav-toggle" type="button" onclick="toggleProfileShelfCollapsed()" aria-label="Свернуть названия полок" aria-expanded="true" ${adminHint('Показать или скрыть названия полок')}>${renderUiIcon('chevron-down')}</button></div>
                        <div class="shelf-nav-items">${navHtml}</div>
                    </nav>
                    <div class="shelves-resizer" role="separator" tabindex="0" aria-label="Изменить ширину списка полок" aria-orientation="vertical" aria-valuemin="${PROFILE_SHELF_WIDTH_MIN}" aria-valuemax="${PROFILE_SHELF_WIDTH_MAX}" aria-valuenow="${localShelfWidth}"></div>
                    <div class="shelves-main">
                        <div class="shelves-content-tools">
                            <div class="active-shelf-heading"><h2 id="active-shelf-title"></h2><span id="active-shelf-count" aria-live="polite"></span></div>
                            <div class="profile-shelf-tools">
                                <label class="profile-shelf-search">${renderUiIcon('search')}<input id="profile-shelf-search" type="search" placeholder="Найти на полке" aria-label="Поиск на выбранной полке" value="${escapeHtml(profileShelfSearch)}" oninput="searchProfileShelves(this.value)"></label>
                                ${renderProfileShelfControls()}
                            </div>
                        </div>
                        <div class="${getNovelGridClassName('shelves-content', activeProfileShelfView)}"></div>
                    </div>
                </div>
            </section>
        `;
        applyProfileShelfWidth(localShelfWidth);
        renderActiveProfileShelf();
        setupProfileShelfSortMenu(container.querySelector('.profile-shelf-sort'));
        setupProfileShelfResizer();
        setupProfileShelfOverflow();
        syncedShelfWidth.then(width => {
            if (requestId === profileLibraryRequest && container.isConnected) applyProfileShelfWidth(width);
        });
    } catch (error) {
        if (requestId !== profileLibraryRequest || !container.isConnected) return;
        container.innerHTML = `<div class="profile-empty-state"><h3>Полки пока не загрузились</h3><p>${escapeHtml(error.message)}</p><button class="btn btn-secondary btn-sm" onclick="loadAndRenderReadingLists()">Попробовать снова</button></div>`;
    }
}

async function handleAddToReadingList(novelId, listType) {
    event.preventDefault(); // Оставляем это, чтобы ссылка не перезагружала сразу
    if (!STATE.currentUser) {
        showToast('Для этого действия нужно войти', 'warning');
        return;
    }

    try {
        const response = await apiPostRequest('addToReadingList', {
            novel_id: novelId,
            list_type: listType
        });
        if (!response.success) throw new Error(response.error);

        clearCache(); // Очищаем кэш на всякий случай

        // --- ДОБАВЛЕНО: Перезагрузка через 1 секунду ---
        setTimeout(() => location.reload(), 1000);
        // ---------------------------------------------

    } catch (error) {
        showToast('Ошибка: ' + error.message, 'error');
    }
    // finally блок не нужен, т.к. мы уходим на перезагрузку
}

async function handleRemoveFromReadingList(novelId) {
    event.preventDefault(); // Оставляем
    if (!STATE.currentUser) {
        showToast('Для этого действия нужно войти', 'warning');
        return;
    }

    // Модальное окно подтверждения остается без изменений
    showConfirmModal(
        'Убрать с полок?',
        'Вы уверены, что хотите убрать эту новеллу со всех своих книжных полок?',
        async () => {
            try {
                const response = await apiPostRequest('removeFromReadingList', { novel_id: novelId });
                if (!response.success) throw new Error(response.error);

                clearCache();

                // --- ДОБАВЛЕНО: Перезагрузка через 1 секунду ---
                setTimeout(() => location.reload(), 1000);
                // ---------------------------------------------

            } catch (error) {
                showToast('Ошибка: ' + error.message, 'error');
            }
            // finally блок не нужен
        }
    );
}

async function handleShareNovel(novelId) {
    const currentNovel = window.currentNovelShareData;
    if (currentNovel && String(currentNovel.novel_id) === String(novelId)) {
        renderShareModal(currentNovel);
        return;
    }

    showLoading(true, { title: 'Подготовка ссылки...' });
    try {
        const response = await apiRequest('getNovel', { id: novelId }, true);
        if (!response.success) throw new Error(response.error);

        renderShareModal(response.novel);
    } catch (error) {
        showToast('Ошибка: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

function renderShareModal(novel) {
    const existingModal = document.getElementById('share-modal');
    if (existingModal) existingModal.remove();

    const modal = document.createElement('div');
    modal.id = 'share-modal';
    modal.className = 'modal show visible share-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'share-modal-title');

    const useSlug = (novel.access_type === 'link_only' || novel.access_type === 'private') && novel.slug;
    const linkIdentifier = useSlug ? novel.slug : novel.novel_id;
    const shareUrl = new URL(window.location.href);
    shareUrl.search = '';
    shareUrl.hash = '';
    shareUrl.searchParams.set('page', 'novel-details');
    shareUrl.searchParams.set('id', linkIdentifier);

    const accessTypes = {
        public: {
            label: 'Публичная новелла',
            note: 'Ссылку сможет открыть любой пользователь.',
            icon: 'globe'
        },
        link_only: {
            label: 'Доступ по ссылке',
            note: 'Новеллу увидят те, кому вы отправите ссылку.',
            icon: 'link'
        },
        private: {
            label: 'Закрытый доступ',
            note: 'Ссылка откроется только у пользователей с разрешением.',
            icon: 'lock'
        }
    };
    const accessInfo = accessTypes[novel.access_type] || accessTypes.public;
    const safeTitle = escapeHtml(novel.title || 'Новелла');
    const safeShareUrl = escapeHtml(shareUrl.toString());

    window.currentShareNovelData = {
        novelId: novel.novel_id,
        title: novel.title || 'Новелла',
        url: shareUrl.toString()
    };

    modal.innerHTML = `
        <div class="modal-content share-dialog">
            <button class="share-close" type="button" onclick="closeShareModal()" aria-label="Закрыть">
                ${renderUiIcon('close')}
            </button>

            <section class="share-panel">
                <header class="share-header">
                    <span class="share-kicker">Поделиться новеллой</span>
                    <h2 id="share-modal-title">${safeTitle}</h2>
                </header>

                <div class="share-visibility">
                    <span class="share-visibility-icon">${renderUiIcon(accessInfo.icon)}</span>
                    <span>
                        <strong>${accessInfo.label}</strong>
                        <small>${accessInfo.note}</small>
                    </span>
                </div>

                <div class="share-actions-grid">
                    <button type="button" class="share-action share-action-primary" onclick="shareNovelViaSystem()">
                        ${renderUiIcon('share')}
                        <span>Отправить</span>
                    </button>
                    <button type="button" class="share-action" onclick="copyShareLink()">
                        ${renderUiIcon('copy')}
                        <span>Копировать ссылку</span>
                    </button>
                </div>

                <div class="share-link-preview" title="${safeShareUrl}">
                    ${renderUiIcon('link')}
                    <span>${safeShareUrl}</span>
                </div>

            </section>
        </div>
    `;

    document.body.appendChild(modal);
    modal.addEventListener('click', event => {
        if (event.target === modal) closeShareModal();
    });

    const escapeHandler = event => {
        if (event.key === 'Escape') closeShareModal();
    };
    modal._escapeHandler = escapeHandler;
    document.addEventListener('keydown', escapeHandler);
    modal.querySelector('.share-close')?.focus();
}

function closeShareModal() {
    const modal = document.getElementById('share-modal');
    if (!modal) return;
    if (modal._escapeHandler) document.removeEventListener('keydown', modal._escapeHandler);
    modal.remove();
}

async function copyShareLink() {
    const shareData = window.currentShareNovelData;
    if (!shareData?.url) return;

    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareData.url);
        } else {
            const input = document.createElement('textarea');
            input.value = shareData.url;
            input.setAttribute('readonly', '');
            input.style.position = 'fixed';
            input.style.opacity = '0';
            document.body.appendChild(input);
            input.select();
            document.execCommand('copy');
            input.remove();
        }
        showToast('Ссылка скопирована', 'success');
    } catch (error) {
        showToast('Не удалось скопировать ссылку', 'error');
    }
}

async function shareNovelViaSystem() {
    const shareData = window.currentShareNovelData;
    if (!shareData?.url) return;

    if (!navigator.share) {
        await copyShareLink();
        return;
    }

    try {
        await navigator.share({
            title: shareData.title,
            text: `Новелла «${shareData.title}»`,
            url: shareData.url
        });
    } catch (error) {
        if (error?.name !== 'AbortError') {
            showToast('Не удалось открыть меню отправки', 'error');
        }
    }
}

function copyToClipboard(selector) {
    const input = document.querySelector(selector);
    if (input) {
        input.select();
        document.execCommand('copy');
        showToast('Ссылка скопирована!', 'success');
    }
}

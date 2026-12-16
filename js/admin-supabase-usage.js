const ADMIN_SUPABASE_USAGE_URL = 'https://supabase.com/dashboard/org/iycxxrnoeqwrglhzhevr/usage';
const ADMIN_SUPABASE_USAGE_METRICS = [
    ['logIngestion', 'Log Ingestion', 'Запись журналов', 'Объём новых записей от базы, API и других служб Supabase за расчётный период.'],
    ['egress', 'Egress', 'Исходящий трафик', 'Объём данных, которые Supabase отправил за расчётный период без попадания в кэш.'],
    ['logQuery', 'Log Query', 'Чтение журналов', 'Объём данных, которые Supabase просмотрел при поиске по журналам за расчётный период.'],
    ['invocations', 'Edge Function Invocations', 'Вызовы серверных функций', 'Сколько раз за расчётный период запускались серверные функции сайта. Вызов считается, даже если функция вернула ошибку.'],
    ['cachedEgress', 'Cached Egress', 'Трафик из кэша', 'Объём данных, которые Supabase отдал из кэша за расчётный период. Для него действует отдельный лимит.']
];
const adminSupabaseUsagePercent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 2 });

function formatAdminSupabaseUsagePercent(used, limit) {
    const fraction = used / limit;
    if (!Number.isFinite(fraction) || fraction < 0) return '';
    if (fraction > 0 && fraction < 0.0001) return `<${adminSupabaseUsagePercent.format(0.0001)}`;
    return adminSupabaseUsagePercent.format(fraction);
}

function renderAdminSupabaseUsage() {
    return `<section class="admin-overview-card admin-usage-card" data-admin-supabase-usage>
        <div class="admin-runtime-header">
            <div class="admin-stat-heading">
                <h3>Лимиты Supabase</h3>
                <p>Сводка за расчётный период</p>
            </div>
            <a class="admin-resource-link" href="${ADMIN_SUPABASE_USAGE_URL}" target="_blank" rel="noopener">
                ${renderUiIcon('link')} Открыть Usage
            </a>
        </div>
        <p class="admin-usage-caption admin-usage-feedback" role="status" data-usage-feedback></p>
        <div class="admin-usage-meta">
            <p class="admin-usage-caption" data-usage-period></p>
            <p class="admin-usage-caption" data-usage-measured hidden></p>
        </div>
        <dl class="admin-usage-metrics">${ADMIN_SUPABASE_USAGE_METRICS.map(([key, original, label, hint]) => `
            <div class="admin-usage-row">
                <dt>
                    <span>${label}</span>
                    <button type="button" class="admin-usage-help" aria-label="О показателе «${label}»"
                        aria-describedby="admin-usage-help-${key}">${renderUiIcon('info')}</button>
                    <span class="admin-usage-tooltip" role="tooltip" id="admin-usage-help-${key}" hidden>
                        <strong>${original}</strong> ${hint}
                    </span>
                </dt>
                <dd class="admin-usage-values">
                    <span data-usage-value="${key}">—</span>
                    <small class="admin-usage-percent" data-usage-percent="${key}" hidden></small>
                    <span class="admin-usage-track" data-usage-track="${key}" aria-hidden="true" hidden></span>
                </dd>
            </div>`).join('')}
        </dl>
        <div class="admin-usage-import" data-usage-bookmark-setup hidden>
            <div class="admin-usage-import-heading" data-usage-help-group>
                <button type="button" class="admin-usage-disclosure" aria-expanded="false" aria-controls="admin-usage-bookmark-body">
                    <span class="admin-usage-caret" aria-hidden="true"></span>Импорт по закладке
                </button>
                <button type="button" class="admin-usage-help" aria-label="Как показать панель закладок"
                    aria-describedby="admin-usage-bookmark-help">${renderUiIcon('info')}</button>
                <span class="admin-usage-tooltip" role="tooltip" id="admin-usage-bookmark-help" hidden>
                    Нажми <kbd>Ctrl+Shift+B</kbd>, чтобы показать или скрыть панель закладок в Chrome.
                </span>
            </div>
            <div id="admin-usage-bookmark-body" hidden>
                <p>Один раз перетащи эту ссылку на панель закладок. Затем открой Usage в том же браузере и нажми закладку.</p>
                <a class="admin-overview-shortcut" data-usage-bookmark>Импортировать Usage</a>
            </div>
        </div>
    </section>`;
}

function parseAdminSupabaseUsage(input) {
    const text = input.replace(/[^\S\r\n]/g, ' ');
    const datePattern = '(\\d{1,2})[ \\n]+([a-z]{3,9})[ \\n]+(\\d{4})';
    const period = new RegExp(`\\b${datePattern}\\s*[-–—]\\s*${datePattern}\\b`, 'i').exec(text);
    if (!period) return null;
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    function date(day, month, year) {
        const index = months.indexOf(month.toLowerCase().slice(0, 3));
        const value = new Date(Date.UTC(Number(year), index, Number(day)));
        return index !== -1 && value.getUTCMonth() === index && value.getUTCDate() === Number(day) ? value.getTime() : NaN;
    }
    const startsAt = date(...period.slice(1, 4));
    const endsAt = date(...period.slice(4, 7));
    if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) return null;
    const values = {};
    for (const [key, original] of ADMIN_SUPABASE_USAGE_METRICS) {
        const count = key === 'invocations';
        const amount = count ? '(\\d+(?:[ ,.]\\d{3})*)' : '(\\d+(?: \\d{3})*(?:[.,]\\d+)?)';
        const unit = count ? '(?![\\d.,])' : '\\s*GB\\b';
        const pair = new RegExp(`(?:^|[\\r\\n])\\s*${original}\\s+${amount}\\s*\\/\\s*${amount}${unit}`, 'i').exec(text);
        if (!pair) return null;
        const number = value => Number(count ? value.replace(/[ ,.]/g, '') : value.replace(/ /g, '').replace(',', '.'));
        const [used, limit] = pair.slice(1, 3).map(number);
        if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return null;
        values[key] = { used, limit };
    }
    return { startsAt, endsAt, values };
}


const ADMIN_USAGE_FRAGMENT = '#supabase-usage-import=';

function adminUsageBookmarkKey() {
    const key = adminResourceCacheKey('usage_import_nonce');
    if (!key) return null;
    try {
        let value = localStorage.getItem(key);
        if (!/^[a-f0-9]{32}$/.test(value || '')) {
            value = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
            localStorage.setItem(key, value);
        }
        return value;
    } catch { return null; }
}

function makeAdminUsageBookmark(nonce) {
    const from = new URL(ADMIN_SUPABASE_USAGE_URL);
    const to = new URL(location.href);
    to.hash = '';
    to.search = '?page=admin&section=library-stats';
    const pack = JSON.stringify([from.origin, from.pathname, to.href, nonce, ADMIN_USAGE_FRAGMENT]);
    const labels = JSON.stringify(ADMIN_SUPABASE_USAGE_METRICS.map(item => item.slice(0, 2)));
    return 'javascript:' + encodeURIComponent('(()=>{const [origin,path,target,nonce,fragment]=' + pack +
        ';const ADMIN_SUPABASE_USAGE_METRICS=' + labels + ';const parse=' + parseAdminSupabaseUsage.toString() +
        ';if(location.origin!==origin||location.pathname.replace(/\\/$/,"")!==path){alert("Открой Usage в Supabase и нажми эту закладку там.");return;}' +
        'const snapshot=parse((document.querySelector("main")||document.body).innerText);' +
        'if(!snapshot){alert("Не удалось прочитать сводку. Дождись загрузки Usage и нажми закладку ещё раз.");return;}' +
        'location.assign(target+fragment+encodeURIComponent(JSON.stringify({nonce,snapshot})));})()');
}

function takeAdminUsageImport(nonce) {
    if (!location.hash.startsWith(ADMIN_USAGE_FRAGMENT)) return null;
    const raw = location.hash.slice(ADMIN_USAGE_FRAGMENT.length);
    history.replaceState(history.state, '', location.pathname + location.search);
    if (!nonce || raw.length > 3500) return false;
    try {
        const data = JSON.parse(decodeURIComponent(raw));
        return data?.nonce === nonce && data.snapshot && typeof data.snapshot === 'object' ? data.snapshot : false;
    } catch { return false; }
}

function setupAdminSupabaseUsage(root) {
    const panel = root.querySelector('[data-admin-supabase-usage]');
    const period = panel.querySelector('[data-usage-period]');
    const feedback = panel.querySelector('[data-usage-feedback]');
    const measured = panel.querySelector('[data-usage-measured]');
    const key = adminResourceCacheKey('supabase_usage');
    const range = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 6 });
    function draw(snapshot) {
        const hasPeriod = Number.isFinite(snapshot.startsAt) && Number.isFinite(snapshot.endsAt) && Number.isFinite(snapshot.at);
        period.textContent = hasPeriod
            ? `${range.formatRange(snapshot.startsAt, snapshot.endsAt).replace(/\sг\./g, '')}${snapshot.endsAt <= Date.now() ? ' · завершён' : ''}`
            : 'Сводка ещё не импортирована';
        measured.hidden = !hasPeriod;
        measured.textContent = hasPeriod ? `Импорт: ${adminResourceDate(snapshot.at)}` : '';
        for (const [metric] of ADMIN_SUPABASE_USAGE_METRICS) {
            const data = snapshot.values?.[metric];
            const hasValue = Number.isFinite(data?.used) && data.used >= 0 && Number.isFinite(data.limit) && data.limit > 0;
            panel.querySelector(`[data-usage-value="${metric}"]`).textContent = hasValue
                ? `${number.format(data.used)} / ${number.format(data.limit)}${metric === 'invocations' ? '' : ' ГБ'}`
                : '—';
            const percent = panel.querySelector(`[data-usage-percent="${metric}"]`);
            percent.textContent = hasValue ? formatAdminSupabaseUsagePercent(data.used, data.limit) : '';
            percent.hidden = !percent.textContent;
            const track = panel.querySelector(`[data-usage-track="${metric}"]`);
            track.hidden = !hasValue;
            if (hasValue) {
                const ratio = data.used / data.limit;
                track.style.setProperty('--usage-fill', `${Math.min(1, ratio) * 100}%`);
                track.classList.toggle('is-full', ratio >= 1);
            }
        }
    }
    const nonce = adminUsageBookmarkKey();
    const link = panel.querySelector('[data-usage-bookmark]');
    if (nonce && link) {
        panel.querySelector('[data-usage-bookmark-setup]').hidden = false;
        link.href = makeAdminUsageBookmark(nonce);
        const toggle = panel.querySelector('.admin-usage-disclosure');
        const body = panel.querySelector('#admin-usage-bookmark-body');
        toggle.addEventListener('click', () => {
            body.hidden = !body.hidden;
            toggle.setAttribute('aria-expanded', String(!body.hidden));
        });
        link.addEventListener('click', event => {
            event.preventDefault();
            feedback.textContent = 'Эту ссылку нужно перетащить на панель закладок, а нажать уже на странице Supabase Usage.';
        });
    }

    const cached = readAdminResourceCache(key);
    draw(cached);
    let attemptedSave = false;
    async function persist(snapshot) {
        attemptedSave = true;
        feedback.textContent = 'Сохраняю сводку…';
        try {
            const result = await apiPostRequest('saveAdminSupabaseUsage', { snapshot });
            if (!result?.success || !result.snapshot) throw new Error('snapshot not saved');
            saveAdminResourceCache(key, result.snapshot);
            draw(result.snapshot);
            feedback.textContent = 'Данные обновлены.';
            return true;
        } catch {
            // Keep the existing valid snapshot on failed writes; imported numbers are not confirmed.
            feedback.textContent = 'Не удалось сохранить сводку в базе. Предыдущий снимок не изменён.';
            return false;
        }
    }

    const transfer = takeAdminUsageImport(nonce);
    if (transfer) void persist(transfer);
    else {
        if (transfer === false) feedback.textContent = 'Эта закладка не связана с текущим браузером. Добавь её заново.';
        void apiRequest('getAdminSupabaseUsage', {}, true).then(result => {
            if (panel.isConnected && result?.success && result.snapshot?.at >= (cached.at || 0) && !attemptedSave) {
                saveAdminResourceCache(key, result.snapshot);
                draw(result.snapshot);
            }
        }).catch(() => {});
    }
    let visibleTip, anchor;
    let pinned = false;
    function reposition() {
        if (!anchor?.isConnected || !visibleTip) return show(null);
        const pos = siteTooltipPosition(anchor.getBoundingClientRect(), visibleTip.getBoundingClientRect());
        if (!pos) return show(null);
        visibleTip.style.left = pos.left + 'px';
        visibleTip.style.top = pos.top + 'px';
    }
    function show(tip, button = null, pin = false) {
        if (visibleTip && visibleTip !== tip) visibleTip.hidden = true;
        visibleTip = tip;
        anchor = button;
        pinned = pin;
        if (tip) {
            tip.hidden = false;
            window.addEventListener('scroll', reposition, true);
            window.addEventListener('resize', reposition);
            reposition();
        } else {
            window.removeEventListener('scroll', reposition, true);
            window.removeEventListener('resize', reposition);
        }
    }
    for (const row of panel.querySelectorAll('.admin-usage-row, [data-usage-help-group]')) {
        const button = row.querySelector('.admin-usage-help');
        const tip = row.querySelector('.admin-usage-tooltip');
        button.addEventListener('pointerenter', event => {
            if (event.pointerType === 'mouse' && !pinned) show(tip, button);
        });
        button.addEventListener('pointerleave', () => {
            if (visibleTip === tip && !pinned && document.activeElement !== button) show(null);
        });
        button.addEventListener('focus', () => show(tip, button));
        button.addEventListener('blur', () => { if (visibleTip === tip) show(null); });
        button.addEventListener('click', () => {
            if (visibleTip === tip && pinned) show(null);
            else show(tip, button, true);
        });
    }
    panel.addEventListener('keydown', event => {
        if (event.key === 'Escape' && visibleTip) {
            event.stopPropagation();
            show(null);
        }
    });
}

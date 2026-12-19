/* ==========================================
   ЛОГОВО НОВЕЛЛ — ГЛАВЫ
   Чтение, настройки и управление главами
   ========================================== */

console.log('📦 chapters.js загружен');

let chapterSortOrder = 'asc';
let chapterNumberCheckTimeout = null;

//======================================================
// ПРОГРЕСС ЧТЕНИЯ
//======================================================

/**
 * ✨ ОБНОВЛЕНО: Отмечает главу прочитанной (вручную или автоматически)
 */
async function handleMarkAsRead(chapterId, novelId, isAutomatic = false) {
    // Используем ID кнопки ИЗ ПАНЕЛИ НАСТРОЕК
    const markReadBtn = document.getElementById('mark-as-read-btn-panel');
    const markUnreadBtn = document.getElementById('mark-as-unread-btn'); // Нужна и вторая кнопка для обновления UI

    // Сначала проверка пользователя
    if (!STATE.currentUser) {
        // Показываем тост только при ручном вызове
        if (!isAutomatic) showToast('Для отслеживания прогресса нужно войти в систему', 'warning');
        return; // Выходим, если не авторизован
    }

    // Взаимодействуем с кнопкой только при ручном вызове
    if (!isAutomatic && markReadBtn) {
        markReadBtn.disabled = true;
        markReadBtn.textContent = 'Сохранение...';
    } else if (!isAutomatic && !markReadBtn) {
        console.warn("handleMarkAsRead вызван вручную, но кнопка 'mark-as-read-btn-panel' не найдена.");
        // Не показываем тост про вход, т.к. пользователь авторизован
    }

    try {
        const response = await apiPostRequest('markChapterRead', { chapter_id: chapterId });

        if (response.success) {
            // Обновляем локальный список ID
            if (window.readChapterIds && !window.readChapterIds.includes(chapterId)) {
                window.readChapterIds.push(chapterId);
            } else if (!window.readChapterIds) {
                window.readChapterIds = [chapterId]; // Инициализируем, если его не было
            }

            // Обновляем UI кнопок в панели (вызовется и для автомат. и для ручного)
            updateMarkReadUnreadButtons(chapterId);

            // Показываем тост только при ручном успешном вызове
            if (!isAutomatic) {
                showToast('Глава отмечена как прочитанная!', 'success');
            } else {
                 console.log(`Автоматическая отметка прочитанным для ${chapterId} успешна.`);
            }

            // Обновляем список глав на странице новеллы (если мы там)
            rerenderChapterListFromState();

            // Очищаем кэш новеллы
            delete STATE.cache.data[`getNovel_${JSON.stringify({id: novelId})}`];

        } else {
            throw new Error(response.error || 'Не удалось сохранить прогресс');
        }
    } catch (error) {
         // Показываем ошибку только при ручном вызове
        if (!isAutomatic) {
            showToast('Ошибка: ' + error.message, 'error');
            // Восстанавливаем кнопку только если это был ручной вызов и кнопка существует
            if (markReadBtn) {
                markReadBtn.textContent = '✔️ Отметить прочитанной';
                markReadBtn.disabled = false;
            }
        } else {
             console.error(`Ошибка автоматической отметки прочитанным для ${chapterId}:`, error);
        }
        // Обновляем кнопки в любом случае при ошибке, чтобы вернуть их в норм. состояние
        updateMarkReadUnreadButtons(chapterId);
    }
}

/**
 * ✨ ОБНОВЛЕНО: Отмечает главу НЕПРОЧИТАННОЙ
 */
async function handleMarkAsUnread(chapterId, novelId) {
    const markUnreadBtn = document.getElementById('mark-as-unread-btn');
    // Кнопка "Отметить прочитанной" тоже нужна для обновления UI
    const markReadBtn = document.getElementById('mark-as-read-btn-panel');

    if (!STATE.currentUser || !markUnreadBtn) {
        showToast('Для изменения статуса нужно войти', 'warning');
        return;
    }

    markUnreadBtn.disabled = true;
    markUnreadBtn.textContent = 'Обновление...';

    try {
        const response = await apiPostRequest('markChapterUnread', { chapter_id: chapterId });

        if (response.success) {
            showToast('Глава отмечена как непрочитанная', 'success');

            // Обновляем локальный список прочитанных ID
            if (window.readChapterIds) {
                window.readChapterIds = window.readChapterIds.filter(id => id !== chapterId);
            }

            // Обновляем состояние кнопок в панели
            updateMarkReadUnreadButtons(chapterId);

            // Очищаем кэш новеллы
            delete STATE.cache.data[`getNovel_${JSON.stringify({id: novelId})}`];

            // Обновляем список глав на странице новеллы
            rerenderChapterListFromState();

        } else {
            throw new Error(response.error || 'Не удалось обновить статус');
        }
    } catch (error) {
        showToast('Ошибка: ' + error.message, 'error');
        // Возвращаем кнопку в исходное состояние при ошибке
        markUnreadBtn.textContent = '❌ Отметить непрочитанной';
        markUnreadBtn.disabled = false;
        // Обновляем кнопки на всякий случай
         updateMarkReadUnreadButtons(chapterId);
    }
}

/**
 * ✨ NEW: Обновляет видимость кнопок "Прочитано"/"Непрочитано" в панели настроек
 */
function updateMarkReadUnreadButtons(currentChapterId) {
    const markUnreadBtn = document.getElementById('mark-as-unread-btn');
    const markReadBtn = document.getElementById('mark-as-read-btn-panel');
    const statusMessage = document.getElementById('read-status-message');

    // Если панель настроек еще не открыта, элементы не будут найдены
    if (!markUnreadBtn || !markReadBtn || !statusMessage) {
        // console.log("Панель настроек чтения не открыта, кнопки не обновлены."); // Можно раскомментировать для отладки
        return;
    }

    // Проверяем статус текущей главы
    const isRead = window.readChapterIds && window.readChapterIds.includes(currentChapterId);

    if (isRead) {
        markUnreadBtn.style.display = 'block'; // Показываем "Отметить непрочитанной"
        markUnreadBtn.disabled = false;
        markUnreadBtn.textContent = '❌ Отметить непрочитанной'; // Стандартный текст
        markReadBtn.style.display = 'none';   // Скрываем "Отметить прочитанной"
        statusMessage.textContent = 'Глава отмечена как прочитанная.';
    } else {
        markUnreadBtn.style.display = 'none';   // Скрываем "Отметить непрочитанной"
        markReadBtn.style.display = 'block';  // Показываем "Отметить прочитанной"
        markReadBtn.disabled = false;
        markReadBtn.textContent = '✔️ Отметить прочитанной'; // Стандартный текст
        statusMessage.textContent = 'Глава еще не прочитана.';
    }
}

async function toggleChapterReadStatus(button, chapterId, novelId, isRead) {
    if (!STATE.currentUser) {
        showToast('Для отслеживания прогресса нужно войти', 'warning');
        return;
    }

    button.disabled = true;
    button.classList.add('is-saving');
    button.setAttribute('aria-busy', 'true');

    try {
        const response = isRead
            ? await apiPostRequest('markChapterUnread', {
                reference: window.currentNovelReferenceV2,
                chapter_id: chapterId,
                novel_id: novelId
            })
            : await apiPostRequest('markChapterRead', {
                reference: window.currentNovelReferenceV2,
                chapter_id: chapterId,
                novel_id: novelId,
                // Ручная отметка из оглавления не означает, что читатель
                // действительно открывал эту главу.
                preserve_last_chapter: true
            });
        if (!response.success) {
            throw new Error(response.error || 'Не удалось изменить статус главы');
        }

        const readIds = new Set((response.read_chapters || window.readChapterIds || []).map(id => String(id)));
        if (isRead) {
            readIds.delete(String(chapterId));
        } else {
            readIds.add(String(chapterId));
        }
        window.readChapterIds = [...readIds];
        window.currentReadingProgress = {
            ...(window.currentReadingProgress || {}),
            progress: response.progress ?? window.currentReadingProgress?.progress ?? 0,
            chapters_read: response.chapters_read ?? readIds.size,
            total_chapters: response.total_chapters ?? window.currentReadingProgress?.total_chapters,
            last_chapter_id: response.last_chapter_id ?? null,
            last_chapter_number: response.last_chapter_number ?? null,
            read_chapters: window.readChapterIds
        };

        updateStartReadingButton(window.currentReadingProgress);
        rerenderChapterListFromState();
        showToast(
            isRead
                ? 'Глава отмечена как непрочитанная'
                : 'Глава отмечена как прочитанная',
            'success'
        );
    } catch (error) {
        button.disabled = false;
        button.classList.remove('is-saving');
        button.removeAttribute('aria-busy');
        showToast('Не удалось изменить статус: ' + error.message, 'error');
    }
}

// Убираем 'chapters' из аргументов
async function loadAndDisplayReadingProgress(novelId) {
    const widget = document.querySelector('.novel-progress');
    let progress = null;
    try {
        const response = await apiRequest('getReadingProgress', { novel_id: novelId });
        if (response.success) progress = response;
    } catch (error) {
        console.warn('Не удалось загрузить прогресс чтения:', error);
    }
    if (widget && !widget.isConnected) return;

    window.currentReadingProgress = progress;
    window.readChapterIds = progress?.read_chapters || [];
    updateStartReadingButton(progress);
    const currentChapterId = new URLSearchParams(window.location.search).get('id');
    updateMarkReadUnreadButtons(currentChapterId);
    rerenderChapterListFromState();
}


// ==========================================
// ОГЛАВЛЕНИЕ И ТОМЫ
// ==========================================


function renderChaptersTableHeaderV2() {
    const hasSignedInReader = Boolean(STATE.currentUser && STATE.currentUser.user_id != null);
    return `
        <div class="chapters-list-header${hasSignedInReader ? ' has-read-toggle' : ''}">
            ${hasSignedInReader ? '<div class="ch-read-toggle" aria-label="Статус чтения"></div>' : ''}
            <div class="ch-num">№</div>
            <div class="ch-title">Название</div>
            <div class="ch-words">Слов</div>
            <div class="ch-updated">Обновлено</div>
            ${STATE.currentUser?.role === 'owner' ? '<div class="ch-actions">Действия</div>' : ''}
        </div>
    `;
}

function renderChaptersListV2(chapters, hasVolumes, canEdit, readChapterIds = [], novelReference = null) {
    if (!chapters || chapters.length === 0) {
        return '<p class="text-muted no-chapters">Пока нет глав</p>';
    }

    // 1. Сортируем ВСЕ главы ОДИН РАЗ правильно
    const sortedChapters = [...chapters].sort((a, b) => {
        const orderMultiplier = chapterSortOrder === 'asc' ? 1 : -1;
        const numA = parseFloat(a.chapter_number) || 0;
        const numB = parseFloat(b.chapter_number) || 0;
        const numCompare = numA - numB;
        if (numCompare !== 0) return orderMultiplier * numCompare;
        const volA = a.volume_order || 0;
        const volB = b.volume_order || 0;
        const volCompare = volA - volB;
        if (volCompare !== 0) return orderMultiplier * volCompare;
        const nameA = a.volume_name || '';
        const nameB = b.volume_name || '';
        return orderMultiplier * nameA.localeCompare(nameB);
    });
    const readChapterIdSet = new Set(
        (readChapterIds || []).map(id => String(id))
    );

    // 2. Если томов нет, просто рендерим отсортированный список
    if (!hasVolumes) {
        return sortedChapters.map(ch => renderChapterItemV2(ch, canEdit, readChapterIdSet.has(String(ch.chapter_id)), novelReference)).join('');
    }

    // 3. Группируем главы по томам (для получения названий и ключей)
    const volumes = {};
    sortedChapters.forEach(ch => {
        const volName = ch.volume_name || 'Основной том'; // Используем "Основной том"
        // Ключ для группировки и сортировки томов
        const volKey = `${String(ch.volume_order || 9999).padStart(5, '0')}-${volName}`;
        if (!volumes[volKey]) {
            volumes[volKey] = { name: volName }; // Нам нужно только имя для заголовка
        }
        // Сами главы хранить здесь больше не нужно
    });

    console.log('Группировка томов:', volumes);

    // 4. Сортируем КЛЮЧИ томов с учетом "Основного тома" и chapterSortOrder
    const sortedVolumeKeys = Object.keys(volumes).sort((keyA, keyB) => {
        const orderMultiplier = chapterSortOrder === 'asc' ? 1 : -1;
        
        // ✨ ФИНАЛЬНОЕ ИСПРАВЛЕНИЕ:
        // Проверяем ключ по имени, а не по номеру "09999"
        const isA_Main = keyA.endsWith('-Основной том');
        const isB_Main = keyB.endsWith('-Основной том');

        // Логика для "Основного тома"
        if (isA_Main && !isB_Main) {
            // A = "Основной", B = "Номерной"
            // Цель (asc): Основной ПЕРВЫЙ. A должен быть ДО B. -> return -1
            // Цель (desc): Основной ПОСЛЕДНИЙ. A должен быть ПОСЛЕ B. -> return 1
            return chapterSortOrder === 'asc' ? -1 : 1; 
        }
        if (!isA_Main && isB_Main) {
            // A = "Номерной", B = "Основной"
            // Цель (asc): Основной (B) ПЕРВЫЙ. A должен быть ПОСЛЕ B. -> return 1
            // Цель (desc): Основной (B) ПОСЛЕДНИЙ. A должен быть ДО B. -> return -1
            return chapterSortOrder === 'asc' ? 1 : -1; 
        }

        // Логика для обычных томов (или если оба основные / оба не основные)
        // Сортируем по полному ключу (который содержит номер тома)
        return keyA.localeCompare(keyB) * orderMultiplier;
    });


    // 5. Рендерим секции томов в ПРАВИЛЬНОМ ПОРЯДКЕ
    return sortedVolumeKeys.map((volKey, volumeIndex) => {
        const volume = volumes[volKey]; // Получаем имя тома

        // ФИЛЬТРУЕМ УЖЕ ОТСОРТИРОВАННЫЙ список глав sortedChapters для текущего тома
        const chaptersForVolume = sortedChapters.filter(ch => {
            const currentVolName = ch.volume_name || 'Основной том';
            const currentVolOrder = ch.volume_order || 9999;
            const currentVolKey = `${String(currentVolOrder).padStart(5, '0')}-${currentVolName}`;
            return currentVolKey === volKey;
        });

        // Если для этого тома нет глав (не должно случиться, но на всякий случай)
        if (chaptersForVolume.length === 0) return '';

        const volumePanelId = `chapter-volume-panel-${volumeIndex}`;

        // Рендерим секцию тома с УЖЕ отсортированными главами
        return `
            <div class="volume-section-v2">
                <button type="button" class="volume-header-v2" aria-expanded="true" aria-controls="${volumePanelId}" onclick="toggleVolumeV2(this)">
                    <span class="volume-title">${escapeHtml(volume.name)}</span>
                    <span class="volume-header-meta">
                        <span class="volume-chapter-count">${chaptersForVolume.length} ${getNounEnding(chaptersForVolume.length, 'глава', 'главы', 'глав')}</span>
                        <span class="volume-toggle-icon" aria-hidden="true">${renderUiIcon('chevron-down')}</span>
                    </span>
                </button>
                <div class="volume-chapters-v2" id="${volumePanelId}">
                    ${renderChaptersTableHeaderV2()}
                    ${chaptersForVolume.map(ch => renderChapterItemV2(ch, canEdit, readChapterIdSet.has(String(ch.chapter_id)), novelReference)).join('')}
                </div>
            </div>
        `;
    }).join('');
}

/**
 * НОВАЯ ВЕРСИЯ: Рендерит одну строку (главу) для списка V2
 */
function isChapterPublicationHeld(chapter) {
    return String(chapter?.publish_at || '').startsWith('9999-12-31');
}

function renderChapterItemV2(chapter, canEdit, isRead, novelReference = null) {
    const isOwner = STATE.currentUser?.role === 'owner';
    const canTrackReading = Boolean(
        STATE.currentUser &&
        STATE.currentUser.user_id !== null &&
        STATE.currentUser.user_id !== undefined && !chapter.is_future
    );
    const readClass = isRead ? 'read' : 'unread'; // Класс для подсветки
    const chapterNovelReference = novelReference || chapter.novel_slug || chapter.novel_id;

    // Форматируем даты для отображения и для tooltip
    const updatedDateStr = formatDateOnly(chapter.updated_at || chapter.created_at);
    const createdDateStr = formatDateTooltip(chapter.created_at);
    const tooltipText = `Добавлено: ${createdDateStr}`;
    const scheduleLabel = isChapterPublicationHeld(chapter) ? 'Черновик. Дата выхода не назначена.' : chapter.is_future
        ? `Отложенная глава. Выход ${formatDateTooltip(chapter.publish_at)}`
        : '';
    const wordCount = formatNumber(chapter.word_count || 0);
    const chapterName = escapeHtml(chapter.chapter_title || '');

    // --- ✨ НОВАЯ ЛОГИКА ДЛЯ КНОПОК ---
    let actionsHtml = '';
    if (canEdit && STATE.isChapterEditMode) {
        // РЕЖИМ РЕДАКТИРОВАНИЯ: Показываем кнопки "Edit" и "Delete"
        actionsHtml = `
            <button class="btn btn-sm btn-icon" title="Редактировать" onclick="event.stopPropagation(); navigateTo('edit-chapter', {novel: ${inlineStringArgument(chapterNovelReference)}, chapter: ${inlineStringArgument(chapter.chapter_number)}})">
                ${renderUiIcon('edit')}
            </button>
            <button class="btn btn-sm btn-icon btn-danger" title="Удалить" onclick="event.stopPropagation(); handleDeleteChapter(${inlineStringArgument(chapter.chapter_id)}, ${inlineStringArgument(chapter.chapter_title)})">
                ${renderUiIcon('trash')}
            </button>
        `;
    } else if (isOwner) {
        // ОБЫЧНЫЙ РЕЖИМ: Показываем "Docs" для владельца
        actionsHtml = `
            <a href="https://docs.google.com/document/d/${encodeURIComponent(chapter.file_id)}/edit"
               target="_blank" rel="noopener"
               class="btn btn-sm btn-ghost chapter-docs-link"
               title="Открыть в Google Docs"
               onclick="event.stopPropagation()">
                ${renderUiIcon('file-text')} Docs
            </a>
        `;
    }
    // -----------------------------

    return `
        <div class="chapter-item-v2 ${readClass}${canTrackReading ? ' has-read-toggle' : ''}" data-toc-chapter="${encodeURIComponent(chapter.chapter_id ?? '')}">
            ${canTrackReading ? `
                <div class="ch-read-toggle">
                    <button type="button"
                            class="chapter-read-toggle-btn${isRead ? ' is-read' : ' is-unread'}"
                            data-tooltip="${isRead ? 'Отметить непрочитанной' : 'Отметить прочитанной'}"
                            aria-label="${isRead ? 'Отметить главу непрочитанной' : 'Отметить главу прочитанной'}"
                            onclick="event.stopPropagation(); toggleChapterReadStatus(this, ${inlineStringArgument(chapter.chapter_id)}, ${inlineStringArgument(chapter.novel_id)}, ${isRead})">
                        ${renderUiIcon(isRead ? 'eye-off' : 'eye')}
                    </button>
                </div>
            ` : ''}
            <div class="ch-num">${escapeHtml(String(chapter.chapter_number))}</div>
            <div class="ch-title">
                <a href="?page=chapter-read&novel=${encodeURIComponent(chapterNovelReference)}&chapter=${encodeURIComponent(chapter.chapter_number)}" onclick="handleLinkClick(event)">
                    ${chapterName || 'Без названия'}
                </a>
                ${scheduleLabel ? `
                    <span class="chapter-scheduled-icon" role="img" tabindex="0" aria-label="${scheduleLabel}" data-tooltip="${scheduleLabel}">
                        ${renderUiIcon('clock')}
                    </span>
                ` : ''}
                <span class="chapter-compact-meta"><span tabindex="0" data-tooltip="${tooltipText}" aria-description="${tooltipText}">${updatedDateStr}</span><span>${wordCount} сл.</span></span>
            </div>
            <div class="ch-words">${wordCount}</div>
            <div class="ch-updated" tabindex="0" data-tooltip="${tooltipText}" aria-description="${tooltipText}">${updatedDateStr}</div>
            ${actionsHtml ? `<div class="ch-actions"><span class="chapter-row-actions">${actionsHtml}</span></div>` : ''}
        </div>
    `;
}

/**
 * НОВАЯ ВЕРСИЯ: Переключает порядок сортировки глав V2
 */
function toggleChapterOrderV2() {
    chapterSortOrder = chapterSortOrder === 'asc' ? 'desc' : 'asc';

    // Подсказка объясняет порядок, который включится следующим нажатием.
    const sortBtn = document.getElementById('chapter-sort-btn-v2');
    if (sortBtn) {
        const sortLabel = chapterSortOrder === 'asc' ? 'Показать сначала новые главы' : 'Показать сначала старые главы';
        sortBtn.title = sortLabel;
        sortBtn.setAttribute('aria-label', sortLabel);
    }

    // Перерисовываем список глав
    const container = document.getElementById('chapters-list-v2');
    if (container && window.currentNovelChaptersV2) {
        container.innerHTML = renderChaptersListV2(
            window.currentNovelChaptersV2,
            window.currentNovelHasVolumesV2,
            window.currentNovelCanEditV2,
            window.readChapterIds || [], // Передаем прочитанные ID
            window.currentNovelReferenceV2
        );
    }
}

/**
 * НОВАЯ ВЕРСИЯ: Сворачивает/разворачивает том V2
 */
function revealChapterInToc(chapterId) {
    const list = document.getElementById('chapters-list-v2');
    if (!list || !chapterId) return;
    const encoded = encodeURIComponent(chapterId);
    const row = Array.from(list.querySelectorAll('[data-toc-chapter]')).find(item => item.dataset.tocChapter === encoded);
    if (!row) {
        list.scrollIntoView({ behavior: 'instant', block: 'center' });
        return;
    }
    const volume = row.closest('.volume-section-v2.collapsed');
    const button = volume?.querySelector('.volume-header-v2');
    if (button) toggleVolumeV2(button);
    row.querySelector('.ch-title a')?.focus({ preventScroll: true });
    row.scrollIntoView({ behavior: 'instant', block: 'center' });
}

function toggleVolumeV2(headerElement) {
    const volumeSection = headerElement.closest('.volume-section-v2');
    if (volumeSection) {
        const collapsed = volumeSection.classList.toggle('collapsed');
        headerElement.setAttribute('aria-expanded', String(!collapsed));
    }
}

function toggleChapterEditMode(button, forceCancel = false) {
    if (forceCancel) {
        STATE.isChapterEditMode = false;
    } else {
        STATE.isChapterEditMode = !STATE.isChapterEditMode;
    }

    const mainBtn = document.getElementById('toggle-chapter-edit-btn');
    const cancelBtn = document.getElementById('cancel-chapter-edit-btn');
    const listContainer = document.getElementById('chapters-list-v2');

    if (STATE.isChapterEditMode) {
        if (mainBtn) {
            mainBtn.innerHTML = renderUiIcon('check');
            mainBtn.title = 'Готово';
            mainBtn.setAttribute('aria-label', 'Готово');
        }
        if (cancelBtn) cancelBtn.style.display = 'inline-block';
        if (listContainer) listContainer.classList.add('edit-mode');
    } else {
        if (mainBtn) {
            mainBtn.innerHTML = renderUiIcon('edit');
            mainBtn.title = 'Редактировать главы';
            mainBtn.setAttribute('aria-label', 'Редактировать главы');
        }
        if (cancelBtn) cancelBtn.style.display = 'none';
        if (listContainer) listContainer.classList.remove('edit-mode');
    }

    // Перерисовываем список глав, чтобы показать/скрыть кнопки
    rerenderChapterListFromState();
}

/**
 * ✨ NEW: Вспомогательная функция для перерисовки списка глав
 */
function rerenderChapterListFromState() {
    const container = document.getElementById('chapters-list-v2');
    if (container && window.currentNovelChaptersV2) {
        container.innerHTML = renderChaptersListV2(
            window.currentNovelChaptersV2,
            window.currentNovelHasVolumesV2,
            window.currentNovelCanEditV2,
            window.readChapterIds || [],
            window.currentNovelReferenceV2
        );
    }
}

// ==========================================
// ЗАПУСК ЧТЕНИЯ
// ==========================================

// Начинаем с первой главы или возвращаемся к последней реально открытой.
function startReading() {
    // Проверяем, есть ли вообще главы для этой новеллы
    if (window.currentNovelChapters && window.currentNovelChapters.length > 0) {

        // ✨ ИЗМЕНЕНИЕ: Находим главу с минимальным номером
        // Сначала копируем массив, чтобы не менять исходный
        const chaptersCopy = [...window.currentNovelChapters];

        // Сортируем копию ТОЛЬКО по возрастанию номера (и тома)
        chaptersCopy.sort((a, b) => {
            // Сначала по номеру тома (если есть)
            const volCompare = (a.volume_order || 0) - (b.volume_order || 0);
            if (volCompare !== 0) return volCompare;
            // Затем по номеру главы
            return (parseFloat(a.chapter_number) || 0) - (parseFloat(b.chapter_number) || 0);
        });

        // Для вошедшего читателя продолжаем с последней реально открытой главы.
        // Кнопка хранит тот же выбор, который показан её подписью.
        const startButton = document.getElementById('start-reading-btn');
        const buttonChapter = startButton?.dataset.chapterId
            ? chaptersCopy.find(chapter => String(chapter.chapter_id) === String(startButton.dataset.chapterId))
            : startButton?.dataset.chapterNumber
                ? chaptersCopy.find(chapter => String(chapter.chapter_number) === String(startButton.dataset.chapterNumber))
                : null;
        // Если сохранённая глава стала недоступна, безопасно начинаем с первой.
        const targetChapter = buttonChapter || findLastOpenedChapter() || chaptersCopy[0];
        const novelReference = window.currentNovelReferenceV2 || targetChapter.novel_id;

        // Переходим на выбранную главу
        navigateTo('chapter-read', {
            novel: novelReference,
            chapter: targetChapter.chapter_number
        });

    } else {
        // Если глав нет, показываем сообщение
        showAlertModal('Нет глав', 'Пока нет доступных глав для чтения', 'info');
    }
}


// ==========================================
// ФОРМАТИРОВАНИЕ ТЕКСТА ГЛАВЫ
// ==========================================

function normalizeChapterRichColor(color) {
    const value = String(color || '').trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/i.test(value)) return value;
    const rgb = value.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (!rgb) return '';
    return `#${rgb.slice(1, 4)
        .map(channel => Math.max(0, Math.min(255, Number(channel))).toString(16).padStart(2, '0'))
        .join('')}`;
}

const CHAPTER_BASE_PX = 18;

function normalizeChapterRichSize(size, fallback = CHAPTER_BASE_PX) {
    const numeric = Number(size);
    return Number.isFinite(numeric) && numeric >= 10 && numeric <= 48
        ? Math.round(numeric)
        : fallback;
}

function parseChapterRichDocument(value) {
    if (!value) return null;

    try {
        const parsed = typeof value === 'string' ? JSON.parse(value) : value;
        if (!parsed || !Array.isArray(parsed.blocks)) return null;
        return {
            version: parsed.version === 2 ? 2 : 1,
            blocks: parsed.blocks
        };
    } catch (error) {
        console.warn('Не удалось прочитать форматирование главы:', error);
        return null;
    }
}

function findLastOpenedChapter(progress = window.currentReadingProgress) {
    const chapters = window.currentNovelChapters || [];
    if (!progress || !chapters.length) return null;

    return chapters.find(chapter => (
        progress.last_chapter_id != null &&
        String(chapter.chapter_id) === String(progress.last_chapter_id)
    )) || chapters.find(chapter => (
        progress.last_chapter_number != null &&
        String(chapter.chapter_number) === String(progress.last_chapter_number)
    )) || null;
}

function updateStartReadingButton(progress = window.currentReadingProgress) {
    const buttons = document.querySelectorAll('.start-reading-btn');

    const lastOpenedChapter = findLastOpenedChapter(progress);
    buttons.forEach(button => {
        button.textContent = lastOpenedChapter ? 'Продолжить чтение' : 'Начать чтение';
        button.disabled = false;
        button.removeAttribute('aria-busy');
        button.dataset.mode = lastOpenedChapter ? 'continue' : 'start';
        if (lastOpenedChapter) {
            button.dataset.chapterId = lastOpenedChapter.chapter_id;
            button.dataset.chapterNumber = lastOpenedChapter.chapter_number;
        } else {
            delete button.dataset.chapterId;
            delete button.dataset.chapterNumber;
        }
    });

    const meter = document.querySelector('[data-reading-progress]');
    if (meter) {
        const chapters = new Set((window.currentNovelChapters || []).filter(chapter => !chapter.is_future).map(chapter => String(chapter.chapter_id)));
        const read = new Set((progress?.read_chapters || []).map(String));
        const completed = [...read].filter(id => chapters.has(id)).length;
        meter.value = completed;
        const percent = completed === meter.max ? 100 : Math.min(99, Math.round(100 * completed / meter.max));
        document.querySelector('[data-reading-progress-count]').textContent = `${completed} / ${meter.max} · ${percent}%`;
    }
}

function getChapterNovelReference(chapter) {
    const useSlug = (chapter?.novel_access_type === 'link_only' || chapter?.novel_access_type === 'private') && chapter?.novel_slug;
    return useSlug ? chapter.novel_slug : chapter?.novel_id;
}

function getChapterHistoryKey(entryId) {
    return 'novel_lair_chapter_scroll_' + (STATE.currentUser?.user_id ?? 'guest') + '_' + entryId;
}

function readChapterHistoryScroll(entryId) {
    try {
        const value = sessionStorage.getItem(getChapterHistoryKey(entryId));
        const y = Number(value);
        return value !== null && Number.isFinite(y) && y >= 0 ? y : 0;
    } catch {
        return 0;
    }
}

async function setupChapterHistoryScroll(entryId, restoreFromHistory) {
    const y = restoreFromHistory ? readChapterHistoryScroll(entryId) : 0;
    if (y > 0 && document.fonts?.status === 'loading') {
        await Promise.race([document.fonts.ready, new Promise(resolve => setTimeout(resolve, 300))]);
    }
    if (history.state?.readerEntryId !== entryId || pendingPageRender) return;

    const body = document.body;
    const scrollInBody = body && document.scrollingElement !== body && body.scrollHeight > body.clientHeight &&
        /^(auto|scroll|overlay)$/.test(window.getComputedStyle(body).overflowY);
    const scroller = scrollInBody ? body : window;
    scroller.scrollTo({ top: y, behavior: 'instant' });
    const scrollKey = getChapterHistoryKey(entryId);
    const rememberScroll = () => {
        try {
            sessionStorage.setItem(scrollKey, String(scrollInBody ? body.scrollTop : window.scrollY));
        } catch {
            // Reading still works when browser storage is blocked.
        }
    };
    let timer = null;
    const checkpointScroll = () => {
        if (timer !== null) return;
        timer = setTimeout(() => {
            timer = null;
            rememberScroll();
        }, 200);
    };
    const flushScroll = () => {
        clearTimeout(timer);
        timer = null;
        rememberScroll();
    };
    scroller.addEventListener('scroll', checkpointScroll, { passive: true });
    window.addEventListener('pagehide', flushScroll);
    window.chapterReadingPositionCleanup = () => {
        flushScroll();
        scroller.removeEventListener('scroll', checkpointScroll);
        window.removeEventListener('pagehide', flushScroll);
        window.chapterReadingPositionCleanup = null;
    };
}

const CHAPTER_NEW_IMAGE_LIMIT = 4;
const CHAPTER_IMAGE_DATA = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
const CHAPTER_IMAGE_ID = /^[A-Za-z0-9_.:-]{1,160}$/;

function safeChapterImageSource(value) {
    if (!value) return '';
    try {
        const url = new URL(value);
        if (url.protocol !== 'https:' || url.port || url.username || url.password) return '';
        return (url.hostname.endsWith('.googleusercontent.com') || (url.hostname === 'docs.google.com' && url.pathname.startsWith('/docs-images-rt/')))
            ? url.href : '';
    } catch {
        return '';
    }
}

function renderChapterImage(image, editing = false, allowDraftImages = false) {
    const id = CHAPTER_IMAGE_ID.test(image.id || '') ? image.id : '';
    const data = (editing || allowDraftImages) && String(image.data || '').length <= 1398130 &&
        CHAPTER_IMAGE_DATA.test(image.data || '') ? image.data : '';
    if (!id && !data) return '';
    const src = id ? safeChapterImageSource(image.src) : data;
    const alt = escapeHtml(String(image.alt || 'Иллюстрация к главе').slice(0, 160));
    const content = src
        ? `<img src="${escapeHtml(src)}" alt="${alt}" draggable="false" decoding="async"${editing ? '' : ' loading="lazy" referrerpolicy="no-referrer"'}>`
        : '<span class="chapter-inline-image-unavailable">Иллюстрация недоступна</span>';
    if (!editing) return `<span class="chapter-inline-image">${content}</span>`;
    return `<span class="chapter-inline-image" contenteditable="false" data-chapter-image="1" data-image-id="${id}" data-image-alt="${alt}">
        ${content}<button type="button" class="chapter-inline-image-remove" aria-label="Удалить иллюстрацию" title="Удалить иллюстрацию">×</button>
    </span>`;
}

async function prepareChapterImage(file) {
    if (!file.size || file.size > 20 * 1024 * 1024 || !/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) {
        throw new Error('Выберите изображение JPG, PNG, WebP или GIF размером до 20 МБ.');
    }
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        try {
            await image.decode();
        } catch {
            throw new Error('Не удалось открыть изображение. Попробуйте другой файл.');
        }
        if (image.naturalWidth * image.naturalHeight > 50_000_000) {
            throw new Error('У изображения слишком большое разрешение. Сначала уменьшите его.');
        }
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { alpha: false });
        const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
        for (const [size, quality] of [[1, .84], [1, .7], [.8, .75], [.6, .7], [.45, .65]]) {
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale * size));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale * size));
            context.fillStyle = '#fff';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            const data = canvas.toDataURL('image/jpeg', quality);
            // Stay below the API budget and leave room in local draft storage.
            if (data.length <= 820000 && CHAPTER_IMAGE_DATA.test(data)) {
                return { data, alt: String(file.name || '').replace(/\.[^.]+$/, '').slice(0, 160) || 'Иллюстрация к главе' };
            }
        }
        throw new Error('Не удалось уменьшить иллюстрацию. Попробуйте файл меньшего размера.');
    } finally {
        URL.revokeObjectURL(url);
    }
}

function chapterRichHasImages(value) {
    return parseChapterRichDocument(value)?.blocks.some(block =>
        Array.isArray(block.runs) && block.runs.some(run => !!run?.image)
    ) || false;
}

function renderChapterRichRuns(runs = [], editing = false, allowDraftImages = false) {
    const groups = [];
    for (const run of runs) {
        if (run.image) {
            const html = renderChapterImage(run.image, editing, allowDraftImages);
            if (html) groups.push({ term: null, html });
            continue;
        }
        let content = escapeHtml(run.text || '').replace(/\n/g, '<br>');
        if (!content) continue;
        if (run.bold) content = `<strong>${content}</strong>`;
        if (run.italic) content = `<em>${content}</em>`;
        if (run.underline) content = `<u>${content}</u>`;
        if (run.strike) content = `<s>${content}</s>`;

        const styles = [];
        const color = normalizeChapterRichColor(run.color);
        const size = run.size ? normalizeChapterRichSize(run.size) : CHAPTER_BASE_PX;
        if (color) styles.push(`color:${color}`);
        // Keep absolute sizes in the editor, but scale with the reader in preview and reading mode.
        if (size !== CHAPTER_BASE_PX) {
            styles.push(editing ? `font-size:${size}px` : `font-size:${size / CHAPTER_BASE_PX}em`);
        }
        if (styles.length) content = `<span style="${styles.join(';')}">${content}</span>`;
        const term = run.term && window.NovelDescription.descriptionTermReference(run.term);
        if (groups.length && groups.at(-1).term === term) groups.at(-1).html += content;
        else groups.push({ term, html: content });
    }
    return groups.map(({ term, html }) => term ? window.NovelDescription.renderPhraseMark(term, html, editing) : html).join('');
}

function renderChapterRichContent(value, fallbackText = '', allowDraftImages = false) {
    const documentData = parseChapterRichDocument(value);
    if (!documentData) return formatChapterText(fallbackText);

    const blocks = documentData.blocks.map(block => {
        if (block.type === 'divider') return '<hr class="chapter-divider">';
        const content = renderChapterRichRuns(Array.isArray(block.runs) ? block.runs : [], false, allowDraftImages);
        if (block.type === 'quote') {
            return `<blockquote class="chapter-quote"><p>${content || '<br>'}</p></blockquote>`;
        }
        return `<p>${content || '<br>'}</p>`;
    }).join('');

    return `<div class="chapter-rich-content">${blocks}</div>`;
}

function chapterRichDocumentToPlainText(value) {
    const documentData = parseChapterRichDocument(value);
    if (!documentData) return '';

    return documentData.blocks.map(block => {
        if (block.type === 'divider') return '';
        return (block.runs || []).map(run => run.text || '').join('');
    }).join('\n');
}

function renderChapterEditorContent(value, fallbackText = '') {
    const documentData = parseChapterRichDocument(value);
    if (!documentData) {
        return (fallbackText || '').split('\n').map(line =>
            `<p>${line ? escapeHtml(line) : '<br>'}</p>`
        ).join('');
    }

    return documentData.blocks.map(block => {
        if (block.type === 'divider') return '<hr>';
        const content = renderChapterRichRuns(block.runs || [], true) || '<br>';
        return block.type === 'quote'
            ? `<blockquote>${content}</blockquote>`
            : `<p>${content}</p>`;
    }).join('');
}

function collectChapterEditorRuns(root) {
    const runs = [];

    const appendRun = (text, style) => {
        if (!text) return;
        const normalized = {
            text,
            ...(style.term && { term: style.term }),
            bold: !!style.bold,
            italic: !!style.italic,
            underline: !!style.underline,
            strike: !!style.strike,
            color: normalizeChapterRichColor(style.color),
            size: style.size && style.size !== CHAPTER_BASE_PX ? normalizeChapterRichSize(style.size) : null
        };
        const previous = runs[runs.length - 1];
        const sameStyle = previous && !previous.image &&
            previous.term === normalized.term &&
            previous.bold === normalized.bold &&
            previous.italic === normalized.italic &&
            previous.underline === normalized.underline &&
            previous.strike === normalized.strike &&
            previous.color === normalized.color &&
            previous.size === normalized.size;
        if (sameStyle) previous.text += text;
        else runs.push(normalized);
    };

    const walk = (node, inherited = {}) => {
        if (node.nodeType === Node.TEXT_NODE) {
            appendRun(node.nodeValue || '', inherited);
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;

        const element = node;
        if (element.dataset?.chapterImage) {
            const alt = String(element.dataset.imageAlt || '').slice(0, 160);
            const id = element.dataset.imageId || '';
            const src = element.querySelector('img')?.getAttribute('src') || '';
            if (CHAPTER_IMAGE_ID.test(id)) {
                runs.push({ image: { id, src: safeChapterImageSource(src), alt } });
            } else if (src.length <= 1398130 && CHAPTER_IMAGE_DATA.test(src)) {
                runs.push({ image: { data: src, alt } });
            }
            return;
        }
        if (element.tagName === 'BR') {
            appendRun('\n', inherited);
            return;
        }

        if (['P', 'DIV'].includes(element.tagName) && runs.length > 0) {
            const lastText = runs[runs.length - 1]?.text || '';
            if (!lastText.endsWith('\n')) appendRun('\n', inherited);
        }

        const style = { ...inherited };
        if (element.dataset?.glossaryTerm) style.term = window.NovelDescription.descriptionTermReference(element.dataset.glossaryTerm);
        if (['B', 'STRONG'].includes(element.tagName)) style.bold = true;
        if (['I', 'EM'].includes(element.tagName)) style.italic = true;
        if (element.tagName === 'U') style.underline = true;
        if (['S', 'STRIKE', 'DEL'].includes(element.tagName)) style.strike = true;

        const computedColor = element.style?.color || element.getAttribute?.('color') || '';
        const normalizedColor = normalizeChapterRichColor(computedColor);
        if (normalizedColor) style.color = normalizedColor;

        const fontSize = parseFloat(element.style?.fontSize || '');
        if (Number.isFinite(fontSize)) style.size = fontSize;

        Array.from(element.childNodes).forEach(child => walk(child, style));
    };

    Array.from(root.childNodes).forEach(node => walk(node, {}));
    return runs.filter(run => run.text !== '');
}

function serializeChapterEditorContent() {
    const editor = document.getElementById('chapter-content-editor');
    if (!editor) return null;

    const blocks = [];
    let inlineBuffer = [];

    const flushInlineBuffer = () => {
        if (inlineBuffer.length === 0) return;
        const holder = document.createElement('div');
        inlineBuffer.forEach(node => holder.appendChild(node.cloneNode(true)));
        blocks.push({ type: 'paragraph', runs: collectChapterEditorRuns(holder) });
        inlineBuffer = [];
    };

    Array.from(editor.childNodes).forEach(node => {
        if (node.nodeType === Node.TEXT_NODE) {
            inlineBuffer.push(node);
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;

        const tag = node.tagName;
        if (tag === 'HR') {
            flushInlineBuffer();
            blocks.push({ type: 'divider', runs: [] });
        } else if (tag === 'BLOCKQUOTE') {
            flushInlineBuffer();
            blocks.push({ type: 'quote', runs: collectChapterEditorRuns(node) });
        } else if (['P', 'DIV'].includes(tag)) {
            flushInlineBuffer();
            blocks.push({ type: 'paragraph', runs: collectChapterEditorRuns(node) });
        } else {
            inlineBuffer.push(node);
        }
    });
    flushInlineBuffer();

    if (blocks.length === 0) blocks.push({ type: 'paragraph', runs: [] });

    return {
        version: 2,
        blocks
    };
}

function formatChapterInline(text) {
    let html = escapeHtml(text);

    html = html
        .replace(/~~([^~\n]+)~~/g, '<s>$1</s>')
        .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
        .replace(/__([^_\n]+)__/g, '<u>$1</u>')
        .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

    return html;
}

function formatChapterText(text) {
    if (!text) return '';

    const result = [];
    let quoteLines = [];

    const flushQuote = () => {
        if (quoteLines.length === 0) return;
        result.push(`<blockquote class="chapter-quote">${quoteLines
            .map(line => `<p>${formatChapterInline(line)}</p>`)
            .join('')}</blockquote>`);
        quoteLines = [];
    };

    text.split('\n').forEach(line => {
        const trimmed = line.trim();

        if (/^>\s?/.test(trimmed)) {
            quoteLines.push(trimmed.replace(/^>\s?/, ''));
            return;
        }

        flushQuote();

        if (/^(---|\*\*\*|___)$/.test(trimmed)) {
            result.push('<hr class="chapter-divider">');
        } else if (!trimmed) {
            result.push('<br>');
        } else {
            result.push(`<p>${formatChapterInline(line)}</p>`);
        }
    });

    flushQuote();
    return result.join('');
}

function getChapterPlainText(text) {
    return (text || '')
        .replace(/^(>\s?)/gm, '')
        .replace(/^(---|\*\*\*|___)$/gm, '')
        .replace(/(\*\*|__|~~|\*)/g, '');
}

// ==========================================
// СТРАНИЦА ЧТЕНИЯ
// ==========================================

// Заменяем существующую renderChapterReadPage
async function renderChapterReadPage(
    chapterReference,
    chapterNumber = null,
    { previousReaderEntryId = null, restoreFromHistory = false, managerPreview = false } = {}
) {
    const container = document.getElementById('page-content-container');
    if (!container) return;

    setChapterLoading(true);
    
    container.innerHTML = `<div class="page-content chapter-read-page"></div>`;
    
    try {
        const requestParams =
            chapterNumber !== null
                ? {
                    novel: chapterReference,
                    chapter: chapterNumber
                }
                : {
                    id: chapterReference
                };

        if (managerPreview) requestParams.preview = '1';
        const response = await apiRequest(
            'getChapter',
            requestParams
        );
        
        if (response.success && response.chapter) {
            if (pendingPageRender) return;
            const chapter = managerPreview ? { ...response.chapter, managerPreview: true } : response.chapter;
            const chapterId = chapter.chapter_id;

            window.currentChapterData = chapter;
            setPageTitle(`${chapter.chapter_title || `Глава ${chapter.chapter_number}`} · ${chapter.novel_title || 'Новелла'}`);

            // Приводим адрес к новому понятному формату.
            // Старые ссылки с id после загрузки тоже будут заменены.
            const canonicalUrl = new URL(window.location.href);

            canonicalUrl.search = '';
            canonicalUrl.searchParams.set('page', 'chapter-read');
            const novelReference = getChapterNovelReference(chapter);
            canonicalUrl.searchParams.set('novel', novelReference);
            canonicalUrl.searchParams.set(
                'chapter',
                chapter.chapter_number
            );

            const entryId = previousReaderEntryId || (window.crypto?.randomUUID?.() ?? (Date.now() + '-' + Math.random()));
            window.history.scrollRestoration = 'manual';
            window.history.replaceState(
                {
                    readerEntryId: entryId,
                    ...(managerPreview && { managerPreview, crumbOrigin: history.state?.crumbOrigin }),
                    page: 'chapter-read',
                    params: {
                        novel: String(novelReference),
                        chapter: String(chapter.chapter_number)
                    }
                },
                '',
                canonicalUrl
            );

            window.readChapterIds = (chapter.allChapters || []).filter(item => item.isRead).map(item => item.chapter_id);
            renderChapterContentV2(chapter);

            await setupChapterHistoryScroll(entryId, restoreFromHistory);
            if (!pendingPageRender && !managerPreview) trackOpenedChapter(chapter, entryId, restoreFromHistory);
        } else {
            const error = new Error(response.error || 'Глава не найдена');
            error.code = response.code;
            throw error;
        }
    } catch (error) {
        if (!error.apiRequest && !error.code) reportBrowserIncident('RENDER_FAILED');
        const temporarilyUnavailable = error.code === 'CHAPTER_TEXT_UNAVAILABLE';
        const notFound = error.status === 404 || error.code === 'CHAPTER_NOT_FOUND';
        const inaccessible = notFound || [400, 403].includes(error.status);
        const title = temporarilyUnavailable ? 'Текст главы временно недоступен' :
            notFound ? 'Глава не найдена' : inaccessible ? 'Не удалось открыть главу' : 'Не удалось загрузить главу';
        const description = temporarilyUnavailable ? 'Попробуйте открыть главу чуть позже.' :
            inaccessible ? 'Проверьте ссылку или выберите главу в оглавлении.' : 'Проверьте соединение и попробуйте ещё раз.';
        document.getElementById('main-header')?.classList.remove('is-hidden');
        renderReadingError(container, { title, description, notFound, retry: inaccessible ? null : retryReadingPage,
            novelId: chapterNumber !== null ? chapterReference : null });
    } finally {
        setChapterLoading(false);
    }
}

function renderChapterContentV2(chapter) {
    const container = document.querySelector('.chapter-read-page');
    const ref = getChapterNovelReference(chapter);
    const novel = encodeURIComponent(ref);
    const back = chapter.managerPreview
        ? `<a href="?page=manage-chapters&amp;id=${novel}" data-breadcrumb-origin="manage-chapters" onclick="handleLinkClick(event)" class="btn-reader-back">
            ${renderUiIcon('arrow-left')}<span>К управлению главами</span></a>`
        : `<a href="?page=novel-details&amp;id=${novel}" onclick="handleLinkClick(event)" class="btn-reader-back">
        ${renderUiIcon('arrow-left')}<span>${escapeHtml(chapter.novel_title || 'К новелле')}</span></a>`;
    const description = `<a href="?page=novel-details&id=${novel}" onclick="handleLinkClick(event)" class="btn btn-nav-toc">Описание</a>`;
    const content = chapter.content || chapter.content_rich
        ? renderChapterRichContent(chapter.content_rich, chapter.content)
        : '<p class="no-content">Текст главы пока не загружен</p>';
    setupChapterReader(container, chapter, { back, description, content });
    const text = container.querySelector('#chapter-text');
    setupDescriptionGlossaryLinks(text, ref);
    resolveDescriptionRequests(text);
}

// ==========================================
// ФОРМА ГЛАВЫ (ВИРТУАЛЬНАЯ СТРАНИЦА)
// ==========================================

function formatChapterDateTimeLocal(dateString) {
    if (!dateString) return '';

    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return '';

    const localDate = new Date(
        date.getTime() - date.getTimezoneOffset() * 60 * 1000
    );

    return localDate.toISOString().slice(0, 16);
}

function returnFromChapterEditor() {
    const target = window.currentChapterEditorReturnTarget;
    if ((target?.page === 'profile' && history.state?.fromProjects) ||
        (target?.page === 'manage-chapters' && history.state?.fromChapterManager)) {
        history.back();
        return;
    }
    if (target?.page) {
        navigateTo(target.page, target.params || {});
        return;
    }
    goBackInHistory();
}

async function renderChapterFormPage(
    novelId = null,
    chapterId = null,
    chapterNumber = null,
    returnTo = null,
    suggestedNumber = null
) {
    const container = document.getElementById('page-content-container');
    if (!container) return;

    const isEdit = !!chapterId || (chapterNumber !== null && chapterNumber !== undefined && chapterNumber !== '');
    
    // ✅ КРИТИЧНО: Объявляем переменные ВНЕ блока try
    let chapterData = null;
    let novelData = null;
    let nextChapterNumber = '';
    let lastVolumeName = '';
    let uniqueVolumes = [];
    const loading = showChapterDeskLoading(container);
    const request = loading.request = {};

    try {
        // Если это редактирование, сначала получаем данные главы
        if (isEdit) {
            const requestParams = chapterId
                ? { id: chapterId }
                : { novel: novelId, chapter: chapterNumber };
            const chapterResponse = await apiRequest('getChapterForEdit', requestParams, true);
            if (chapterResponse.success && chapterResponse.chapter) {
                chapterData = chapterResponse.chapter;
                novelData = chapterResponse.novel || null;
                chapterId = chapterData.chapter_id;
                novelId = chapterData.novel_id;
            } else {
                throw new Error(chapterResponse.error || 'Не удалось найти главу.');
            }
        }

        // Получаем данные новеллы
        if (!novelData) {
            if (!novelId) {
                throw new Error('Не указан ID новеллы для создания главы.');
            }

            const novelResponse = await apiRequest('getNovel', { id: novelId }, true);
            if (novelResponse.success && novelResponse.novel) {
                novelData = novelResponse.novel;
                novelId = novelData.novel_id;
            } else {
                throw new Error(novelResponse.error || 'Новелла не найдена.');
            }
        }

        // ✨ Автозаполнение номера главы
        if (!isEdit) {
            if (novelData.can_add_chapters === false) throw new Error('У вас нет прав на добавление глав');
            console.log('🔍 Запрашиваем следующий номер для новеллы:', novelId);
            const nextNumResponse = await apiRequest('getNextChapterNumber', { novel_id: novelId });
            console.log('📥 Ответ от сервера:', nextNumResponse);
            
            if (nextNumResponse.success) {
                nextChapterNumber = nextNumResponse.next_number;
                console.log('✅ Следующий номер главы:', nextChapterNumber);
            } else {
                console.warn('⚠️ Не удалось получить следующий номер:', nextNumResponse.error);
            }
        }
        
        // ✨ Автозаполнение тома
        if (!isEdit && novelData.chapters && novelData.chapters.length > 0) {
            console.log('📚 Ищем последний том. Всего глав:', novelData.chapters.length);
            
            // Сортируем главы по номеру и берём последнюю
            const sortedChapters = [...novelData.chapters].sort((a, b) => b.chapter_number - a.chapter_number);
            const suggested = Number(suggestedNumber);
            const useGap = returnTo === 'manage-chapters' && Number.isSafeInteger(suggested) && suggested > 0 &&
                suggested < Number(sortedChapters[0].chapter_number) &&
                !sortedChapters.some(ch => Number(ch.chapter_number) === suggested);
            if (useGap) nextChapterNumber = suggested;
            const lastChapter = useGap
                ? sortedChapters.find(ch => Number(ch.chapter_number) < suggested) || sortedChapters.at(-1)
                : sortedChapters[0];
            
            console.log('📖 Последняя глава:', lastChapter);
            
            if (lastChapter.volume_name) {
                lastVolumeName = lastChapter.volume_name;
                console.log('✅ Последний том:', lastVolumeName);
            } else {
                console.log('ℹ️ У последней главы нет тома');
            }
        } else {
            console.log('ℹ️ Нет глав для автозаполнения тома (isEdit:', isEdit, ', глав:', novelData?.chapters?.length || 0, ')');
        }
        
        uniqueVolumes = [...new Set((novelData.chapters || []).map(ch => ch.volume_name).filter(Boolean))];
    } catch (error) {
        if (!loading.isConnected || loading.request !== request) return;
        loading.remove();
        container.innerHTML = `<div class="desk-error"><p>${escapeHtml(error.message || 'Не удалось открыть редактор')}</p>
            <button type="button" class="btn btn-secondary" data-desk-back>Назад</button>
            <button type="button" class="btn btn-primary" data-desk-retry>Повторить</button></div>`;
        container.querySelector('[data-desk-back]').onclick = () => goBackInHistory();
        container.querySelector('[data-desk-retry]').onclick = () => renderChapterFormPage(
            novelId, chapterId, chapterNumber, returnTo, suggestedNumber);
        return;
    }
    if (!loading.isConnected || loading.request !== request) return;

    const useNovelSlug = (novelData.access_type === 'link_only' || novelData.access_type === 'private') && novelData.slug;
    const novelReference = useNovelSlug ? novelData.slug : novelData.novel_id;

    if (isEdit) {
        const canonicalUrl = new URL(window.location.href);
        canonicalUrl.search = '';
        canonicalUrl.searchParams.set('page', 'edit-chapter');
        canonicalUrl.searchParams.set('novel', novelReference);
        canonicalUrl.searchParams.set('chapter', chapterData.chapter_number);
        const validReturn = ['manage-chapters', 'projects'].includes(returnTo);
        if (validReturn) canonicalUrl.searchParams.set('returnTo', returnTo);
        window.history.replaceState(
            {
                page: 'edit-chapter',
                ...(history.state?.fromProjects ? { fromProjects: true } : {}),
                ...(history.state?.fromChapterManager ? { fromChapterManager: true } : {}),
                params: {
                    novel: String(novelReference),
                    chapter: String(chapterData.chapter_number),
                    ...(validReturn ? { returnTo } : {})
                }
            },
            '',
            canonicalUrl
        );
    }

    const chapterHeld = isChapterPublicationHeld(chapterData);
    const publishAtValue = chapterData && !chapterHeld
        ? formatChapterDateTimeLocal(chapterData.publish_at)
        : '';
    const initialRichDocument = parseChapterRichDocument(chapterData?.content_rich);
    const initialPlainContent = chapterData?.content || '';
    const initialEditorHtml = renderChapterEditorContent(initialRichDocument, initialPlainContent);
    const initialRichValue = initialRichDocument ? JSON.stringify(initialRichDocument) : '';

    window.currentChapterEditorReturnTarget = returnTo === 'projects'
        ? { page: 'profile', params: { tab: 'created' } }
        : returnTo === 'manage-chapters'
        ? {
            page: 'manage-chapters',
            params: { id: String(novelReference) }
        }
        : {
            page: 'novel-details',
            params: { id: String(novelReference) }
        };
    
    container.innerHTML = `
        <div class="chapter-form-page" data-layout="${chapterDeskLayout()}">
            ${chapterDeskHeader(novelData.title, isEdit)}

            <div class="chapter-draft-banner" id="chapter-draft-banner" hidden>
                <div>
                    <strong>Найден локальный черновик</strong>
                    <span id="chapter-draft-banner-time"></span>
                </div>
                <div class="chapter-draft-banner-actions">
                    <button type="button" class="btn btn-primary btn-sm" id="chapter-draft-restore-btn">Восстановить</button>
                    <button type="button" class="btn btn-secondary btn-sm" id="chapter-draft-discard-btn">Удалить</button>
                </div>
            </div>
            
            <form id="chapter-form" class="chapter-form">
                <input type="hidden" id="chapter-novel-id" name="novel_id" value="${novelId}">
                ${chapterId ? `<input type="hidden" name="chapter_id" value="${chapterId}">` : ''}

                <section class="chapter-editor-card" id="chapter-editor-card" data-novel-reference="${catalogAttribute(novelReference)}" data-language="${catalogAttribute(novelData.language || '')}">
                    <div class="chapter-editor-toolbar-shell">
                      ${chapterDeskTools()}

                      <div class="chapter-find-panel" id="chapter-find-panel" hidden>
                        <div class="chapter-find-row">
                            <button type="button" class="chapter-find-icon-btn chapter-replace-toggle" id="chapter-replace-toggle" aria-label="Показать замену" aria-expanded="false">›</button>
                            <input type="text" class="chapter-find-input" id="chapter-find-input" placeholder="Найти">
                            <span class="chapter-find-count" id="chapter-find-count">0/0</span>
                            ${chapterDeskButton('chapter-find-prev-btn','chevron-down','Предыдущее совпадение')}
                            ${chapterDeskButton('chapter-find-next-btn','chevron-down','Следующее совпадение')}
                            ${chapterDeskButton('chapter-find-close-btn','close','Закрыть поиск')}
                        </div>
                        <div class="chapter-replace-row" id="chapter-replace-row" hidden>
                            <input type="text" class="chapter-find-input" id="chapter-replace-input" placeholder="Заменить на">
                            <button type="button" id="chapter-replace-btn" data-description="Заменить текущее совпадение">Заменить</button>
                            <button type="button" id="chapter-replace-all-btn" aria-label="Заменить всё" data-description="Заменить всё">Все</button>
                        </div>
                      </div>
                    </div>

                    <div class="chapter-editor-workspace" id="chapter-editor-workspace">
                        <div class="chapter-editor-input-pane">
                            ${chapterDeskMetadata(chapterData, nextChapterNumber, lastVolumeName, uniqueVolumes)}
                            <label class="visually-hidden" for="chapter-content-editor">Содержание главы</label>
                             <div id="chapter-content-editor" class="chapter-editor-surface" contenteditable="true"
                                  role="textbox" aria-multiline="true" spellcheck="true"
                                  data-placeholder="Начните писать или вставьте готовый текст главы...">${initialEditorHtml}</div>
                            <textarea id="chapter-content" name="content" hidden>${escapeHtml(initialPlainContent)}</textarea>
                            <textarea id="chapter-content-rich" name="content_rich" hidden>${escapeHtml(initialRichValue)}</textarea>
                        </div>
                        ${renderPhrasePicker()}
                        ${chapterDeskSide(publishAtValue,chapterHeld)}
                        <article class="chapter-editor-preview" id="chapter-editor-preview" hidden>
                            <div class="chapter-editor-preview-empty">Предпросмотр появится здесь.</div>
                        </article>
                    </div>

                    <div class="chapter-editor-statusbar">
                        <div class="chapter-editor-stats" aria-live="polite">
                            <span><strong id="chapter-stat-words">0</strong> слов</span>
                            <span><strong id="chapter-stat-chars">0</strong> знаков</span>
                            <span><strong id="chapter-stat-paragraphs">0</strong> абзацев</span>
                            <span>≈ <strong id="chapter-stat-reading">0</strong> мин чтения</span>
                        </div>
                        <span class="chapter-draft-status" id="chapter-draft-status">Черновик ещё не сохранён</span>
                    </div>
                </section>
            </form>
        </div>
    `;
    
    setupChapterForm(novelId, chapterId, novelData);
}

function setupChapterForm(novelId, chapterId, novel) {
    const form = document.getElementById('chapter-form');
    if (form) {
        form.addEventListener('submit', handleChapterSubmit);
    }
    
    const numberInput = form.querySelector('#chapter-number');
    const hint = form.querySelector('#chapter-number-hint');
    let attempt = 0;
    numberInput.addEventListener('input', () => {
        clearTimeout(chapterNumberCheckTimeout);
        const current = ++attempt;
        const raw = numberInput.value;
        const number = normalizeChapterNumber(raw);
        numberInput.setCustomValidity('');
        hint.textContent = '';
        if (!raw) return;
        if (!Number.isFinite(number)) {
            const message = 'Введите номер главы, например 12 или 12,5';
            if (!/^\d+[.,]$/.test(raw)) hint.textContent = message;
            numberInput.setCustomValidity(message);
            return;
        }
        chapterNumberCheckTimeout = setTimeout(async () => {
            if (!form.isConnected) return;
            try {
                const exists = await checkChapterNumberExists(novelId, number, chapterId);
                if (attempt !== current || raw !== numberInput.value) return;
                hint.textContent = exists ? 'Глава с таким номером уже существует' : '';
                numberInput.setCustomValidity(hint.textContent);
            } catch {
                if (attempt === current) hint.textContent = 'Не удалось проверить номер главы';
            }
        }, 500);
    });

    setupChapterEditor(novelId, chapterId, novel);
}

function getChapterDraftKey(novelId, chapterId) {
    // Older unscoped drafts have no verifiable owner. Leave them untouched.
    return `chapter-draft-v2:${STATE.currentUser?.user_id}:${novelId}:${chapterId || 'new'}`;
}

function syncChapterEditorFields() {
    const richField = document.getElementById('chapter-content-rich');
    const plainField = document.getElementById('chapter-content');
    const richDocument = serializeChapterEditorContent();
    if (!richDocument) {
        return {
            content: plainField?.value || '',
            content_rich: richField?.value || ''
        };
    }

    const contentRich = JSON.stringify(richDocument);
    const content = chapterRichDocumentToPlainText(richDocument);
    if (richField) richField.value = contentRich;
    if (plainField) plainField.value = content;
    return { content, content_rich: contentRich };
}

function serializeChapterImageReferences(value) {
    const richDocument = parseChapterRichDocument(value);
    if (!richDocument || !chapterRichHasImages(richDocument)) return value;
    for (const block of richDocument.blocks) for (const run of block.runs || []) {
        if (run.image?.id) delete run.image.src;
    }
    return JSON.stringify(richDocument);
}

function getChapterEditorState() {
    const contentState = syncChapterEditorFields();
    return {
        volume_name: document.getElementById('volume-name')?.value || '',
        chapter_number: document.getElementById('chapter-number')?.value || '',
        chapter_title: document.getElementById('chapter-title')?.value || '',
        publish_at: document.getElementById('chapter-publish-at')?.value || '',
        content: contentState.content,
        content_rich: serializeChapterImageReferences(contentState.content_rich)
    };
}

function applyChapterEditorState(state, liveImages = null) {
    if (!state) return;

    const fields = {
        'volume-name': state.volume_name,
        'chapter-number': state.chapter_number,
        'chapter-title': state.chapter_title,
        'chapter-publish-at': state.publish_at
    };

    Object.entries(fields).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element && value !== undefined && value !== null) {
            element.value = value;
        }
    });

    const editor = document.getElementById('chapter-content-editor');
    const richDocument = parseChapterRichDocument(state.content_rich);
    if (editor) {
        if (liveImages && richDocument) {
            for (const block of richDocument.blocks) for (const run of block.runs || []) {
                if (run.image?.id && liveImages.has(run.image.id)) run.image.src = liveImages.get(run.image.id);
            }
        }
        editor.innerHTML = renderChapterEditorContent(richDocument, state.content || '');
    }
    syncChapterEditorFields();
}

function clearChapterEditorDraft(novelId, chapterId) {
    try {
        localStorage.removeItem(getChapterDraftKey(novelId, chapterId));
    } catch (error) {
        console.warn('Не удалось удалить локальный черновик:', error);
    }
}

function captureChapterPhrase(editor, range, checkpoint, notify) {
    if (!range || !editor.contains(range.commonAncestorContainer)) return {};
    const blockOf = node => {
        const parent = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        return parent.closest('p,blockquote,div') || editor;
    };
    const block = blockOf(range.startContainer);
    if (block !== blockOf(range.endContainer) || range.cloneContents().querySelector('br,hr,p,div,blockquote')) {
        return { error: 'Выделите фразу в одном абзаце.' };
    }
    const prefix = range.cloneRange();
    prefix.selectNodeContents(block);
    prefix.setEnd(range.startContainer, range.startOffset);
    let start = prefix.toString().length;
    let end = start + range.toString().length;
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const parts = [];
    let offset = 0;
    while (walker.nextNode()) {
        const node = walker.currentNode;
        const mark = node.parentElement.closest('[data-glossary-term]');
        const ref = mark?.dataset.glossaryTerm;
        parts.push({ node, start: offset, end: offset + node.length, mark, ref });
        offset += node.length;
    }
    const first = parts.findIndex(part => part.end > start || (range.collapsed && part.ref && part.end === start));
    if (first < 0) return {};
    const ref = parts[first].ref;
    if (ref) {
        let left = first, right = first;
        while (parts[left - 1]?.ref === ref) left--;
        while (parts[right + 1]?.ref === ref) right++;
        start = parts[left].start;
        end = Math.max(end, parts[right].end);
    }
    const text = block.textContent.slice(start, end).trim();
    if (!text) return {};
    const targets = parts.filter(part => part.end > start && part.start < end);
    if (targets.some(part => part.ref !== ref)) return { error: 'Выделите фразу без соседних пояснений.' };
    const phraseRange = range.cloneRange();
    phraseRange.setStart(targets[0].node, start - targets[0].start);
    phraseRange.setEnd(targets.at(-1).node, end - targets.at(-1).start);
    return {
        text, ref, range: phraseRange, key: [...editor.querySelectorAll('p,blockquote,div')].indexOf(block) + ':' + start,
        apply(value) {
            checkpoint();
            for (const mark of new Set(targets.map(part => part.mark).filter(Boolean))) mark.replaceWith(...mark.childNodes);
            for (const part of targets) {
                if (part.end > end) part.node.splitText(end - part.start);
                if (part.start < start) part.node = part.node.splitText(start - part.start);
                if (!value) continue;
                const mark = document.createElement('span');
                mark.dataset.glossaryTerm = value;
                mark.className = 'novel-description-term';
                part.node.replaceWith(mark);
                mark.append(part.node);
            }
            range.setStart(targets[0].node, 0);
            range.setEnd(targets.at(-1).node, targets.at(-1).node.length);
            phraseRange.setStart(range.startContainer, range.startOffset);
            phraseRange.setEnd(range.endContainer, range.endOffset);
            notify();
            checkpoint();
        },
        restore() {
            editor.focus({ preventScroll: true });
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
        }
    };
}

function setupChapterEditor(novelId, chapterId, novel) {
    if (typeof STATE.chapterEditorCleanup === 'function') STATE.chapterEditorCleanup();

    const form = document.getElementById('chapter-form');
    const editor = document.getElementById('chapter-content-editor');
    const editorCard = document.getElementById('chapter-editor-card');
    const preview = document.getElementById('chapter-editor-preview');
    const findPanel = document.getElementById('chapter-find-panel');
    const findInput = document.getElementById('chapter-find-input');
    const replaceInput = document.getElementById('chapter-replace-input');
    const replaceRow = document.getElementById('chapter-replace-row');
    const draftStatus = document.getElementById('chapter-draft-status');
    const draftBanner = document.getElementById('chapter-draft-banner');
    const selectionSizeSelect = document.getElementById('chapter-selection-size-select');
    const selectionColorInput = document.getElementById('chapter-selection-color');
    const draftKey = getChapterDraftKey(novelId, chapterId);
    const imageButton = document.getElementById('chapter-image-insert');
    const imageInput = document.getElementById('chapter-image-file');

    if (!form || !editor || !editorCard || !preview) return;
    const disposeDesk = setupChapterDesk(form, novel, chapterId);
    setupDescriptionGlossaryLinks(preview, editorCard.dataset.novelReference);

    let autosaveTimeout = null;
    const stopDraftSave = () => clearTimeout(autosaveTimeout);
    form.addEventListener('chapter-saved', stopDraftSave);
    let previewVisible = false;
    let fullscreen = false;
    let pendingDraft = null;
    let searchRanges = [];
    let currentSearchIndex = -1;
    let savedEditorRange = null;
    let historyTimeout = null;
    let historyEntries = [];
    let historyIndex = -1;
    let applyingHistory = false;
    let lastDraftSnapshot = JSON.stringify(getChapterEditorState());
    const liveChapterImages = new Map(
        Array.from(editor.querySelectorAll('[data-image-id]:not([data-image-id=""])'), node =>
            [node.dataset.imageId, safeChapterImageSource(node.querySelector('img')?.getAttribute('src'))])
    );
    let imageInsertRange = null;
    let preparingImage = false;

    const setDraftStatus = (message, state = '') => {
        if (!draftStatus) return;
        draftStatus.textContent = message;
        draftStatus.dataset.state = state;
    };

    const dispatchEditorInput = () => {
        editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'formatChange' }));
    };

    const updateStats = () => {
        const state = syncChapterEditorFields();
        const text = state.content?.trim() ? state.content : '';
        editor.dataset.empty = String(!text && !editor.querySelector('[data-chapter-image],hr'));
        const richDocument = parseChapterRichDocument(state.content_rich);
        const words = text.trim()
            ? text.trim().split(/\s+/).filter(word => /[A-Za-zА-Яа-яЁё0-9\u3400-\u9FFF]/.test(word)).length
            : 0;
        const paragraphs = richDocument?.blocks.filter(block =>
            block.type !== 'divider' && (block.runs || []).some(run => run.image || (run.text || '').trim())
        ).length || 0;
        const readingMinutes = words > 0 ? Math.max(1, Math.ceil(words / 200)) : 0;

        const values = {
            'chapter-stat-words': formatNumber(words),
            'chapter-stat-chars': formatNumber(text.length),
            'chapter-stat-paragraphs': formatNumber(paragraphs),
            'chapter-stat-reading': readingMinutes
        };
        Object.entries(values).forEach(([id, value]) => {
            const element = document.getElementById(id);
            if (element) element.textContent = value;
        });
        document.getElementById('chapter-stat-words').nextSibling.textContent = getNounEnding(words,' слово',' слова',' слов');
        document.getElementById('chapter-stat-chars').nextSibling.textContent = getNounEnding(text.length,' знак',' знака',' знаков');
        document.getElementById('chapter-stat-paragraphs').nextSibling.textContent = getNounEnding(paragraphs,' абзац',' абзаца',' абзацев');
    };

    const updatePreview = () => {
        const state = syncChapterEditorFields();
        const title = document.getElementById('chapter-title')?.value.trim() || 'Без названия';
        const number = document.getElementById('chapter-number')?.value.trim();
        const volume = document.getElementById('volume-name')?.value.trim();
        const heading = number ? `Глава ${escapeHtml(number)}: ${escapeHtml(title)}` : escapeHtml(title);

        const readerSize = loadReaderOptions().fontSize ?? readerAutomaticFontSize(window.innerWidth);
        preview.style.setProperty('--desk-preview-size', readerSize + 'px');
        preview.innerHTML = `
            ${volume ? `<div class="chapter-editor-preview-volume">${escapeHtml(volume)}</div>` : ''}
            <h2>${heading}</h2>
            <div class="chapter-editor-preview-text">
                ${state.content.trim() || chapterRichHasImages(state.content_rich)
                    ? renderChapterRichContent(state.content_rich, state.content, true)
                    : '<p class="text-muted">Текст главы пока пуст.</p>'}
            </div>
        `;
        if (previewVisible) resolveDescriptionRequests(preview);
    };

    const saveDraft = (showMessage = false) => {
        if (draftKey !== getChapterDraftKey(novelId, chapterId) || !form.isConnected || form.dataset.saved === 'true') return;
        try {
            const data = getChapterEditorState();
            const savedAt = new Date().toISOString();
            localStorage.setItem(draftKey, JSON.stringify({ savedAt, data }));
            lastDraftSnapshot = JSON.stringify(data);
            setDraftStatus(`Черновик сохранён в ${new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, 'saved');
            if (showMessage) showToast('Черновик сохранён на этом устройстве', 'success');
        } catch (error) {
            console.warn('Не удалось сохранить локальный черновик:', error);
            setDraftStatus('Не удалось сохранить черновик', 'error');
        }
    };

    const scheduleAutosave = () => {
        clearTimeout(autosaveTimeout);
        const snapshot = JSON.stringify(getChapterEditorState());
        if (snapshot !== lastDraftSnapshot) setDraftStatus('Есть несохранённые изменения…', 'dirty');
        autosaveTimeout = setTimeout(() => saveDraft(false), 900);
    };

    const pushEditorHistory = () => {
        clearTimeout(historyTimeout);
        const html = editor.innerHTML;
        if (historyEntries[historyIndex] === html) return;
        historyEntries = historyEntries.slice(0, historyIndex + 1);
        historyEntries.push(html);
        if (historyEntries.length > 100) historyEntries.shift();
        historyIndex = historyEntries.length - 1;
    };

    const scheduleEditorHistory = () => {
        clearTimeout(historyTimeout);
        historyTimeout = setTimeout(pushEditorHistory, 450);
    };

    const resetEditorHistory = () => {
        clearTimeout(historyTimeout);
        historyEntries = [editor.innerHTML];
        historyIndex = 0;
    };

    const applyEditorHistory = html => {
        applyingHistory = true;
        editor.innerHTML = html;
        form.dispatchEvent(new Event('desk-history'));
        editor.focus();
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        savedEditorRange = range.cloneRange();
        applyingHistory = false;
        updateStats();
        if (previewVisible) updatePreview();
        if (findPanel && !findPanel.hidden && findInput?.value) updateSearch(false);
        scheduleAutosave();
        updateToolbarState();
    };

    const undoEditor = () => {
        clearTimeout(historyTimeout);
        if (historyEntries[historyIndex] !== editor.innerHTML) pushEditorHistory();
        if (historyIndex <= 0) return;
        historyIndex -= 1;
        applyEditorHistory(historyEntries[historyIndex]);
    };

    const redoEditor = () => {
        clearTimeout(historyTimeout);
        if (historyEntries[historyIndex] !== editor.innerHTML) {
            pushEditorHistory();
            return;
        }
        if (historyIndex >= historyEntries.length - 1) return;
        historyIndex += 1;
        applyEditorHistory(historyEntries[historyIndex]);
    };

    const togglePreview = (force) => {
        if (fullscreen) toggleFullscreen(false);
        if (!findPanel.hidden) toggleFindPanel(false);
        if (editorCard.querySelector('[data-description-terms]:not([hidden])')) editorCard.querySelector('[data-close-picker]').click();
        previewVisible = typeof force === 'boolean' ? force : !previewVisible;
        editorCard.classList.toggle('is-previewing', previewVisible);
        preview.hidden = !previewVisible;
        editorCard.querySelector('[data-description-term]').disabled = previewVisible;
        if (imageButton) imageButton.disabled = previewVisible || preparingImage;
        updatePreview();
        const button = document.getElementById('chapter-preview-toggle');
        if (button) {
            button.setAttribute('aria-pressed', String(previewVisible));
            const label = previewVisible ? 'К правкам' : 'Как у читателя';
            button.querySelector('span').textContent = label;
            button.setAttribute('aria-label',label);
            button.dataset.description = label + ' (Ctrl+Shift+P)';
        }
    };

    const toggleFullscreen = (force) => {
        if (previewVisible) togglePreview(false);
        fullscreen = typeof force === 'boolean' ? force : !fullscreen;
        editorCard.classList.toggle('is-fullscreen', fullscreen);
        document.body.classList.toggle('chapter-editor-fullscreen-open', fullscreen);
        document.getElementById('chapter-fullscreen-toggle')?.setAttribute('aria-pressed', String(fullscreen));
        if (fullscreen) editor.focus();
    };

    const selectionBelongsToEditor = () => {
        const selection = window.getSelection();
        return !!selection?.rangeCount && editor.contains(selection.anchorNode);
    };

    const restoreEditorRange = () => {
        if (!savedEditorRange) return;
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(savedEditorRange.cloneRange());
    };

    const normalizeEditorFontTags = (forcedSize = null, forcedColor = '') => {
        const fonts = editor.querySelectorAll('font');
        if (!fonts.length) return;
        // Moving the text out of a <font> resets live ranges to the parent.
        // Keep the caret inside the styled text for subsequent keystrokes.
        const selection = window.getSelection();
        const ends = selectionBelongsToEditor() && editor.contains(selection.focusNode)
            ? [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset] : null;
        fonts.forEach(font => {
            const span = document.createElement('span');
            const sizeMap = { 1: 10, 2: 12, 3: 16, 4: 18, 5: 24, 6: 32, 7: 40 };
            const size = forcedSize || sizeMap[font.getAttribute('size')] || null;
            const color = normalizeChapterRichColor(forcedColor || font.getAttribute('color'));
            if (size) span.style.fontSize = `${normalizeChapterRichSize(size)}px`;
            if (color) span.style.color = color;
            if (ends?.[0] === font) ends[0] = span;
            if (ends?.[2] === font) ends[2] = span;
            while (font.firstChild) span.appendChild(font.firstChild);
            font.replaceWith(span);
        });
        if (ends) {
            selection.setBaseAndExtent(...ends);
            savedEditorRange = selection.getRangeAt(0).cloneRange();
        }
    };

    const runCommand = (command, value = '') => {
        editor.focus();
        restoreEditorRange();
        // A divider belongs after the selection. Never replace the selected passage.
        if (command === 'insertHorizontalRule' && selectionBelongsToEditor()) window.getSelection().collapseToEnd();
        document.execCommand(command, false, value);
        normalizeEditorFontTags();
        dispatchEditorInput();
        updateToolbarState();
    };

    const toggleQuote = () => {
        const selection = window.getSelection();
        const anchor = selection?.anchorNode?.nodeType === Node.ELEMENT_NODE
            ? selection.anchorNode
            : selection?.anchorNode?.parentElement;
        const quote = anchor?.closest?.('blockquote');
        runCommand('formatBlock', quote && editor.contains(quote) ? 'p' : 'blockquote');
    };

    const applyEditorAction = action => {
        const commands = {
            bold: 'bold',
            italic: 'italic',
            underline: 'underline',
            strike: 'strikeThrough'
        };
        if (commands[action]) runCommand(commands[action]);
        else if (action === 'quote') toggleQuote();
        else if (action === 'divider') runCommand('insertHorizontalRule');
    };

    const applySelectionSize = size => {
        if (!size) return;
        restoreEditorRange();
        const selection = window.getSelection();
        const collapsed = !selection?.rangeCount || selection.isCollapsed;
        editor.dataset.pendingFontSize = String(size);
        editor.focus();
        document.execCommand('fontSize', false, '7');
        if (!collapsed) {
            normalizeEditorFontTags(size);
            delete editor.dataset.pendingFontSize;
            dispatchEditorInput();
        }
    };

    const applySelectionColor = color => {
        const normalized = normalizeChapterRichColor(color);
        if (!normalized) return;
        restoreEditorRange();
        const selection = window.getSelection();
        const collapsed = !selection?.rangeCount || selection.isCollapsed;
        editor.dataset.pendingFontColor = normalized;
        editor.focus();
        document.execCommand('foreColor', false, normalized);
        if (!collapsed) {
            normalizeEditorFontTags(null, normalized);
            delete editor.dataset.pendingFontColor;
            dispatchEditorInput();
        }
    };

    const resetSelectionFormatting = () => {
        editor.focus();
        restoreEditorRange();
        document.execCommand('removeFormat', false, null);
        delete editor.dataset.pendingFontSize;
        delete editor.dataset.pendingFontColor;
        if (selectionSizeSelect) {
            selectionSizeSelect.value = String(CHAPTER_BASE_PX);
            selectionSizeSelect.querySelector('span').textContent = CHAPTER_BASE_PX;
        }
        dispatchEditorInput();
        updateToolbarState();
    };

    const updateToolbarState = () => {
        const states = {
            bold: document.queryCommandState('bold'),
            italic: document.queryCommandState('italic'),
            underline: document.queryCommandState('underline'),
            strike: document.queryCommandState('strikeThrough')
        };
        Object.entries(states).forEach(([action, active]) => {
            document.querySelector(`[data-editor-action="${action}"]`)?.setAttribute('aria-pressed', String(active));
        });
        const selection = window.getSelection();
        const anchor = selection?.anchorNode?.nodeType === Node.ELEMENT_NODE
            ? selection.anchorNode
            : selection?.anchorNode?.parentElement;
        const inQuote = !!anchor?.closest?.('blockquote') && editor.contains(anchor);
        if (selectionSizeSelect && anchor && editor.contains(anchor)) {
            const size = editor.dataset.pendingFontSize || normalizeChapterRichSize(parseFloat(getComputedStyle(anchor).fontSize));
            selectionSizeSelect.value = String(size);
            selectionSizeSelect.querySelector('span').textContent = size;
        }
        document.querySelector('[data-editor-action="quote"]')?.setAttribute('aria-pressed', String(inQuote));
    };

    const clearSearchHighlights = () => {
        if (CSS?.highlights) {
            CSS.highlights.delete('chapter-search');
            CSS.highlights.delete('chapter-search-current');
        }
    };

    const buildSearchRanges = query => {
        if (!query) return [];
        const ranges = [];
        const needle = query.toLocaleLowerCase();
        const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
            const haystack = (node.nodeValue || '').toLocaleLowerCase();
            let from = 0;
            while (from <= haystack.length - needle.length) {
                const index = haystack.indexOf(needle, from);
                if (index === -1) break;
                const range = document.createRange();
                range.setStart(node, index);
                range.setEnd(node, index + needle.length);
                ranges.push(range);
                from = index + Math.max(1, needle.length);
            }
        }
        return ranges;
    };

    const showCurrentSearchResult = (scroll = true) => {
        const count = document.getElementById('chapter-find-count');
        if (searchRanges.length === 0) {
            currentSearchIndex = -1;
            if (count) count.textContent = '0/0';
            clearSearchHighlights();
            return;
        }

        currentSearchIndex = (currentSearchIndex + searchRanges.length) % searchRanges.length;
        if (count) count.textContent = `${currentSearchIndex + 1}/${searchRanges.length}`;
        if (CSS?.highlights && typeof Highlight !== 'undefined') {
            CSS.highlights.set('chapter-search', new Highlight(...searchRanges));
            CSS.highlights.set('chapter-search-current', new Highlight(searchRanges[currentSearchIndex]));
        }
        if (scroll) {
            const range = searchRanges[currentSearchIndex];
            const target = range.startContainer.parentElement || editor;
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    const updateSearch = (keepIndex = false) => {
        const previousIndex = currentSearchIndex;
        searchRanges = buildSearchRanges(findInput?.value || '');
        currentSearchIndex = keepIndex ? Math.min(previousIndex, searchRanges.length - 1) : (searchRanges.length ? 0 : -1);
        showCurrentSearchResult(false);
    };

    const moveSearch = direction => {
        if (!searchRanges.length) return;
        currentSearchIndex += direction;
        showCurrentSearchResult(true);
    };

    const replaceRange = (range, replacement) => {
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        document.execCommand('insertText', false, replacement);
    };

    const replaceCurrent = () => {
        if (!searchRanges.length || currentSearchIndex < 0) return;
        replaceRange(searchRanges[currentSearchIndex], replaceInput?.value || '');
        editor.normalize();
        dispatchEditorInput();
        updateSearch(true);
        showCurrentSearchResult(true);
    };

    const replaceAll = () => {
        const replacement = replaceInput?.value || '';
        [...searchRanges].reverse().forEach(range => replaceRange(range, replacement));
        editor.normalize();
        dispatchEditorInput();
        updateSearch(false);
    };

    const toggleReplaceRow = () => {
        if (!replaceRow) return;
        const expanded = replaceRow.hidden;
        replaceRow.hidden = !expanded;
        const toggle = document.getElementById('chapter-replace-toggle');
        toggle?.setAttribute('aria-expanded', String(expanded));
        if (toggle) {
            toggle.textContent = expanded ? '⌄' : '›';
            toggle.setAttribute('aria-label', expanded ? 'Скрыть замену' : 'Показать замену');
        }
        if (expanded) replaceInput?.focus();
    };

    const toggleFindPanel = force => {
        if (previewVisible) togglePreview(false);
        if (!findPanel) return;
        const shouldOpen = typeof force === 'boolean' ? force : findPanel.hidden;
        findPanel.hidden = !shouldOpen;
        if (shouldOpen) {
            findInput?.focus();
            updateSearch(false);
        } else {
            clearSearchHighlights();
        }
    };

    const handleEditorInput = () => {
        const pendingSize = editor.dataset.pendingFontSize || null;
        const pendingColor = editor.dataset.pendingFontColor || '';
        if (pendingSize || pendingColor) {
            normalizeEditorFontTags(pendingSize, pendingColor);
            delete editor.dataset.pendingFontSize;
            delete editor.dataset.pendingFontColor;
        } else {
            normalizeEditorFontTags();
        }
        updateStats();
        if (previewVisible) updatePreview();
        if (findPanel && !findPanel.hidden && findInput?.value) updateSearch(true);
        scheduleAutosave();
        if (!applyingHistory) scheduleEditorHistory();
        updateToolbarState();
    };

    form.addEventListener('input', event => {
        if (event.target.closest('.chapter-find-panel,[data-description-terms]')) return;
        if (event.target === editor || editor.contains(event.target)) handleEditorInput();
        else {
            updateStats();
            if (previewVisible) updatePreview();
            scheduleAutosave();
        }
    });

    imageButton?.addEventListener('mousedown', event => event.preventDefault());
    imageButton?.addEventListener('click', () => {
        if (previewVisible || preparingImage || !imageInput) return;
        const unsubmitted = editor.querySelectorAll('[data-chapter-image][data-image-id=""]').length;
        if (unsubmitted >= CHAPTER_NEW_IMAGE_LIMIT) {
            showToast('За одно сохранение можно добавить до четырёх новых иллюстраций.', 'error');
            return;
        }
        imageInsertRange = selectionBelongsToEditor()
            ? window.getSelection().getRangeAt(0).cloneRange()
            : savedEditorRange?.cloneRange();
        imageInput.value = '';
        imageInput.click();
    });
    imageInput?.addEventListener('input', event => event.stopPropagation());
    imageInput?.addEventListener('change', async () => {
        const file = imageInput.files?.[0];
        if (!file || preparingImage) return;
        preparingImage = true;
        form.dataset.preparingChapterImage = 'true';
        imageButton.disabled = true;
        imageButton.setAttribute('aria-busy', 'true');
        const range = imageInsertRange || document.createRange();
        imageInsertRange = null;
        try {
            const image = await prepareChapterImage(file);
            if (!form.isConnected) return;
            if (!editor.contains(range.endContainer)) {
                range.selectNodeContents(editor);
            }
            // A selection specifies where to insert, not text to delete.
            range.collapse(false);
            // If an image control itself had focus, place the next image after it.
            const anchor = range.endContainer.nodeType === Node.ELEMENT_NODE
                ? range.endContainer : range.endContainer.parentElement;
            const existing = anchor?.closest?.('[data-chapter-image]');
            if (existing) range.setStartAfter(existing);
            const fragment = range.createContextualFragment(renderChapterImage(image, true));
            const inserted = fragment.firstElementChild;
            if (!inserted) throw new Error('Не удалось прочитать иллюстрацию.');
            pushEditorHistory();
            range.insertNode(fragment);
            editor.focus({ preventScroll: true });
            range.setStartAfter(inserted);
            range.collapse(true);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
            savedEditorRange = range.cloneRange();
            dispatchEditorInput();
            pushEditorHistory();
            inserted.scrollIntoView?.({ block: 'nearest' });
        } catch (error) {
            if (form.isConnected) showToast(error.message || 'Не удалось добавить иллюстрацию.', 'error');
        } finally {
            delete form.dataset.preparingChapterImage;
            imageButton.removeAttribute('aria-busy');
            imageButton.disabled = previewVisible;
            preparingImage = false;
        }
    });
    editor.addEventListener('mousedown', event => {
        if (event.target.closest?.('.chapter-inline-image-remove')) event.preventDefault();
    });
    editor.addEventListener('click', event => {
        const image = event.target.closest?.('.chapter-inline-image-remove')?.closest('[data-chapter-image]');
        if (!image) return;
        pushEditorHistory();
        image.remove();
        editor.focus({ preventScroll: true });
        dispatchEditorInput();
        pushEditorHistory();
    });

    document.querySelectorAll('[data-editor-action]').forEach(button => {
        button.addEventListener('mousedown', event => event.preventDefault());
        button.addEventListener('click', () => applyEditorAction(button.dataset.editorAction));
    });

    document.getElementById('desk-undo').onclick = undoEditor;
    document.getElementById('desk-redo').onclick = redoEditor;

    selectionSizeSelect?.addEventListener('change', () => applySelectionSize(selectionSizeSelect.value));
    selectionColorInput?.addEventListener('input', () => applySelectionColor(selectionColorInput.value));
    document.getElementById('chapter-selection-format-reset')?.addEventListener('mousedown', event => event.preventDefault());
    document.getElementById('chapter-selection-format-reset')?.addEventListener('click', resetSelectionFormatting);

    document.getElementById('chapter-preview-toggle')?.addEventListener('click', () => togglePreview());
    document.getElementById('chapter-fullscreen-toggle')?.addEventListener('click', () => toggleFullscreen());
    document.getElementById('chapter-find-toggle')?.addEventListener('click', () => toggleFindPanel());
    document.getElementById('chapter-replace-toggle')?.addEventListener('click', toggleReplaceRow);
    document.getElementById('chapter-find-prev-btn')?.addEventListener('click', () => moveSearch(-1));
    document.getElementById('chapter-find-next-btn')?.addEventListener('click', () => moveSearch(1));
    document.getElementById('chapter-find-close-btn')?.addEventListener('click', () => toggleFindPanel(false));
    document.getElementById('chapter-replace-btn')?.addEventListener('click', replaceCurrent);
    document.getElementById('chapter-replace-all-btn')?.addEventListener('click', replaceAll);
    findInput?.addEventListener('input', () => updateSearch(false));
    replaceInput?.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            replaceCurrent();
        }
    });
    findInput?.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            moveSearch(event.shiftKey ? -1 : 1);
        }
    });

    document.getElementById('chapter-draft-restore-btn')?.addEventListener('click', () => {
        if (!pendingDraft) return;
        stopDraftSave();
        applyChapterEditorState(pendingDraft.data, liveChapterImages);
        resetEditorHistory();
        document.getElementById('chapter-number').dispatchEvent(new Event('input'));
        form.dispatchEvent(new Event('desk-restored'));
        lastDraftSnapshot = JSON.stringify(pendingDraft.data);
        if (draftBanner) draftBanner.hidden = true;
        updateStats();
        updatePreview();
        setDraftStatus('Локальный черновик восстановлен', 'saved');
        showToast('Черновик восстановлен', 'success');
    });

    document.getElementById('chapter-draft-discard-btn')?.addEventListener('click', () => {
        stopDraftSave();
        clearChapterEditorDraft(novelId, chapterId);
        pendingDraft = null;
        if (draftBanner) draftBanner.hidden = true;
        setDraftStatus('Локальный черновик удалён');
    });

    const keyboardHandler = event => {
        if (event.target.closest?.('[data-description-terms]') || event.defaultPrevented) return;
        const modifier = event.ctrlKey || event.metaKey;
        const key = String(event.key || '').toLocaleLowerCase();
        const editorFocused = document.activeElement === editor || selectionBelongsToEditor();

        if (editorFocused && modifier && !event.shiftKey && key === 'z') {
            event.preventDefault();
            undoEditor();
        } else if (editorFocused && modifier && (key === 'y' || (event.shiftKey && key === 'z'))) {
            event.preventDefault();
            redoEditor();
        } else if (editorFocused && modifier && !event.shiftKey && ['b', 'i', 'u'].includes(key)) {
            event.preventDefault();
            applyEditorAction({ b: 'bold', i: 'italic', u: 'underline' }[key]);
        } else if (editorFocused && modifier && !event.shiftKey && key === 'f') {
            event.preventDefault();
            toggleFindPanel(true);
        } else if (modifier && !event.shiftKey && key === 's') {
            event.preventDefault();
            saveDraft(true);
        } else if (modifier && event.shiftKey && key === 'f') {
            event.preventDefault();
            toggleFindPanel();
        } else if (modifier && event.shiftKey && key === 'p') {
            event.preventDefault();
            togglePreview();
        } else if (modifier && event.shiftKey && key === 'e') {
            event.preventDefault();
            toggleFullscreen();
        } else if (event.key === 'Escape') {
            if (findPanel && !findPanel.hidden) toggleFindPanel(false);
            else if (fullscreen) toggleFullscreen(false);
            else if (previewVisible) togglePreview(false);
        }
    };
    form.addEventListener('invalid', event => {
        if (previewVisible && event.target.closest('.chapter-editor-input-pane')) togglePreview(false);
    }, true);

    setupPhrasePicker(editorCard, editorCard.dataset.novelReference, mark => {
        const range = mark ? document.createRange() :
            selectionBelongsToEditor() ? window.getSelection().getRangeAt(0).cloneRange() : savedEditorRange;
        if (mark) range.selectNodeContents(mark);
        return captureChapterPhrase(editor, range, pushEditorHistory, dispatchEditorInput);
    });
    const selectionChangeHandler = () => {
        if (selectionBelongsToEditor()) {
            savedEditorRange = window.getSelection().getRangeAt(0).cloneRange();
            updateToolbarState();
        }
    };
    document.addEventListener('keydown', keyboardHandler);
    document.addEventListener('selectionchange', selectionChangeHandler);

    try {
        const storedDraft = localStorage.getItem(draftKey);
        if (storedDraft) {
            pendingDraft = JSON.parse(storedDraft);
            const currentState = JSON.stringify(getChapterEditorState());
            const storedState = JSON.stringify(pendingDraft.data || {});
            if (pendingDraft.data && currentState !== storedState) {
                if (draftBanner) draftBanner.hidden = false;
                const bannerTime = document.getElementById('chapter-draft-banner-time');
                if (bannerTime && pendingDraft.savedAt) {
                    bannerTime.textContent = `Сохранён ${new Date(pendingDraft.savedAt).toLocaleString()}`;
                }
            } else {
                setDraftStatus('Локальный черновик совпадает с текстом', 'saved');
            }
        }
    } catch (error) {
        console.warn('Не удалось прочитать локальный черновик:', error);
    }

    updateStats();
    updatePreview();
    resetEditorHistory();

    STATE.chapterEditorCleanup = () => {
        disposeDesk();
        clearTimeout(chapterNumberCheckTimeout);
        form.removeEventListener('chapter-saved', stopDraftSave);
        clearTimeout(autosaveTimeout);
        clearTimeout(historyTimeout);
        clearSearchHighlights();
        document.removeEventListener('keydown', keyboardHandler);
        document.removeEventListener('selectionchange', selectionChangeHandler);
        document.body.classList.remove('chapter-editor-fullscreen-open');
        STATE.chapterEditorCleanup = null;
    };
}

async function handleChapterSubmit(e) {
    e.preventDefault();

    const form = e.target;
    if (form.dataset.submitting === 'true') return;
    if (form.dataset.preparingChapterImage === 'true') {
        showToast('Подождите, пока иллюстрация подготовится.', 'info');
        return;
    }
    form.dataset.submitting = 'true';
    const submitButton = document.querySelector(`button[type="submit"][form="${form.id}"]`);
    if (submitButton) submitButton.disabled = true;
    
    showLoading(true, {
        title: 'Сохранение главы',
        description: 'Создание документа в Google Drive...'
    });
    
    syncChapterEditorFields();
    const formData = new FormData(form);
    const chapterData = {};
    
    formData.forEach((value, key) => {
        if (value || key === 'publish_at' || key === 'volume_name') chapterData[key] = value;
    });
    
    chapterData.content_rich = serializeChapterImageReferences(chapterData.content_rich);

    if (formData.has('publication_hold') && !formData.has('release_held') && !chapterData.publish_at) {
        chapterData.publish_at = '9999-12-31T00:00:00.000Z';
    }
    delete chapterData.publication_hold;
    delete chapterData.release_held;

    // Нормализуем номер главы
    chapterData.chapter_number = normalizeChapterNumber(chapterData.chapter_number);
    const submittedDraft = getChapterDraftKey(chapterData.novel_id, chapterData.chapter_id);
    if (chapterData.publish_at) {
        const localPublishDate = new Date(chapterData.publish_at);
        if (!Number.isNaN(localPublishDate.getTime())) {
            chapterData.publish_at = localPublishDate.toISOString();
        }
    }
    
    try {
        const action = chapterData.chapter_id ? 'updateChapter' : 'addChapter';
        const response = await apiPostRequest(action, chapterData);
        
        if (response.success) {
            form.dataset.saved = 'true';
            form.dispatchEvent(new Event('chapter-saved'));
            if (submittedDraft === getChapterDraftKey(chapterData.novel_id, chapterData.chapter_id)) {
                clearChapterEditorDraft(chapterData.novel_id, chapterData.chapter_id);
            }
            showToast('Глава сохранена!', 'success');
            clearCache();
            
            setTimeout(() => {
                if (form.isConnected) returnFromChapterEditor();
            }, 1000);
        } else {
            throw new Error(response.error || 'Не удалось сохранить');
        }
    } catch (error) {
        console.error('Ошибка сохранения главы:', error);
        showToast('❌ Ошибка: ' + error.message, 'error');
    } finally {
        showLoading(false);
        delete form.dataset.submitting;
        if (submitButton) submitButton.disabled = false;
    }
}

// ==========================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ФОРМЫ ГЛАВЫ
// ==========================================

function normalizeChapterNumber(number) {
    const raw = String(number ?? '').trim();
    return /^\d+(?:[.,]\d+)?$/.test(raw) ? Number(raw.replace(',', '.')) : NaN;
}

async function checkChapterNumberExists(novelId, chapterNumber, excludeId = null) {
    try {
        // Вызываем специальное действие 'checkChapterNumber' на сервере
        const response = await apiRequest('checkChapterNumber', {
            novel_id: novelId,
            chapter_number: chapterNumber,
            exclude_chapter_id: excludeId
        }, true); // true - чтобы пропустить кэш и получить свежие данные

        // Сервер напрямую возвращает true или false в поле 'exists'
        if (response.success) {
            return response.exists;
        }
        return false; // В случае ошибки считаем, что дубликата нет

    } catch (error) {
        console.error('Ошибка проверки номера главы:', error);
        return false; // Безопасное значение по умолчанию
    }
}

// ==========================================
// УДАЛЕНИЕ ГЛАВ
// ==========================================

function handleDeleteChapter(chapterId, chapterTitle) {
    // ✨ ИЗМЕНЕНИЕ: Добавляем название в сообщение
    const title = chapterTitle ? ` "${chapterTitle}"` : '';
    showConfirmModal(
        '🗑️ Удаление главы',
        `Вы уверены, что хотите удалить главу${title}?\nОна будет перемещена в корзину.`,
        () => deleteChapter(chapterId) // Вызываем асинхронный хелпер
    );
}

async function deleteChapter(chapterId) {
    showLoading(true, { title: 'Удаление главы' });
    
    try {
        const response = await apiPostRequest('deleteChapter', { 
            chapterId: chapterId, 
            permanent: false 
        });
        
        if (response.success) {
            showToast('Глава перемещена в корзину', 'success');
            clearCache();
            location.reload(); // Перезагружаем страницу
        } else {
            throw new Error(response.error || 'Ошибка удаления');
        }
    } catch (error) {
        showToast('Не удалось удалить: ' + error.message, 'error');
    } finally {
        showLoading(false);
    }
}

// ==========================================
// ДАТЫ И ПОДСКАЗКИ ОГЛАВЛЕНИЯ
// ==========================================

function formatDateTooltip(dateString) {
     if (!dateString) return 'Неизвестно';
    try {
        const date = new Date(dateString);
        // Формат: ДД Месяца ГГГГ, ЧЧ:ММ:СС
        return date.toLocaleDateString('ru-RU', {
            day: 'numeric',
            month: 'long',
            year: 'numeric'
        }) + ', ' + date.toLocaleTimeString('ru-RU');
    } catch (e) {
        return dateString;
    }
}

function formatDateOnly(dateString) {
    if (!dateString) return '-';
    try {
        const date = new Date(dateString);
        return date.toLocaleDateString('ru-RU', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        });
    } catch (e) {
        return dateString; // Возвращаем как есть при ошибке
    }
}

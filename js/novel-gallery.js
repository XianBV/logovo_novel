const NOVEL_GALLERY_MAX_SIZE = 5 * 1024 * 1024;
const NOVEL_GALLERY_ACCEPT = 'image/jpeg,image/png,image/gif,image/webp';

function readNovelGalleryUpload(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
        reader.readAsDataURL(file);
    });
}

function setupNovelGallery(page, novelId, initialResult) {
    const grid = page.querySelector('[data-gallery-grid]');
    const empty = page.querySelector('[data-gallery-empty]');
    const more = page.querySelector('[data-gallery-more]');
    const upload = page.querySelector('[data-gallery-upload]');
    const status = page.querySelector('[data-gallery-status]');
    const displayedImages = new Set();
    const controller = new AbortController();
    let cursor = initialResult.next_page;

    const observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            observer.unobserve(entry.target);
            loadImage(entry.target);
        }
    }, { rootMargin: '100px' });
    const pageObserver = new MutationObserver(() => {
        if (page.isConnected) return;
        pageObserver.disconnect();
        observer.disconnect();
        controller.abort();
    });
    pageObserver.observe(page.parentElement, { childList: true });

    async function loadImage(figure) {
        const button = figure.querySelector('button');
        const image = figure.querySelector('img');
        button.hidden = true;
        try {
            const params = new URLSearchParams({ id: novelId, file: figure.dataset.galleryImage });
            const token = localStorage.getItem('session_token');
            const headers = token ? { 'X-Session-Token': token } : {};
            const response = await fetch(`${getNormalApiBase()}/novel-gallery-image?${params}`, {
                headers, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)])
            });
            if (!response.ok) throw new Error('Изображение недоступно.');
            const objectUrl = URL.createObjectURL(await response.blob());
            try {
                image.src = objectUrl;
                await image.decode();
                image.hidden = false;
            } finally {
                URL.revokeObjectURL(objectUrl);
            }
        } catch {
            if (page.isConnected) button.hidden = false;
        }
    }

    function renderImages(images, prepend = false) {
        const fragment = document.createDocumentFragment();
        for (const image of images) {
            const id = String(image.id);
            if (displayedImages.has(id)) continue;
            displayedImages.add(id);
            const figure = document.createElement('figure');
            figure.dataset.galleryImage = id;
            figure.innerHTML = `<div class="novel-gallery-frame">
                <img alt="${catalogAttribute(image.name)}" decoding="async" hidden>
                <button type="button" class="novel-glossary-action" hidden>Загрузить снова</button>
            </div><figcaption>${escapeHtml(image.name)}</figcaption>`;
            figure.querySelector('button').addEventListener('click', () => loadImage(figure));
            fragment.append(figure);
            observer.observe(figure);
        }
        if (prepend) grid.prepend(fragment);
        else grid.append(fragment);
        empty.hidden = displayedImages.size > 0 || Boolean(cursor);
        more.hidden = !cursor;
    }

    renderImages(initialResult.images);
    more.addEventListener('click', async () => {
        more.disabled = true;
        status.textContent = '';
        try {
            const result = await apiRequest('getNovelGallery', { id: novelId, cursor }, true);
            if (!result.success) throw new Error(result.error);
            cursor = result.next_page;
            renderImages(result.images);
        } catch (error) {
            status.textContent = error.message || 'Не удалось загрузить остальные иллюстрации.';
        } finally {
            more.disabled = false;
        }
    });
    if (!upload) return;
    const input = page.querySelector('[data-gallery-file]');
    upload.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
        const file = input.files[0];
        if (!file) return;
        input.value = '';
        if (!NOVEL_GALLERY_ACCEPT.split(',').includes(file.type) || file.size > NOVEL_GALLERY_MAX_SIZE || !file.size) {
            status.textContent = 'Выберите JPG, PNG, GIF или WebP размером до 5 МБ.';
            return;
        }
        upload.disabled = true;
        status.textContent = 'Загружаем иллюстрацию…';
        try {
            const result = await apiPostRequest('uploadNovelGalleryImage', {
                id: novelId, name: file.name, image_base64: await readNovelGalleryUpload(file)
            });
            if (!result.success) throw new Error(result.error);
            renderImages([result.image], true);
            status.textContent = 'Иллюстрация добавлена.';
        } catch (error) {
            status.textContent = error.message || 'Не удалось загрузить иллюстрацию.';
        } finally {
            upload.disabled = false;
        }
    });
}

async function renderNovelGalleryPage(novelId) {
    const container = document.getElementById('page-content-container');
    if (!container) return;
    showNovelGlossaryLoading(container, 'Загрузка галереи');
    const loading = container.firstElementChild;
    try {
        if (!novelId) throw new Error('Новелла не найдена.');
        const result = await apiRequest('getNovelGallery', { id: novelId }, true);
        if (loading !== container.firstElementChild) return;
        if (!result.success || !result.novel) throw new Error(result.error || 'Галерея недоступна.');
        const { novel } = result;
        setPageTitle(`Галерея · ${novel.title}`);
        container.innerHTML = `<section class="page-content novel-glossary-page novel-gallery-page">
            <header class="novel-glossary-topbar">
                ${getBreadcrumbs('novel-gallery', { id: novelId, title: novel.title })}
                <a class="novel-glossary-common" href="?page=novel-glossary&amp;id=${encodeURIComponent(novelId)}" aria-label="Глоссарий новеллы" onclick="handleLinkClick(event)">
                    ${renderUiIcon('dictionary')} <span>Глоссарий</span>
                </a>
            </header>
            ${result.can_upload ? `<div class="novel-glossary-actions">
                <button type="button" class="novel-glossary-action" data-gallery-upload>Добавить иллюстрацию</button>
                <input type="file" accept="${NOVEL_GALLERY_ACCEPT}" data-gallery-file hidden>
            </div>` : ''}
            <p class="novel-glossary-status novel-gallery-status" role="status" data-gallery-status></p>
            <div class="novel-gallery-grid" data-gallery-grid></div>
            <p class="novel-glossary-status novel-glossary-empty" data-gallery-empty>Иллюстраций пока нет</p>
            <button type="button" class="btn btn-secondary btn-sm novel-gallery-more" data-gallery-more hidden>Показать ещё</button>
        </section>`;
        setupNovelGallery(container.firstElementChild, novelId, result);
    } catch (error) {
        if (loading !== container.firstElementChild) return;
        container.innerHTML = `<section class="page-content novel-glossary-page">
            ${getBreadcrumbs('novel-gallery', { id: novelId })}
            <p class="novel-glossary-status" role="status">${escapeHtml(error.message || 'Не удалось открыть галерею.')}</p>
            ${novelId ? '<button type="button" class="btn btn-secondary btn-sm" data-gallery-retry>Повторить</button>' : ''}
        </section>`;
        container.querySelector('[data-gallery-retry]')?.addEventListener('click', () => renderNovelGalleryPage(novelId));
    }
}

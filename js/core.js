/* ==========================================
   ЛОГОВО НОВЕЛЛ — ЯДРО
   Глобальное состояние и базовая защита DOM
   ========================================== */

const READING_SHELF_TYPES = Object.freeze({
    all: { title: 'Все', icon: 'grid' },
    reading: { title: 'Читаю', icon: 'shelf-reading' },
    want_to_read: { title: 'В планах', icon: 'shelf-planned' },
    completed: { title: 'Прочитано', icon: 'check-circle' },
    favorite: { title: 'Любимое', icon: 'heart' },
    dropped: { title: 'Брошено', icon: 'archive' }
});

const ROLE_THEMES = {
    default: {
        owner: 'Владелец',
        admin: 'Администратор',
        moderator: 'Модератор',
        creator: 'Создатель',
        reader: 'Читатель'
    },
    'сянься': {
        owner: 'Основатель Секты',
        admin: 'Старейшина Пика Наказаний',
        moderator: 'Старший ученик Пика Порядка',
        creator: 'Ученик Пика Искусств',
        reader: 'Ученик'
    }
};

const STATE = {
    novels: [],
    filteredNovels: [],
    config: {},
    tags: [],
    currentUser: null,
    currentPage: 1,
    itemsPerPage: 50,
    totalPages: 1,
    isInitialized: false,
    isSubmittingNovel: false,
    catalogSearchQuery: '',
    currentFilters: {
        language: '',
        year: '',
        era: '',
        perspective: '',
        orientation: '',
        originalStatus: '',
        translationStatus: '',
        chaptersMin: null,
        chaptersMax: null,
        wordsMin: null,
        wordsMax: null,
        includeTags: [],
        includeTagMode: 'any',
        excludeTags: [],
        excludeTagMode: 'any'
    },
    viewMode: 'grid',
    sortBy: 'year',
    sortOrder: 'desc',
    currentRoleTheme: 'default',
    novelDetailsLayout: 'adaptive',
    isChapterEditMode: false,
    cache: {
        data: {},
        ttl: 5 * 60 * 1000
    }
};

let isRendering = false;
let isTelegramWidgetLoaded = false;

const PROTECTED_IDS = ['app', 'app-container', 'breadcrumbs'];
const originalRemove = Element.prototype.remove;

Element.prototype.remove = function removeProtectedElementSafely() {
    if (PROTECTED_IDS.includes(this.id)) {
        console.warn('Защита: попытка удалить', this.id);
        return;
    }

    originalRemove.call(this);
};

console.log('📦 core.js загружен');

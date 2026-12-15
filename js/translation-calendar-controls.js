function renderAdminDateCalendar(month, { value = '', range } = {}) {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const lead = (first.getDay() + 6) % 7;
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const today = adminPlanDateInput(new Date());
    const arrow = (direction, label) => `<button type="button" data-date-month="${direction}" aria-label="${label}">
        <svg class="ui-icon" aria-hidden="true"><use href="assets/icons.svg#icon-chevron-down"></use></svg></button>`;
    return `<div class="admin-date-heading">
        ${arrow(-1, 'Предыдущий месяц')}
        <strong aria-live="polite">${adminMonthFormat.format(first)}</strong>
        ${arrow(1, 'Следующий месяц')}
    </div><div class="admin-date-grid">
        ${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(day => `<span>${day}</span>`).join('')}
        ${Array.from({ length: lead }, () => '<span></span>').join('')}
        ${Array.from({ length: days }, (_, index) => {
            const date = adminPlanDateInput(new Date(first.getFullYear(), first.getMonth(), index + 1));
            const current = date === today ? 'aria-current="date"' : '';
            if (range) {
                const inRange = range.start <= date && date <= range.end;
                const boundary = date === range.start || date === range.end;
                return `<time datetime="${date}" ${current} ${inRange ? 'data-date-in-range' : ''}
                    ${boundary ? 'data-date-boundary' : ''}>${index + 1}</time>`;
            }
            return `<button type="button" data-date-value="${date}" aria-pressed="${value === date}" ${current}>${index + 1}</button>`;
        }).join('')}
    </div>${range ? '' : `<div class="admin-date-actions">
        <button type="button" data-date-value="${today}">Сегодня</button>
        <button type="button" data-date-value="">Сбросить</button>
    </div>`}`;
}

function setupTranslationDatePicker(root, { smartPlacement = false } = {}) {
    const input = root.querySelector('input');
    const toggle = root.querySelector('[data-date-toggle]');
    const label = root.querySelector('[data-date-label]');
    const panel = root.querySelector('[data-date-calendar]');
    const dialog = root.closest('dialog, [role="dialog"]');
    let month = new Date();
    panel.setAttribute('popover', 'manual');

    function close() {
        if (panel.matches(':popover-open')) panel.hidePopover();
        panel.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
        resizeObserver.disconnect();
    }

    function position() {
        if (panel.hidden) return;
        const anchor = toggle.getBoundingClientRect();
        const bounds = dialog.getBoundingClientRect();
        const minimumLeft = Math.max(8, bounds.left + 8);
        const maximumRight = Math.min(innerWidth - 8, bounds.right - 8);
        const maximumBottom = innerHeight - 8;
        let top = Math.min(anchor.bottom + 6, maximumBottom - 52);
        panel.style.width = Math.min(272, maximumRight - minimumLeft) + 'px';
        let height = Math.max(52, maximumBottom - top);
        if (smartPlacement && height < 265 && anchor.top - 14 > height) {
            height = Math.min(panel.scrollHeight + 2, anchor.top - 14);
            top = anchor.top - 6 - height;
        }
        panel.style.maxHeight = height + 'px';
        const { width } = panel.getBoundingClientRect();
        panel.style.left = Math.max(minimumLeft, Math.min(anchor.left, maximumRight - width)) + 'px';
        panel.style.top = top + 'px';
    }

    function draw() {
        panel.innerHTML = renderAdminDateCalendar(month, { value: input.value });
    }

    function update() {
        label.textContent = input.value ? adminDayFormat.format(new Date(input.value + 'T12:00:00')) : 'Не задана';
        close();
    }

    toggle.addEventListener('click', () => {
        if (!panel.hidden) return close();
        month = input.value ? new Date(input.value + 'T12:00:00') : new Date();
        draw();
        panel.hidden = false;
        panel.showPopover();
        position();
        resizeObserver.observe(dialog);
        toggle.setAttribute('aria-expanded', 'true');
    });
    panel.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.hasAttribute('data-date-value')) {
            input.value = button.dataset.dateValue;
            input.dispatchEvent(new Event('change', { bubbles: true }));
            update();
            toggle.focus();
        } else if (button.dataset.dateMonth) {
            month = new Date(month.getFullYear(), month.getMonth() + Number(button.dataset.dateMonth), 1);
            draw();
            position();
            panel.querySelector(`[data-date-month="${button.dataset.dateMonth}"]`).focus();
        }
    });
    root.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || panel.hidden) return;
        event.preventDefault();
        event.stopPropagation();
        close();
        toggle.focus();
    });
    dialog.addEventListener('click', event => {
        if (!event.composedPath().includes(root)) close();
    });
    dialog.addEventListener('scroll', position, true);
    dialog.addEventListener('translation-window-change', position);
    const resizeObserver = new ResizeObserver(position);
    dialog.addEventListener('close', close);
    update();
    return { update };
}

function setupTranslationWindow(dialog) {
    const header = dialog.querySelector('.admin-plan-header');
    const grip = dialog.querySelector('[data-window-resize]');
    const form = dialog.querySelector('[data-plan-form]');
    let operation;
    let viewportObserver;
    header.tabIndex = 0;
    header.title = 'Переместить окно перетаскиванием или клавишами со стрелками';

    function apply(bounds) {
        const viewportWidth = document.documentElement.clientWidth;
        const viewportHeight = document.documentElement.clientHeight;
        const width = Math.min(Math.max(340, bounds.width), viewportWidth - 16);
        const height = Math.min(Math.max(340, bounds.height), viewportHeight - 16);
        dialog.style.width = width + 'px';
        dialog.style.height = height + 'px';
        dialog.style.left = Math.max(8, Math.min(bounds.left, viewportWidth - width - 8)) + 'px';
        dialog.style.top = Math.max(8, Math.min(bounds.top, viewportHeight - height - 8)) + 'px';
        dialog.style.margin = '0';
        dialog.style.insetInlineEnd = 'auto';
        dialog.style.insetBlockEnd = 'auto';
        dialog.dispatchEvent(new Event('translation-window-change'));
    }

    function start(event) {
        if (event.button !== 0 || operation || event.target.closest('[data-close]') || innerWidth < 550) return;
        const target = event.currentTarget;
        if (target === header && event.target.closest('button')) return;
        event.preventDefault();
        operation = {
            pointer: event.pointerId, target, resize: target === grip,
            x: event.clientX, y: event.clientY, bounds: dialog.getBoundingClientRect()
        };
        target.setPointerCapture(event.pointerId);
        dialog.classList.add('is-moving');
        dialog.classList.toggle('is-dragging', target === header);
    }

    function move(event) {
        if (!operation || event.pointerId !== operation.pointer) return;
        const dx = event.clientX - operation.x;
        const dy = event.clientY - operation.y;
        const { bounds } = operation;
        apply({
            width: bounds.width + (operation.resize ? dx : 0),
            height: bounds.height + (operation.resize ? dy : 0),
            left: bounds.left + (operation.resize ? 0 : dx),
            top: bounds.top + (operation.resize ? 0 : dy)
        });
    }

    for (const element of [header, grip]) {
        element.addEventListener('pointerdown', start);
        element.addEventListener('pointermove', move);
        element.addEventListener('pointerup', event => {
            if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
        });
        element.addEventListener('lostpointercapture', () => {
            operation = null;
            dialog.classList.remove('is-moving');
            dialog.classList.remove('is-dragging');
        });
        element.addEventListener('keydown', event => {
            if (event.target !== element || !event.key.startsWith('Arrow')) return;
            const bounds = dialog.getBoundingClientRect();
            const step = event.shiftKey ? 30 : 10;
            const horizontal = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0;
            const vertical = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0;
            apply({
                width: bounds.width + (element === grip ? horizontal : 0),
                height: bounds.height + (element === grip ? vertical : 0),
                left: bounds.left + (element === header ? horizontal : 0),
                top: bounds.top + (element === header ? vertical : 0)
            });
            event.preventDefault();
        });
    }

    dialog.addEventListener('click', event => {
        const button = event.target.closest('[data-number-step]');
        if (!button) return;
        const input = button.parentElement.querySelector('input');
        if (input.disabled) return;
        if (!input.value) input.value = input.min || '0';
        if (button.dataset.numberStep === '1') input.stepUp();
        else input.stepDown();
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    function updateSteppers() {
        for (const input of form.querySelectorAll('.calendar-number-control input')) {
            const decrement = input.parentElement.querySelector('[data-number-step="-1"]');
            const increment = input.parentElement.querySelector('[data-number-step="1"]');
            decrement.disabled = input.disabled || Number(input.value) <= Number(input.min);
            increment.disabled = input.disabled || Number(input.value) >= Number(input.max);
        }
    }
    form.addEventListener('input', updateSteppers);
    form.addEventListener('change', updateSteppers);
    viewportObserver = new ResizeObserver(() => {
        if (dialog.style.left) apply(dialog.getBoundingClientRect());
    });
    viewportObserver.observe(document.documentElement);
    dialog.addEventListener('close', () => viewportObserver.disconnect(), { once: true });
    return { updateSteppers };
}

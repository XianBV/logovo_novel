const glossaryDecisionLabels = {
    pending: 'На рассмотрении', question: 'Нужно уточнение', reply: 'Ответ автора',
    approved: 'Одобрено', rejected: 'Отклонено'
};

async function renderGlossaryRequestPage(id) {
    const container = document.getElementById('page-content-container');
    const page = document.createElement('section');
    page.className = 'page-content glossary-request-page';
    page.setAttribute('aria-label', 'Заявки на термины');
    page.textContent = 'Загружаем заявки…';
    container.replaceChildren(page);
    try {
        if (!id) { navigateTo('profile', { tab: 'requests' }); return; }
        const result = await apiRequest('getGlossaryRequests', { request_id: id }, true);
        if (!result.success) throw new Error(result.error);
        const r = result.request;
        const pending = r.status === 'pending';
        const review = pending && r.can_review;
        const reply = pending && r.can_reply;
        const asking = pending && r.messages.at(-1)?.action === 'question';
        page.innerHTML = `<a href="?page=profile&amp;tab=requests" onclick="handleLinkClick(event)">Мои заявки</a>
            <header><small>${glossaryDecisionLabels[asking ? 'question' : r.status]}</small><h1>${escapeHtml(r.title)}</h1></header>
            ${r.language ? `<small>${escapeHtml(r.language)}</small>` : ''}<p>${escapeHtml(r.definition)}</p>
            ${r.term_id ? `<a href="?page=glossary&amp;term=${encodeURIComponent(r.term_id)}" onclick="handleLinkClick(event)">Открыть статью</a>` : ''}
            ${r.messages.length ? `<h2>Переписка</h2><ol>${r.messages.map(message =>
                `<li><strong>${glossaryDecisionLabels[message.action]}</strong><p>${escapeHtml(message.text || '')}</p></li>`).join('')}</ol>` : ''}
            ${review || reply ? `<form><label>Сообщение<textarea class="form-textarea" maxlength="2000" rows="3" name="message"></textarea></label>
                ${review ? `<details><summary>Изменить пояснение перед одобрением</summary><textarea class="form-textarea" aria-label="Пояснение для статьи" name="definition" rows="3" maxlength="3000">${escapeHtml(r.definition)}</textarea></details>` : ''}
                <div data-similar></div><div class="editor-term-actions">
                    ${reply ? '<button class="btn btn-primary" value="reply">Ответить</button>' : ''}
                    ${review ? '<button class="btn btn-primary" value="approved">Одобрить</button><button class="btn btn-secondary" value="question">Уточнить</button><button class="btn btn-ghost" value="rejected">Отклонить</button>' : ''}
                </div><p role="status"></p></form>` : ''}`;
        const form = page.querySelector('form');
        let duplicates = [];
        let saving = false;
        form?.addEventListener('submit', async event => {
            event.preventDefault();
            if (saving || !event.submitter) return;
            const decision = event.submitter.value;
            const message = form.elements.message.value.trim();
            const status = form.querySelector('[role="status"]');
            if (!message && decision !== 'approved') {
                status.textContent = 'Напишите сообщение.'; form.elements.message.focus(); return;
            }
            saving = true;
            const buttons = [...form.querySelectorAll('button')];
            buttons.forEach(button => { button.disabled = true; });
            try {
                const saved = await apiPostRequest('decideGlossaryRequest', { request_id: id, decision, message,
                    revision: r.messages.length, definition: form.elements.definition?.value,
                    term_id: event.submitter.dataset.existing, confirmed_duplicate_ids: duplicates });
                if (!saved.success) {
                    if (saved.duplicates) {
                        duplicates = saved.duplicates.map(term => String(term.term_id));
                        form.querySelector('[data-similar]').innerHTML = '<p>Можно привязать уже существующую статью.</p>' + saved.duplicates.map(term =>
                            `<button class="btn btn-secondary" value="approved" data-existing="${catalogAttribute(term.term_id)}">${escapeHtml(term.term)} · ${escapeHtml(term.definition)}</button>`).join('');
                        form.querySelector('button[value="approved"]:not([data-existing])').textContent = 'Одобрить как другое значение';
                    }
                    throw new Error(saved.error);
                }
                if (page.isConnected) await renderGlossaryRequestPage(id);
            } catch (error) { status.textContent = error.message; }
            finally { saving = false; buttons.forEach(button => { button.disabled = false; }); }
        });
    } catch (error) {
        if (page.isConnected) renderReadingError(container, { title: 'Не удалось открыть заявку', description: error.message, illustrate: false });
    }
}

async function redirectSubmissionPage(id) {
    let page = 'profile';
    let params = { tab: 'requests' };
    if (id) params.submission = id;
    if (id && hasUserPermission('access_admin')) {
        try {
            const result = await apiRequest('getSubmission', { submission_id: id }, true);
            if (result?.success && result.request?.moderator && !result.request.can_reply) {
                page = 'admin';
                params = { section: 'submissions', submission: id };
            }
        } catch {
            // The profile can still load the user's own submissions.
        }
    }
    const url = new URL(location.href);
    if (url.searchParams.get('page') !== 'submission' || (url.searchParams.get('id') || '') !== (id || '')) return;
    url.search = new URLSearchParams({ page, ...params });
    history.replaceState({ page, params }, '', url);
    void renderPage(page, params, { scrollToTop: true });
}

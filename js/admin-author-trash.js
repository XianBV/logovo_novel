const authorArchiveDrafts = new Map();

function authorTrashDialog(root, trigger, title) {
    const dialog = document.createElement('dialog');
    dialog.className = 'admin-author-trash-dialog';
    dialog.setAttribute('aria-labelledby', 'author-trash-heading');
    dialog.innerHTML = '<header><div><p data-trash-step></p><h2 id="author-trash-heading" tabindex="-1">'+escapeHtml(title)+'</h2></div>'+
        '<button type="button" class="profile-icon-action" aria-label="Закрыть" data-trash-close>'+renderUiIcon('close')+'</button></header>'+
        '<form><div class="admin-author-trash-body"></div><footer><div class="admin-author-trash-error" role="status"></div><div class="admin-author-trash-actions"></div></footer></form>';
    const heading = dialog.querySelector('h2'), step = dialog.querySelector('[data-trash-step]'),
        form = dialog.querySelector('form'), body = form.querySelector('.admin-author-trash-body'),
        actions = form.querySelector('.admin-author-trash-actions'), errorText = form.querySelector('.admin-author-trash-error');
    let busy = false, outside = false;
    const close = () => { if (!busy) dialog.close(); };
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('pointerdown', event => { outside = event.target === dialog; });
    dialog.addEventListener('click', event => { if (event.target === dialog && outside) close(); });
    dialog.addEventListener('close', () => { dialog.remove(); if (trigger.isConnected) trigger.focus({preventScroll:true}); });
    dialog.querySelector('[data-trash-close]').onclick = close;
    root.append(dialog);
    dialog.showModal();
    heading.focus({preventScroll:true});
    return {dialog, heading, step, form, body, actions, close, errorText, setBusy(value) {
        busy = value;
        dialog.setAttribute('aria-busy', String(value));
        dialog.querySelector('[data-trash-close]').disabled = value;
    }};
}

function openAuthorArchiveDialog(root, trigger, author, onChanged) {
    if (root.querySelector('.admin-author-trash-dialog[open]')) return;
    const modal = authorTrashDialog(root, trigger, 'Проверяем новеллы…');
    const {dialog, heading, step, form, body, actions, errorText, close, setBusy} = modal;
    const key = String(STATE.currentUser?.user_id)+':'+author.id;
    const state = authorArchiveDrafts.get(key) || {mode:'existing', query:'', target:null, name:'', latin:''};
    authorArchiveDrafts.set(key,state);
    dialog.querySelector('[data-trash-close]').addEventListener('click', () => {
        if (!dialog.open) authorArchiveDrafts.delete(key);
    });
    let works = [], page = 'loading', tick = 0, timer, finished = false, applying = false, composing = false;
    const retryButton = '<button class="btn btn-secondary" type="button" data-trash-reload>Обновить список</button>';
    const attr = catalogAttribute;
    const getList = () => '<details class="admin-author-transfer-works"><summary>Какие новеллы будут перенесены</summary><ul>'+
        works.map(w=>'<li>'+escapeHtml(w.title)+(w.in_trash?' <small>В корзине новелл</small>':'')+'</li>').join('')+'</ul></details>';
    function clearAsync(){ clearTimeout(timer); tick++; }
    dialog.addEventListener('close', clearAsync);

    function destinationValid() {
        return state.mode==='existing' ? Boolean(state.target) : Boolean(state.name.trim());
    }
    function syncNext() {
        const button = actions.querySelector('[type="submit"]');
        if (button) button.disabled = applying || (page==='choose' && !destinationValid());
    }
    function render(focus = true){
        clearAsync();
        errorText.textContent='';
        const title = {loading:'Проверяем новеллы…', choose:'Сначала перенесите новеллы', review:'Проверка переноса', empty:'Отправить автора в корзину?', error:'Не удалось проверить новеллы'};
        heading.textContent=title[page];
        step.textContent=page==='choose'?'Перенос новелл · 1 из 2':page==='review'?'Перенос новелл · 2 из 2':'Авторы · корзина';
        actions.innerHTML='<button type="button" class="btn btn-secondary" data-trash-back>'+(page==='review'?'Назад':'Отмена')+'</button>'+
            (['choose','review','empty'].includes(page)?'<button type="submit" class="btn '+(page==='choose'?'btn-primary':'admin-author-trash-danger')+'">'+
             ({choose:'Проверить перенос',review:'Перенести и в корзину',empty:'В корзину'}[page])+'</button>':'');
        if (page==='loading') body.innerHTML='<div class="admin-author-trash-center">'+adminAuthorLoading('Проверяем связи…')+'</div>';
        if (page==='error') body.innerHTML='<div class="admin-author-trash-center">'+retryButton+'</div>';
        if (page==='empty') body.innerHTML='<div class="admin-author-trash-note"><strong>'+escapeHtml(author.name)+' · ID '+escapeHtml(String(author.id))+
            '</strong><p>Связанных новелл нет. Автора можно будет восстановить из корзины.</p></div>';
        if (page==='choose') {
            body.innerHTML='<div class="admin-author-trash-note"><strong>'+escapeHtml(author.name)+' · '+
                works.length+' '+getNounEnding(works.length,'новелла','новеллы','новелл')+
                '</strong><p>Пока у автора есть связанные новеллы, отправить его в корзину нельзя.</p></div>'+getList()+
                '<fieldset><legend>Кому передать новеллы</legend><div class="admin-author-transfer-modes">'+
                '<label><input type="radio" name="mode" value="existing" '+(state.mode==='existing'?'checked':'')+'> Найти автора</label>'+
                '<label><input type="radio" name="mode" value="new" '+(state.mode==='new'?'checked':'')+'> Создать автора</label></div>'+
                '<div data-transfer-fields></div></fieldset>';
            renderFields();
        }
        if (page==='review') body.innerHTML='<div class="admin-author-trash-note"><strong>Новеллы и главы не удаляются</strong>'+
            '<p>Меняется только автор, к которому привязаны новеллы.</p></div><div class="admin-author-transfer-map">'+
            '<div><small>Из карточки</small><strong>'+escapeHtml(author.name)+'</strong></div><div><small>'+
            (state.mode==='new'?'Новый автор':'К автору')+'</small><strong>'+escapeHtml(state.mode==='new'?state.name.trim():state.target?.name)+'</strong></div></div>'+
            getList()+'<p class="admin-author-transfer-hint">После восстановления прежнего автора перенесённые новеллы останутся у нового.</p>';
        syncNext();
        if (focus) heading.focus({preventScroll:true});
        body.scrollTop=0;
    }
    function renderFields(){
        clearAsync();
        const fields=body.querySelector('[data-transfer-fields]');
        fields.innerHTML=state.mode==='existing'?
            '<label for="author-transfer-search">Имя или ID</label><input type="search" id="author-transfer-search" autocomplete="off" maxlength="200" value="'+attr(state.query)+'">'+
            '<div class="admin-author-transfer-results" role="group" aria-label="Найденные авторы" data-transfer-results></div>':
            '<label for="author-transfer-name">Имя автора</label><input id="author-transfer-name" autocomplete="off" maxlength="200" value="'+attr(state.name)+'">'+
            '<label for="author-transfer-latin">Имя латиницей <small>необязательно</small></label>'+
            '<input id="author-transfer-latin" autocomplete="off" spellcheck="false" maxlength="200" value="'+attr(state.latin)+'">';
        if (state.mode==='existing') {
            if (state.target) showMatches([state.target]);
            else scheduleLookup();
        }
        syncNext();
    }
    function showMatches(items, message='Никого не нашли. Попробуйте другое имя или создайте автора.') {
        const results=body.querySelector('[data-transfer-results]');
        if (!results) return;
        const choices=items.filter(item=>String(item.id)!==String(author.id));
        results.innerHTML=choices.length?choices.map(item=>
            '<label><input type="radio" name="target" value="'+attr(item.id)+'" '+(state.target?.id===String(item.id)?'checked':'')+
            '><span><strong>'+escapeHtml(item.name)+'</strong><small>'+escapeHtml(item.pinyin?item.pinyin+' · ':'')+'ID '+escapeHtml(String(item.id))+'</small></span></label>').join(''):
            '<p class="admin-author-transfer-hint" role="status">'+escapeHtml(message)+'</p>';
        choices.forEach((item,i)=>{ results.querySelectorAll('input')[i].transferAuthor={...item,id:String(item.id)}; });
    }
    function scheduleLookup(){
        clearAsync();
        const query=state.query.trim(), seq=tick;
        if (!query) { showMatches([],'Введите имя или ID автора.'); return; }
        showMatches([],'Ищем автора…');
        timer=setTimeout(async ()=>{
            try{
                const found=await apiRequest('getAdminContentList',{kind:'authors',query});
                if (seq!==tick || !dialog.open) return;
                if (!found.success) throw new Error();
                showMatches(found.items || []);
            }catch{
                if(seq===tick && dialog.open) showMatches([],'Не удалось выполнить поиск. Попробуйте ввести имя снова.');
            }
        },420);
    }
    form.addEventListener('compositionstart', e => {
        if (e.target.id==='author-transfer-search') { composing=true; clearAsync(); }
    });
    form.addEventListener('compositionend', e => {
        if (e.target.id==='author-transfer-search') { composing=false; state.query=e.target.value; scheduleLookup(); }
    });
    form.addEventListener('input',e=>{
        if(page!=='choose')return;
        const el=e.target;
        if(el.name==='mode'){
            state.mode=el.value; renderFields();
            body.querySelector('[data-transfer-fields] input').focus();
        } else if(el.name==='target') { state.target=el.transferAuthor; }
        else if(el.id==='author-transfer-search'){state.target=null;state.query=el.value;if(!composing)scheduleLookup();}
        else if(el.id==='author-transfer-name')state.name=el.value;
        else if(el.id==='author-transfer-latin')state.latin=el.value;
        syncNext();
    });
    form.addEventListener('click',e=>{
        if(e.target.closest('[data-trash-reload]')) void load();
        if(e.target.closest('[data-trash-back]') && !applying){
            if(page==='review'){page='choose';render();}else close();
        }
    });
    function handleMutationFailure(error) {
        if (error.code==='works_changed') {
            actions.querySelector('[type="submit"]')?.remove();
            actions.insertAdjacentHTML('afterbegin',retryButton);
        }
        if (error.code==='target_missing') { state.target=null; page='choose'; render(); }
        if (error.code==='duplicate_name') { page='choose'; render(); body.querySelector('#author-transfer-name')?.focus(); }
        errorText.textContent=error.error || error.message || 'Не удалось отправить автора в корзину.';
    }
    form.addEventListener('submit',async e=>{
        e.preventDefault();
        if(applying||finished||composing)return;
        if(page==='choose' && destinationValid()){page='review';render();return;}
        if(!['empty','review'].includes(page))return;
        applying=true;setBusy(true);syncNext();errorText.textContent='Сохраняем…';
        actions.querySelector('[data-trash-back]').disabled=true;
        try {
            const payload={author_id:String(author.id),expected_novel_ids:works.map(w=>String(w.id))};
            if(page==='review'){
                if(state.mode==='existing')payload.target_id=state.target.id;
                else {payload.new_name=state.name.trim();payload.new_latin=state.latin.trim();}
            }
            const result=await apiPostRequest('archiveAuthor',payload);
            if(!result.success){handleMutationFailure(result);return;}
            finished=true;authorArchiveDrafts.delete(key);setBusy(false);close();clearCache();
            showToast(result.count?'Новеллы перенесены. Автор в корзине.':'Автор в корзине.','success');
            void onChanged(result);
        }catch(error){
            if(error.apiRequest)handleMutationFailure(error);
            else errorText.textContent='Не удалось сохранить. Проверьте соединение и обновите список перед повторной попыткой.';
        }
        finally{ applying=false;if(dialog.open){setBusy(false);actions.querySelector('[data-trash-back]').disabled=false;syncNext();} }
    });
    async function load(){
        if(applying)return;
        page='loading';render();
        try{
            const response=await apiRequest('getAdminContentList',{kind:'authors',author_trash:'true',author_id:String(author.id)},true);
            if(!dialog.open)return;
            if(!response.success)throw new Error(response.error);
            works=response.works || [];
            page=works.length?'choose':'empty';render();
        }catch(error){
            if(!dialog.open)return;
            page='error';render();errorText.textContent=error.message || 'Попробуйте обновить список.';
        }
    }
    void load();
}

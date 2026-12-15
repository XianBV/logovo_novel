/* Isolated concept: shared user directory, role guide and personal access. */
function setupAdminPeoplePreview(root) {
    const account = String(STATE.currentUser?.user_id ?? '');
    const owner = isPermissionManager();
    const canSearch = hasUserPermission('search_users');
    const icon = renderUiIcon;
    const h = value => escapeHtml(String(value ?? ''));
    const roleName = value => h(getDisplayRoleName(value === 'user' ? 'reader' : value || 'reader'));
    const roles = [
        ['reader','Читает и предлагает','Читает доступное и может предлагать авторов, теги и термины. Не создаёт новеллы по умолчанию.'],
        ['creator','Ведёт свои проекты','Может создавать новеллы. Работа с главами и чужими проектами зависит от прав на конкретную новеллу.'],
        ['moderator','Проверяет заявки','Открывает админ-панель для работы с заявками. Управление каталогом и аккаунтами по умолчанию не входит в роль.'],
        ['admin','Управляет сайтом','Работает с каталогом, заявками, настройками и блокировками. Не может менять роли или выдавать личные разрешения.'],
        ['owner','Управляет доступом','Может назначать роли, настраивать личные разрешения и окончательно удалять аккаунты. Доступ самого владельца не редактируется.']
    ];
    let offset=0, pageSize=40, term='', rows=[], more=false, version=0, activeRow='', source, scrollSnapshot=[], dirty=false, saving=false;
    let rights=null, changes={}, exceptionsOnly=false, openGroups=new Set();
    root.innerHTML = '<section class="people-preview" aria-label="Пользователи">'+
        '<div class="people-tabs" aria-label="Пользователи и доступ"><button type="button" data-people-tab="directory" aria-pressed="true">Список</button>'+
        (owner?'<button type="button" data-people-tab="access" aria-pressed="false">'+icon('lock')+'Разрешения</button>':'')+'</div>'+
        '<div data-people-directory><div class="people-tools">'+
        (canSearch?'<form role="search" class="people-search"><button type="submit" aria-label="Найти">'+icon('search')+'</button><input type="search" placeholder="Поиск" aria-label="Поиск пользователей" autocomplete="off" maxlength="128"><button type="button" data-people-clear aria-label="Очистить поиск" hidden>'+icon('close')+'</button></form>':'')+
        '</div><div data-people-list></div><nav class="people-pager" aria-label="Страницы пользователей" hidden></nav></div>'+
        '<div data-people-access hidden></div></section>';
    const directory=root.querySelector('[data-people-directory]'), access=root.querySelector('[data-people-access]');
    const list=root.querySelector('[data-people-list]'), pager=root.querySelector('.people-pager');
    const form=root.querySelector('.people-search'), query=form?.querySelector('input'), clear=form?.querySelector('[data-people-clear]');
    const protectedAccount=u=>String(u.user_id)==='0'||u.role==='owner';
    const action=(key,label,cls='')=>'<button type="button" class="'+cls+'" data-person-action="'+key+'">'+label+'</button>';
    const canBlock=u=>String(u.user_id)!==account&&!protectedAccount(u)&&(owner||u.role!=='admin')&&hasUserPermission(u.is_banned?'unblock_user':'block_user');

    function displayState(label,retry=false){
        list.innerHTML='<div class="people-empty"><p role="status">'+label+'</p>'+(retry?'<button data-people-retry type="button">Повторить</button>':'')+'</div>';
        pager.hidden=true;
    }
    function details(u,id){
        return '<div class="people-person-detail" id="people-detail-'+id+'">'+
            '<dl><div><dt>Почта</dt><dd>'+h(u.email||'Не указана')+'</dd></div><div><dt>Telegram ID</dt><dd>'+h(u.telegram_id??'Не указан')+'</dd></div>'+
            '<div><dt>Регистрация</dt><dd>'+h(u.created_at?formatDate(u.created_at):'Нет данных')+'</dd></div></dl>'+
            '<div class="people-person-actions">'+
            (owner&&!protectedAccount(u)?action('access','Разрешения', 'people-access-action')+action('role','Изменить роль'):'')+
            (canBlock(u)?action('block',u.is_banned?'Разблокировать':'Заблокировать'):'')+
            (owner&&String(u.user_id)!==account&&!protectedAccount(u)?action('delete','Удалить навсегда','people-danger'):'')+'</div></div>';
    }
    function renderDirectory(){
        if(!rows.length){ displayState(term?'Никого не нашли. Попробуй другой запрос.':'Пользователей пока нет.');return; }
        list.innerHTML='<ul class="people-list">'+rows.map(u=>{
            const id=String(u.user_id);
            if(!/^\d+$/.test(id))return '';
            const expanded=id===activeRow, name=u.username||'Без имени';
            const initials=Array.from(name.trim()).slice(0,1).join('').toUpperCase()||'?';
            return '<li data-person="'+id+'"'+(expanded?' class="is-open"':'')+'><div class="people-person">'+
                '<span class="people-initial" aria-hidden="true">'+h(initials)+'</span><div class="people-identity">'+
                '<a href="?page=creator&amp;id='+id+'" onclick="handleLinkClick(event)">'+h(name)+'</a><span>ID '+id+'</span></div>'+
                '<span class="people-role">'+roleName(u.role)+'</span><span class="people-status'+(u.is_banned?' is-blocked':'')+'">'+(u.is_banned?'Заблокирован':'Активен')+'</span>'+
                '<button class="people-expand" type="button" data-person-open aria-expanded="'+expanded+'"'+(expanded?' aria-controls="people-detail-'+id+'"':'')+
                ' aria-label="'+catalogAttribute((expanded?'Свернуть: ':'Подробности: ')+name)+'">'+icon('chevron-down')+'</button></div>'+
                (expanded?details(u,id):'')+'</li>';
        }).join('')+'</ul>';
        pager.hidden=!(offset||more);
        pager.innerHTML='<button data-people-page="-1" type="button"'+(offset?'':' disabled')+'>Назад</button><span>'+(offset+1)+'–'+(offset+rows.length)+'</span><button data-people-page="1" type="button"'+(more?'':' disabled')+'>Дальше</button>';
    }
    async function load(focusPage=false){
        const ticket=++version;
        displayState('Загрузка пользователей…');
        list.setAttribute('aria-busy','true');
        try {
            const result=await apiRequest(term?'searchUsers':'getAllUsers',{directory:1,offset,...(term?{query:term}:{})},true);
            if(ticket!==version||!root.isConnected)return;
            if(!result?.success||!Array.isArray(result.users))throw new Error();
            rows=[...result.users].sort((a,b)=>String(a.user_id).localeCompare(String(b.user_id),'en',{numeric:true}));
            pageSize=result.pageSize||40;more=result.hasMore===true;
            if(!rows.length&&offset){offset=Math.max(0,offset-pageSize);void load(focusPage);return;}
            renderDirectory();
            if(focusPage)(pager.querySelector('button:not(:disabled)')||query)?.focus();
        } catch {
            if(ticket===version&&root.isConnected)displayState('Не удалось загрузить пользователей.',true);
        } finally { if(ticket===version)list.removeAttribute('aria-busy'); }
    }
    function guide(){
        return '<div class="people-guide"><p class="people-kicker">ПРАВА ПО УМОЛЧАНИЮ</p><h2>Чем отличаются роли</h2>'+
            '<p class="people-intro">Роль задаёт базовые права на сайте. Личные исключения меняются отдельно. Права в команде перевода относятся только к конкретной новелле.</p>'+
            '<dl class="people-role-guide">'+roles.map(([key,title,copy])=>'<div><dt>'+roleName(key)+'</dt><dd><strong>'+h(title)+'</strong><p>'+h(copy)+'</p></dd></div>').join('')+'</dl>'+
            '<div class="people-guide-link"><p>Для точечной настройки выбери аккаунт в списке.</p><button type="button" data-people-back>К пользователям</button></div></div>';
    }
    function show(view,focus=false){
        if(view==='access'&&!directory.hidden){
            const scrollAreas=new Set([document.scrollingElement]);
            for(let el=root;el;el=el.parentElement)scrollAreas.add(el);
            scrollSnapshot=[...scrollAreas].filter(el=>el&&el.scrollTop).map(el=>[el,el.scrollTop]);
        }
        directory.hidden=view!=='directory';access.hidden=view!=='access';
        root.querySelectorAll('[data-people-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.peopleTab===view)));
        if(focus&&view==='directory'){
            (source?.isConnected?source:query||root.querySelector('[data-people-tab=directory]'))?.focus({preventScroll:true});
            for(const [element,top] of scrollSnapshot)element.scrollTop=top;
        }
    }
    function leave(){
        if(saving)return false;
        if(dirty&&!window.confirm('В разрешениях есть несохранённые изменения. Выйти без сохранения?'))return false;
        rights=null;changes={};dirty=false;return true;
    }
    function changeNumbers(){
        dirty=JSON.stringify(Object.entries(changes).sort())!==JSON.stringify(Object.entries(rights.original).sort());
        const count=Object.keys(changes).length;
        access.querySelector('[data-right-count]').textContent=count?'Исключений: '+count:'Все права по роли';
        access.querySelector('[data-right-save]').disabled=!dirty||saving;
        access.querySelector('[data-right-reset]').disabled=(!count&&!dirty)||saving;
    }
    function renderRights(){
        const {user,result}=rights;
        const groups=new Map();
        for(const p of result.permissions){const key=p.group||'Прочее';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);}
        access.innerHTML='<div class="people-rights"><button type="button" data-people-back class="people-back">'+icon('chevron-down')+'К пользователям</button>'+
            '<p class="people-kicker">ЛИЧНЫЕ РАЗРЕШЕНИЯ</p><h2>'+h(result.username||user.username||'Без имени')+'</h2>'+
            '<div class="people-right-intro"><p class="people-intro">ID '+h(user.user_id)+' · '+roleName(result.role||user.role)+'</p><button type="button" data-people-guide>Сводка ролей</button></div>'+
            '<div class="people-right-filter"><span data-right-count></span><label><input type="checkbox" data-right-only'+(exceptionsOnly?' checked':'')+'> Только исключения</label></div>'+
            '<form data-right-form><div data-right-groups>'+[...groups].map(([group,perms],index)=>{
                const shown=perms.filter(p=>!exceptionsOnly||Object.hasOwn(changes,p.key));
                if(!shown.length)return '';
                const exceptions=perms.filter(p=>Object.hasOwn(changes,p.key)).length;
                return '<details data-right-group="'+index+'"'+(exceptionsOnly||openGroups.has(index)?' open':'')+'><summary>'+h(group)+'<span>'+shown.length+(exceptions?' · исключений: '+exceptions:'')+'</span></summary>'+
                    shown.map(p=>{
                        const choice=Object.hasOwn(changes,p.key)?String(changes[p.key]):'';
                        const base=p.defaultAllowed===null?'Зависит от прав в новелле':p.defaultAllowed?'По роли разрешено':'По роли запрещено';
                        return '<label class="people-right-row"><span>'+h(p.label)+'<small>'+base+'</small></span><select data-right-key="'+h(p.key)+'" class="form-select">'+
                            [['','По умолчанию'],['true','Разрешить'],['false','Запретить']].map(([v,t])=>'<option value="'+v+'"'+(v===choice?' selected':'')+'>'+t+'</option>').join('')+'</select></label>';
                    }).join('')+'</details>';
            }).join('')+'</div>'+
            (exceptionsOnly&&!Object.keys(changes).length?'<p class="people-intro">Личных исключений нет.</p>':'')+
            '<div class="people-save"><p role="status" data-right-status></p><button type="button" data-right-reset>Вернуть всё по роли</button><button type="submit" data-right-save>Сохранить</button></div></form></div>';
        changeNumbers();
    }
    async function readRights(user){
        show('access');
        access.innerHTML='<div class="people-empty"><button type="button" data-people-back>К пользователям</button><p role="status">Загрузка разрешений…</p></div>';
        const token=++permissionRead;
        try {
            const result=await apiRequest('getUserPermissionOverrides',{user_id:user.user_id},true);
            if(token!==permissionRead||!root.isConnected||access.hidden)return;
            if(!result?.success||!Array.isArray(result.permissions))throw new Error(result?.error||'Не удалось загрузить разрешения.');
            changes={...(result.overrides||{})};rights={user,result,original:{...changes}};
            exceptionsOnly=false;openGroups=new Set([0]);renderRights();
            access.querySelector('[data-people-back]').focus();
        } catch(error) {
            if(token!==permissionRead||!root.isConnected||access.hidden)return;
            access.querySelector('[role=status]').textContent=error.message;
            const retry=document.createElement('button');retry.type='button';retry.textContent='Повторить';
            retry.addEventListener('click',()=>void readRights(user));access.querySelector('.people-empty').append(retry);
        }
    }
    let permissionRead=0;
    form?.addEventListener('submit',event=>{event.preventDefault();term=query.value.trim();offset=0;activeRow='';void load();});
    query?.addEventListener('input',()=>{clear.hidden=!query.value;});
    root.addEventListener('click',event=>{
        const button=event.target.closest('button');if(!button)return;
        if(button.hasAttribute('data-people-clear')){query.value='';term='';offset=0;activeRow='';clear.hidden=true;void load();query.focus();return;}
        if(button.hasAttribute('data-people-retry')){void load();return;}
        if(button.hasAttribute('data-people-page')){offset=Math.max(0,offset+Number(button.dataset.peoplePage)*pageSize);activeRow='';void load(true);return;}
        if(button.matches('[data-people-back],[data-people-tab=directory]')){if(!access.hidden&&leave()){++permissionRead;show('directory',true);}return;}
        if(button.matches('[data-people-tab=access]')){
            if(!owner||!access.hidden)return;
            source=null;access.innerHTML=guide();show('access');return;
        }
        if(button.hasAttribute('data-people-guide')){if(leave()){access.innerHTML=guide();const title=access.querySelector('h2');title.tabIndex=-1;title.focus();}return;}
        if(button.hasAttribute('data-right-reset')){changes={};renderRights();(access.querySelector('[data-right-save]:not(:disabled)')||access.querySelector('[data-right-only]')).focus();return;}
        const row=button.closest('[data-person]'), id=row?.dataset.person;
        if(!id)return;
        const user=rows.find(u=>String(u.user_id)===id);
        if(!user)return;
        if(button.hasAttribute('data-person-open')){
            activeRow=activeRow===id?'':id;renderDirectory();
            list.querySelector('[data-person="'+id+'"] [data-person-open]')?.focus({preventScroll:true});
            return;
        }
        switch(button.dataset.personAction){
            case 'access': if(owner&&!protectedAccount(user)){source=button;void readRights(user);}break;
            case 'role': if(owner&&!protectedAccount(user))editUserRole(user.user_id,user.role);break;
            case 'block': if(canBlock(user))handleToggleUserBlock(user.user_id,!user.is_banned);break;
            case 'delete': if(owner&&id!==account&&!protectedAccount(user))handleDeleteUser(user.user_id);break;
        }
    });
    access.addEventListener('toggle',event=>{
        if(!event.target.matches('[data-right-group]')||exceptionsOnly)return;
        const group=Number(event.target.dataset.rightGroup);
        if(event.target.open)openGroups.add(group);else openGroups.delete(group);
    },true);
    access.addEventListener('change',event=>{
        if(!rights)return;
        if(event.target.matches('[data-right-only]')){exceptionsOnly=event.target.checked;renderRights();access.querySelector('[data-right-only]').focus();return;}
        const key=event.target.dataset.rightKey;if(!key)return;
        if(event.target.value==='')delete changes[key];else changes[key]=event.target.value==='true';
        if(exceptionsOnly&&!Object.hasOwn(changes,key)){renderRights();access.querySelector('[data-right-only]').focus();}
        else {
            const section=event.target.closest('[data-right-group]');
            const selects=[...section.querySelectorAll('[data-right-key]')];
            const count=selects.filter(s=>Object.hasOwn(changes,s.dataset.rightKey)).length;
            section.querySelector('summary span').textContent=selects.length+(count?' · исключений: '+count:'');
            changeNumbers();
        }
    });
    access.addEventListener('submit',async event=>{
        if(!event.target.matches('[data-right-form]'))return;
        event.preventDefault();
        if(!owner||!rights||!dirty||saving)return;
        const status=access.querySelector('[data-right-status]');
        saving=true;changeNumbers();
        const controls=[...access.querySelectorAll('button,select,input')].filter(element=>!element.disabled);
        controls.forEach(element=>element.disabled=true);status.textContent='Сохранение…';
        try{
            const result=await apiPostRequest('setUserPermissionOverrides',{user_id:rights.user.user_id,overrides:changes});
            if(!result?.success)throw new Error(result?.error||'Не удалось сохранить разрешения.');
            rights.original={...changes};status.textContent='Разрешения сохранены.';
        }catch(error){status.textContent=error.message;}
        finally{saving=false;controls.forEach(element=>element.disabled=false);changeNumbers();}
    });
    void load();
}

function setupAdminTagConstellation(root) {
    const selectedId = new URL(location.href).searchParams.get('tag');
    const pageSize = 20, groups = [], works = [];
    const cardSlots = [[-133,-127],[38,-231],[157,-128],[-236,-307],[224,-352]];
    let tag, offset = 0, more = false, busy = false, error = '', initial = true;
    let rootPinned = true;
    let x = 0, y = 0, scale = 1, drawFrame = 0, signature = '', previousSize = null;
    root.innerHTML = '<section class="tag-constellation" aria-label="Карта связей тега">'+
        '<header class="tag-star-header"><a href="?page=admin&amp;section=tags'+(selectedId?'&amp;return_tag='+encodeURIComponent(selectedId):'')+'" onclick="handleLinkClick(event)">‹ К тегам</a>'+
        '<div class="tag-star-tools"><button data-star-zoom="out" type="button" aria-label="Уменьшить">−</button><button data-star-zoom="in" type="button" aria-label="Увеличить">+</button>'+
        '<button data-star-center type="button">К тегу</button><button data-star-fit type="button">Вся карта</button></div></header>'+
        '<div class="tag-star-stage" tabindex="0" role="region" aria-label="Карта. Стрелки двигают карту, плюс и минус меняют масштаб">'+
        '<div class="tag-star-world"><svg aria-hidden="true" focusable="false"></svg><div class="tag-star-center" hidden><i aria-hidden="true"></i><h2></h2></div><div class="tag-star-nodes"></div></div></div>'+
        '<div class="tag-star-footer" aria-live="polite"></div></section>';
    const stage = root.querySelector('.tag-star-stage'), world = root.querySelector('.tag-star-world');
    const lines = world.querySelector('svg'), layer = world.querySelector('.tag-star-nodes');
    const core = world.querySelector('.tag-star-center'), label = core.querySelector('h2');
    const rootDot = core.querySelector('i');
    const footer = root.querySelector('.tag-star-footer');
    const siteFooter = document.querySelector('#app > .footer');
    const main = root.closest('main');
    function fillViewport() {
        if (!root.isConnected || !stage.clientWidth) return;
        const viewport = document.documentElement.clientHeight || innerHeight;
        const top = stage.getBoundingClientRect().top + window.scrollY;
        const below = footer.offsetHeight + (siteFooter?.offsetHeight || 0);
        const mainPadding = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
        const next = Math.max(0,Math.floor(viewport - top - below - mainPadding - 6))+'px';
        if (stage.style.getPropertyValue('--star-usable-height') !== next) stage.style.setProperty('--star-usable-height',next);
    }

    function groupsPlace(i) {
        if (!i) return [0,0];
        let remaining = i - 1, level = 1;
        while (remaining >= 2*level+1) remaining -= 2*level++ + 1;
        const lane = remaining-level;
        return [lane*610 + ((i*47)%53-26),-level*575-((i*29)%57)];
    }

    function imageSource(value) {
        if (!value) return '';
        try {
            const url = new URL(value,location.origin);
            return /^https?:$/.test(url.protocol) ? url.href : '';
        } catch { return ''; }
    }

    function card(item) {
        const cover = imageSource(item.cover_url);
        const ref = item.access_type !== 'public' && item.slug ? item.slug : item.novel_id;
        return '<div class="tag-star-node" style="--world-x:'+item.x+'px;--world-y:'+item.y+'px">'+
            '<a class="tag-star-cover" href="?page=novel-details&amp;id='+encodeURIComponent(ref)+'" draggable="false" data-star-index="'+item.index+'" aria-label="'+catalogAttribute(item.title)+'" onclick="handleLinkClick(event)">'+
            '<i aria-hidden="true">'+renderUiIcon('book')+'</i>'+(cover ? '<img loading="lazy" decoding="async" draggable="false" src="'+catalogAttribute(cover)+'" alt="">' : '')+
            '</a><span class="tag-star-title">'+escapeHtml(item.title)+'</span></div>';
    }

    function draw() {
        drawFrame = 0;
        if (!root.isConnected) return;
        world.style.transform = 'translate('+x+'px,'+y+'px) scale('+scale+')';
        world.style.setProperty('--branch-stretch',String(scale<.43?Math.min(14,.8/scale):1));
        if (!tag) return;
        const w = stage.clientWidth, h = stage.clientHeight;
        const visible = (a,b,margin=150)=>a*scale+x>=-margin && a*scale+x<=w+margin && b*scale+y>=-margin && b*scale+y<=h+margin;
        const detail = scale >= .43;
        const visibleGroups = groups.filter(g=>visible(g.x,g.y,330*scale+80));
        const items = visibleGroups.flatMap(g=>(g.index===0||detail)?g.items.filter(n=>visible(n.x,n.y)):[]);
        const key = JSON.stringify([detail, visibleGroups.map(g=>[g.index,g.items.length]),items.map(n=>n.index)]);
        if (key === signature) return;
        signature = key;
        const active = document.activeElement?.dataset.starIndex;
        const edge = (x1,y1,x2,y2,active='')=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" class="'+active+'"/>';
        lines.innerHTML = visibleGroups.filter(g=>g.index).map(g=>edge(0,0,g.x,g.y)).join('')+
            items.map(n=>edge(n.group.x,n.group.y,n.x,n.y)).join('');
        layer.innerHTML =
            visibleGroups.filter(g=>g.index).map(g=>'<button type="button" class="tag-star-branch" style="--world-x:'+g.x+'px;--world-y:'+g.y+
                'px" data-star-branch="'+g.index+'" aria-label="Приблизить ветвь, новелл: '+g.items.length+'">'+g.items.length+'</button>').join('')+
            items.map(card).join('');
        if (active != null) (layer.querySelector('[data-star-index="'+CSS.escape(active)+'"]') || stage).focus({preventScroll:true});
    }

    function queue() { if (!drawFrame) drawFrame=requestAnimationFrame(draw); }
    function zoomAt(value,cx=stage.clientWidth/2,cy=stage.clientHeight/2) {
        rootPinned=false;
        const next = Math.min(2.4,Math.max(.015,value));
        x=cx-(cx-x)*next/scale; y=cy-(cy-y)*next/scale;
        scale=next; queue();
    }
    function rootInset() {
        const gap = parseFloat(getComputedStyle(label).marginTop) || 0;
        return Math.max(46, Math.ceil((rootDot.offsetHeight/2 + label.offsetHeight + gap)*scale)+16);
    }
    function center() {
        rootPinned=true;
        scale=Math.max(.25,Math.min(.88,(stage.clientWidth-30)/590,(stage.clientHeight-76)/400));
        x=stage.clientWidth/2; y=stage.clientHeight-rootInset();
        queue();
    }
    function fit() {
        rootPinned=false;
        const xs=[0,...works.map(n=>n.x)], ys=[0,...works.map(n=>n.y)];
        const [l,r,t,b]=[Math.min(...xs)-90,Math.max(...xs)+90,Math.min(...ys)-80,Math.max(...ys)+140];
        scale=Math.max(.015,Math.min(1,(stage.clientWidth-24)/(r-l),(stage.clientHeight-24)/(b-t)));
        x=stage.clientWidth/2-(l+r)*scale/2;
        y=stage.clientHeight/2-(t+b)*scale/2;
        queue();
    }
    function drawFooter() {
        const status=busy?'Загружаем связи…':error?error:tag&&!works.length?'Доступных новелл с этим тегом нет.':'';
        footer.innerHTML=(status?'<p>'+status+'</p>':'')+
            (!busy&&(more||error)?'<button type="button" data-star-more>'+(error?'Повторить':'Загрузить ещё связи')+'</button>':'')+
            (works.length&&more?'<span class="tag-star-loaded">На карте: '+works.length+'</span>':'');
    }
    async function load() {
        if(busy)return;
        busy=true;error='';drawFooter();
        try {
            if(!tag){
                const response=await apiRequest('getAdminTagDirectory',{},true);
                if(!response?.success||!Array.isArray(response.tags))throw new Error();
                const tags=response.tags;
                tag=selectedId?tags.find(item=>String(item.id)===selectedId):[...tags].sort((a,b)=>(b.visibleWorkCount??0)-(a.visibleWorkCount??0))[0];
                if(!tag){error='Тег не найден.';return;}
                label.textContent=tag.name;
                core.hidden=false;
            }
            const result=await apiRequest('getAdminTagWorks',{id:tag.id,offset,with_cover:1},true);
            if(!result?.success||result.restricted||!Array.isArray(result.works))throw new Error();
            if(!root.isConnected)return;
            for(const meta of result.works){
                const index=works.length, groupIndex=Math.floor(index/cardSlots.length);
                if(!groups[groupIndex]){
                    const [gx,gy]=groupsPlace(groupIndex);
                    groups.push({index:groupIndex,x:gx,y:gy,items:[]});
                }
                const group=groups[groupIndex], [nx,ny]=cardSlots[index%cardSlots.length];
                const node={...meta,index,group,x:group.x+nx,y:group.y+ny};
                works.push(node);group.items.push(node);
            }
            offset+=pageSize; more=result.hasMore;
            if(initial){initial=false;center();}
            else { signature='';queue(); stage.focus({preventScroll:true}); }
        } catch {error='Не удалось загрузить связи.';}
        finally{busy=false;if(root.isConnected)drawFooter();}
    }

    const contacts=new Map();
    let moved=false, suppressClick=false;
    const local=event=>{const b=stage.getBoundingClientRect();return {x:event.clientX-b.left,y:event.clientY-b.top};};
    stage.addEventListener('pointerdown',event=>{
        if(event.pointerType==='mouse'&&event.button!==0)return;
        if(!contacts.size){moved=false;suppressClick=false;}
        contacts.set(event.pointerId,local(event));
        if(contacts.size>1){
            moved=true;suppressClick=true;
            for(const id of contacts.keys()) stage.setPointerCapture(id);
        }
    });
    stage.addEventListener('pointermove',event=>{
        const point=contacts.get(event.pointerId);
        if(!point)return;
        const next=local(event);
        const others=[...contacts.entries()].find(([id])=>id!==event.pointerId);
        const other=others?.[1];
        if(!moved&&Math.hypot(next.x-point.x,next.y-point.y)<5)return;
        if(!moved){moved=true;suppressClick=true;stage.setPointerCapture(event.pointerId);}
        rootPinned=false;
        stage.classList.add('is-panning');
        if(other){
            const delta=Math.hypot(next.x-other.x,next.y-other.y);
            const prior=Math.max(1,Math.hypot(point.x-other.x,point.y-other.y));
            zoomAt(scale*delta/prior,(next.x+other.x)/2,(next.y+other.y)/2);
            x+=(next.x-point.x)/2;y+=(next.y-point.y)/2;
        }else{x+=next.x-point.x;y+=next.y-point.y;}
        contacts.set(event.pointerId,next);queue();
    });
    for(const name of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(name,event=>{
        contacts.delete(event.pointerId);if(!contacts.size)stage.classList.remove('is-panning');
    });
    stage.addEventListener('pointerleave',event=>{
        if(!stage.hasPointerCapture(event.pointerId))contacts.delete(event.pointerId);
    });
    stage.addEventListener('click',event=>{if(suppressClick){event.preventDefault();event.stopPropagation();suppressClick=false;}},true);
    stage.addEventListener('wheel',event=>{event.preventDefault();const at=local(event);zoomAt(scale*Math.exp(-Math.max(-300,Math.min(300,event.deltaY))*.0025),at.x,at.y);},{passive:false});
    stage.addEventListener('keydown',event=>{
        if(event.target!==stage)return;
        const directions={ArrowUp:[0,42],ArrowDown:[0,-42],ArrowLeft:[42,0],ArrowRight:[-42,0]};
        const d=directions[event.key];
        if(d){rootPinned=false;x+=d[0];y+=d[1];queue();}
        else if(event.key==='+'||event.key==='=')zoomAt(scale*1.25);
        else if(event.key==='-')zoomAt(scale/1.25);
        else return;
        event.preventDefault();
    });
    stage.addEventListener('error',event=>{if(event.target.matches('img'))event.target.remove();},true);
    root.addEventListener('click',event=>{
        const button=event.target.closest('button');if(!button||!root.contains(button))return;
        if(button.dataset.starIndex!=null){selected=works[Number(button.dataset.starIndex)];queue();drawFooter();}
        else if(button.dataset.starBranch!=null){const group=groups[Number(button.dataset.starBranch)];if(!group)return;rootPinned=false;scale=Math.max(.65,scale);x=stage.clientWidth/2-group.x*scale;y=stage.clientHeight*.76-group.y*scale;queue();stage.focus({preventScroll:true});}
        else if(button.dataset.starZoom)zoomAt(scale*(button.dataset.starZoom==='in'?1.25:.8));
        else if(button.hasAttribute('data-star-center'))center();
        else if(button.hasAttribute('data-star-fit'))fit();
        else if(button.hasAttribute('data-star-more'))void load();
    });
    const size=new ResizeObserver(()=>{
        if(!root.isConnected){size.disconnect();return;}
        const next=[stage.clientWidth,stage.clientHeight];
        if(previousSize&&!initial){
            x+=(next[0]-previousSize[0])/2;
            y=rootPinned ? next[1]-rootInset() : y+(next[1]-previousSize[1])/2;
            queue();
        }
        previousSize=next;
    });
    size.observe(stage);
    size.observe(label);
    const layout = new ResizeObserver(() => {
        if (!root.isConnected) { layout.disconnect(); return; }
        fillViewport();
    });
    for (const el of [document.documentElement, footer, siteFooter, root.querySelector('.tag-star-header'), root.closest('.admin-content')?.querySelector('.admin-drive-warning')]) {
        if (el) layout.observe(el);
    }
    fillViewport();
    void load();
}

begin;

-- The existing "other" submission type carries glossary proposals.
create unique index submissions_glossary_request_key on public.submissions ((payload->>'request_id'))
  where submission_type = 'other' and payload->>'kind' = 'glossary';

create function public.submit_glossary_request(p_id uuid, p_actor bigint, p_term text, p_definition text, p_language text)
returns boolean language plpgsql set search_path = public, pg_temp as $$
begin
  insert into public.submissions(submission_type,title,body,status,created_by,payload)
    values('other',p_term,p_definition,'pending',p_actor,jsonb_build_object(
      'kind','glossary','request_id',p_id,'original_language',p_language,'messages','[]'::jsonb))
    on conflict do nothing;
  return exists(select 1 from public.submissions where submission_type='other' and payload->>'kind'='glossary'
    and payload->>'request_id'=p_id::text and created_by=p_actor and title=p_term and body=p_definition);
end;
$$;

create function public.decide_glossary_request(p_id uuid, p_actor bigint, p_revision integer,
  p_action text, p_message text, p_existing bigint, p_definition text)
returns boolean language plpgsql set search_path = public, pg_temp as $$
declare
  r public.submissions%rowtype;
  recipient bigint;
  title_text text;
  canonical bigint;
  messages jsonb;
begin
  select * into r from public.submissions where submission_type='other' and payload->>'kind'='glossary'
    and payload->>'request_id'=p_id::text for update;
  if not found or r.status <> 'pending' then return false; end if;
  messages := coalesce(r.payload->'messages','[]'::jsonb);
  if jsonb_array_length(messages) <> p_revision then return false; end if;
  if p_action not in ('approved','question','rejected','reply') or p_action is null then return false; end if;
  if length(p_message)>2000 or (p_action <> 'approved' and coalesce(trim(p_message),'')='') then return false; end if;
  if p_action='reply' then
    if (messages->-1->>'action') is distinct from 'question' or r.created_by<>p_actor then return false; end if;
    recipient := r.reviewed_by;
    title_text := 'Получен ответ на уточнение';
  else
    recipient := r.created_by;
    r.reviewed_by := p_actor;
    title_text := case p_action when 'approved' then 'Термин одобрен' when 'question' then 'Вопрос по термину' else 'Заявка отклонена' end;
    if p_action='approved' then
      if p_existing is not null then
        select term_id into canonical from public.glossary_terms where term_id=p_existing and novel_id is null for key share;
        if not found then return false; end if;
      else
        r.body := coalesce(nullif(trim(p_definition),''),r.body);
        insert into public.glossary_terms(term,definition,original_language,alt_names,novel_id,is_spoiler)
          values(r.title,r.body,nullif(r.payload->>'original_language',''),'',null,false) returning term_id into canonical;
      end if;
      r.result_entity_type := 'glossary_term';
      r.result_entity_id := canonical::text;
    end if;
    if p_action in ('approved','rejected') then
      r.status := p_action;
      r.reviewed_at := now();
    end if;
  end if;
  update public.submissions set status=r.status, reviewed_by=r.reviewed_by, reviewed_at=r.reviewed_at,
    result_entity_type=r.result_entity_type, result_entity_id=r.result_entity_id, updated_at=now(),
    payload=jsonb_set(r.payload,'{messages}',messages || jsonb_build_array(jsonb_build_object('action',p_action,'text',p_message,'at',now())))
    where submission_id=r.submission_id;
  if recipient is not null then
    insert into public.notifications(user_id,type,title,message,link)
      values(recipient,'glossary_request',title_text,r.title,'?page=glossary-request&id=' || p_id::text);
  end if;
  return true;
end;
$$;

revoke all on function public.submit_glossary_request(uuid,bigint,text,text,text),
  public.decide_glossary_request(uuid,bigint,integer,text,text,bigint,text) from public, anon, authenticated;
grant execute on function public.submit_glossary_request(uuid,bigint,text,text,text),
  public.decide_glossary_request(uuid,bigint,integer,text,text,bigint,text) to service_role;
commit;

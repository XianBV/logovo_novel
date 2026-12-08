begin;

-- Replies stay in the submission thread. Only the submitter receives notifications.
create or replace function public.review_submission(p_id bigint, p_type text, p_actor bigint, p_revision integer, p_action text, p_text text)
returns boolean language plpgsql set search_path = '' as $$
declare
  r public.submissions%rowtype;
  history jsonb;
  author_key bigint;
  recipient bigint;
begin
  select * into r from public.submissions where submission_id=p_id and submission_type=p_type for update;
  if not found or r.status <> 'pending' or (r.submission_type='other' and r.payload->>'kind'='glossary') then return false; end if;
  history := coalesce(r.payload->'messages','[]'::jsonb);
  if p_revision is distinct from jsonb_array_length(history) then return false; end if;
  if p_action not in ('question','reply','approved','rejected') or p_action is null then return false; end if;
  if length(p_text)>2000 or (p_action in ('reply','question') and coalesce(trim(p_text),'')='') then return false; end if;
  if p_action in ('approved','rejected') then
    if p_type <> 'author' then return false; end if;
    if p_action='approved' then
      perform pg_advisory_xact_lock(hashtextextended(lower(trim(r.title)),0));
      select author_id into author_key from public.authors where lower(name)=lower(trim(r.title)) order by author_id limit 1;
      if author_key is null then
        insert into public.authors(name, aliases, bio) values(trim(r.title),
          coalesce((select string_agg(alias, ', ' order by n) from jsonb_array_elements_text(coalesce(r.payload->'aliases','[]'::jsonb)) with ordinality as a(alias,n)),''),
          coalesce(r.body,'')) returning author_id into author_key;
      end if;
      r.result_entity_type := 'author';
      r.result_entity_id := author_key::text;
    end if;
    r.status := p_action;
    r.reviewed_at := now();
    r.review_comment := nullif(p_text,'');
  elsif p_action='reply' then
    if r.created_by is distinct from p_actor or (history->-1->>'action') is distinct from 'question' then return false; end if;
  else
    recipient := r.created_by;
  end if;
  if p_action <> 'reply' then r.reviewed_by := p_actor; end if;
  update public.submissions set status=r.status,reviewed_by=r.reviewed_by,reviewed_at=r.reviewed_at,
    review_comment=r.review_comment,result_entity_type=r.result_entity_type,result_entity_id=r.result_entity_id,
    updated_at=now(),payload=jsonb_set(coalesce(r.payload,'{}'::jsonb),'{messages}',history ||
      jsonb_build_array(jsonb_build_object('action',p_action,'text',p_text,'at',now()))) where submission_id=p_id;
  if recipient is not null then
    insert into public.notifications(user_id,type,title,message,link) values(recipient,'submission_message',
      'Уточнение по заявке',r.title,'?page=submission&id=' || p_id::text);
  end if;
  return true;
end;
$$;

create or replace function public.decide_glossary_request(p_id uuid, p_actor bigint, p_revision integer,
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

commit;

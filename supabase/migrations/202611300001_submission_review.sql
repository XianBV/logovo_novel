begin;

create function public.review_submission(p_id bigint, p_type text, p_actor bigint, p_revision integer, p_action text, p_text text)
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
    recipient := r.reviewed_by;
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
      case when p_action='reply' then 'Ответ автора заявки' else 'Уточнение по заявке' end,r.title,'?page=submission&id=' || p_id::text);
  end if;
  return true;
end;
$$;
revoke all on function public.review_submission(bigint,text,bigint,integer,text,text) from public,anon,authenticated;
grant execute on function public.review_submission(bigint,text,bigint,integer,text,text) to service_role;
commit;

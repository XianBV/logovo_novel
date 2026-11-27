create table if not exists public.glossary_topics (
  topic_id bigint generated always as identity primary key,
  parent_topic_id bigint references public.glossary_topics(topic_id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 600),
  check (parent_topic_id <> topic_id)
);

create unique index if not exists glossary_topics_sibling_title_idx
  on public.glossary_topics (coalesce(parent_topic_id, 0), lower(title));

create table if not exists public.glossary_term_topics (
  term_id bigint not null references public.glossary_terms(term_id) on delete cascade,
  topic_id bigint not null references public.glossary_topics(topic_id) on delete cascade,
  primary key (term_id, topic_id)
);

create index if not exists glossary_term_topics_topic_idx on public.glossary_term_topics (topic_id, term_id);

alter table public.glossary_topics enable row level security;
alter table public.glossary_term_topics enable row level security;
revoke all on public.glossary_topics, public.glossary_term_topics from public, anon, authenticated;
grant select, insert, update on public.glossary_topics to service_role;
grant select, insert, delete on public.glossary_term_topics to service_role;

create or replace function public.save_common_glossary_topic(
  p_topic_id bigint, p_title text, p_description text, p_parent_id bigint
) returns table(topic_id bigint)
language plpgsql
set search_path = ''
as $$
declare
  saved_id bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(30713, 9);

  if p_parent_id is not null and (
    p_parent_id = p_topic_id
    or not exists (select 1 from public.glossary_topics t where t.topic_id = p_parent_id and t.parent_topic_id is null)
    or exists (select 1 from public.glossary_topics t where t.parent_topic_id = p_topic_id)
  ) then
    raise exception using errcode = '22023', message = 'Invalid glossary topic hierarchy';
  end if;

  if p_topic_id is null then
    insert into public.glossary_topics (title, description, parent_topic_id)
    values (p_title, p_description, p_parent_id)
    returning glossary_topics.topic_id into saved_id;
  else
    update public.glossary_topics t
    set title = p_title, description = p_description, parent_topic_id = p_parent_id
    where t.topic_id = p_topic_id
    returning t.topic_id into saved_id;
  end if;

  if saved_id is not null then
    return query select saved_id;
  end if;
end;
$$;

create or replace function public.save_common_glossary_entry(
  p_term_id bigint, p_fields jsonb, p_topic_ids bigint[]
) returns table(term_id bigint)
language plpgsql
set search_path = ''
as $$
declare
  saved_id bigint;
begin
  if exists (
    select 1 from unnest(p_topic_ids) as ids(id)
    where not exists (select 1 from public.glossary_topics t where t.topic_id = ids.id)
  ) then
    raise exception using errcode = '22023', message = 'Unknown glossary topic';
  end if;

  if p_term_id is null then
    insert into public.glossary_terms (term, definition, alt_names, original_text, original_language, novel_id, is_spoiler)
    values (p_fields->>'term', p_fields->>'definition', p_fields->>'alt_names', p_fields->>'original_text',
      p_fields->>'original_language', null, false)
    returning glossary_terms.term_id into saved_id;
  else
    update public.glossary_terms t set
      term = p_fields->>'term',
      definition = p_fields->>'definition',
      alt_names = p_fields->>'alt_names',
      original_text = case when p_fields ? 'original_text' then p_fields->>'original_text' else t.original_text end,
      original_language = case when p_fields ? 'original_language' then p_fields->>'original_language' else t.original_language end
    where t.term_id = p_term_id and t.novel_id is null
    returning t.term_id into saved_id;
  end if;

  if saved_id is null then
    return;
  end if;

  delete from public.glossary_term_topics l where l.term_id = saved_id;
  insert into public.glossary_term_topics (term_id, topic_id)
  select saved_id, ids.id from (select distinct unnest(p_topic_ids) as id) ids;
  return query select saved_id;
end;
$$;

revoke all on function public.save_common_glossary_topic(bigint, text, text, bigint) from public, anon, authenticated;
revoke all on function public.save_common_glossary_entry(bigint, jsonb, bigint[]) from public, anon, authenticated;
grant execute on function public.save_common_glossary_topic(bigint, text, text, bigint) to service_role;
grant execute on function public.save_common_glossary_entry(bigint, jsonb, bigint[]) to service_role;

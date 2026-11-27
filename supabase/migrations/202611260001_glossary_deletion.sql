grant delete on public.glossary_topics, public.glossary_terms to service_role;

create or replace function public.delete_common_glossary_topic(p_topic_id bigint, p_child_ids bigint[])
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(30713, 9);
  -- Only remove the children shown in the editor's confirmation dialog.
  if array(select topic_id from public.glossary_topics where parent_topic_id = p_topic_id order by topic_id)
     <> array(select distinct id from unnest(p_child_ids) as children(id) order by id) then
    raise exception using errcode = '22023', message = 'Glossary subtopics changed';
  end if;
  delete from public.glossary_topics where parent_topic_id = p_topic_id;
  delete from public.glossary_topics where topic_id = p_topic_id;
  return found;
end;
$$;

revoke all on function public.delete_common_glossary_topic(bigint, bigint[]) from public, anon, authenticated;
grant execute on function public.delete_common_glossary_topic(bigint, bigint[]) to service_role;

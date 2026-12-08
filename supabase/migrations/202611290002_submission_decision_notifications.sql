begin;

create function public.notify_submission_decision() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status in ('approved', 'rejected') and new.created_by is not null
     and not (new.submission_type = 'other' and coalesce(new.payload->>'kind','') = 'glossary') then
    insert into public.notifications(user_id, type, title, message, link)
      values(new.created_by, 'submission_decision',
        case new.status when 'approved' then 'Заявка одобрена' else 'Заявка отклонена' end,
        new.title, '?page=profile&tab=requests&submission=' || new.submission_id::text);
  end if;
  return new;
end;
$$;

create trigger submission_decision_notification after update of status on public.submissions
for each row when (old.status is distinct from new.status)
execute function public.notify_submission_decision();

commit;

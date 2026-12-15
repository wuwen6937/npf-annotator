-- One-off, 2026-12-15: close coding round 1 and start the screening. Everything is copied to coding_archive first;
-- the block stops and changes nothing if the copy is not complete.
do $$
declare ns int; nd int; nt int;
begin
  if exists (select 1 from public.coding_archive where round = 'round1') then raise exception 'Round 1 is already archived'; end if;
  lock table public.submissions, public.drafts, public.threads in share row exclusive mode;
  select count(*) into ns from public.submissions;
  select count(*) into nd from public.drafts;
  select count(*) into nt from public.threads;
  insert into public.coding_archive (round, source, user_id, article_key, coder, data)
    select 'round1', 'submissions', user_id, article_key, coder, to_jsonb(s) from public.submissions s;
  insert into public.coding_archive (round, source, user_id, article_key, data)
    select 'round1', 'drafts', user_id, article_key, to_jsonb(d) from public.drafts d;
  insert into public.coding_archive (round, source, article_key, data)
    select 'round1', 'due_dates', key, jsonb_build_object('due', due) from public.articles where due < current_date;
  if (select count(*) from public.coding_archive a join public.submissions s on a.source = 'submissions' and a.user_id = s.user_id and a.article_key = s.article_key and a.data = to_jsonb(s)) <> ns
    or (select count(*) from public.coding_archive a join public.drafts d on a.source = 'drafts' and a.user_id = d.user_id and a.article_key = d.article_key and a.data = to_jsonb(d)) <> nd
    then raise exception 'Archive incomplete, nothing was reset'; end if;
  delete from public.submissions;
  delete from public.drafts;
  update public.threads set archived_at = now() where archived_at is null;
  update public.articles set due = null where due < current_date;   -- dates of round 1 that would show as overdue
  insert into public.app_config (key, value) values ('stage', jsonb_build_object('stage', 'screening', 'changed_at', now(), 'round', 2))
    on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

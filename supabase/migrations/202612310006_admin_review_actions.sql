-- Admin review status-update RPCs for citizen news tips, article corrections, and full civic notice listing.
-- Additive and idempotent. Local only — push when ready.

create or replace function public.admin_update_tip_status(
  p_id uuid,
  p_status text,
  p_review_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'reviewing', 'assigned', 'accepted', 'rejected') then
    raise exception 'Invalid tip status.' using errcode = '22023';
  end if;

  update public.news_tips
  set status = p_status,
      review_note = nullif(btrim(coalesce(p_review_note, '')), ''),
      reviewed_by = uid
  where id = p_id;

  if not found then
    raise exception 'Tip not found.' using errcode = 'P0002';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (uid, 'news_tip_reviewed', 'news_tips', p_id, jsonb_build_object('status', p_status));

  return jsonb_build_object('ok', true, 'id', p_id, 'status', p_status);
end;
$$;

revoke all on function public.admin_update_tip_status(uuid, text, text) from public, anon;
grant execute on function public.admin_update_tip_status(uuid, text, text) to authenticated;

create or replace function public.admin_update_correction_status(
  p_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  if p_status not in ('open', 'resolved', 'dismissed') then
    raise exception 'Invalid correction status.' using errcode = '22023';
  end if;

  update public.article_corrections
  set status = p_status,
      reviewed_by = uid
  where id = p_id;

  if not found then
    raise exception 'Correction report not found.' using errcode = 'P0002';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (uid, 'article_correction_reviewed', 'article_corrections', p_id, jsonb_build_object('status', p_status));

  return jsonb_build_object('ok', true, 'id', p_id, 'status', p_status);
end;
$$;

revoke all on function public.admin_update_correction_status(uuid, text) from public, anon;
grant execute on function public.admin_update_correction_status(uuid, text) to authenticated;

create or replace function public.admin_list_civic_notices(p_limit int default 50)
returns setof public.civic_notices
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  return query
    select * from public.civic_notices
    order by created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

revoke all on function public.admin_list_civic_notices(int) from public, anon;
grant execute on function public.admin_list_civic_notices(int) to authenticated;

notify pgrst, 'reload schema';

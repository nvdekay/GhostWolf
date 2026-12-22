-- Hoàn tác/reset: xóa Sổ riêng và thông báo riêng không còn đúng với trạng thái vừa khôi phục
-- (ví dụ Cupid ghép lại đôi khác thì đôi cũ không được giữ dòng "Bạn được ghép đôi với…").
-- `prune` chỉ có khi Edge Function gửi kèm, nên bản function cũ vẫn chạy được với schema này.

create or replace function public.gw_prune_private_info(p_game uuid, p_prune jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_prune is null or jsonb_typeof(p_prune) <> 'object' then return; end if;
  delete from public.private_knowledge
    where game_id = p_game and day >= (p_prune ->> 'fromDay')::int;
  delete from public.private_notices
    where game_id = p_game and kind = 'charmed'
      and not (p_prune -> 'charmed') ? member_id::text;
end;
$$;
revoke all on function public.gw_prune_private_info(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.gw_prune_private_info(uuid, jsonb) to service_role;

-- Dọn trước khi ghi projection mới, trong cùng transaction của commit_game.
do $do$
declare
  definition text;
  patched text;
begin
  select pg_get_functiondef(p.oid) into strict definition
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'commit_game';
  patched := replace(definition,
    'perform public.gw_apply_remote_projection(p_game, p_remote);',
    'perform public.gw_prune_private_info(p_game, p_remote -> ''prune'');
  perform public.gw_apply_remote_projection(p_game, p_remote);');
  if patched = definition then raise exception 'commit_game đã đổi, không vá được'; end if;
  execute patched;
end;
$do$;

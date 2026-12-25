-- Bot lấp chỗ trống trong phòng từ xa. Bot là một thành viên không có tài khoản: không máy nào đọc
-- hay gửi được thay nó; Edge Function `game-command` chọn hộ lúc quản trò khóa lượt.

alter table public.room_members add column bot boolean not null default false;
alter table public.room_members add constraint room_members_bot_shape
  check (not bot or (user_id is null and device and ready));

create or replace function public.host_add_bot(p_room uuid) returns public.room_members
language plpgsql volatile security definer set search_path = '' as $$
declare
  r public.rooms := public.gw_host_room(p_room);
  m public.room_members;
  n text;
begin
  if r.options ->> 'mode' is distinct from 'remote' then
    perform public.gw_error('LOCAL_ROOM', 'Chỉ thêm được bot khi chơi từ xa.');
  end if;
  if r.status <> 'open' then perform public.gw_error('ROOM_LOCKED', 'Mở lại phòng để thêm bot.'); end if;
  perform public.gw_require_room_space(r.id);
  -- Đủ tên cho cả phòng (gw_max_members); người chơi trùng tên thì vẫn còn "Bot 1", "Bot 2"…
  select x.name into n from (
    select 'Bot ' || t.name as name, 0 as spare, random() as o from unnest(array[
      'Mít', 'Ổi', 'Xoài', 'Mận', 'Khế', 'Bưởi', 'Cam', 'Quýt', 'Dừa', 'Chuối',
      'Bơ', 'Lê', 'Táo', 'Nho', 'Đào', 'Vải', 'Nhãn', 'Sấu', 'Me', 'Cóc',
      'Bắp', 'Khoai', 'Sắn', 'Bí', 'Đậu', 'Mướp', 'Gừng', 'Tỏi', 'Hành', 'Nấm'
    ]) as t(name)
    union all
    select 'Bot ' || i, 1, i from generate_series(1, public.gw_max_members()) i
  ) x
  where not exists (
    select 1 from public.room_members rm
    where rm.room_id = r.id and rm.status = 'active' and lower(btrim(rm.name)) = lower(x.name)
  )
  order by x.spare, x.o limit 1;
  insert into public.room_members (room_id, user_id, name, seat, device, bot, ready, ready_at)
  values (r.id, null, n,
    coalesce((select max(seat) from public.room_members where room_id = r.id and status = 'active'), 0) + 1,
    true, true, true, now())
  returning * into m;
  return m;
end;
$$;

revoke all on function public.host_add_bot(uuid) from public, anon;
grant execute on function public.host_add_bot(uuid) to authenticated;

-- Số liệu vận hành chỉ đếm người thật.
create or replace function public.gw_admin_count_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.bot then return null; end if;
  perform public.gw_admin_bump(public.gw_vn_day(new.joined_at), 0, 0, 1, 0, 0);
  return null;
end;
$$;

do $do$
declare
  definition text;
  patched text;
begin
  definition := pg_get_functiondef('public.gw_remote_metrics()'::regprocedure);
  patched := replace(definition, 'm.room_id = c.id and m.device', 'm.room_id = c.id and not m.bot and m.device');
  if patched = definition then raise exception 'gw_remote_metrics không còn khớp'; end if;
  execute patched;

  select pg_get_functiondef(p.oid) into strict definition from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = 'admin_overview';
  patched := replace(definition, $find$where m.status = 'active' and r.status <> 'closed'),$find$,
    $with$where m.status = 'active' and not m.bot and r.status <> 'closed'),$with$);
  if patched = definition then raise exception 'admin_overview không còn khớp'; end if;
  execute patched;
end;
$do$;

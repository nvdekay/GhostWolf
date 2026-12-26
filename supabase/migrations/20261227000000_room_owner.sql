-- Phòng có quản trò tự động (docs/bot-host.md): không ai là quản trò, chỉ có chủ phòng.
--
-- `host_id` là "người xem được mọi bí mật", nên phòng tự động để trống nó: mọi policy so
-- `host_id = auth.uid()` tự từ chối chủ phòng. Chủ phòng nằm ở `owner_id`, chỉ có quyền ở phòng chờ.

alter table public.rooms alter column host_id drop not null;
alter table public.rooms add column owner_id uuid references auth.users (id) on delete cascade;
alter table public.rooms add column practice boolean not null default false;
-- Đúng một trong hai: không thể biến phòng tự động thành phòng có quản trò để đọc vai.
alter table public.rooms add constraint rooms_one_authority check (num_nonnulls(host_id, owner_id) = 1);
alter table public.rooms add constraint rooms_practice_owner check (not practice or owner_id is not null);
create index rooms_owner on public.rooms (owner_id) where owner_id is not null;

-- ───────────────────────── Bẫy NULL ─────────────────────────
-- `if` trong plpgsql bỏ qua điều kiện NULL. Khi host_id trống, các so sánh sau từng cho người lạ
-- qua cửa quản trò, hoặc làm commit lỗi.
do $do$
declare
  patch record;
  definition text;
  patched text;
begin
  for patch in select * from (values
    ('gw_host_room', 'r.host_id <> auth.uid()', 'r.host_id is distinct from auth.uid()'),
    ('send_chat_message', 'host_user := r.host_id = uid;', 'host_user := coalesce(r.host_id = uid, false);'),
    ('gw_voice_can_read', 'host_user := r.host_id = uid;', 'host_user := coalesce(r.host_id = uid, false);'),
    ('find_room', 'r.host_id = auth.uid(),', 'coalesce(r.host_id = auth.uid(), false),'),
    ('gw_count_host_game', 'where r.id = new.room_id', 'where r.id = new.room_id and r.host_id is not null'),
    -- Trang quản trị: chủ phòng đứng vào chỗ quản trò khi phòng không có quản trò.
    ('admin_room_detail', '''hostId'', r.host_id,', '''hostId'', r.host_id, ''ownerId'', r.owner_id, ''practice'', r.practice,'),
    ('admin_room_detail', 'm.user_id = r.host_id', 'coalesce(m.user_id = coalesce(r.host_id, r.owner_id), false)'),
    ('admin_kick_member', 'r.host_id = m.user_id', 'coalesce(r.host_id, r.owner_id) = m.user_id'),
    ('admin_ban_host', 'where host_id = p_host and status', 'where (host_id = p_host or owner_id = p_host) and status'),
    -- Phòng luyện tập không chặn việc xóa tài khoản; xóa luôn cùng tài khoản.
    ('delete_my_account', 'where host_id = uid and status <> ''closed''',
      'where (host_id = uid or owner_id = uid) and not practice and status <> ''closed'''),
    ('delete_my_account', 'delete from public.rooms where host_id = uid;',
      'delete from public.rooms where host_id = uid or owner_id = uid;'),
    -- Giới hạn phòng đang mở tính cả phòng tự động.
    ('create_room', 'where host_id = uid and status <> ''closed''',
      'where (host_id = uid or owner_id = uid) and not practice and status <> ''closed'''),
    ('host_delete_chat', 'not public.is_room_host(c.room_id)',
      'not (public.is_room_host(c.room_id) or public.is_room_owner(c.room_id))'),
    ('host_mute_member', 'not public.is_room_host(m.room_id)',
      'not (public.is_room_host(m.room_id) or public.is_room_owner(m.room_id))')
  ) as t(fn, find, replacement) loop
    select pg_get_functiondef(p.oid) into strict definition from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname = patch.fn;
    patched := replace(definition, patch.find, patch.replacement);
    if patched = definition then raise exception '% đã đổi, không vá được', patch.fn; end if;
    execute patched;
  end loop;
end;
$do$;

create or replace function public.is_room_owner(p_room uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rooms r where r.id = p_room and r.owner_id = auth.uid());
$$;

-- ───────────────────────── Việc của chủ phòng ─────────────────────────

create or replace function public.gw_owner_room(p_room uuid, p_user uuid) returns public.rooms
language plpgsql volatile security definer set search_path = '' as $$
declare r public.rooms;
begin
  select * into r from public.rooms where id = p_room for update;
  if not found or r.owner_id is null or r.owner_id is distinct from p_user then
    perform public.gw_error('NOT_OWNER', 'Chỉ chủ phòng mới làm được việc này.');
  end if;
  if r.status = 'closed' then perform public.gw_error('ROOM_CLOSED', 'Phòng đã đóng.'); end if;
  return r;
end;
$$;

create or replace function public.gw_close_room(p_room uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.rooms set status = 'closed', closed_at = now(), updated_at = now()
    where id = p_room and status <> 'closed';
  update public.room_members set status = 'closed', updated_at = now()
    where room_id = p_room and status = 'active';
end;
$$;

-- Tách phần chọn tên và thêm bot khỏi host_add_bot để phòng tự động dùng chung.
create or replace function public.gw_add_bot(p_room uuid) returns public.room_members
language plpgsql volatile security definer set search_path = '' as $$
declare
  m public.room_members;
  n text;
begin
  perform public.gw_require_room_space(p_room);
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
    where rm.room_id = p_room and rm.status = 'active' and lower(btrim(rm.name)) = lower(x.name)
  )
  order by x.spare, x.o limit 1;
  insert into public.room_members (room_id, user_id, name, seat, device, bot, ready, ready_at)
  values (p_room, null, n,
    coalesce((select max(seat) from public.room_members where room_id = p_room and status = 'active'), 0) + 1,
    true, true, true, now())
  returning * into m;
  return m;
end;
$$;

create or replace function public.host_add_bot(p_room uuid) returns public.room_members
language plpgsql volatile security definer set search_path = '' as $$
declare r public.rooms := public.gw_host_room(p_room);
begin
  if r.options ->> 'mode' is distinct from 'remote' then
    perform public.gw_error('LOCAL_ROOM', 'Chỉ thêm được bot khi chơi từ xa.');
  end if;
  if r.status <> 'open' then perform public.gw_error('ROOM_LOCKED', 'Mở lại phòng để thêm bot.'); end if;
  return public.gw_add_bot(r.id);
end;
$$;

-- Thêm bot cho tới khi phòng đủ p_players người.
create or replace function public.gw_fill_bots(p_room uuid, p_players int) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  for i in 1 .. least(p_players, public.gw_max_members())
      - (select count(*)::int from public.room_members where room_id = p_room and status = 'active') loop
    perform public.gw_add_bot(p_room);
  end loop;
end;
$$;

create or replace function public.owner_fill_bots(p_room uuid, p_players int) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare r public.rooms := public.gw_owner_room(p_room, public.gw_require_user());
begin
  if r.status <> 'open' then perform public.gw_error('ROOM_LOCKED', 'Ván đã bắt đầu, không thêm bot được.'); end if;
  perform public.gw_fill_bots(r.id, p_players);
end;
$$;

create or replace function public.owner_kick(p_member uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := public.gw_require_user();
  m public.room_members;
  r public.rooms;
begin
  select * into m from public.room_members where id = p_member;
  if not found then perform public.gw_error('NO_MEMBER', 'Không tìm thấy người chơi.'); end if;
  r := public.gw_owner_room(m.room_id, uid);
  if r.status <> 'open' then perform public.gw_error('ROOM_LOCKED', 'Ván đã bắt đầu, không mời ra được.'); end if;
  if m.user_id = uid then perform public.gw_error('IS_OWNER', 'Bạn là chủ phòng. Hãy rời hoặc đóng phòng.'); end if;
  update public.room_members set status = 'kicked', updated_at = now() where id = p_member and status = 'active';
end;
$$;

create or replace function public.owner_close(p_room uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.gw_close_room((public.gw_owner_room(p_room, public.gw_require_user())).id);
end;
$$;

-- Rời phòng tự động: chuyển quyền chủ phòng cho người vào sớm nhất; không còn ai thì đóng phòng.
create or replace function public.leave_room(p_room uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := public.gw_require_user();
  r public.rooms;
  heir uuid;
begin
  -- Khóa phòng để hai người cùng rời không cùng chuyển quyền cho nhau.
  select * into r from public.rooms where id = p_room for update;
  update public.room_members set status = 'left', updated_at = now()
  where room_id = p_room and user_id = uid and status = 'active';
  if not found or r.owner_id is null or r.status = 'closed' then return; end if;
  select m.user_id into heir from public.room_members m
    where m.room_id = p_room and m.status = 'active' and m.user_id is not null
    order by m.joined_at, m.seat limit 1;
  if heir is null then
    perform public.gw_close_room(p_room);
  elsif r.owner_id = uid then
    update public.rooms set owner_id = heir, updated_at = now() where id = p_room;
    -- Chủ phòng luôn sẵn sàng và không có nút Sẵn sàng: thiếu dòng này thì phòng chờ kẹt.
    update public.room_members set ready = true, ready_at = coalesce(ready_at, now()), updated_at = now()
      where room_id = p_room and user_id = heir and status = 'active';
  end if;
end;
$$;

revoke all on function public.is_room_owner(uuid), public.gw_owner_room(uuid, uuid),
  public.gw_close_room(uuid), public.gw_add_bot(uuid), public.gw_fill_bots(uuid, int),
  public.owner_fill_bots(uuid, int), public.owner_kick(uuid), public.owner_close(uuid)
  from public, anon, authenticated;
grant execute on function public.owner_fill_bots(uuid, int), public.owner_kick(uuid),
  public.owner_close(uuid) to authenticated;

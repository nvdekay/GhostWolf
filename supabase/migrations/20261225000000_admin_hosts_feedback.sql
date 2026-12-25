-- Trang quản trị: danh sách quản trò, và hộp thư góp ý/báo lỗi gửi từ trong game.
-- Email quản trò luôn che một phần; xem đủ thì gọi admin_reveal_host_email và có ghi nhật ký.

-- ───────────────────────── Góp ý ─────────────────────────
-- Xóa tài khoản (hoặc phiên ẩn danh hết hạn) thì xóa luôn góp ý. Phòng bị dọn thì vẫn giữ mã phòng.
create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null references auth.users (id) on delete cascade,
  room_id uuid references public.rooms (id) on delete set null,
  room_code text,
  as_host boolean not null default false,
  kind text not null check (kind in ('bug', 'idea', 'other')),
  body text not null check (char_length(body) between 1 and 1000),
  -- Loại trình duyệt, để tái hiện lỗi.
  client text not null default '' check (char_length(client) <= 300),
  status text not null default 'new' check (status in ('new', 'done')),
  admin_note text not null default '' check (char_length(admin_note) <= 1000),
  handled_at timestamptz
);
create index feedback_created on public.feedback (created_at desc, id desc);
create index feedback_user on public.feedback (user_id, created_at desc);
create index feedback_room on public.feedback (room_id);
alter table public.feedback enable row level security;
revoke all on public.feedback from public, anon, authenticated;

create or replace function public.submit_feedback(
  p_kind text, p_body text, p_room uuid default null, p_client text default ''
) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := public.gw_require_user();
  content text := btrim(coalesce(p_body, ''), E' \t\r\n');
  r public.rooms;
begin
  if p_kind is null or p_kind not in ('bug', 'idea', 'other') then
    perform public.gw_error('BAD_ARGS', 'Loại góp ý không hợp lệ.');
  end if;
  if char_length(content) not between 1 and 1000 then
    perform public.gw_error('BAD_ARGS', 'Nội dung cần từ 1 đến 1000 ký tự.');
  end if;
  -- Khóa theo người gửi để hai lần gửi cùng lúc không vượt giới hạn.
  perform pg_advisory_xact_lock(hashtextextended('feedback:' || uid::text, 0));
  if (select count(*) from public.feedback
      where user_id = uid and created_at > now() - interval '1 hour') >= 5 then
    perform public.gw_error('RATE_LIMITED', 'Bạn đã gửi nhiều góp ý. Thử lại sau một giờ.');
  end if;
  -- Chỉ gắn phòng mà người gửi thật sự ở trong; mã lạ thì bỏ qua, vẫn nhận góp ý.
  select * into r from public.rooms x
    where x.id = p_room and (x.host_id = uid or exists (
      select 1 from public.room_members m where m.room_id = x.id and m.user_id = uid));
  insert into public.feedback (user_id, room_id, room_code, as_host, kind, body, client)
  values (uid, r.id, r.code, coalesce(r.host_id = uid, false), p_kind, content,
    left(coalesce(p_client, ''), 300));
end;
$$;

create or replace function public.admin_list_feedback(
  p_status text default null, p_kind text default null, p_limit int default 50,
  p_before timestamptz default null, p_before_id uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  lim int := least(greatest(coalesce(p_limit, 50), 1), 100);
  rows jsonb;
begin
  select coalesce(jsonb_agg(x.item order by x.created_at desc, x.id desc), '[]'::jsonb) into rows
  from (
    select f.created_at, f.id, jsonb_build_object(
      'id', f.id, 'createdAt', f.created_at, 'kind', f.kind, 'body', f.body, 'client', f.client,
      'roomId', f.room_id, 'roomCode', f.room_code, 'asHost', f.as_host,
      'hostId', case when u.raw_app_meta_data -> 'providers' ? 'google' then f.user_id end,
      'status', f.status, 'note', f.admin_note, 'handledAt', f.handled_at
    ) as item
    from public.feedback f join auth.users u on u.id = f.user_id
    where (p_status is null or f.status = p_status)
      and (p_kind is null or f.kind = p_kind)
      and (p_before is null or (f.created_at, f.id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    order by f.created_at desc, f.id desc
    limit lim + 1
  ) x;
  return jsonb_build_object(
    'items', case when jsonb_array_length(rows) > lim then rows - lim else rows end,
    'nextCursor', case when jsonb_array_length(rows) > lim then jsonb_build_object(
      'before', rows -> (lim - 1) ->> 'createdAt', 'beforeId', rows -> (lim - 1) ->> 'id') end,
    'counts', (select jsonb_build_object(
      'new', count(*) filter (where status = 'new'),
      'newBugs', count(*) filter (where status = 'new' and kind = 'bug'),
      'total', count(*)) from public.feedback)
  );
end;
$$;

-- Tham số null: giữ nguyên giá trị cũ.
create or replace function public.admin_update_feedback(
  p_id uuid, p_status text default null, p_note text default null
) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_status is not null and p_status not in ('new', 'done') then
    perform public.gw_error('BAD_ARGS', 'Trạng thái góp ý không hợp lệ.');
  end if;
  update public.feedback set
    status = coalesce(p_status, status),
    handled_at = case p_status when 'done' then now() when 'new' then null else handled_at end,
    admin_note = left(coalesce(p_note, admin_note), 1000)
  where id = p_id;
  if not found then perform public.gw_error('NO_FEEDBACK', 'Không tìm thấy góp ý.'); end if;
end;
$$;

-- ───────────────────────── Quản trò ─────────────────────────
create or replace function public.gw_mask_email(p_email text) returns text
language sql immutable set search_path = '' as $$
  select left(split_part(p_email, '@', 1), case when position('@' in p_email) > 3 then 2 else 1 end)
    || '***@' || split_part(p_email, '@', 2)
  where position('@' in p_email) > 1;
$$;

-- Số phòng chỉ gồm phòng còn lưu (phòng đã đóng bị dọn sau 30 ngày); số ván thì giữ lâu dài.
create or replace function public.gw_admin_host(p_host uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', u.id,
    'email', public.gw_mask_email(u.email),
    'google', coalesce(u.raw_app_meta_data -> 'providers' ? 'google', false),
    'joinedAt', coalesce((select min(i.created_at) from auth.identities i
      where i.user_id = u.id and i.provider = 'google'), u.created_at),
    'lastActiveAt', greatest(u.last_sign_in_at, r.last_room, g.last_game),
    'lastGameAt', g.last_game,
    'rooms', r.total, 'openRooms', r.open,
    'games', g.total, 'remoteGames', g.remote, 'remoteThisWeek', g.week)
  from auth.users u
  cross join lateral (
    select count(*) as total, count(*) filter (where status <> 'closed') as open,
      max(updated_at) as last_room
    from public.rooms where host_id = u.id) r
  cross join lateral (
    select count(*) as total, count(*) filter (where mode = 'remote') as remote,
      count(*) filter (where mode = 'remote' and counted_at >=
        date_trunc('week', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh') as week,
      max(counted_at) as last_game
    from public.host_games where host_id = u.id) g
  where u.id = p_host;
$$;

-- p_q: email đầy đủ, mã phòng hoặc mã tài khoản. Phân trang theo vị trí vì thứ tự luôn thay đổi.
create or replace function public.admin_list_hosts(
  p_q text default null, p_sort text default 'recent', p_limit int default 50, p_offset int default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  lim int := least(greatest(coalesce(p_limit, 50), 1), 100);
  skip int := greatest(coalesce(p_offset, 0), 0);
  q text := nullif(btrim(coalesce(p_q, '')), '');
  rows jsonb;
begin
  if coalesce(p_sort, 'recent') not in ('recent', 'games', 'joined') then
    perform public.gw_error('BAD_ARGS', 'Cách sắp xếp không hợp lệ.');
  end if;
  select coalesce(jsonb_agg(x.item order by x.n), '[]'::jsonb) into rows from (
    select h.item, row_number() over (order by
      case when p_sort = 'games' then (h.item ->> 'games')::int end desc nulls last,
      case when p_sort = 'joined' then (h.item ->> 'joinedAt')::timestamptz end desc nulls last,
      (h.item ->> 'lastActiveAt')::timestamptz desc nulls last, h.id) as n
    from (
      select u.id, public.gw_admin_host(u.id) as item from auth.users u
      where u.raw_app_meta_data -> 'providers' ? 'google'
        and (q is null or lower(u.email) = lower(q) or u.id::text = lower(q)
          or exists (select 1 from public.rooms r where r.host_id = u.id and r.code = upper(q)))
    ) h
    order by n limit lim + 1 offset skip
  ) x;
  return jsonb_build_object(
    'items', case when jsonb_array_length(rows) > lim then rows - lim else rows end,
    'nextCursor', case when jsonb_array_length(rows) > lim then skip + lim end,
    'total', (select count(*) from auth.users u where u.raw_app_meta_data -> 'providers' ? 'google')
  );
end;
$$;

-- Gồm cả chủ phòng ẩn danh từ trước khi bắt đăng nhập Google.
create or replace function public.admin_host_detail(p_host uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare host jsonb := public.gw_admin_host(p_host);
begin
  if host is null or not ((host ->> 'google')::boolean or (host ->> 'rooms')::int > 0) then
    perform public.gw_error('NO_HOST', 'Không tìm thấy quản trò.');
  end if;
  return jsonb_build_object(
    'host', host,
    'feedback', (select count(*) from public.feedback where user_id = p_host),
    'rooms', (select coalesce(jsonb_agg(x.item order by x.created_at desc), '[]'::jsonb) from (
      select r.created_at, jsonb_build_object(
        'id', r.id, 'code', r.code, 'name', r.name, 'status', r.status,
        'mode', coalesce(r.options ->> 'mode', 'local'), 'createdAt', r.created_at,
        'members', (select count(*) from public.room_members m where m.room_id = r.id),
        'games', (select count(*) from public.games g where g.room_id = r.id)) as item
      from public.rooms r where r.host_id = p_host order by r.created_at desc limit 50) x)
  );
end;
$$;

alter table public.admin_actions drop constraint admin_actions_action_check;
alter table public.admin_actions add constraint admin_actions_action_check check (action in (
  'close_room', 'kick_member', 'mute_member', 'unmute_member', 'delete_message', 'run_cleanup',
  'reveal_email'
));

-- Nhật ký chỉ ghi mã tài khoản, không ghi email.
create or replace function public.admin_reveal_host_email(p_host uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare address text;
begin
  select u.email into address from auth.users u
    where u.id = p_host and u.raw_app_meta_data -> 'providers' ? 'google';
  if address is null then perform public.gw_error('NO_HOST', 'Không tìm thấy email của quản trò.'); end if;
  insert into public.admin_actions (action, metadata)
  values ('reveal_email', jsonb_build_object('hostId', p_host));
  return jsonb_build_object('email', address);
end;
$$;

-- ───────────────────────── Quyền ─────────────────────────
revoke all on function
  public.submit_feedback(text, text, uuid, text),
  public.gw_mask_email(text),
  public.gw_admin_host(uuid),
  public.admin_list_feedback(text, text, int, timestamptz, uuid),
  public.admin_update_feedback(uuid, text, text),
  public.admin_list_hosts(text, text, int, int),
  public.admin_host_detail(uuid),
  public.admin_reveal_host_email(uuid)
from public, anon, authenticated;
grant execute on function public.submit_feedback(text, text, uuid, text) to authenticated;
grant execute on function
  public.admin_list_feedback(text, text, int, timestamptz, uuid),
  public.admin_update_feedback(uuid, text, text),
  public.admin_list_hosts(text, text, int, int),
  public.admin_host_detail(uuid),
  public.admin_reveal_host_email(uuid)
to service_role;

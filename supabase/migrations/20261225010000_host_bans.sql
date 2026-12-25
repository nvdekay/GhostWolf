-- Khóa tài khoản quản trò: không tạo phòng, không nhận quyền quản trò; phòng đang mở bị đóng ngay.
-- Người bị khóa vẫn vào phòng người khác làm người chơi được.

create table public.host_bans (
  host_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- null: khóa tới khi được mở.
  banned_until timestamptz,
  -- Chỉ admin xem; người bị khóa chỉ thấy thời hạn.
  reason text not null check (char_length(reason) between 1 and 300)
);
alter table public.host_bans enable row level security;
revoke all on public.host_bans from public, anon, authenticated;

create or replace function public.gw_require_not_banned(p_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare b public.host_bans;
begin
  select * into b from public.host_bans
    where host_id = p_user and (banned_until is null or banned_until > now());
  if found then
    perform public.gw_error('ACCOUNT_LOCKED', 'Tài khoản này đang bị khóa'
      || coalesce(' đến ' || to_char(b.banned_until at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM/YYYY'), '')
      || '. Cần hỗ trợ, viết tới khanhnvd.work@gmail.com.');
  end if;
end;
$$;

-- Như 20261223000000, thêm kiểm tra khóa. Volatile và giữ khóa chung tới hết giao dịch: phòng đang
-- tạo dở phải xong trước khi admin_ban_host đóng phòng, nên không phòng nào lọt qua lúc khóa.
create or replace function public.gw_require_host_account() returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := public.gw_require_user();
begin
  if not exists (
    select 1 from auth.users u
    where u.id = uid and u.raw_app_meta_data -> 'providers' ? 'google'
  ) then
    perform public.gw_error('GOOGLE_REQUIRED', 'Quản trò cần đăng nhập Google.');
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('host_ban:' || uid::text, 0));
  perform public.gw_require_not_banned(uid);
  return uid;
end;
$$;

-- Đang bị khóa thì không tự xóa tài khoản, nếu không đăng nhập lại cùng Google là hết khóa.
create or replace function public.delete_my_account() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := public.gw_require_user();
begin
  perform public.gw_require_not_banned(uid);
  if exists (select 1 from public.rooms where host_id = uid and status <> 'closed') then
    perform public.gw_error('ROOMS_OPEN', 'Bạn đang làm quản trò phòng chưa đóng. Đóng phòng rồi xóa tài khoản.');
  end if;
  -- Xóa theo thứ tự này để trigger ROLE_IN_USE của custom_roles không chặn.
  delete from public.role_presets where owner_id = uid;
  delete from public.rooms where host_id = uid;
  delete from public.custom_roles where owner_id = uid;
  delete from auth.users where id = uid;
end;
$$;

alter table public.admin_actions drop constraint admin_actions_action_check;
alter table public.admin_actions add constraint admin_actions_action_check check (action in (
  'close_room', 'kick_member', 'mute_member', 'unmute_member', 'delete_message', 'run_cleanup',
  'reveal_email', 'ban_host', 'unban_host'
));

-- p_until = null: khóa tới khi mở. Khóa lần nữa thì thay thời hạn và lý do.
create or replace function public.admin_ban_host(
  p_host uuid, p_until timestamptz, p_reason text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  why text := left(btrim(coalesce(p_reason, '')), 300);
  codes text[];
begin
  if why = '' then perform public.gw_error('BAD_ARGS', 'Cần nhập lý do khóa.'); end if;
  if p_until is not null and p_until <= now() then
    perform public.gw_error('BAD_ARGS', 'Thời điểm hết khóa phải ở tương lai.');
  end if;
  if not exists (select 1 from auth.users u
      where u.id = p_host and u.raw_app_meta_data -> 'providers' ? 'google') then
    perform public.gw_error('NO_HOST', 'Không tìm thấy quản trò.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('host_ban:' || p_host::text, 0));
  insert into public.host_bans (host_id, banned_until, reason) values (p_host, p_until, why)
  on conflict (host_id) do update
    set banned_until = excluded.banned_until, reason = excluded.reason, created_at = now();

  with closed as (
    update public.rooms set status = 'closed', closed_at = now(), updated_at = now()
    where host_id = p_host and status <> 'closed' returning id, code
  ), members as (
    update public.room_members m set status = 'closed', updated_at = now()
    from closed where m.room_id = closed.id and m.status = 'active'
  )
  select coalesce(array_agg(code), '{}') into codes from closed;

  insert into public.admin_actions (action, reason, metadata)
  values ('ban_host', why, jsonb_build_object('hostId', p_host, 'until', p_until, 'closedRooms', codes));
  return jsonb_build_object('closedRooms', cardinality(codes));
end;
$$;

create or replace function public.admin_unban_host(p_host uuid, p_reason text default '') returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.host_bans where host_id = p_host;
  if not found then perform public.gw_error('NOT_BANNED', 'Tài khoản không bị khóa.'); end if;
  insert into public.admin_actions (action, reason, metadata)
  values ('unban_host', left(coalesce(p_reason, ''), 300), jsonb_build_object('hostId', p_host));
end;
$$;

-- Thêm trạng thái khóa vào dữ liệu quản trò của admin_list_hosts và admin_host_detail.
alter function public.gw_admin_host(uuid) rename to gw_admin_host_usage;
create or replace function public.gw_admin_host(p_host uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.gw_admin_host_usage(p_host) || jsonb_build_object('ban', (
    select jsonb_build_object('at', b.created_at, 'until', b.banned_until, 'reason', b.reason)
    from public.host_bans b
    where b.host_id = p_host and (b.banned_until is null or b.banned_until > now())));
$$;

revoke all on function
  public.gw_require_not_banned(uuid),
  public.gw_require_host_account(),
  public.gw_admin_host_usage(uuid),
  public.gw_admin_host(uuid),
  public.admin_ban_host(uuid, timestamptz, text),
  public.admin_unban_host(uuid, text)
from public, anon, authenticated;
grant execute on function
  public.admin_ban_host(uuid, timestamptz, text),
  public.admin_unban_host(uuid, text)
to service_role;

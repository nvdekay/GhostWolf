-- Thông báo cho mọi người dùng và công tắc tạm ngừng tạo phòng, chỉnh từ admin-hub.

-- Đúng một dòng.
create table public.app_status (
  id boolean primary key default true check (id),
  notice text not null default '' check (char_length(notice) <= 200),
  -- null: hiện tới khi gỡ.
  notice_until timestamptz,
  -- Đổi mỗi lần đăng để người đã tắt thông báo cũ vẫn thấy thông báo mới.
  notice_id uuid not null default gen_random_uuid(),
  maintenance boolean not null default false,
  maintenance_at timestamptz
);
insert into public.app_status default values;
alter table public.app_status enable row level security;
revoke all on public.app_status from public, anon, authenticated;

-- Hạn thông báo tính theo giờ server.
create or replace function public.app_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'maintenance', s.maintenance,
    'notice', case when s.notice <> '' and (s.notice_until is null or s.notice_until > now())
      then jsonb_build_object('id', s.notice_id, 'text', s.notice) end)
  from public.app_status s;
$$;

-- Chỉ chặn phòng mới: phòng đang mở vẫn chơi, chơi lại và khôi phục quản trò được.
create or replace function public.gw_block_new_rooms() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select maintenance from public.app_status) then
    perform public.gw_error('MAINTENANCE',
      'Ghostwolf đang bảo trì nên tạm ngừng tạo phòng. Phòng đang mở vẫn chơi bình thường.');
  end if;
  return new;
end;
$$;
create trigger block_new_rooms before insert on public.rooms
  for each row execute function public.gw_block_new_rooms();

alter table public.admin_actions drop constraint admin_actions_action_check;
alter table public.admin_actions add constraint admin_actions_action_check check (action in (
  'close_room', 'kick_member', 'mute_member', 'unmute_member', 'delete_message', 'run_cleanup',
  'reveal_email', 'ban_host', 'unban_host',
  'post_notice', 'remove_notice', 'maintenance_on', 'maintenance_off'
));

create or replace function public.admin_app_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.app_status() || jsonb_build_object(
    'noticeUntil', s.notice_until, 'maintenanceAt', s.maintenance_at)
  from public.app_status s;
$$;

-- p_text rỗng: gỡ thông báo.
create or replace function public.admin_set_notice(p_text text, p_until timestamptz default null)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare content text := btrim(coalesce(p_text, ''), E' \t\r\n');
begin
  if char_length(content) > 200 then
    perform public.gw_error('BAD_ARGS', 'Thông báo tối đa 200 ký tự.');
  end if;
  if content <> '' and p_until is not null and p_until <= now() then
    perform public.gw_error('BAD_ARGS', 'Thời điểm hết hạn phải ở tương lai.');
  end if;
  update public.app_status set notice = content, notice_id = gen_random_uuid(),
    notice_until = case when content <> '' then p_until end where id;
  insert into public.admin_actions (action, reason, metadata)
  values (case when content = '' then 'remove_notice' else 'post_notice' end, content,
    jsonb_build_object('until', p_until));
end;
$$;

create or replace function public.admin_set_maintenance(p_on boolean, p_reason text default '')
returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.app_status set maintenance = p_on, maintenance_at = case when p_on then now() end
    where id and maintenance <> p_on;
  if not found then return; end if;
  insert into public.admin_actions (action, reason)
  values (case when p_on then 'maintenance_on' else 'maintenance_off' end,
    left(coalesce(p_reason, ''), 300));
end;
$$;

-- Số hiện trên menu của admin-hub.
create or replace function public.admin_badges() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'newFeedback', (select count(*) from public.feedback where status = 'new'),
    'maintenance', (select maintenance from public.app_status));
$$;
create index feedback_new on public.feedback (created_at desc) where status = 'new';

revoke all on function
  public.app_status(),
  public.gw_block_new_rooms(),
  public.admin_app_status(),
  public.admin_set_notice(text, timestamptz),
  public.admin_set_maintenance(boolean, text),
  public.admin_badges()
from public, anon, authenticated;
grant execute on function public.app_status() to authenticated;
grant execute on function
  public.admin_app_status(),
  public.admin_set_notice(text, timestamptz),
  public.admin_set_maintenance(boolean, text),
  public.admin_badges()
to service_role;

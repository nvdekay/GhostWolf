-- Quản trò tự động: tạo phòng, che dữ liệu đêm, mở lại lượt, AFK và số liệu (docs/bot-host.md).

-- ───────────────────────── Công tắc ─────────────────────────
-- Tắt thì ẩn nút và chặn tạo phòng mới; ván đang chơi vẫn chạy tới hết. Bật bằng SQL:
--   update public.app_status set auto_host_enabled = true;
alter table public.app_status add column auto_host_enabled boolean not null default false;

create or replace function public.app_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'maintenance', s.maintenance,
    'autoHost', s.auto_host_enabled,
    'notice', case when s.notice <> '' and (s.notice_until is null or s.notice_until > now())
      then jsonb_build_object('id', s.notice_id, 'text', s.notice) end)
  from public.app_status s;
$$;

create or replace function public.gw_require_auto_host() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce((select auto_host_enabled from public.app_status), false) then
    perform public.gw_error('AUTO_HOST_OFF', 'Quản trò tự động đang tạm tắt. Thử lại sau.');
  end if;
end;
$$;

-- ───────────────────────── Tạo phòng ─────────────────────────

-- Phòng cùng ghế của chủ phòng. Server ép các luật mà quản trò tự động cần.
create or replace function public.gw_create_owned_room(
  p_user uuid, p_name text, p_player_name text, p_options jsonb, p_practice boolean
) returns public.rooms
language plpgsql volatile security definer set search_path = '' as $$
declare
  r public.rooms;
  attempt int := 0;
begin
  perform public.gw_require_auto_host();
  perform public.gw_require_not_banned(p_user);
  loop
    attempt := attempt + 1;
    begin
      insert into public.rooms (code, name, owner_id, practice, options)
      values (public.gw_room_code(), public.gw_clean_name(p_name, 60), p_user, p_practice,
        public.gw_options(coalesce(p_options, '{}'::jsonb)
          || '{"mode":"remote","chief":false,"callDeadRoles":true,"allowVoteChange":true}'::jsonb))
      returning * into r;
      exit;
    exception when unique_violation then
      if attempt >= 20 then perform public.gw_error('CODE_EXHAUSTED', 'Không tạo được mã phòng, thử lại.'); end if;
    end;
  end loop;
  insert into public.room_members (room_id, user_id, name, seat, device, ready, ready_at)
  values (r.id, p_user, public.gw_clean_name(p_player_name, 40), 1, true, true, now());
  return r;
end;
$$;

create or replace function public.create_auto_room(
  p_name text, p_player_name text, p_options jsonb default '{}'::jsonb
) returns public.rooms
language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := public.gw_require_host_account();
begin
  if (select count(*) from public.rooms
      where (host_id = uid or owner_id = uid) and not practice and status <> 'closed')
     >= public.gw_max_open_rooms() then
    perform public.gw_error('TOO_MANY_ROOMS',
      format('Bạn đang có %s phòng chưa đóng. Đóng bớt phòng cũ rồi tạo phòng mới.', public.gw_max_open_rooms()));
  end if;
  return public.gw_create_owned_room(uid, p_name, p_player_name, p_options, false);
end;
$$;

-- Luyện tập: không cần Google, nên mỗi người một phòng mở và tối đa 20 phòng mỗi giờ.
create or replace function public.create_practice_room(
  p_user uuid, p_player_name text, p_players int
) returns public.rooms
language plpgsql volatile security definer set search_path = '' as $$
declare
  r public.rooms;
  old uuid;
begin
  if p_players is null or p_players < 4 or p_players > 12 then
    perform public.gw_error('BAD_ARGS', 'Ván luyện tập có từ 4 đến 12 người.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('practice:' || p_user::text, 0));
  if (select count(*) from public.rooms where owner_id = p_user and practice
      and created_at > now() - interval '1 hour') >= 20 then
    perform public.gw_error('RATE_LIMITED', 'Bạn tạo ván luyện tập quá nhanh. Nghỉ một lát rồi thử lại.');
  end if;
  for old in select id from public.rooms where owner_id = p_user and practice and status <> 'closed' loop
    perform public.gw_close_room(old);
  end loop;
  r := public.gw_create_owned_room(p_user, 'Luyện tập', p_player_name, '{"revealOnDeath":true}'::jsonb, true);
  perform public.gw_fill_bots(r.id, p_players);
  return r;
end;
$$;

-- Chốt phòng để bắt đầu hoặc chơi lại. `p_players`: chơi lại thì bot ngồi vào chỗ người đã rời.
-- Gọi lại được: lần trước chốt xong mà chưa tạo được ván thì lần này đi tiếp.
create or replace function public.auto_lock_room(p_room uuid, p_user uuid, p_players int default 0)
returns public.rooms
language plpgsql volatile security definer set search_path = '' as $$
declare
  r public.rooms := public.gw_owner_room(p_room, p_user);
  n int;
begin
  if r.status = 'open' and exists (
    select 1 from public.room_members where room_id = r.id and status = 'active' and not ready
  ) then perform public.gw_error('NOT_READY', 'Còn người chơi chưa sẵn sàng.'); end if;
  if r.status = 'locked' and exists (
    select 1 from public.games g where g.id = r.current_game_id and g.status not in ('setup', 'ended')
  ) then perform public.gw_error('GAME_RUNNING', 'Ván đang diễn ra.'); end if;
  perform public.gw_fill_bots(r.id, p_players);
  select count(*) into n from public.room_members where room_id = r.id and status = 'active';
  if n < 4 then perform public.gw_error('TOO_FEW', format('Cần ít nhất 4 người · còn thiếu %s.', 4 - n)); end if;
  update public.room_members m set seat = x.rn
  from (select id, row_number() over (order by seat, joined_at) as rn
        from public.room_members where room_id = r.id and status = 'active') x
  where m.id = x.id;
  update public.rooms set status = 'locked', updated_at = now() where id = r.id returning * into r;
  return r;
end;
$$;

-- ───────────────────────── Che dữ liệu đêm ─────────────────────────
-- Mọi thành viên đọc được remote_phases. Số prompt cho biết bầy Sói mấy người hay vai đang gọi đã
-- chết; hạn cho biết lượt của người hay bot. Phase `hidden` ghi số thật ở bảng không ai đọc được.

alter table public.remote_phase_secrets
  add column hidden boolean not null default false,
  add column not_before timestamptz,
  add column deadline timestamptz;

do $do$
declare
  definition text;
  patched text;
begin
  select pg_get_functiondef('public.gw_apply_remote_projection(uuid,jsonb)'::regprocedure) into definition;
  patched := replace(definition, 'p_game, seq, p_projection ->> ''kind'', now(), deadline_at, null, ''open'',
    coalesce((p_projection ->> ''requiredCount'')::int, 0), 0, now()',
    'p_game, seq, p_projection ->> ''kind'', now(),
    case when is_hidden then null else deadline_at end, null, ''open'',
    case when is_hidden then 0 else coalesce((p_projection ->> ''requiredCount'')::int, 0) end, 0, now()');
  if patched = definition then raise exception 'gw_apply_remote_projection đã đổi (phase)'; end if;
  definition := patched;
  patched := replace(definition, '  private_item jsonb;
begin', '  private_item jsonb;
  is_hidden boolean := coalesce((p_projection ->> ''hidden'')::boolean, false);
begin');
  if patched = definition then raise exception 'gw_apply_remote_projection đã đổi (khai báo)'; end if;
  definition := patched;
  patched := replace(definition, 'insert into public.remote_phase_secrets (game_id, step, projection)
  values (p_game, p_projection ->> ''step'', p_projection)
  on conflict (game_id) do update set step = excluded.step, projection = excluded.projection;',
    'insert into public.remote_phase_secrets (game_id, step, projection, hidden, not_before, deadline)
  values (p_game, p_projection ->> ''step'', p_projection, is_hidden,
    now() + make_interval(secs => coalesce((p_projection ->> ''minMs'')::numeric, 0)::float8 / 1000), deadline_at)
  on conflict (game_id) do update set step = excluded.step, projection = excluded.projection,
    hidden = excluded.hidden, not_before = excluded.not_before, deadline = excluded.deadline;');
  if patched = definition then raise exception 'gw_apply_remote_projection đã đổi (secrets)'; end if;
  execute patched;
end;
$do$;

-- Có người gửi hành động đêm thì submit_remote_action cập nhật remote_phases; bỏ hẳn cập nhật đó để
-- không máy nào thấy sự kiện "vừa có người gửi".
create or replace function public.gw_mute_hidden_phase() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sequence = old.sequence and new.submitted_count <> old.submitted_count and exists (
    select 1 from public.remote_phase_secrets s where s.game_id = new.game_id and s.hidden
  ) then return null; end if;
  return new;
end;
$$;
create trigger mute_hidden_phase before update on public.remote_phases
  for each row execute function public.gw_mute_hidden_phase();

-- ───────────────────────── AFK ─────────────────────────
-- Bảng riêng không ai đọc được: ghi vào room_members ban đêm là lộ ai vừa có lượt.
create table public.auto_afk (
  member_id uuid primary key references public.room_members (id) on delete cascade,
  streak int not null default 1 check (streak > 0)
);
alter table public.auto_afk enable row level security;
revoke all on public.auto_afk from public, anon, authenticated;

create or replace function public.auto_note_afk(p_members uuid[]) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.auto_afk as a (member_id) select unnest(p_members)
  on conflict (member_id) do update set streak = a.streak + 1;
$$;

create or replace function public.gw_clear_afk() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.auto_afk where member_id = new.member_id;
  return null;
end;
$$;
create trigger clear_afk after insert or update on public.game_action_submissions
  for each row execute function public.gw_clear_afk();

-- Cả phòng vừa vắng mặt: mở thêm giờ cho lượt đang dở thay vì bỏ lượt của mọi người.
create or replace function public.auto_reopen_phase(p_game uuid, p_sequence int, p_seconds int)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare until timestamptz := now() + make_interval(secs => p_seconds);
begin
  update public.remote_phase_secrets s set deadline = until
    from public.remote_phases p
    where s.game_id = p_game and p.game_id = p_game and p.sequence = p_sequence and s.deadline < now();
  if not found then return; end if;
  update public.game_prompts set deadline = until
    where game_id = p_game and phase_sequence = p_sequence and status in ('open', 'submitted');
  update public.remote_phases set deadline = until, updated_at = now()
    where game_id = p_game and deadline is not null;
end;
$$;

-- ───────────────────────── Số liệu, dọn dẹp ─────────────────────────
-- Không có mã người dùng. Không khóa ngoại: số đếm phải còn sau khi gw_cleanup xóa phòng.
create table public.auto_games (
  game_id uuid primary key,
  practice boolean not null,
  replay boolean not null,
  humans int not null,
  players int not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
alter table public.auto_games enable row level security;
revoke all on public.auto_games from public, anon, authenticated;

create or replace function public.gw_count_auto_game() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'playing' then
    insert into public.auto_games (game_id, practice, replay, humans, players)
    select new.id, r.practice, new.number > 1,
      (select count(*) from public.room_members m where m.room_id = r.id and m.status = 'active' and not m.bot),
      (select count(*) from public.room_members m where m.room_id = r.id and m.status = 'active')
    from public.rooms r where r.id = new.room_id and r.owner_id is not null
    on conflict (game_id) do nothing;
  elsif new.status = 'ended' then
    update public.auto_games set ended_at = now() where game_id = new.id and ended_at is null;
  end if;
  return null;
end;
$$;
create trigger count_auto_game after update of status on public.games
  for each row when (new.status is distinct from old.status)
  execute function public.gw_count_auto_game();

-- Đóng ván luyện tập bỏ dở quá 24 giờ, để gw_cleanup xóa được sau đó.
create or replace function public.gw_close_idle_practice() returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  room uuid;
  n int := 0;
begin
  for room in
    select r.id from public.rooms r left join public.games g on g.id = r.current_game_id
    where r.practice and r.status <> 'closed'
      and greatest(r.updated_at, g.updated_at) < now() - interval '24 hours'
  loop
    perform public.gw_close_room(room);
    n := n + 1;
  end loop;
  return n;
end;
$$;
select cron.schedule('ghostwolf-practice-cleanup', '37 * * * *', $$ select public.gw_close_idle_practice() $$);

revoke all on function public.gw_require_auto_host(),
  public.gw_create_owned_room(uuid, text, text, jsonb, boolean),
  public.create_auto_room(text, text, jsonb), public.create_practice_room(uuid, text, int),
  public.auto_lock_room(uuid, uuid, int), public.gw_mute_hidden_phase(), public.auto_note_afk(uuid[]),
  public.gw_clear_afk(), public.auto_reopen_phase(uuid, int, int), public.gw_count_auto_game(),
  public.gw_close_idle_practice() from public, anon, authenticated;
grant execute on function public.create_auto_room(text, text, jsonb) to authenticated;
grant execute on function public.create_practice_room(uuid, text, int),
  public.auto_lock_room(uuid, uuid, int), public.auto_note_afk(uuid[]),
  public.auto_reopen_phase(uuid, int, int), public.gw_close_idle_practice() to service_role;

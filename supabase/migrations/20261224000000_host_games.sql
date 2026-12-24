-- Đếm số ván mỗi quản trò tổ chức, để có số liệu trước khi chốt gói trả phí. CHỈ ĐẾM, không chặn gì.
-- Một ván được tính khi sang Đêm 2, hoặc có phe thắng ngay từ Đêm/Ngày 1. Ván hỏng sớm hay bị quản
-- trò tự kết thúc trước Đêm 2 không tính; hoàn tác, reset không làm một ván bị tính hai lần.

-- Không khóa ngoại tới games: số đếm phải còn sau khi gw_cleanup xóa phòng cũ.
create table public.host_games (
  game_id uuid primary key,
  host_id uuid not null references auth.users (id) on delete cascade,
  mode text not null,
  counted_at timestamptz not null default now()
);
create index host_games_host on public.host_games (host_id, counted_at desc);
create index host_games_counted on public.host_games (counted_at);
alter table public.host_games enable row level security;
revoke all on public.host_games from public, anon, authenticated;

create or replace function public.gw_count_host_game() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.host_games (game_id, host_id, mode)
  select new.id, r.host_id, coalesce(r.options ->> 'mode', 'local')
    from public.rooms r where r.id = new.room_id
  on conflict (game_id) do nothing;
  return null;
end;
$$;
revoke all on function public.gw_count_host_game() from public, anon, authenticated;

create trigger count_host_game after update of public_state on public.games
  for each row when (
    (new.status in ('playing', 'ended') and (new.public_state ->> 'day')::int >= 2)
    or (new.status = 'ended' and new.public_state -> 'result' ->> 'manual' = 'false')
  )
  execute function public.gw_count_host_game();

-- Tổng hợp theo tuần (thứ Hai, giờ Việt Nam), không có email hay mã người dùng.
-- `hostsByRemoteGames`: bao nhiêu quản trò tổ chức 1, 2, 3 hoặc từ 4 ván từ xa trong tuần đó.
create or replace function public.admin_host_usage(p_weeks int default 8) returns jsonb
language sql stable security definer set search_path = '' as $$
  with per_host as (
    select date_trunc('week', public.gw_vn_day(counted_at)::timestamp)::date as week, host_id,
      count(*) as games, count(*) filter (where mode = 'remote') as remote
    from public.host_games
    group by 1, 2
  ), weekly as (
    select week, jsonb_build_object(
      'week', week,
      'hosts', count(*),
      'games', sum(games),
      'remoteGames', sum(remote),
      'remoteHosts', count(*) filter (where remote > 0),
      'hostsByRemoteGames', jsonb_build_object(
        '1', count(*) filter (where remote = 1),
        '2', count(*) filter (where remote = 2),
        '3', count(*) filter (where remote = 3),
        '4+', count(*) filter (where remote >= 4))) as item
    from per_host
    where week > date_trunc('week', public.gw_vn_day(now())::timestamp)::date
      - 7 * least(greatest(coalesce(p_weeks, 8), 1), 104)
    group by week
  )
  select coalesce(jsonb_agg(item order by week desc), '[]'::jsonb) from weekly;
$$;
revoke all on function public.admin_host_usage(int) from public, anon, authenticated;
grant execute on function public.admin_host_usage(int) to service_role;

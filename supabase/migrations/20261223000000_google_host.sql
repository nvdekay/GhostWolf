-- Quản trò phải đăng nhập Google mới tạo phòng hoặc nhận quyền quản trò bằng mã khôi phục.
-- Người chơi vẫn ẩn danh. Phòng do phiên ẩn danh tạo từ trước vẫn điều hành và đóng được.

-- Đọc auth.users thay vì JWT: token cũ còn hạn không quyết định quyền, và app_metadata chỉ server
-- ghi được. Tài khoản email/mật khẩu tự đăng ký qua API không được tính.
create or replace function public.gw_require_host_account() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.gw_require_user();
begin
  if not exists (
    select 1 from auth.users u
    where u.id = uid and u.raw_app_meta_data -> 'providers' ? 'google'
  ) then
    perform public.gw_error('GOOGLE_REQUIRED', 'Quản trò cần đăng nhập Google.');
  end if;
  return uid;
end;
$$;
revoke all on function public.gw_require_host_account() from public, anon, authenticated;

do $do$
declare
  fn text;
  definition text;
  patched text;
begin
  foreach fn in array array['create_room', 'recover_room_host'] loop
    select pg_get_functiondef(p.oid) into strict definition
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = fn;
    patched := replace(definition,
      'uid uuid := public.gw_require_user();', 'uid uuid := public.gw_require_host_account();');
    if patched = definition then raise exception '% đã đổi, không vá được', fn; end if;
    execute patched;
  end loop;
end;
$do$;

-- Người dùng tự xóa tài khoản và dữ liệu của mình (phòng đã đóng, vai và bộ vai đã lưu).
create or replace function public.delete_my_account() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := public.gw_require_user();
begin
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
revoke all on function public.delete_my_account() from public, anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;

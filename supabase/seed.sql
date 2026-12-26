-- Chỉ chạy ở máy phát triển (supabase db reset / db start).
update public.app_status set auto_host_enabled = true;

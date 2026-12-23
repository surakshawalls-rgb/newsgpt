-- Run in the Supabase SQL editor. Needs migration 202612240001_admin_mfa_switch.sql first.

-- PAUSE the admin authenticator code (testing only): admins sign in with email + password.
update public.app_settings set value = jsonb_build_object('required', false), updated_at = now()
where key = 'admin_mfa';

-- RESUME it (do this before real use) -- run this line instead:
-- update public.app_settings set value = jsonb_build_object('required', true), updated_at = now() where key = 'admin_mfa';

-- Check the current state (false = paused, true = required):
-- select public.admin_mfa_required();
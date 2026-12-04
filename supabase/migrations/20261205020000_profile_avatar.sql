-- Add profile picture column to public.profiles so avatars sync across devices.
alter table public.profiles
  add column if not exists avatar_url text not null default '';

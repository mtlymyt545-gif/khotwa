-- Khotwa | خطوة التعليمية الطبية — قاعدة البيانات والحماية
-- شغّل هذا الملف في Supabase: SQL Editor ثم Run، وبعده شغّل seed.sql

create table if not exists public.governorates (
  id text primary key, name text not null, image_url text default '',
  visible boolean default true, sort int default 0);
create table if not exists public.universities (
  id text primary key, name text not null, governorate text not null,
  city text default '', image_url text default '',
  visible boolean default true, sort int default 0);
create table if not exists public.departments (
  id text primary key, code text default '', university text not null,
  college text default '', department text not null, degree text default '',
  backgrounds jsonb default '[]', subjects jsonb default '[]',
  sources jsonb default '[]', seats_general int, seats_private int,
  seats_note text default '', notes text default '', status text default '',
  visible boolean default true, sort int default 0,
  updated_at timestamptz default now());
create table if not exists public.courses (
  id text primary key, name text not null, university text default '',
  department text default '', department_id text default '',
  instructor text default '', description text default '',
  price_iqd int, image_url text default '',
  registration_open boolean default true,
  visible boolean default true, sort int default 0);
create table if not exists public.announcements (
  id text primary key, title text not null, body text default '',
  image_url text default '', visible boolean default true,
  created_at timestamptz default now());
create table if not exists public.settings (
  id int primary key default 1, hero_title text default '',
  hero_text text default '', student_guide text default '',
  logo_url text default '', updated_at timestamptz default now());

-- الحماية: القراءة للجميع، والتعديل للمستخدمين المسجلين (المديرين) فقط
alter table public.governorates enable row level security;
alter table public.universities enable row level security;
alter table public.departments enable row level security;
alter table public.courses enable row level security;
alter table public.announcements enable row level security;
alter table public.settings enable row level security;

do $$
declare t text;
begin
  foreach t in array array['governorates','universities','departments',
                           'courses','announcements','settings'] loop
    execute format('drop policy if exists "public read" on public.%I', t);
    execute format('create policy "public read" on public.%I for select using (true)', t);
    execute format('drop policy if exists "admin write" on public.%I', t);
    execute format('create policy "admin write" on public.%I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- مخزن الصور العام (القراءة للجميع، الرفع للمديرين)
insert into storage.buckets (id, name, public)
values ('khotwa-images', 'khotwa-images', true)
on conflict (id) do nothing;

drop policy if exists "public read images" on storage.objects;
create policy "public read images" on storage.objects
  for select using (bucket_id = 'khotwa-images');
drop policy if exists "admin upload images" on storage.objects;
create policy "admin upload images" on storage.objects
  for all to authenticated
  using (bucket_id = 'khotwa-images') with check (bucket_id = 'khotwa-images');

-- ספר האפייה: הקמת מסד הנתונים והרשאות.
-- מריצים פעם אחת ב-Supabase: SQL Editor → New query → מדביקים הכול → Run.
-- כתובות המייל של המורשים כבר מוגדרות בסוף הקובץ.

-- מי מורשה להשתמש באפליקציה
create table if not exists public.members (
  email text primary key
);

-- כל הנתונים של האפליקציה: מתכונים, תמונות ורשימת קניות
create table if not exists public.docs (
  col text not null,          -- recipes / photos / lists
  id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (col, id)
);

alter table public.members enable row level security;
alter table public.docs enable row level security;

-- האם המשתמש המחובר נמצא ברשימת המורשים
create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
    where lower(email) = lower(auth.jwt() ->> 'email')
  );
$$;

drop policy if exists "members read" on public.docs;
drop policy if exists "members insert" on public.docs;
drop policy if exists "members update" on public.docs;
drop policy if exists "members delete" on public.docs;
create policy "members read"   on public.docs for select to authenticated using (public.is_member());
create policy "members insert" on public.docs for insert to authenticated with check (public.is_member());
create policy "members update" on public.docs for update to authenticated using (public.is_member()) with check (public.is_member());
create policy "members delete" on public.docs for delete to authenticated using (public.is_member());

drop policy if exists "see myself" on public.members;
create policy "see myself" on public.members for select to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email'));

-- עדכונים חיים בין המכשירים
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- אחסון תמונות. הדלי ציבורי לצפייה (מי שיש לו את הקישור המדויק רואה את התמונה),
-- אבל רק מורשים יכולים להעלות ולמחוק.
insert into storage.buckets (id, name, public)
values ('photos', 'photos', true)
on conflict (id) do nothing;

drop policy if exists "members upload photos" on storage.objects;
drop policy if exists "members delete photos" on storage.objects;
create policy "members upload photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_member());
create policy "members delete photos" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_member());

-- המורשים: מחליפים לכתובות שלכם (אפשר להוסיף עוד בהמשך באותה צורה)
insert into public.members (email) values
  ('eitansal@gmail.com'),
  ('didimac@gmail.com')
on conflict do nothing;

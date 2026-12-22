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

-- גישה דרך ה-API (בפרויקטים חדשים של Supabase צריך לתת אותה במפורש)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.docs to authenticated;
grant select on public.members to authenticated;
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
grant execute on function public.is_member() to authenticated;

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


-- ===== צופים (קריאה בלבד) =====

-- סוג משתמש: editor (עורך) או viewer (צופה). כל הקיימים נשארים עורכים.
alter table public.members add column if not exists role text not null default 'editor';
do $$ begin
  alter table public.members add constraint members_role_check check (role in ('editor','viewer'));
exception when duplicate_object then null; end $$;

-- האם המשתמש המחובר הוא עורך
create or replace function public.is_editor()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
    where lower(email) = lower(auth.jwt() ->> 'email') and role = 'editor'
  );
$$;
grant execute on function public.is_editor() to authenticated;

-- מה התפקיד של המשתמש המחובר (בשביל האפליקציה)
create or replace function public.my_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.members
  where lower(email) = lower(auth.jwt() ->> 'email');
$$;
grant execute on function public.my_role() to authenticated;

-- קריאה: כל המורשים. כתיבה: רק עורכים.
drop policy if exists "members insert" on public.docs;
drop policy if exists "members update" on public.docs;
drop policy if exists "members delete" on public.docs;
create policy "members insert" on public.docs for insert to authenticated with check (public.is_editor());
create policy "members update" on public.docs for update to authenticated using (public.is_editor()) with check (public.is_editor());
create policy "members delete" on public.docs for delete to authenticated using (public.is_editor());

drop policy if exists "members upload photos" on storage.objects;
drop policy if exists "members delete photos" on storage.objects;
create policy "members upload photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_editor());
create policy "members delete photos" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_editor());

-- ===== הוספת צופה =====
-- מחליפים את המייל ומריצים רק את השורה הזו (אפשר כמה פעמים, לכל צופה):
-- insert into public.members (email, role) values ('friend@example.com', 'viewer') on conflict (email) do update set role = 'viewer';

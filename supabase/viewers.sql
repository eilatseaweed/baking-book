-- ספר האפייה: הוספת משתמשים "צופים" (קריאה בלבד).
-- מריצים פעם אחת ב-Supabase: SQL Editor → מדביקים הכול → Run.
-- אחר כך מוסיפים צופה עם השורה שבסוף הקובץ.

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

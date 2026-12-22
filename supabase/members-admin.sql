-- ספר האפייה: ניהול משתמשים מתוך האפליקציה.
-- מאפשר לעורכים לראות, להוסיף, לשנות ולהסיר מורשים.
-- מריצים פעם אחת ב-Supabase: SQL Editor → מדביקים הכול → Run.
-- דורש שהקובץ viewers.sql כבר הורץ.

grant insert, update, delete on public.members to authenticated;

drop policy if exists "editors read members" on public.members;
drop policy if exists "editors add members" on public.members;
drop policy if exists "editors change members" on public.members;
drop policy if exists "editors remove members" on public.members;

-- עורכים רואים את כל הרשימה (כל משתמש עדיין רואה את עצמו)
create policy "editors read members" on public.members for select to authenticated
  using (public.is_editor());

-- עורכים מוסיפים מורשים
create policy "editors add members" on public.members for insert to authenticated
  with check (public.is_editor());

-- עורכים משנים סוג משתמש, אבל לא את עצמם (כדי שלא יורידו לעצמם הרשאות בטעות)
create policy "editors change members" on public.members for update to authenticated
  using (public.is_editor() and lower(email) <> lower(auth.jwt() ->> 'email'))
  with check (public.is_editor());

-- עורכים מסירים מורשים, אבל לא את עצמם
create policy "editors remove members" on public.members for delete to authenticated
  using (public.is_editor() and lower(email) <> lower(auth.jwt() ->> 'email'));

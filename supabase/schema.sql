-- DREAM TEAM DASHBOARD · esquema para Supabase
-- Ejecutar en el SQL Editor del proyecto de Supabase, una sola vez.
-- Solo los correos registrados en tm_members pueden leer y escribir (RLS).

create extension if not exists pgcrypto;

-- ---------- Miembros del equipo ----------
create table if not exists public.tm_members (
  id          uuid primary key default gen_random_uuid(),
  email       text not null unique check (email = lower(email)),
  name        text not null check (length(trim(name)) > 0),
  role        text not null default '',
  manager_id  uuid references public.tm_members (id) on delete set null,
  created_at  timestamptz not null default now(),
  check (manager_id is distinct from id)
);
create index if not exists tm_members_manager_idx on public.tm_members (manager_id);

-- ---------- Tareas ----------
create table if not exists public.tm_tasks (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(trim(title)) > 0),
  description  text not null default '',
  assignee_id  uuid references public.tm_members (id) on delete set null,
  creator_id   uuid references public.tm_members (id) on delete set null,
  status       text not null default 'todo' check (status in ('todo','doing','review','done')),
  priority     text not null default 'media' check (priority in ('alta','media','baja')),
  area         text not null default '',
  due_date     date,
  done_at      timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint tm_tasks_done_consistency check ((status = 'done') = (done_at is not null))
);
create index if not exists tm_tasks_assignee_idx on public.tm_tasks (assignee_id);
create index if not exists tm_tasks_creator_idx  on public.tm_tasks (creator_id);
create index if not exists tm_tasks_status_idx   on public.tm_tasks (status);
create index if not exists tm_tasks_due_idx      on public.tm_tasks (due_date);

-- ---------- Seguimiento (bitácora por tarea) ----------
create table if not exists public.tm_task_logs (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tm_tasks (id) on delete cascade,
  author_id   uuid references public.tm_members (id) on delete set null,
  body        text not null check (length(trim(body)) > 0),
  created_at  timestamptz not null default now()
);
create index if not exists tm_task_logs_task_idx on public.tm_task_logs (task_id, created_at);

-- updated_at automático
create or replace function public.tm_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists tm_tasks_touch on public.tm_tasks;
create trigger tm_tasks_touch before update on public.tm_tasks
for each row execute function public.tm_touch_updated_at();

-- ---------- ¿El correo de la sesión está en el equipo? ----------
-- Usa el claim 'email' del JWT, que fija Supabase Auth (el usuario no lo puede editar).
create or replace function public.tm_is_member() returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.tm_members m
    where m.email = lower(auth.jwt() ->> 'email')
  )
$$;

-- ---------- RLS ----------
alter table public.tm_members   enable row level security;
alter table public.tm_tasks     enable row level security;
alter table public.tm_task_logs enable row level security;

drop policy if exists tm_members_all on public.tm_members;
create policy tm_members_all on public.tm_members for all to authenticated
  using ((select public.tm_is_member()))
  with check ((select public.tm_is_member()));

drop policy if exists tm_tasks_all on public.tm_tasks;
create policy tm_tasks_all on public.tm_tasks for all to authenticated
  using ((select public.tm_is_member()))
  with check ((select public.tm_is_member()));

drop policy if exists tm_task_logs_all on public.tm_task_logs;
create policy tm_task_logs_all on public.tm_task_logs for all to authenticated
  using ((select public.tm_is_member()))
  with check ((select public.tm_is_member()));

revoke all on public.tm_members, public.tm_tasks, public.tm_task_logs from anon;
grant select, insert, update, delete on public.tm_members, public.tm_tasks, public.tm_task_logs to authenticated;

-- ---------- Etapas de cada tarea ----------
create table if not exists public.tm_task_stages (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tm_tasks (id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  status      text not null default 'pending' check (status in ('pending','doing','done')),
  position    int  not null default 1,
  created_at  timestamptz not null default now()
);
create index if not exists tm_task_stages_task_idx on public.tm_task_stages (task_id, position);

alter table public.tm_task_stages enable row level security;
drop policy if exists tm_task_stages_all on public.tm_task_stages;
create policy tm_task_stages_all on public.tm_task_stages for all to authenticated
  using ((select public.tm_is_member()))
  with check ((select public.tm_is_member()));
revoke all on public.tm_task_stages from anon;
grant select, insert, update, delete on public.tm_task_stages to authenticated;

-- ---------- Primer miembro (bootstrap) ----------
-- Ejecuta UNA vez, con tu correo real, en minúsculas:
-- insert into public.tm_members (email, name, role) values ('tu@correo.com', 'Tu nombre', 'Dirección');

-- DREAM TEAM DASHBOARD · esquema para Neon (Postgres)
-- Ejecutar en el SQL Editor de Neon (o en la consola de Vercel → Storage → Neon).
-- La app accede a la base SOLO desde las funciones de /api, con la variable DATABASE_URL.

create extension if not exists pgcrypto;

-- ---------- Miembros del equipo ----------
create table if not exists tm_members (
  id          uuid primary key default gen_random_uuid(),
  email       text not null unique check (email = lower(email)),
  password_hash text,                                              -- scrypt; se define en el primer ingreso
  name        text not null check (length(trim(name)) > 0),
  role        text not null default '',
  manager_id  uuid references tm_members (id) on delete set null,
  created_at  timestamptz not null default now(),
  check (manager_id is distinct from id)
);
create index if not exists tm_members_manager_idx on tm_members (manager_id);

-- ---------- Tareas ----------
create table if not exists tm_tasks (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(trim(title)) > 0),
  description  text not null default '',
  assignee_id  uuid references tm_members (id) on delete set null,
  creator_id   uuid references tm_members (id) on delete set null,
  status       text not null default 'todo' check (status in ('todo','doing','review','done')),
  priority     text not null default 'media' check (priority in ('alta','media','baja')),
  area         text not null default '',
  due_date     date,
  done_at      timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint tm_tasks_done_consistency check ((status = 'done') = (done_at is not null))
);
create index if not exists tm_tasks_assignee_idx on tm_tasks (assignee_id);
create index if not exists tm_tasks_creator_idx  on tm_tasks (creator_id);
create index if not exists tm_tasks_status_idx   on tm_tasks (status);
create index if not exists tm_tasks_due_idx      on tm_tasks (due_date);

-- ---------- Seguimiento (bitácora por tarea) ----------
create table if not exists tm_task_logs (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references tm_tasks (id) on delete cascade,
  author_id   uuid references tm_members (id) on delete set null,
  body        text not null check (length(trim(body)) > 0),
  created_at  timestamptz not null default now()
);
create index if not exists tm_task_logs_task_idx on tm_task_logs (task_id, created_at);

-- updated_at automático
create or replace function tm_touch_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists tm_tasks_touch on tm_tasks;
create trigger tm_tasks_touch before update on tm_tasks
for each row execute function tm_touch_updated_at();

-- ---------- Primer miembro (bootstrap) ----------
-- Ejecuta UNA vez, con tu correo real. Después agregas al resto desde la app.
-- insert into tm_members (email, name, role) values ('tu@correo.com', 'Tu nombre', 'Dirección');

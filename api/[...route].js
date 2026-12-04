// DREAM TEAM DASHBOARD · API (Vercel Functions + Neon Postgres)
// Rutas: /api/auth/login, /api/auth/logout, /api/data,
//        /api/tasks, /api/tasks/:id, /api/tasks/:id/logs, /api/members, /api/members/:id
// Variables de entorno: DATABASE_URL (Neon), SESSION_SECRET (mínimo 32 caracteres).

import { neon } from '@neondatabase/serverless';
import { SignJWT, jwtVerify } from 'jose';
import crypto from 'node:crypto';

const sql = neon(process.env.DATABASE_URL);
const COOKIE = 'tm_session';
const SESSION_DAYS = 7;
const MIN_PASSWORD = 8;
const STATUS_LABEL = { todo: 'Por hacer', doing: 'En curso', review: 'En revisión', done: 'Hecho' };
const STATUSES = Object.keys(STATUS_LABEL);
const PRIORITIES = ['alta', 'media', 'baja'];
const UUID = /^[0-9a-f-]{36}$/i;

const secret = () => {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET no configurado (mínimo 32 caracteres)');
  return new TextEncoder().encode(process.env.SESSION_SECRET);
};
const clean = v => (typeof v === 'string' ? v.trim() : '');
const nullIfEmpty = v => (clean(v) === '' ? null : clean(v));

// ---------- contraseñas (scrypt, sin dependencias) ----------
const scryptAsync = (pw, salt) => new Promise((resolve, reject) =>
  crypto.scrypt(pw, salt, 64, (err, key) => (err ? reject(err) : resolve(key))));
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scryptAsync(pw, salt);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
async function checkPassword(pw, stored) {
  const [alg, saltB64, keyB64] = String(stored).split('$');
  if (alg !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scryptAsync(pw, Buffer.from(saltB64, 'base64'));
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

// ---------- sesión ----------
function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
async function sessionEmail(req) {
  const tok = readCookie(req, COOKIE);
  if (!tok) return null;
  try {
    const { payload } = await jwtVerify(tok, secret());
    return typeof payload.email === 'string' ? payload.email : null;
  } catch {
    return null;
  }
}
// Devuelve { member } o un error: 401 sin sesión, 403 sesión sin acceso al equipo.
async function requireMember(req) {
  const email = await sessionEmail(req);
  if (!email) return { status: 401, error: 'Inicia sesión' };
  const [member] = await sql`select id, email, name, role from tm_members where email = ${email}`;
  if (!member) return { status: 403, error: 'Tu correo no está en el equipo', email };
  return { member };
}
async function issueSession(res, email) {
  const jwt = await new SignJWT({ email })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secret());
  res.setHeader('Set-Cookie', `${COOKIE}=${jwt}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`);
}

// ---------- auth ----------
// Correo + contraseña. Si el miembro aún no tiene contraseña, la que escriba en este ingreso queda guardada.
async function authLogin(req, res) {
  const email = clean(req.body?.email).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const bad = () => res.status(401).json({ error: 'Correo o contraseña incorrectos' });
  if (!email || !password) return bad();

  const [m] = await sql`select id, email, password_hash from tm_members where email = ${email}`;
  if (!m) return bad();

  if (!m.password_hash) {
    if (password.length < MIN_PASSWORD) {
      return res.status(400).json({ error: `Primera vez: crea una contraseña de mínimo ${MIN_PASSWORD} caracteres` });
    }
    const hash = await hashPassword(password);
    // Solo guarda si nadie la definió en paralelo.
    const [set] = await sql`update tm_members set password_hash = ${hash}
                            where id = ${m.id} and password_hash is null returning id`;
    if (!set) return bad();
  } else if (!(await checkPassword(password, m.password_hash))) {
    return bad();
  }
  await issueSession(res, m.email);
  return res.json({ ok: true });
}

// ---------- datos ----------
async function getData(req, res) {
  const auth = await requireMember(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error, email: auth.email });
  const members = await sql`select id, email, name, role, manager_id from tm_members order by name`;
  const tasks = await sql`select id, title, description, assignee_id, creator_id, status, priority, area,
                                 due_date::text as due_date, done_at, created_at
                          from tm_tasks order by created_at desc`;
  const logs = await sql`select task_id, author_id, body, created_at from tm_task_logs order by created_at`;
  return res.json({ me: { id: auth.member.id, email: auth.member.email }, members, tasks, logs });
}

function validateTask(b) {
  const title = clean(b.title);
  if (!title) return { error: 'Escribe un título' };
  const status = b.status || 'todo';
  const priority = b.priority || 'media';
  if (!STATUSES.includes(status)) return { error: 'Estado no válido' };
  if (!PRIORITIES.includes(priority)) return { error: 'Prioridad no válida' };
  const assignee = nullIfEmpty(b.assigneeId);
  if (assignee && !UUID.test(assignee)) return { error: 'Responsable no válido' };
  const due = nullIfEmpty(b.due);
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: 'Fecha no válida' };
  return { value: { title, desc: clean(b.desc), area: clean(b.area), status, priority, assignee, due } };
}

async function createTask(req, res) {
  const auth = await requireMember(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  const v = validateTask(req.body || {});
  if (v.error) return res.status(400).json({ error: v.error });
  const { title, desc, area, status, priority, assignee, due } = v.value;
  const doneAt = status === 'done' ? new Date().toISOString() : null;
  const [t] = await sql`insert into tm_tasks (title, description, assignee_id, creator_id, status, priority, area, due_date, done_at)
                        values (${title}, ${desc}, ${assignee}, ${auth.member.id}, ${status}, ${priority}, ${area}, ${due}, ${doneAt})
                        returning id`;
  await sql`insert into tm_task_logs (task_id, author_id, body) values (${t.id}, ${auth.member.id}, 'Tarea creada')`;
  return res.status(201).json({ id: t.id });
}

async function updateTask(req, res, id) {
  const auth = await requireMember(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  const [cur] = await sql`select id, title, description, assignee_id, status, priority, area,
                                 due_date::text as due_date, done_at from tm_tasks where id = ${id}`;
  if (!cur) return res.status(404).json({ error: 'Tarea no encontrada' });
  // Se fusiona con lo actual: el tablero puede mandar solo el estado (arrastrar una tarjeta).
  const b = req.body || {};
  const merged = {
    title: b.title ?? cur.title,
    desc: b.desc ?? cur.description,
    area: b.area ?? cur.area,
    priority: b.priority ?? cur.priority,
    status: b.status ?? cur.status,
    due: b.due !== undefined ? b.due : cur.due_date,
    assigneeId: b.assigneeId !== undefined ? b.assigneeId : cur.assignee_id
  };
  const v = validateTask(merged);
  if (v.error) return res.status(400).json({ error: v.error });
  const n = v.value;
  const doneAt = n.status === 'done' ? (cur.done_at ?? new Date().toISOString()) : null;

  const logs = [];
  if (n.assignee && n.assignee !== cur.assignee_id) {
    const [a] = await sql`select name from tm_members where id = ${n.assignee}`;
    logs.push(`Responsable: ${a?.name || '—'}`);
  }
  if (n.status !== cur.status) logs.push(`Estado: ${STATUS_LABEL[cur.status]} → ${STATUS_LABEL[n.status]}`);

  await sql`update tm_tasks set title = ${n.title}, description = ${n.desc}, assignee_id = ${n.assignee},
                                area = ${n.area}, priority = ${n.priority}, status = ${n.status},
                                due_date = ${n.due}, done_at = ${doneAt}
            where id = ${id}`;
  for (const body of logs) {
    await sql`insert into tm_task_logs (task_id, author_id, body) values (${id}, ${auth.member.id}, ${body})`;
  }
  return res.json({ ok: true });
}

async function deleteTask(req, res, id) {
  const auth = await requireMember(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  await sql`delete from tm_tasks where id = ${id}`;
  return res.json({ ok: true });
}

async function addLog(req, res, id) {
  const auth = await requireMember(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  const body = clean(req.body?.body);
  if (!body) return res.status(400).json({ error: 'Escribe una nota' });
  if (body.length > 2000) return res.status(400).json({ error: 'La nota es muy larga' });
  const [t] = await sql`select id from tm_tasks where id = ${id}`;
  if (!t) return res.status(404).json({ error: 'Tarea no encontrada' });
  await sql`insert into tm_task_logs (task_id, author_id, body) values (${id}, ${auth.member.id}, ${body})`;
  return res.status(201).json({ ok: true });
}

// ---------- equipo ----------
async function addMember(req, res) {
  const auth = await requireMember(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  const email = clean(req.body?.email).toLowerCase();
  const name = clean(req.body?.name);
  const manager = nullIfEmpty(req.body?.managerId);
  if (!name || !email) return res.status(400).json({ error: 'Nombre y correo son obligatorios' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Correo no válido' });
  if (manager && !UUID.test(manager)) return res.status(400).json({ error: 'Jefe no válido' });
  try {
    await sql`insert into tm_members (email, name, role, manager_id)
              values (${email}, ${name}, ${clean(req.body?.role)}, ${manager})`;
  } catch (e) {
    if (String(e.message).includes('duplicate')) return res.status(409).json({ error: 'Ese correo ya está en el equipo' });
    throw e;
  }
  return res.status(201).json({ ok: true });
}

async function removeMember(req, res, id) {
  const auth = await requireMember(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  if (auth.member.id === id) return res.status(400).json({ error: 'No puedes quitarte a ti mismo' });
  await sql`delete from tm_members where id = ${id}`;
  return res.json({ ok: true });
}

// ---------- router ----------
export default async function handler(req, res) {
  const route = [].concat(req.query.route || []).join('/');
  const m = req.method;
  let p;
  try {
    if (m === 'POST' && route === 'auth/login') return await authLogin(req, res);
    if (m === 'POST' && route === 'auth/logout') {
      res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
      return res.json({ ok: true });
    }
    if (m === 'GET' && route === 'data') return await getData(req, res);
    if (m === 'POST' && route === 'tasks') return await createTask(req, res);
    if (m === 'PATCH' && (p = route.match(/^tasks\/([^/]+)$/)) && UUID.test(p[1])) return await updateTask(req, res, p[1]);
    if (m === 'DELETE' && (p = route.match(/^tasks\/([^/]+)$/)) && UUID.test(p[1])) return await deleteTask(req, res, p[1]);
    if (m === 'POST' && (p = route.match(/^tasks\/([^/]+)\/logs$/)) && UUID.test(p[1])) return await addLog(req, res, p[1]);
    if (m === 'POST' && route === 'members') return await addMember(req, res);
    if (m === 'DELETE' && (p = route.match(/^members\/([^/]+)$/)) && UUID.test(p[1])) return await removeMember(req, res, p[1]);
    return res.status(404).json({ error: 'Ruta no encontrada' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Error del servidor' });
  }
}

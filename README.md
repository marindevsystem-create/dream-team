# DREAM TEAM DASHBOARD

Tablero de tareas del equipo: asignación, delegación, seguimiento y analíticas.
Frontend estático (`index.html`) + API en Vercel Functions (`api/[...route].js`) + base de datos Neon Postgres.

## Puesta en marcha

1. En Neon (SQL Editor), ejecuta `db/schema.sql`.
2. Ejecuta la línea de bootstrap del final de ese archivo con tu correo, para ser el primer miembro.
3. En Vercel, en **Settings → Environment Variables**, define:
   - `DATABASE_URL`: cadena de conexión de Neon (la pone la integración de Neon).
   - `SESSION_SECRET`: texto aleatorio de al menos 32 caracteres.
     Generar: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`
4. Despliega. La primera vez que entre cada miembro, escribe su correo y la contraseña que quiere usar (mínimo 8 caracteres).

## Desarrollo local

`npm install` y luego `npx vercel dev` (requiere las variables de entorno en `.env.local`, que no se sube al repo).

# DREAM TEAM DASHBOARD

Tablero de tareas del equipo: asignación, delegación, seguimiento y analíticas.
Frontend estático (`index.html`) con Supabase como base de datos y login por correo y contraseña.

## Puesta en marcha

1. En Supabase, ve a **SQL Editor** y ejecuta `supabase/schema.sql`.
2. Ejecuta la línea de bootstrap del final de ese archivo con tu correo (en minúsculas), para ser el primer miembro.
3. En **Authentication → Sign In / Providers → Email**, desactiva **Confirm email**. Así la primera contraseña entra al instante.
4. En **Authentication → URL Configuration**, pon la URL de tu despliegue en Site URL.
5. En `index.html`, reemplaza `SUPABASE_URL` y `SUPABASE_KEY` (publishable key, nunca la secret).
6. Despliega la carpeta en Vercel (import del repo, Framework "Other", sin build).

La primera vez que entra cada miembro, escribe su correo y la contraseña que quiere usar (mínimo 8 caracteres).

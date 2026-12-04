# DREAM TEAM DASHBOARD

Tablero de tareas del equipo: asignación, delegación, seguimiento y analíticas. Interfaz estática (HTML + JS) con Supabase como base de datos y login por enlace al correo.

## Puesta en marcha

1. Crea tu proyecto en Supabase y ejecuta `supabase/schema.sql` en el SQL Editor.
2. Ejecuta la línea de bootstrap del final de ese archivo con tu correo.
3. En `index.html`, reemplaza `SUPABASE_URL` y `SUPABASE_KEY` (publishable key, nunca la service_role).
4. En Supabase → Authentication → URL Configuration, agrega la URL de tu despliegue.
5. Despliega la carpeta en Vercel.

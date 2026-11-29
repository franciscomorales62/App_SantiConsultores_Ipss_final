# Prueba de integración frontend + backend

Recorre la plataforma en Chrome automatizado (Playwright) con el frontend conectado a Django.

1. Levantar el backend con datos de demostración (`docker compose up -d`, `migrate`, `cargar_demo`) y el frontend con `VITE_USE_MOCK=false` en `http://localhost:5180` (o cambiar `URL` en los scripts).
2. `npm i -D playwright && npx playwright install chromium`
3. `node flujo.mjs` y `node flujo2.mjs` (reiniciar la base entre corridas: crean un usuario y documentos).

Resultado del 29-11-2026: `../evidencias/integracion_frontend_backend.txt` (18 de 18 correctos).

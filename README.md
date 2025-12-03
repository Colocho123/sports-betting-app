# Sports Betting — Demo project

Este repositorio contiene una demo mínima de una plataforma de recargas con:
- Registro / Login (email + password)
- Saldo de usuario
- Integración con PayPal Orders V2 (create + capture) para recargas (sandbox y live)

> NO incluyas tus secrets en el código. Usa variables de entorno.

## Archivos importantes

- `server.js` — backend (Express + SQLite)
- `public/index.html` — frontend (registro, login, panel, PayPal buttons)
- `.env.example` — ejemplo de variables de entorno
- `package.json`

## Rápido: pruebas locales

1. Instala dependencias:
   ```
   npm install
   ```

2. Crea `.env` con tus credenciales (usa sandbox para pruebas):
   ```
   PAYPAL_ENV=sandbox
   PAYPAL_CLIENT_ID=your_sandbox_client_id
   PAYPAL_SECRET=your_sandbox_secret
   JWT_SECRET=some_strong_secret
   PORT=3000
   ```

3. Corre la aplicación:
   ```
   npm run dev
   ```

4. Abre `http://localhost:3000` en tu navegador.

## Desplegar en Render (resumen)

1. Subir repo a GitHub.
2. Crear Web Service en Render, conectar repo.
3. Build command: `npm install`
4. Start command: `node server.js`
5. Añadir variables de entorno en Render (PAYPAL_CLIENT_ID, PAYPAL_SECRET, PAYPAL_ENV, JWT_SECRET).

## Seguridad & Legal

- No almacenes números de tarjeta. Use PayPal / Stripe para procesar tarjetas.
- Usa HTTPS en producción.
- Revisar regulación local para operar apuestas con dinero real.
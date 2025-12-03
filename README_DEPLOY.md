## Notas de despliegue rápidas

- Reemplaza variables en Render (o en tu host) según `.env.example`.
- Asegúrate de que `PAYPAL_CLIENT_ID` y `PAYPAL_SECRET` correspondan al entorno (sandbox o live).
- Render detecta `process.env.PORT`; no cambies el puerto a valor fijo en producción.
- Para pruebas de pagos, usa PayPal Sandbox y cuentas de comprador sandbox.
/**
 * server.js
 * Node.js + Express backend (ES modules) with SQLite and PayPal Orders V2 integration.
 * Usage: set environment variables in .env or Render environment:
 *   PAYPAL_ENV (sandbox or live)
 *   PAYPAL_CLIENT_ID
 *   PAYPAL_SECRET
 *   JWT_SECRET
 *   PORT (optional)
 */
import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import fetch from 'node-fetch';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;
const PAYPAL_ENV = process.env.PAYPAL_ENV || 'sandbox';
const PAYPAL_CLIENT_ID = process.env.PAYPAL_CLIENT_ID || '';
const PAYPAL_SECRET = process.env.PAYPAL_SECRET || '';
const JWT_SECRET = process.env.JWT_SECRET || 'cambialo_a_algoseguro';

if (!PAYPAL_CLIENT_ID || !PAYPAL_SECRET) {
  console.warn('Warning: PAYPAL_CLIENT_ID or PAYPAL_SECRET not set. Use sandbox credentials for testing.');
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Initialize SQLite
let db;
(async () => {
  db = await open({
    filename: './database.sqlite',
    driver: sqlite3.Database
  });
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE,
      password_hash TEXT,
      balance_cents INTEGER DEFAULT 0
    );
  `);
})();

// Helpers
function generateToken(user) {
  return jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
}

async function getPayPalAccessToken() {
  const base = PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  const auth = Buffer.from(`${PAYPAL_CLIENT_ID}:${PAYPAL_SECRET}`).toString('base64');
  const res = await fetch(`${base}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: 'grant_type=client_credentials'
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error('PayPal token error: ' + text);
  }
  const data = await res.json();
  return { token: data.access_token, baseUrl: base };
}

// Public config endpoint (frontend uses to load PayPal SDK dynamically)
app.get('/api/config', (req, res) => {
  res.json({ paypalClientId: PAYPAL_CLIENT_ID, paypalEnv: PAYPAL_ENV });
});

// Auth endpoints
app.post('/api/register', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Faltan datos' });
    const hash = await bcrypt.hash(password, 10);
    const result = await db.run('INSERT INTO users (email, password_hash) VALUES (?, ?)', [email, hash]);
    const user = { id: result.lastID, email };
    const token = generateToken(user);
    res.json({ token, user: { id: user.id, email: user.email, balance_cents: 0 } });
  } catch (err) {
    console.error(err);
    if (err.message && err.message.includes('UNIQUE')) return res.status(400).json({ error: 'Email ya registrado' });
    res.status(500).json({ error: 'Error interno' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const userRow = await db.get('SELECT id, email, password_hash, balance_cents FROM users WHERE email = ?', [email]);
    if (!userRow) return res.status(400).json({ error: 'Credenciales inválidas' });
    const ok = await bcrypt.compare(password, userRow.password_hash);
    if (!ok) return res.status(400).json({ error: 'Credenciales inválidas' });
    const token = generateToken(userRow);
    res.json({ token, user: { id: userRow.id, email: userRow.email, balance_cents: userRow.balance_cents } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// Auth middleware
async function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: 'No autorizado' });
  const parts = auth.split(' ');
  if (parts.length !== 2) return res.status(401).json({ error: 'Token inválido' });
  try {
    const payload = jwt.verify(parts[1], JWT_SECRET);
    const user = await db.get('SELECT id, email, balance_cents FROM users WHERE id = ?', [payload.id]);
    if (!user) return res.status(401).json({ error: 'Usuario no encontrado' });
    req.user = user;
    next();
  } catch (err) {
    console.error(err);
    return res.status(401).json({ error: 'Token inválido' });
  }
}

// Create PayPal order
app.post('/api/create-order', authMiddleware, async (req, res) => {
  try {
    const { amount } = req.body;
    if (!amount || amount <= 0) return res.status(400).json({ error: 'Monto inválido' });

    const { token, baseUrl } = await getPayPalAccessToken();

    const body = {
      intent: 'CAPTURE',
      purchase_units: [
        {
          amount: {
            currency_code: 'USD',
            value: Number(amount).toFixed(2)
          }
        }
      ],
      application_context: {
        brand_name: 'Sports Betting',
        user_action: 'PAY_NOW'
      }
    };

    const resp = await fetch(`${baseUrl}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (!resp.ok) {
      const t = await resp.text();
      console.error('PayPal create order failed:', t);
      return res.status(500).json({ error: 'Error creando orden en PayPal' });
    }
    const data = await resp.json();
    res.json({ id: data.id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// Capture order and credit user's balance
app.post('/api/capture-order', authMiddleware, async (req, res) => {
  try {
    const { orderID } = req.body;
    if (!orderID) return res.status(400).json({ error: 'orderID requerido' });

    const { token, baseUrl } = await getPayPalAccessToken();
    const resp = await fetch(`${baseUrl}/v2/checkout/orders/${orderID}/capture`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    });

    const data = await resp.json();
    if (!resp.ok) {
      console.error('Capture failed', data);
      return res.status(500).json({ error: 'Error al capturar orden' });
    }

    let amountValue = 0;
    try {
      if (data.purchase_units && data.purchase_units.length > 0) {
        for (const pu of data.purchase_units) {
          if (pu.payments && pu.payments.captures && pu.payments.captures.length>0) {
            for (const c of pu.payments.captures) {
              const v = parseFloat(c.amount.value);
              if (!isNaN(v)) amountValue += v;
            }
          }
        }
      }
    } catch (err) {
      console.warn('No pude extraer monto exacto de la respuesta PayPal', err);
    }

    if (amountValue === 0) {
      try {
        amountValue = parseFloat(data.purchase_units[0].payments.captures[0].amount.value || '0');
      } catch (e) { amountValue = 0; }
    }

    const cents = Math.round(amountValue * 100);
    await db.run('UPDATE users SET balance_cents = balance_cents + ? WHERE id = ?', [cents, req.user.id]);
    const userUpdated = await db.get('SELECT id, email, balance_cents FROM users WHERE id = ?', [req.user.id]);

    res.json({ ok: true, capture: data, user: userUpdated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// User profile
app.get('/api/me', authMiddleware, async (req, res) => {
  const u = await db.get('SELECT id, email, balance_cents FROM users WHERE id = ?', [req.user.id]);
  res.json({ user: u });
});

// Serve index.html for other routes (SPA-friendly)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
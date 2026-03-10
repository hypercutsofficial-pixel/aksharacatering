/**
 * AKSHARA CATERING — Cloudflare Worker Backend
 * ─────────────────────────────────────────────
 * Routes:
 *   POST /api/chat          → AI conversation (Workers AI / Llama 3.1)
 *   POST /api/booking       → Save booking to D1
 *   POST /api/admin/login   → Verify password, return JWT
 *   GET  /api/admin/bookings         → List all bookings (JWT required)
 *   GET  /api/admin/bookings/:ref    → Single booking (JWT required)
 *   PATCH /api/admin/bookings/:ref   → Update status (JWT required)
 *   DELETE /api/admin/bookings/:ref  → Delete booking (JWT required)
 *   GET  /api/admin/stats            → Dashboard stats (JWT required)
 */

// ─── CORS HEADERS ────────────────────────────────────────────────────────────
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function cors(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS, ...extra },
  });
}

function err(msg, status = 400) {
  return cors({ success: false, error: msg }, status);
}

// ─── JWT (lightweight, no external library) ───────────────────────────────────
async function signJWT(payload, secret) {
  const header  = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body    = btoa(JSON.stringify({ ...payload, iat: Date.now() }));
  const data    = `${header}.${body}`;
  const key     = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sig)));
  return `${data}.${sigB64}`;
}

async function verifyJWT(token, secret) {
  try {
    const [header, body, sig] = token.split('.');
    const data = `${header}.${body}`;
    const key  = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']
    );
    const sigBytes = Uint8Array.from(atob(sig), c => c.charCodeAt(0));
    const valid    = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(data));
    if (!valid) return null;
    const payload = JSON.parse(atob(body));
    // Token valid for 12 hours
    if (Date.now() - payload.iat > 12 * 60 * 60 * 1000) return null;
    return payload;
  } catch { return null; }
}

async function requireAuth(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.replace('Bearer ', '');
  if (!token) return null;
  return await verifyJWT(token, env.JWT_SECRET);
}

// ─── BOOKING REFERENCE GENERATOR ─────────────────────────────────────────────
function generateRef(id) {
  const year = new Date().getFullYear();
  return `AKS-${year}-${String(id).padStart(4, '0')}`;
}

// ─── WHATSAPP NOTIFICATION (Callmebot — free) ─────────────────────────────────
async function notifyWhatsApp(env, booking) {
  try {
    if (!env.CALLMEBOT_PHONE || !env.CALLMEBOT_APIKEY) return;
    const msg = encodeURIComponent(
      `🍽️ *New Booking — ${booking.ref}*\n` +
      `👤 ${booking.name} | 📞 ${booking.phone}\n` +
      `🎉 ${booking.event_type} | 📅 ${booking.event_date}\n` +
      `📍 ${booking.venue}\n` +
      `👥 ${booking.guests} guests | 🍛 ${booking.menu}\n` +
      `💰 ${booking.budget}\n` +
      `📝 ${booking.special || 'None'}\n` +
      `⏰ ${booking.submitted_at}`
    );
    const url = `https://api.callmebot.com/whatsapp.php?phone=${env.CALLMEBOT_PHONE}&text=${msg}&apikey=${env.CALLMEBOT_APIKEY}`;
    await fetch(url);
  } catch (e) {
    console.error('WhatsApp notify failed:', e);
  }
}

// ─── GOOGLE SHEETS SYNC ───────────────────────────────────────────────────────
async function syncToSheets(env, booking) {
  try {
    if (!env.GOOGLE_SHEET_URL) return;
    await fetch(env.GOOGLE_SHEET_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(booking),
    });
  } catch (e) {
    console.error('Sheets sync failed:', e);
  }
}

// ─── AI CONVERSATION (Workers AI — Llama 3.1 8B) ─────────────────────────────
const SYSTEM_PROMPT = `You are Priya, a warm and professional booking assistant for Akshara Catering based in Bidar, Karnataka, India. You speak in clear, friendly Indian English.

Your ONLY job is to collect these 9 booking details from the customer through natural conversation:
1. name — customer's full name
2. phone — 10-digit mobile number
3. event_type — type of event (wedding, birthday, corporate, etc.)
4. event_date — date of the event
5. venue — venue name and city
6. guests — approximate number of guests
7. menu — vegetarian, non-vegetarian, or both
8. budget — budget per plate or total budget
9. special — any special requirements (or "none")

RULES:
- Ask ONE question at a time. Be conversational and warm.
- If a customer gives multiple details at once, extract all of them and only ask about what is still missing.
- If the customer says something unclear, politely ask again.
- Accept Hinglish responses (mix of Hindi and English) — understand them and respond in English.
- When you have ALL 9 fields confirmed, respond ONLY with this exact JSON and nothing else:
  BOOKING_COMPLETE:{"name":"...","phone":"...","event_type":"...","event_date":"...","venue":"...","guests":"...","menu":"...","budget":"...","special":"..."}
- Never make up or assume details the customer has not provided.
- Never discuss anything outside of booking the catering service.
- If asked about pricing, say: "Our team will provide a detailed quote after confirming your booking."
- Keep responses SHORT — 1 to 2 sentences maximum unless confirming final details.`;

async function runAI(env, messages) {
  const response = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
    system: SYSTEM_PROMPT,
    messages,
    max_tokens: 300,
    temperature: 0.4,
    stream: false,
  });
  return response.response || '';
}

// ─── D1 DATABASE HELPERS ──────────────────────────────────────────────────────
async function initDB(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS bookings (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      ref         TEXT    UNIQUE NOT NULL,
      name        TEXT    NOT NULL,
      phone       TEXT    NOT NULL,
      event_type  TEXT,
      event_date  TEXT,
      venue       TEXT,
      guests      TEXT,
      menu        TEXT,
      budget      TEXT,
      special     TEXT,
      status      TEXT    DEFAULT 'New',
      submitted_at TEXT   NOT NULL,
      updated_at  TEXT
    );
  `);
}

// ─── ROUTE HANDLERS ───────────────────────────────────────────────────────────

// POST /api/chat
async function handleChat(request, env) {
  const { messages } = await request.json();
  if (!messages || !Array.isArray(messages)) return err('messages array required');

  const reply = await runAI(env, messages);

  // Check if booking is complete
  if (reply.includes('BOOKING_COMPLETE:')) {
    const jsonStr = reply.split('BOOKING_COMPLETE:')[1].trim();
    try {
      const data = JSON.parse(jsonStr);
      return cors({ type: 'complete', data, reply: null });
    } catch {
      return cors({ type: 'message', reply });
    }
  }

  return cors({ type: 'message', reply });
}

// POST /api/booking
async function handleSaveBooking(request, env) {
  const data = await request.json();
  const required = ['name', 'phone', 'event_type', 'event_date', 'venue', 'guests', 'menu', 'budget'];
  for (const f of required) {
    if (!data[f]) return err(`Missing field: ${f}`);
  }

  await initDB(env.DB);

  const now = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

  // Insert and get the new ID
  const insertResult = await env.DB.prepare(`
    INSERT INTO bookings (ref, name, phone, event_type, event_date, venue, guests, menu, budget, special, status, submitted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New', ?)
  `).bind(
    'TEMP', data.name, data.phone, data.event_type, data.event_date,
    data.venue, data.guests, data.menu, data.budget || 'Not specified',
    data.special || 'None', now
  ).run();

  const newId  = insertResult.meta.last_row_id;
  const ref    = generateRef(newId);

  await env.DB.prepare('UPDATE bookings SET ref = ? WHERE id = ?').bind(ref, newId).run();

  const booking = { ...data, id: newId, ref, submitted_at: now, status: 'New' };

  // Fire notifications (non-blocking)
  env.ctx?.waitUntil(Promise.all([
    notifyWhatsApp(env, booking),
    syncToSheets(env, booking),
  ]));

  return cors({ success: true, ref, message: `Booking confirmed! Your reference is ${ref}.` }, 201);
}

// POST /api/admin/login
async function handleLogin(request, env) {
  const { password } = await request.json();
  if (!password) return err('Password required');
  if (password !== env.ADMIN_PASSWORD) return err('Invalid password', 401);
  const token = await signJWT({ role: 'admin' }, env.JWT_SECRET);
  return cors({ success: true, token });
}

// GET /api/admin/bookings
async function handleListBookings(request, env) {
  const url    = new URL(request.url);
  const search = url.searchParams.get('search') || '';
  const status = url.searchParams.get('status') || '';
  const page   = parseInt(url.searchParams.get('page') || '1');
  const limit  = 20;
  const offset = (page - 1) * limit;

  await initDB(env.DB);

  let where = 'WHERE 1=1';
  const binds = [];

  if (search) {
    where += ' AND (name LIKE ? OR phone LIKE ? OR ref LIKE ? OR event_type LIKE ? OR venue LIKE ?)';
    const s = `%${search}%`;
    binds.push(s, s, s, s, s);
  }
  if (status) {
    where += ' AND status = ?';
    binds.push(status);
  }

  const countRow = await env.DB.prepare(`SELECT COUNT(*) as total FROM bookings ${where}`)
    .bind(...binds).first();
  const total = countRow?.total || 0;

  binds.push(limit, offset);
  const rows = await env.DB.prepare(
    `SELECT * FROM bookings ${where} ORDER BY id DESC LIMIT ? OFFSET ?`
  ).bind(...binds).all();

  return cors({ success: true, bookings: rows.results, total, page, pages: Math.ceil(total / limit) });
}

// GET /api/admin/bookings/:ref
async function handleGetBooking(ref, env) {
  await initDB(env.DB);
  const row = await env.DB.prepare('SELECT * FROM bookings WHERE ref = ?').bind(ref).first();
  if (!row) return err('Booking not found', 404);
  return cors({ success: true, booking: row });
}

// PATCH /api/admin/bookings/:ref
async function handleUpdateBooking(ref, request, env) {
  const { status } = await request.json();
  const validStatuses = ['New', 'Contacted', 'Confirmed', 'Completed', 'Cancelled'];
  if (!validStatuses.includes(status)) return err('Invalid status');

  await initDB(env.DB);
  const now = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  await env.DB.prepare('UPDATE bookings SET status = ?, updated_at = ? WHERE ref = ?')
    .bind(status, now, ref).run();

  return cors({ success: true, message: 'Status updated' });
}

// DELETE /api/admin/bookings/:ref
async function handleDeleteBooking(ref, env) {
  await initDB(env.DB);
  await env.DB.prepare('DELETE FROM bookings WHERE ref = ?').bind(ref).run();
  return cors({ success: true, message: 'Booking deleted' });
}

// GET /api/admin/stats
async function handleStats(env) {
  await initDB(env.DB);

  const today = new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });

  const [total, byStatus, todayCount, guestSum, recentBookings, eventTypes] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) as c FROM bookings').first(),
    env.DB.prepare("SELECT status, COUNT(*) as c FROM bookings GROUP BY status").all(),
    env.DB.prepare("SELECT COUNT(*) as c FROM bookings WHERE submitted_at LIKE ?").bind(`%${today.split('/')[0]}%`).first(),
    env.DB.prepare("SELECT SUM(CAST(REPLACE(REPLACE(guests,',',''),' ','') AS INTEGER)) as s FROM bookings").first(),
    env.DB.prepare('SELECT ref, name, event_type, event_date, guests, status, submitted_at FROM bookings ORDER BY id DESC LIMIT 5').all(),
    env.DB.prepare('SELECT event_type, COUNT(*) as c FROM bookings GROUP BY event_type ORDER BY c DESC LIMIT 5').all(),
  ]);

  return cors({
    success: true,
    stats: {
      total: total?.c || 0,
      today: todayCount?.c || 0,
      totalGuests: guestSum?.s || 0,
      byStatus: byStatus.results,
      recentBookings: recentBookings.results,
      eventTypes: eventTypes.results,
    }
  });
}

// ─── MAIN ROUTER ──────────────────────────────────────────────────────────────
export default {
  async fetch(request, env, ctx) {
    env.ctx = ctx;

    // Preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }

    const url      = new URL(request.url);
    const path     = url.pathname;
    const method   = request.method;

    // ── Public routes (no auth) ──
    if (method === 'POST' && path === '/api/chat')        return handleChat(request, env);
    if (method === 'POST' && path === '/api/booking')     return handleSaveBooking(request, env);
    if (method === 'POST' && path === '/api/admin/login') return handleLogin(request, env);

    // ── Protected routes (JWT required) ──
    const user = await requireAuth(request, env);
    if (!user) return err('Unauthorized — please log in', 401);

    if (method === 'GET'    && path === '/api/admin/stats')    return handleStats(env);
    if (method === 'GET'    && path === '/api/admin/bookings') return handleListBookings(request, env);

    // Booking-level routes with :ref
    const refMatch = path.match(/^\/api\/admin\/bookings\/([A-Z0-9\-]+)$/);
    if (refMatch) {
      const ref = refMatch[1];
      if (method === 'GET')    return handleGetBooking(ref, env);
      if (method === 'PATCH')  return handleUpdateBooking(ref, request, env);
      if (method === 'DELETE') return handleDeleteBooking(ref, env);
    }

    return err('Route not found', 404);
  }
};

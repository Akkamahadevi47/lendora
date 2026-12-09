import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mysql from 'mysql2/promise';
import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCallback);

const app = express();
const port = Number(process.env.PORT || 3000);
const mysqlUrl = process.env.MYSQL_URL;

if (!mysqlUrl) {
  console.error('Missing MYSQL_URL. Copy .env.example to .env and add your MySQL connection string.');
  process.exit(1);
}

const pool = mysql.createPool(mysqlUrl);
app.use(cors());
app.use(express.json({ limit: '8mb' }));
app.use(express.static('.'));
const SESSION_COOKIE = 'lendora_session';
const SESSION_DAYS = 30;
function cookieOptions(maxAge) { return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge }; }
function sessionToken(req) { const value = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1); return value ? decodeURIComponent(value) : ''; }
async function currentUser(req) { const token = sessionToken(req); if (!token) return null; const tokenHash = createHash('sha256').update(token).digest('hex'); const [rows] = await pool.execute('SELECT u.id, u.name, u.email, u.visitor_id AS visitorId FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > CURRENT_TIMESTAMP LIMIT 1', [tokenHash]); return rows[0] || null; }
async function startSession(userId, res) { const token = randomBytes(32).toString('hex'); const tokenHash = createHash('sha256').update(token).digest('hex'); await pool.execute('INSERT INTO auth_sessions (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? DAY))', [userId, tokenHash, SESSION_DAYS]); res.cookie(SESSION_COOKIE, token, cookieOptions(SESSION_DAYS * 86400000)); }

function clean(value, fallback = '') { return typeof value === 'string' ? value.trim() : fallback; }
function numberOrNull(value) { const number = Number(value); return Number.isFinite(number) ? number : null; }
function validVisitor(visitorId) { return typeof visitorId === 'string' && visitorId.length >= 12 && visitorId.length <= 100; }
function validId(value) { return /^\d+$/.test(String(value || '')); }
function haversineKm(lat1, lon1, lat2, lon2) {
  const radius = 6371;
  const radians = degrees => degrees * Math.PI / 180;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return radius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function publicItem(item, requesterLocation) {
  const output = { id: String(item.id), name: item.name, category: item.category, description: item.description, condition: item.item_condition, availability: item.availability, image: item.image || '', ownerName: item.owner_name, locationName: item.location_name, latitude: item.latitude === null ? null : Number(item.latitude), longitude: item.longitude === null ? null : Number(item.longitude), ratePerDay: Number(item.rate_per_day || 0), createdAt: item.created_at };
  if (requesterLocation && Number.isFinite(output.latitude) && Number.isFinite(output.longitude)) output.distanceKm = Number(haversineKm(requesterLocation.lat, requesterLocation.lng, output.latitude, output.longitude).toFixed(2));
  return output;
}
function publicRequest(row, item) {
  return { id: String(row.id), itemId: String(row.item_id), borrowerName: row.borrower_name, borrowerContact: row.borrower_contact, startDate: row.start_date, durationDays: Number(row.duration_days), endDate: row.end_date, ratePerDay: Number(row.rate_per_day || 0), totalAmount: Number(row.total_amount || 0), paymentMethod: row.payment_method, paymentReference: row.payment_reference || '', handoffLocation: row.handoff_location, status: row.status, returned: Boolean(row.returned), createdAt: row.created_at, item: item ? publicItem(item) : null };
}

app.get('/api/health', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true, database: 'mysql' }); } catch (error) { res.status(503).json({ ok: false, message: error.message }); }
});

app.post('/api/auth/signup', async (req, res) => {
  try {
    const name = clean(req.body?.name); const email = clean(req.body?.email).toLowerCase(); const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (name.length < 2 || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 8 || password.length > 128) return res.status(400).json({ message: 'Enter your name, a valid email, and a password of at least 8 characters.' });
    const salt = randomBytes(16); const hash = await scrypt(password, salt, 64);
    const visitorId = randomBytes(24).toString('hex');
    const [result] = await pool.execute('INSERT INTO users (name, email, password_hash, password_salt, visitor_id) VALUES (?, ?, ?, ?, ?)', [name, email, hash.toString('hex'), salt.toString('hex'), visitorId]);
    await startSession(result.insertId, res); res.status(201).json({ user: { id: result.insertId, name, email, visitorId } });
  } catch (error) { if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'An account with this email already exists. Try logging in.' }); res.status(500).json({ message: 'Could not create your account. Please try again.' }); }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const email = clean(req.body?.email).toLowerCase(); const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password || password.length > 128) return res.status(400).json({ message: 'Enter your email and password.' });
    const [rows] = await pool.execute('SELECT id, name, email, visitor_id, password_hash, password_salt FROM users WHERE email = ? LIMIT 1', [email]);
    if (!rows[0]) return res.status(401).json({ message: 'Email or password is incorrect.' });
    const user = rows[0]; const candidate = await scrypt(password, Buffer.from(user.password_salt, 'hex'), 64);
    if (!timingSafeEqual(candidate, Buffer.from(user.password_hash, 'hex'))) return res.status(401).json({ message: 'Email or password is incorrect.' });
    await startSession(user.id, res); res.json({ user: { id: user.id, name: user.name, email: user.email, visitorId: user.visitor_id } });
  } catch { res.status(500).json({ message: 'Could not sign in. Please try again.' }); }
});

app.get('/api/auth/me', async (req, res) => { try { const user = await currentUser(req); if (!user) return res.status(401).json({ message: 'Not signed in.' }); res.json({ user }); } catch { res.status(500).json({ message: 'Could not verify your session.' }); } });
app.post('/api/auth/logout', async (req, res) => { try { const token = sessionToken(req); if (token) await pool.execute('DELETE FROM auth_sessions WHERE token_hash = ?', [createHash('sha256').update(token).digest('hex')]); res.clearCookie(SESSION_COOKIE, cookieOptions(0)); res.json({ ok: true }); } catch { res.status(500).json({ message: 'Could not sign out.' }); } });

app.get('/api/items', async (req, res) => {
  try {
    const values = [];
    const where = [];
    if (req.query.mine === 'true' && validVisitor(req.query.visitorId)) { where.push('owner_visitor_id = ?'); values.push(req.query.visitorId); }
    const category = clean(req.query.category);
    if (category && category !== 'All') { where.push('category = ?'); values.push(category); }
    const search = clean(req.query.search);
    if (search) { where.push('(name LIKE ? OR category LIKE ? OR description LIKE ? OR location_name LIKE ?)'); values.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`); }
    const [rows] = await pool.query(`SELECT * FROM items ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT 200`, values);
    const lat = numberOrNull(req.query.lat); const lng = numberOrNull(req.query.lng); const location = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    const results = rows.map(row => publicItem(row, location));
    if (location) results.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
    res.json(results);
  } catch (error) { res.status(500).json({ message: error.message }); }
});

app.get('/api/items/:id', async (req, res) => {
  try {
    if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid item ID.' });
    const [rows] = await pool.query('SELECT * FROM items WHERE id = ?', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Item not found.' });
    res.json(publicItem(rows[0]));
  } catch (error) { res.status(500).json({ message: error.message }); }
});

app.post('/api/items', async (req, res) => {
  try {
    const body = req.body || {};
    if (!validVisitor(body.visitorId) || !clean(body.name) || !clean(body.category) || !clean(body.description) || !clean(body.ownerName) || !clean(body.ownerContact)) return res.status(400).json({ message: 'Name, contact, item details, and category are required.' });
    const values = [clean(body.name), clean(body.category), clean(body.description), clean(body.condition, 'Good'), clean(body.availability, 'Available now'), clean(body.image), clean(body.ownerName), clean(body.ownerContact), body.visitorId, clean(body.locationName, 'Location not specified'), numberOrNull(body.latitude), numberOrNull(body.longitude), Math.max(0, numberOrNull(body.ratePerDay) || 0)];
    const [result] = await pool.execute('INSERT INTO items (name, category, description, item_condition, availability, image, owner_name, owner_contact, owner_visitor_id, location_name, latitude, longitude, rate_per_day) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', values);
    const [rows] = await pool.query('SELECT * FROM items WHERE id = ?', [result.insertId]);
    res.status(201).json(publicItem(rows[0]));
  } catch (error) { res.status(500).json({ message: error.message }); }
});

app.patch('/api/items/:id', async (req, res) => {
  try {
    if (!validId(req.params.id) || !validVisitor(req.body?.visitorId)) return res.status(400).json({ message: 'Invalid item update.' });
    const [existingRows] = await pool.query('SELECT * FROM items WHERE id = ? AND owner_visitor_id = ?', [req.params.id, req.body.visitorId]);
    if (!existingRows[0]) return res.status(404).json({ message: 'Listing not found for this visitor.' });
    const columns = { name: 'name', category: 'category', description: 'description', condition: 'item_condition', availability: 'availability', image: 'image', ownerName: 'owner_name', ownerContact: 'owner_contact', locationName: 'location_name', latitude: 'latitude', longitude: 'longitude', ratePerDay: 'rate_per_day' };
    const updates = []; const values = [];
    for (const [key, column] of Object.entries(columns)) { if (req.body[key] !== undefined && !(key === 'ownerContact' && !clean(req.body[key]))) { updates.push(`${column} = ?`); values.push(typeof req.body[key] === 'string' ? clean(req.body[key]) : req.body[key]); } }
    if (!updates.length) return res.json(publicItem(existingRows[0]));
    values.push(req.params.id); await pool.execute(`UPDATE items SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, values);
    const [rows] = await pool.query('SELECT * FROM items WHERE id = ?', [req.params.id]);
    res.json(publicItem(rows[0]));
  } catch (error) { res.status(500).json({ message: error.message }); }
});

app.delete('/api/items/:id', async (req, res) => {
  try {
    if (!validId(req.params.id) || !validVisitor(req.query.visitorId)) return res.status(400).json({ message: 'Invalid delete request.' });
    const [result] = await pool.execute('DELETE FROM items WHERE id = ? AND owner_visitor_id = ?', [req.params.id, req.query.visitorId]);
    if (!result.affectedRows) return res.status(404).json({ message: 'Listing not found for this visitor.' });
    await pool.execute('DELETE FROM borrow_requests WHERE item_id = ?', [req.params.id]);
    res.status(204).end();
  } catch (error) { res.status(500).json({ message: error.message }); }
});

app.post('/api/requests', async (req, res) => {
  try {
    const body = req.body || {};
    if (!validId(body.itemId) || !validVisitor(body.visitorId) || !clean(body.borrowerName) || !clean(body.borrowerContact) || !clean(body.startDate) || !numberOrNull(body.durationDays)) return res.status(400).json({ message: 'Borrower name, contact, start date, and duration are required.' });
    const startDate = new Date(body.startDate); if (Number.isNaN(startDate.getTime())) return res.status(400).json({ message: 'Choose a valid start date.' });
    const [itemRows] = await pool.query('SELECT * FROM items WHERE id = ?', [body.itemId]); const item = itemRows[0];
    if (!item) return res.status(404).json({ message: 'Item not found.' });
    if (item.owner_visitor_id === body.visitorId) return res.status(400).json({ message: 'You cannot request your own listing.' });
    const [activeRows] = await pool.query("SELECT id FROM borrow_requests WHERE item_id = ? AND borrower_visitor_id = ? AND status IN ('pending', 'accepted') LIMIT 1", [body.itemId, body.visitorId]);
    if (activeRows[0]) return res.status(409).json({ message: 'You already have an active request for this item.' });
    const durationDays = Math.max(1, Math.min(365, Number(body.durationDays))); const ratePerDay = Math.max(0, Number(item.rate_per_day || 0)); const totalAmount = Number((ratePerDay * durationDays).toFixed(2));
    const values = [body.itemId, item.owner_visitor_id, body.visitorId, clean(body.borrowerName), clean(body.borrowerContact), clean(body.startDate), durationDays, new Date(startDate.getTime() + durationDays * 86400000), ratePerDay, totalAmount, clean(body.paymentMethod, 'No payment'), clean(body.paymentReference), clean(body.handoffLocation, item.location_name), numberOrNull(body.latitude), numberOrNull(body.longitude)];
    const [result] = await pool.execute('INSERT INTO borrow_requests (item_id, owner_visitor_id, borrower_visitor_id, borrower_name, borrower_contact, start_date, duration_days, end_date, rate_per_day, total_amount, payment_method, payment_reference, handoff_location, borrower_latitude, borrower_longitude) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', values);
    const [rows] = await pool.query('SELECT * FROM borrow_requests WHERE id = ?', [result.insertId]);
    res.status(201).json(publicRequest(rows[0], item));
  } catch (error) { res.status(500).json({ message: error.message }); }
});

app.get('/api/requests', async (req, res) => {
  try {
    if (!validVisitor(req.query.visitorId)) return res.status(400).json({ message: 'Visitor ID is required.' });
    const column = req.query.scope === 'incoming' ? 'owner_visitor_id' : 'borrower_visitor_id';
    const [rows] = await pool.query(`SELECT br.*, i.name, i.category, i.description, i.item_condition, i.availability, i.image, i.owner_name, i.location_name, i.latitude, i.longitude, i.rate_per_day FROM borrow_requests br LEFT JOIN items i ON i.id = br.item_id WHERE br.${column} = ? ORDER BY br.created_at DESC LIMIT 200`, [req.query.visitorId]);
    res.json(rows.map(row => publicRequest(row, { id: row.item_id, name: row.name, category: row.category, description: row.description, item_condition: row.item_condition, availability: row.availability, image: row.image, owner_name: row.owner_name, location_name: row.location_name, latitude: row.latitude, longitude: row.longitude, rate_per_day: row.rate_per_day, created_at: row.created_at })));
  } catch (error) { res.status(500).json({ message: error.message }); }
});

app.patch('/api/requests/:id', async (req, res) => {
  try {
    if (!validId(req.params.id) || !validVisitor(req.body?.visitorId)) return res.status(400).json({ message: 'Invalid request update.' });
    const [rows] = await pool.query('SELECT * FROM borrow_requests WHERE id = ? AND (owner_visitor_id = ? OR borrower_visitor_id = ?)', [req.params.id, req.body.visitorId, req.body.visitorId]);
    if (!rows[0]) return res.status(404).json({ message: 'Borrow request not found.' });
    const request = rows[0]; const updates = []; const values = [];
    if (request.owner_visitor_id === req.body.visitorId && ['accepted', 'rejected'].includes(req.body.status)) { updates.push('status = ?'); values.push(req.body.status); }
    if (request.borrower_visitor_id === req.body.visitorId && req.body.returned === true) { updates.push('returned = 1'); }
    if (!updates.length) return res.json(publicRequest(request));
    values.push(req.params.id); await pool.execute(`UPDATE borrow_requests SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, values);
    const [updated] = await pool.query('SELECT * FROM borrow_requests WHERE id = ?', [req.params.id]);
    res.json(publicRequest(updated[0]));
  } catch (error) { res.status(500).json({ message: error.message }); }
});

async function start() {
  await pool.query(`CREATE TABLE IF NOT EXISTS users (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120) NOT NULL, email VARCHAR(254) NOT NULL UNIQUE, password_hash CHAR(128) NOT NULL, password_salt CHAR(32) NOT NULL, visitor_id VARCHAR(100) NOT NULL UNIQUE, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS auth_sessions (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL, token_hash CHAR(64) NOT NULL UNIQUE, expires_at TIMESTAMP NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_auth_sessions_user (user_id), INDEX idx_auth_sessions_expiry (expires_at), CONSTRAINT fk_auth_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS items (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, name VARCHAR(180) NOT NULL, category VARCHAR(80) NOT NULL, description TEXT NOT NULL, item_condition VARCHAR(40) NOT NULL, availability VARCHAR(80) NOT NULL, image MEDIUMTEXT, owner_name VARCHAR(120) NOT NULL, owner_contact VARCHAR(180) NOT NULL, owner_visitor_id VARCHAR(100) NOT NULL, location_name VARCHAR(180) NOT NULL, latitude DECIMAL(10,7) NULL, longitude DECIMAL(10,7) NULL, rate_per_day DECIMAL(10,2) NOT NULL DEFAULT 0, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, INDEX idx_items_owner (owner_visitor_id), INDEX idx_items_category_created (category, created_at))`);
  await pool.query(`CREATE TABLE IF NOT EXISTS borrow_requests (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, item_id BIGINT UNSIGNED NOT NULL, owner_visitor_id VARCHAR(100) NOT NULL, borrower_visitor_id VARCHAR(100) NOT NULL, borrower_name VARCHAR(120) NOT NULL, borrower_contact VARCHAR(180) NOT NULL, start_date DATE NOT NULL, duration_days INT NOT NULL, end_date DATE NOT NULL, rate_per_day DECIMAL(10,2) NOT NULL DEFAULT 0, total_amount DECIMAL(10,2) NOT NULL DEFAULT 0, payment_method VARCHAR(80) NOT NULL, payment_reference VARCHAR(180), handoff_location VARCHAR(180) NOT NULL, borrower_latitude DECIMAL(10,7) NULL, borrower_longitude DECIMAL(10,7) NULL, status ENUM('pending','accepted','rejected') NOT NULL DEFAULT 'pending', returned TINYINT(1) NOT NULL DEFAULT 0, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, INDEX idx_requests_owner (owner_visitor_id, created_at), INDEX idx_requests_borrower (borrower_visitor_id, created_at), CONSTRAINT fk_requests_item FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE)`);
  app.listen(port, '0.0.0.0', () => console.log(`lendora listening on port ${port} using MySQL`));
}
start().catch(error => { console.error('MySQL connection failed:', error); process.exit(1); });

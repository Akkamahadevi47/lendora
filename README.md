# lendora

lendora is a vanilla HTML/CSS/JavaScript community resource-sharing app with a MySQL-backed Express API.

## Accounts and data

Visitors can create an account or sign in with email and password. User profiles are stored in MySQL in `users`; passwords are never stored in plaintext and use Node.js scrypt with a per-account random salt. Successful authentication creates an expiring 30-day session whose random token is stored only as a SHA-256 hash in `auth_sessions` and sent to the browser in an HTTP-only, SameSite=Lax cookie. HTTPS is required in production (`NODE_ENV=production` enables the Secure cookie flag).

Each account receives a stable visitor ID so its listings and borrow requests can be associated across browsers when the user signs in. Existing item and request tables remain compatible with existing anonymous data. The current listing/request API retains legacy visitor-ID compatibility; deploy additional server-side ownership checks before treating those endpoints as a security boundary.

Borrow requests collect a start date, duration in days, borrower contact, payment method/reference, and handoff location. Payment metadata is stored for coordination only; this project does not process or store card numbers. Add a trusted payment provider such as Stripe or Razorpay before taking real payments.

The browser can request geolocation permission. When granted, the app sends latitude/longitude only with item queries and sorts nearby listings by distance. Listing owners can save a location name and coordinates. Location permission is optional and should be explained in your privacy notice before production launch.

## Setup

1. Install Node.js 18+ and MySQL 8+ or a managed MySQL service.
2. Create a database named `lendora`.
3. Copy `.env.example` to `.env` and set `MYSQL_URL`.
4. Install dependencies with `npm install`.
5. Start the app with `npm start`.
6. Open `http://localhost:3000`.

The server creates `users`, `auth_sessions`, `items`, and `borrow_requests` automatically on startup. `schema.sql` contains the equivalent database setup. The server also creates indexes for session expiry, account lookup, owner, borrower, category, and creation time.

## Production notes

Keep `.env` out of Git. Add HTTPS before enabling browser geolocation. The current listing/request API retains visitor-ID compatibility for older clients; enforce authenticated ownership checks in those endpoints before production use or before protecting sensitive transactions. Do not store raw card details. Use a payment processor token/reference instead.

-- One-off: repair free tickets issued before the QR hash was shared.
--
-- Free registration used to store randomBytes(16) as qrHash, while the scanner
-- recomputes HMAC-SHA256(QR_SECRET, attendee id). Those rows can never be
-- scanned.
--
-- What the UPDATE actually does, which is wider than "free rows": it rewrites
-- every attendee row whose stored hash disagrees with the current QR_SECRET.
-- Paid rows already agree and so are left alone — but rows hashed under a
-- previous secret are rewritten too. See note 4.
--
-- NOT RUN by anyone. Read the notes at the bottom before you run it: it needs
-- the pgcrypto extension, and it puts QR_SECRET in the session's SQL, so it
-- lands in the server log and in psql history.
--
-- Usage (psql), with the real secret in place of the placeholder:
--   \set qr_secret 'the-value-of-QR_SECRET'
--   \i backfill-free-qrhash.sql

BEGIN;

-- pgcrypto gives hmac(); without it this script cannot run and the Node
-- fallback at the bottom is the way.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Held as a setting so the secret is written once, not three times.
SELECT set_config('eventful.qr_secret', :'qr_secret', false);

-- The expected hash, written once so the check and the write cannot differ.
CREATE TEMP VIEW expected_qrhash AS
SELECT a.id,
       a."qrHash" AS stored,
       encode(hmac(a.id::text, current_setting('eventful.qr_secret'), 'sha256'), 'hex') AS expected
FROM event_attendee a;

-- What will change, before anything changes.
SELECT count(*) AS rows_to_fix
FROM expected_qrhash
WHERE stored IS DISTINCT FROM expected;

UPDATE event_attendee a
SET "qrHash" = e.expected
FROM expected_qrhash e
WHERE e.id = a.id
  AND e.stored IS DISTINCT FROM e.expected;

-- Must return 0.
SELECT count(*) AS rows_still_wrong
FROM expected_qrhash
WHERE stored IS DISTINCT FROM expected;

COMMIT;

-- Notes
--
-- 1. Feasible in SQL only with pgcrypto. `hmac(data, key, 'sha256')` is a
--    pgcrypto function; on a managed Postgres that does not allow the
--    extension, this script will not run at all. Check first with:
--       SELECT * FROM pg_available_extensions WHERE name = 'pgcrypto';
--
-- 2. It matches Node's crypto.createHmac('sha256', QR_SECRET).update(id)
--    .digest('hex') exactly, because the id is hashed as its text form, which
--    is what Node hashes too. Confirm on one known row before the UPDATE.
--
-- 3. Without pgcrypto, use a short Node script instead: select id and "qrHash"
--    from event_attendee, recompute issueQrHash(id) from
--    backend/src/tickets/ticket-qr.ts, and update the rows that differ. That
--    also keeps the secret out of SQL text and out of the database log, which
--    is the better reason to prefer it.
--
-- 4. Changing QR_SECRET invalidates every ticket already in people's inboxes.
--    This script makes stored hashes agree with the current secret; it cannot
--    repair a QR image that was mailed under a different one.

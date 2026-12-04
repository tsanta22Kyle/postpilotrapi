import pg from 'pg';
import { createHmac } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export async function deliverOne(pool, endpoint, secret, fetcher = fetch) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      'SELECT event_id, version, event_type, subject, email FROM postpilot_identity.outbox WHERE next_attempt_at <= now() ORDER BY next_attempt_at, version FOR UPDATE SKIP LOCKED LIMIT 1',
    );
    if (!result.rowCount) {
      await client.query('COMMIT');
      return false;
    }
    const row = result.rows[0];
    const version = Number(row.version);
    if (!Number.isSafeInteger(version) || version < 1)
      throw new Error('Invalid event version');
    const event = {
      eventId: row.event_id,
      version,
      type: row.event_type,
      subject: row.subject,
    };
    if (row.event_type === 'identity.upsert') event.email = row.email;
    const body = JSON.stringify(event);
    const signature = createHmac('sha256', secret).update(body).digest('hex');
    let ok = false;
    try {
      const response = await fetcher(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-webhook-signature': signature,
        },
        body,
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      });
      ok = response.status === 204;
      if (!ok)
        console.error(
          `Identity relay delivery returned HTTP ${response.status}; event will be retried`,
        );
    } catch {
      console.error(
        'Identity relay network delivery failed; event will be retried',
      );
    }
    if (ok)
      await client.query(
        'DELETE FROM postpilot_identity.outbox WHERE event_id = $1',
        [row.event_id],
      );
    else
      await client.query(
        "UPDATE postpilot_identity.outbox SET attempts = attempts + 1, next_attempt_at = now() + interval '1 minute' WHERE event_id = $1",
        [row.event_id],
      );
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  const {
    IDENTITY_RELAY_DATABASE_URL,
    IDENTITY_RELAY_ENDPOINT,
    SUPABASE_WEBHOOK_SECRET,
  } = process.env;
  if (
    !IDENTITY_RELAY_DATABASE_URL ||
    !IDENTITY_RELAY_ENDPOINT ||
    !SUPABASE_WEBHOOK_SECRET ||
    Buffer.byteLength(SUPABASE_WEBHOOK_SECRET) < 32
  )
    throw new Error(
      'Relay database URL, endpoint and a webhook secret of at least 32 bytes are required',
    );
  const endpoint = new URL(IDENTITY_RELAY_ENDPOINT);
  if (
    endpoint.protocol !== 'https:' &&
    !(
      endpoint.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
    )
  )
    throw new Error('Relay endpoint must use HTTPS');
  const pool = new pg.Pool({
    connectionString: IDENTITY_RELAY_DATABASE_URL,
    max: 1,
  });
  let stopping = false;
  process.on('SIGTERM', () => {
    stopping = true;
  });
  process.on('SIGINT', () => {
    stopping = true;
  });
  try {
    while (!stopping) {
      try {
        if (
          await deliverOne(pool, endpoint.toString(), SUPABASE_WEBHOOK_SECRET)
        )
          continue;
      } catch {
        console.error('Identity relay delivery failed; retrying');
      }
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(() => {
    console.error('Identity relay failed to start');
    process.exitCode = 1;
  });

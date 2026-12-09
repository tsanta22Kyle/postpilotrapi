import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHmac, randomUUID } from 'node:crypto';
import pg from 'pg';
import { deliverOne } from './relay.mjs';

test(
  'outbox persists, signs and retries captured Supabase events',
  { skip: !process.env.IDENTITY_TEST_DATABASE_URL },
  async () => {
    const pool = new pg.Pool({
      connectionString: process.env.IDENTITY_TEST_DATABASE_URL,
    });
    try {
      await pool.query('CREATE SCHEMA IF NOT EXISTS auth');
      await pool.query(
        'CREATE TABLE IF NOT EXISTS auth.users (id uuid primary key, email text)',
      );
      await pool.query(
        await readFile(new URL('./install.sql', import.meta.url), 'utf8'),
      );
      const existing = randomUUID();
      await pool.query('INSERT INTO auth.users (id, email) VALUES ($1, $2)', [
        existing,
        'existing@example.com',
      ]);
      await pool.query(
        'DELETE FROM postpilot_identity.outbox WHERE subject = $1',
        [existing],
      );
      await pool.query('SELECT postpilot_identity.enqueue_existing()');
      assert.equal(
        (
          await pool.query(
            'SELECT count(*)::int AS count FROM postpilot_identity.outbox WHERE subject = $1',
            [existing],
          )
        ).rows[0].count,
        1,
      );
      await pool.query('DELETE FROM auth.users WHERE id = $1', [existing]);
      await pool.query(
        'DELETE FROM postpilot_identity.outbox WHERE subject = $1',
        [existing],
      );
      const id = randomUUID();
      await pool.query('INSERT INTO auth.users (id, email) VALUES ($1, $2)', [
        id,
        'user@example.com',
      ]);
      await pool.query('UPDATE auth.users SET email = $2 WHERE id = $1', [
        id,
        'new@example.com',
      ]);
      await pool.query('DELETE FROM auth.users WHERE id = $1', [id]);
      const rows = await pool.query(
        'SELECT * FROM postpilot_identity.outbox WHERE subject = $1 ORDER BY version',
        [id],
      );
      assert.deepEqual(
        rows.rows.map((row) => row.event_type),
        ['identity.upsert', 'identity.upsert', 'identity.delete'],
      );
      const secret = 'test-secret-with-at-least-32-bytes';
      const failure = async (_url, options) => {
        assert.equal(
          options.headers['x-webhook-signature'],
          createHmac('sha256', secret).update(options.body).digest('hex'),
        );
        return { status: 500 };
      };
      assert.equal(
        await deliverOne(pool, 'https://example.com', secret, failure),
        true,
      );
      assert.equal(
        (
          await pool.query(
            'SELECT count(*)::int AS count FROM postpilot_identity.outbox WHERE subject = $1',
            [id],
          )
        ).rows[0].count,
        3,
      );
      assert.equal(
        (
          await pool.query(
            'SELECT count(*)::int AS count FROM postpilot_identity.outbox WHERE subject = $1 AND attempts = 1',
            [id],
          )
        ).rows[0].count,
        1,
      );
      assert.equal(
        await deliverOne(pool, 'https://example.com', secret, async () => ({
          status: 204,
        })),
        true,
      );
      assert.equal(
        (
          await pool.query(
            'SELECT count(*)::int AS count FROM postpilot_identity.outbox WHERE subject = $1',
            [id],
          )
        ).rows[0].count,
        2,
      );
    } finally {
      await pool.end();
    }
  },
);

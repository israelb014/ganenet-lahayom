// Creates (or resets the password of) the single admin account, directly in the database. There is no API path to become an admin.
// Usage: PEPPER=... node scripts/create-admin.mjs --local|--remote [--phone 05XXXXXXXX]
// Prints the phone and the new random password once. Nothing is written to the repository.
import { webcrypto, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
globalThis.crypto ??= webcrypto;
const { hashPassword } = await import('../src/util.js');

const args = process.argv.slice(2);
const where = args.includes('--remote') ? '--remote' : '--local';
const phone = args.includes('--phone') ? args[args.indexOf('--phone') + 1] : '0500000000';
if (!/^0\d{8,9}$/.test(phone)) throw new Error('bad phone');
if (!process.env.PEPPER) throw new Error('PEPPER env var is required (the same value as the Worker secret)');
const password = process.env.ADMIN_PASSWORD || randomBytes(15).toString('base64url');
const hash = await hashPassword(password, process.env.PEPPER);
const now = Date.now();
const sql = `INSERT INTO users (phone, first_name, last_name, pass_hash, kind, consent_at, created_at) VALUES ('${phone}', 'מנהל', 'המערכת', '${hash}', 'admin', ${now}, ${now})
  ON CONFLICT (phone) DO UPDATE SET pass_hash = excluded.pass_hash, failed_logins = 0, locked_until = 0 WHERE users.kind = 'admin';
DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE kind = 'admin');`;
const dir = mkdtempSync(join(tmpdir(), 'gl-'));
const file = join(dir, 'admin.sql');
writeFileSync(file, sql);
try { execFileSync('npx', ['wrangler', 'd1', 'execute', 'ganenet-lahayom', where, '--yes', '--file', file], { stdio: ['ignore', 'ignore', 'inherit'] }); } finally { rmSync(dir, { recursive: true, force: true }); }
console.log(JSON.stringify({ phone, password }));

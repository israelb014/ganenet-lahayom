// Prepares the LOCAL test environment: dev secrets file, local database schema, local admin account.
import { existsSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
if (!existsSync('.dev.vars')) writeFileSync('.dev.vars', 'PEPPER=dev-pepper-local\n');
execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'ganenet-lahayom', '--local'], { stdio: 'inherit' });
execFileSync('node', ['scripts/create-admin.mjs', '--local'], { stdio: 'inherit', env: { ...process.env, PEPPER: 'dev-pepper-local', ADMIN_PASSWORD: 'admin-local-pass-1' } });

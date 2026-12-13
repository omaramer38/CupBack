import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envTestPath = path.join(serverDir, '.env.test');

const env = { ...process.env };
if (fs.existsSync(envTestPath)) {
  const lines = fs.readFileSync(envTestPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[match[1]] = value;
  }
}

const args = ['--test', 'test/*.test.js', ...process.argv.slice(2)];
const child = spawn(process.execPath, args, {
  cwd: serverDir,
  env,
  stdio: ['inherit', 'pipe', 'pipe'],
});

let stdout = '';
child.stdout.on('data', (chunk) => {
  const text = chunk.toString();
  stdout += text;
  process.stdout.write(chunk);
});
child.stderr.on('data', (chunk) => {
  process.stderr.write(chunk);
});

child.once('exit', (code, signal) => {
  if (signal) {
    process.exit(1);
  }
  const skippedMatch = stdout.match(/^# skipped (\d+)/m);
  const failedMatch = stdout.match(/^# fail (\d+)/m);
  const skippedCount = skippedMatch ? Number(skippedMatch[1]) : 0;
  const failedCount = failedMatch ? Number(failedMatch[1]) : 0;

  if (skippedCount > 0) {
    console.error(`\n[Test Runner Error] ${skippedCount} test(s) were skipped; zero skipped tests are allowed.`);
    process.exit(1);
  }
  if (failedCount > 0 || code !== 0) {
    process.exit(code || 1);
  }
  process.exit(0);
});

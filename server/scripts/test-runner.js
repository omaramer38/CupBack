import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(__dirname, '..');

async function main() {
  console.log('🚀 Launching server in child process...');
  const server = spawn('node', ['index.js'], {
    cwd: serverDir,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  server.stdout.on('data', (d) => process.stdout.write('[Server] ' + d.toString()));
  server.stderr.on('data', (d) => process.stderr.write('[Server Err] ' + d.toString()));

  // Wait for server to boot
  await new Promise(resolve => setTimeout(resolve, 4000));

  try {
    const test = spawn('node', ['scripts/verify-platform.js'], {
      cwd: serverDir,
      stdio: 'inherit'
    });

    const exitCode = await new Promise((resolve) => {
      test.on('exit', (code) => resolve(code));
    });

    if (exitCode !== 0) {
      console.error('❌ Verification test failed with code:', exitCode);
      process.exitCode = exitCode;
    }
  } finally {
    console.log('🛑 Stopping server...');
    server.kill();
  }
}

main().catch(err => {
  console.error('Fatal runner error:', err);
  process.exit(1);
});

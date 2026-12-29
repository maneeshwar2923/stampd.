import { spawn } from 'node:child_process';
import net from 'node:net';

function waitForPort(port, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.createConnection({ port, host: '127.0.0.1' });
      socket.once('connect', () => {
        socket.end();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for port ${port}`));
        } else {
          setTimeout(attempt, 250);
        }
      });
    };
    attempt();
  });
}

async function run() {
  const build = spawn(process.execPath, ['scripts/build-electron.mjs'], {
    stdio: 'inherit',
  });
  await new Promise((resolve, reject) => {
    build.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`build-electron exited ${code}`)),
    );
  });

  const vite = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['vite', '--port', '5173', '--strictPort'],
    { stdio: 'inherit', shell: process.platform === 'win32' },
  );

  await waitForPort(5173);

  const devEnv = { ...process.env, VITE_DEV_SERVER_URL: 'http://127.0.0.1:5173' };
  delete devEnv.ELECTRON_RUN_AS_NODE;

  const electron = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['electron', '.'],
    {
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: devEnv,
    },
  );

  const cleanup = () => {
    vite.kill();
    electron.kill();
    process.exit(0);
  };

  electron.once('exit', cleanup);
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

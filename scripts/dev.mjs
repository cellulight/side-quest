// run the desktop app against the local development server

import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import electron from 'electron';
const server = await createServer();
await server.listen();
const child = spawn(electron, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, SIDEQUEST_DEV_URL: 'http://127.0.0.1:5173' },
});

// shut down the server when the desktop window exits
child.on('exit', async (code) => {
  await server.close();
  process.exit(code || 0);
});
process.on('SIGINT', () => child.kill());

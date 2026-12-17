import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

// TypeScript is noEmit, so Vite can transform modules while the checker runs.
const tsc = new URL('./bin/tsc', import.meta.resolve('typescript/package.json'));
const checker = spawn(process.execPath, [fileURLToPath(tsc), '-b'], { stdio: 'inherit' });
const checked = new Promise((resolve) => {
  checker.once('error', (error) => {
    console.error(error);
    resolve(false);
  });
  checker.once('close', (code) => resolve(code === 0));
});

await build({
  plugins: [{
    name: 'check-before-output',
    async buildEnd(error) {
      if (!await checked && !error) this.error('TypeScript check failed');
    },
  }],
});

import { spawn, type ChildProcess } from 'node:child_process';
import { watch, type FSWatcher } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Dev supervisor (`bun run dev`): nâng cao trải nghiệm phát triển cho sample app.
 * - Build client bundle một lần lúc khởi động (đảm bảo có Vite manifest).
 * - Theo dõi thay đổi trong app/, server/, shared/ và vite.config.ts.
 * - Sửa code phía client (app/**, vite.config.ts) -> tự build lại bundle Vite.
 * - Mọi thay đổi -> tự restart server; trình duyệt tự reload nhờ SSE reconnect
 *   (server/dev-reload.ts), không cần F5 tay.
 * `bun run start` chạy không qua supervisor (không tự restart/build lại) nhưng
 * live-reload vẫn bật mặc định; tắt hẳn bằng VELORA_DEV_RELOAD=0 khi deploy.
 */

const rootDir = resolve(import.meta.dir, '..');
const WATCH_DIRS = ['app', 'server', 'shared'] as const;

let child: ChildProcess | null = null;
let shuttingDown = false;
let expectExit = false;
let restarting = false;
let restartPending = false;
let debounce: ReturnType<typeof setTimeout> | undefined;
let needsBuild = false;

function log(message: string): void {
  console.log(`[dev] ${message}`);
}

function runViteBuild(): Promise<void> {
  return new Promise((resolvePromise) => {
    log('đang build lại client bundle (Vite)...');
    const proc = spawn('bun', ['--bun', '--no-env-file', './node_modules/vite/bin/vite.js', 'build'], {
      cwd: rootDir,
      stdio: 'inherit',
    });
    proc.on('exit', (code) => {
      if (code !== 0) log(`Vite build thất bại (exit ${code}) — sửa lỗi rồi lưu lại để thử tiếp.`);
      resolvePromise();
    });
    proc.on('error', (error) => {
      log(`không chạy được Vite build: ${error.message}`);
      resolvePromise();
    });
  });
}

function spawnServer(): void {
  child = spawn('bun', ['server/app.ts'], {
    cwd: rootDir,
    env: { ...process.env, VELORA_DEV_RELOAD: '1' },
    stdio: 'inherit',
  });
  child.on('exit', (code) => {
    child = null;
    if (shuttingDown || expectExit) {
      expectExit = false;
      return;
    }
    log(`server thoát (exit ${code}) — sẽ tự khởi động lại sau 800ms; sửa file để thử lại.`);
    setTimeout(() => {
      if (!shuttingDown && child === null) spawnServer();
    }, 800);
  });
}

async function restartServer(): Promise<void> {
  if (restarting) {
    restartPending = true;
    return;
  }
  restarting = true;
  try {
    if (child !== null) {
      expectExit = true;
      const exited = new Promise<void>((done) => child?.once('exit', () => done()));
      child.kill('SIGTERM');
      const timeout = new Promise<'timeout'>((done) => setTimeout(() => done('timeout'), 2000));
      if ((await Promise.race([exited.then(() => 'exited' as const), timeout])) === 'timeout') {
        child.kill('SIGKILL');
        await exited;
      }
    }
    if (!shuttingDown) spawnServer();
  } finally {
    restarting = false;
    if (restartPending) {
      restartPending = false;
      void restartServer();
    }
  }
}

function queueChange(relativePath: string): void {
  if (
    relativePath.startsWith('app/')
    || relativePath === 'vite.config.ts'
  ) {
    needsBuild = true;
  }
  if (debounce !== undefined) clearTimeout(debounce);
  debounce = setTimeout(() => {
    void (async () => {
      if (needsBuild) {
        needsBuild = false;
        await runViteBuild();
      }
      log(`phát hiện thay đổi (${relativePath}) — restart server, trình duyệt sẽ tự reload...`);
      await restartServer();
    })();
  }, 250);
}

const watchers: FSWatcher[] = [];
for (const dir of WATCH_DIRS) {
  watchers.push(
    watch(join(rootDir, dir), { recursive: true }, (_event, filename) => {
      if (filename === null || filename === '') return;
      const normalized = filename.replace(/\\/g, '/');
      if (normalized.includes('node_modules/')) return;
      queueChange(`${dir}/${normalized}`);
    }),
  );
}
watchers.push(
  watch(join(rootDir, 'vite.config.ts'), () => queueChange('vite.config.ts')),
);

function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const watcher of watchers) watcher.close();
  child?.kill('SIGTERM');
  log('đã dừng dev server.');
  process.exit(0);
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

log('build client bundle lần đầu...');
await runViteBuild();
if (!shuttingDown) {
  spawnServer();
  log('đang theo dõi app/, server/, shared/, vite.config.ts — sửa code là trình duyệt tự reload.');
}

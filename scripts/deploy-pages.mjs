/**
 * 把构建产物发到 GitHub Pages。
 *
 * 思路：GitHub Pages 只认仓库里的分支目录，所以在 dist 里临时建一个独立仓库，
 * 把文件推成 gh-pages 分支。dist 每次构建都会被清空，这个临时仓库不会留痕。
 *
 * 用法：node scripts/deploy-pages.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const REMOTE = 'https://github.com/careyiowo/cuoti-system.git';
const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');

function run(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    // Windows 下 shell:true 会把带空格的参数直接拆词，这里先把含空格/引号的参数包起来
    const quote = (arg) => {
      const a = String(arg);
      if (!/[\s"']/.test(a)) return a;
      return `"${a.replace(/[\\"]/g, '\\$&')}"`;
    };
    const child = spawn(cmd, args.map(quote), {
      cwd,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} 失败`)),
    );
  });
}

try {
  await fs.access(path.join(dist, 'index.html'));
} catch {
  console.error('dist 里没有 index.html，先跑 npm run build:pages');
  process.exit(1);
}

await run('git', ['init', '-q'], dist);
await run('git', ['checkout', '-q', '-B', 'gh-pages'], dist);
await run('git', ['add', '-A'], dist);
await run(
  'git',
  ['-c', 'user.name=careyiwo', '-c', 'user.email=181227196+careyiowo@users.noreply.github.com', 'commit', '-q', '-m', `deploy ${new Date().toISOString()}`],
  dist,
);
await run('git', ['push', '-f', REMOTE, 'gh-pages:gh-pages'], dist);

console.log('\n已推送 gh-pages 分支');
console.log('站点地址：https://careyiowo.github.io/cuoti-system/');
console.log('首次部署需要在仓库 Settings → Pages 里把 Source 选成 gh-pages 分支');

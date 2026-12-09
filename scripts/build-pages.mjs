/**
 * GitHub Pages 专用构建。
 *
 * 仓库是 careyiowo/cuoti-system，不是 user.github.io，所以站点挂在
 * https://careyiowo.github.io/cuoti-system/ 这个子路径下，
 * 资源和路由都要带 /cuoti-system/ 前缀，否则全是 404。
 *
 * 额外做两件事：
 *   - 复制 index.html 成 404.html：GitHub Pages 找不到文件时返回它，
 *     SPA 的深链接（/practice/run/xxx）刷新才不会白屏
 *   - 写 .nojekyll：不然下划线开头的文件会被 Jekyll 吃掉
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const REPO = 'cuoti-system';
const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: root,
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: { ...process.env, PAGES_BASE: process.env.PAGES_BASE || REPO },
    });
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`vite build 退出码 ${code}`)),
    );
  });
}

await fs.rm(dist, { recursive: true, force: true });
await run('npx', ['vite', 'build']);

await fs.copyFile(path.join(dist, 'index.html'), path.join(dist, '404.html'));
await fs.writeFile(path.join(dist, '.nojekyll'), '');

console.log(`\n构建完成 → ${dist}`);
console.log(`部署后地址：https://careyiowo.github.io/${REPO}/`);
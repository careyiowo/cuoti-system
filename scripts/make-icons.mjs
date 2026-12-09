/**
 * 把 public/app-icon.svg 转成各尺寸 PNG。
 * 手机桌面图标、iOS 主屏图标都只认 PNG，SVG 在 iOS 上会显示成空白方块。
 *
 * 用法：node scripts/make-icons.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const pub = path.join(root, 'public');
const svg = await fs.readFile(path.join(pub, 'app-icon.svg'));
const BG = { r: 0x1f, g: 0x5c, b: 0x4d, alpha: 1 };

async function render(size) {
  return sharp(svg, { density: 384 }).resize(size, size).png().toBuffer();
}

// 普通图标
for (const size of [192, 512]) {
  await fs.writeFile(path.join(pub, `icon-${size}.png`), await render(size));
  console.log(`icon-${size}.png`);
}

// iOS 主屏图标固定 180×180
await fs.writeFile(path.join(pub, 'apple-touch-icon.png'), await render(180));
console.log('apple-touch-icon.png');

// maskable：系统可能把图标裁成圆形/水滴形，内容必须缩进中心 80% 才不会被切掉
const inner = await render(410);
await sharp({
  create: { width: 512, height: 512, channels: 4, background: BG },
})
  .composite([{ input: inner, top: 51, left: 51 }])
  .png()
  .toFile(path.join(pub, 'icon-maskable-512.png'));
console.log('icon-maskable-512.png');
/**
 * 手机尺寸截图，用来在本地核对移动端布局。
 * 用法：node scripts/shot-mobile.mjs [路径] [宽度]
 * 例：node scripts/shot-mobile.mjs / 390
 */
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const route = process.argv[2] || '/';
const width = Number(process.argv[3] || 390);
const base = process.env.SHOT_BASE || 'http://127.0.0.1:27183';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await puppeteer.launch({
  executablePath: edge,
  headless: 'new',
  args: ['--no-sandbox', '--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({ width, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.goto(base + route, { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1200));

const name = route === '/' ? 'home' : route.replace(/\//g, '-').replace(/^-/, '');
const out = path.resolve(import.meta.dirname, '..', `shot-${name}.png`);
await page.screenshot({ path: out, fullPage: false });
console.log(out);
await browser.close();
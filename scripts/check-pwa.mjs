/**
 * 检查线上站点是否满足「可安装」条件。
 * 用法：node scripts/check-pwa.mjs [站点地址]
 */
import puppeteer from 'puppeteer-core';

const url = process.argv[2] || 'https://careyiowo.github.io/cuoti-system/';
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const browser = await puppeteer.launch({ executablePath: edge, headless: 'new' });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.goto(url, { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 3000));

const info = await page.evaluate(async () => {
  const regs = await navigator.serviceWorker.getRegistrations();
  const link = document.querySelector('link[rel=manifest]');
  let man = null;
  let manType = null;
  if (link) {
    const res = await fetch(link.href);
    manType = res.headers.get('content-type');
    man = await res.json().catch(() => null);
  }
  return {
    swCount: regs.length,
    swScope: regs.map((r) => r.scope),
    swActive: regs.map((r) => Boolean(r.active)),
    controlled: Boolean(navigator.serviceWorker.controller),
    manifestHref: link ? link.href : null,
    manifestType: manType,
    name: man?.name,
    startUrl: man?.start_url,
    display: man?.display,
    icons: man?.icons?.map((i) => `${i.sizes}/${i.purpose ?? 'any'}`),
  };
});

console.log(JSON.stringify(info, null, 2));
await browser.close();
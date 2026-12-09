/**
 * 把错题本打成一个能直接装到手机上的 APK。
 *
 * 不依赖 Gradle：javac + d8 + aapt2 + apksigner 一路手工走完，
 * 好处是不用下载几百兆的构建框架，也不需要管理员权限。
 *
 * 关键设计：前端会被压成「单文件 HTML」再塞进 assets。
 * 手机上如果 WebView 只肯好好返回主文档、不肯返回子资源，
 * 内联之后就没有子资源可请求了，白屏这一类问题从根上消失。
 *
 * 用法：node scripts/build-apk.mjs
 * 产物：android/build/cuoti-1.3.apk
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const sdkRoot = process.env.ANDROID_SDK_ROOT || 'C:\\Users\\asnll\\AppData\\Local\\AndroidDev\\sdk';
const jdkHome = process.env.JAVA_HOME || 'C:\\Users\\asnll\\AppData\\Local\\AndroidDev\\jdk-17.0.2';
const buildTools = path.join(sdkRoot, 'build-tools', '34.0.0');
const androidJar = path.join(sdkRoot, 'platforms', 'android-34', 'android.jar');

const VERSION_CODE = '4';
const VERSION_NAME = '1.3';
const APK_NAME = `cuoti-${VERSION_NAME}.apk`;

const appDir = path.join(root, 'android', 'app', 'src', 'main');
const res = path.join(appDir, 'res');
const assets = path.join(appDir, 'assets');
const manifest = path.join(appDir, 'AndroidManifest.xml');
const javaSrc = path.join(appDir, 'java');
const outDir = path.join(root, 'android', 'build');
const genDir = path.join(outDir, 'gen');
const classesDir = path.join(outDir, 'classes');
const dexDir = path.join(outDir, 'dex');
const keystore = path.join(root, 'android', 'cuoti.jks');

function run(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: options.cwd || root,
      stdio: options.quiet ? 'pipe' : 'inherit',
      shell: process.platform === 'win32',
      env: {
        ...process.env,
        ...(options.env || {}),
        JAVA_HOME: jdkHome,
        PATH: `${path.join(jdkHome, 'bin')};${buildTools};${process.env.PATH}`,
      },
    });
    let stderr = '';
    if (child.stderr) child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} 退出码 ${code}\n${stderr.slice(-800)}`)),
    );
  });
}

async function walk(dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

function step(text) {
  console.log(`\n▶ ${text}`);
}

/** 把 dist 的 index.html 压成一个自包含文件：脚本、样式、字体全部内联。 */
async function inlineEverything(dir) {
  const indexPath = path.join(dir, 'index.html');
  let html = await fs.readFile(indexPath, 'utf8');

  const readAsset = (url) => fs.readFile(path.join(dir, url.replace(/^\//, '')));
  const dataUri = async (url, mime) =>
    `data:${mime};base64,${(await readAsset(url)).toString('base64')}`;

  // ① 样式表 → <style>，字体换成 data URI（只保留 woff2，woff/ttf 丢掉省体积）
  const linkRe = /<link[^>]*rel="stylesheet"[^>]*?href="([^"]+)"[^>]*>/g;
  const links = [...html.matchAll(linkRe)];
  for (const match of links) {
    const href = match[1];
    if (!href.startsWith('/assets/')) {
      // 外部 CDN 字体（miaoda.feishu.cn）在离线壳里只会拖慢首屏，直接不要
      html = html.replace(match[0], () => '<!-- 外部样式已移除，离线壳统一用系统字体 -->');
      continue;
    }
    let css = await readAsset(href).then((b) => b.toString('utf8'));
    const srcRe = /src:\s*url\((["']?)(\/assets\/[^"')]+\.woff2)\1\)\s*format\("woff2"\)[^;]*;/g;
    const srcs = [...css.matchAll(srcRe)];
    for (const s of srcs) {
      const uri = await dataUri(s[2], 'font/woff2');
      css = css.replace(s[0], `src:url(${uri}) format("woff2");`);
    }
    html = html.replace(match[0], () => `<style>\n${css}\n</style>`);
  }

  // ② 入口脚本 → 内联 module
  const scriptRe = /<script[^>]*src="([^"]+)"[^>]*><\/script>/g;
  const scripts = [...html.matchAll(scriptRe)];
  for (const match of scripts) {
    const src = match[1];
    if (!src.startsWith('/assets/')) {
      html = html.replace(match[0], () => '');
      continue;
    }
    let code = await readAsset(src).then((b) => b.toString('utf8'));
    // 内联到 <script> 里时，字面量里的 </script 会被提前闭合
    code = code.split('</script').join('<\\/script');
    html = html.replace(match[0], () => `<script type="module">\n${code}\n</script>`);
  }

  // ③ 图标、manifest 之类在壳里用不到（桌面图标来自 res/mipmap），全部去掉
  html = html.replace(/<link[^>]*rel="(?:icon|apple-touch-icon|manifest|preconnect|dns-prefetch)"[^>]*>/g, '');

  // ④ 万一还是白屏，让页面自己把错误画在屏幕顶上，不用连电脑看日志
  const guard = `<script>
(function(){
  function paint(msg){
    try{
      var d=document.createElement('div');
      d.style.cssText='position:fixed;left:0;right:0;top:0;z-index:2147483647;background:#AE3E2D;color:#fff;font:12px/1.5 sans-serif;padding:10px;white-space:pre-wrap;max-height:45vh;overflow:auto';
      d.textContent=msg;
      (document.body||document.documentElement).appendChild(d);
    }catch(e){}
  }
  window.addEventListener('error',function(e){
    paint('脚本错误：'+(e.message||e.error)+'\\n'+(e.filename||'')+':'+(e.lineno||''));
  },true);
  window.addEventListener('unhandledrejection',function(e){
    paint('未处理的异步错误：'+(e.reason&&e.reason.message||e.reason));
  });
  window.__cuotiPaint=paint;
})();
</script>`;
  html = html.replace(/<head>/i, () => `<head>\n${guard}`);

  await fs.writeFile(indexPath, html, 'utf8');

  // ⑤ 只剩 index.html，其它资源都进去了
  for (const entry of await fs.readdir(dir)) {
    if (entry !== 'index.html') {
      await fs.rm(path.join(dir, entry), { recursive: true, force: true });
    }
  }

  const size = (await fs.stat(indexPath)).size;
  console.log(`   单文件 index.html：${(size / 1024 / 1024).toFixed(2)} MB`);
  const leftovers = html.match(/<(?:script[^>]+src|link[^>]+href)=[^>]*>/g);
  if (leftovers) {
    console.log(`   ⚠ 仍有外部引用：${leftovers.slice(0, 5).join(' ')}`);
  }
}

// 0. 检查工具链
for (const p of [path.join(jdkHome, 'bin', 'javac.exe'), path.join(buildTools, 'aapt2.exe'), androidJar]) {
  try {
    await fs.access(p);
  } catch {
    console.error(`缺少工具：${p}`);
    process.exit(1);
  }
}

await fs.rm(outDir, { recursive: true, force: true });
await fs.mkdir(outDir, { recursive: true });

step('构建前端（base = /）');
await fs.rm(path.join(root, 'dist'), { recursive: true, force: true });
await run('npx', ['vite', 'build', '--target', 'es2019'], {
  cwd: root,
  env: { ...process.env, BUILD_STATIC: '1' },
});

step('把前端产物拷进 assets 并压成单文件');
await fs.rm(assets, { recursive: true, force: true });
await fs.mkdir(assets, { recursive: true });
await fs.cp(path.join(root, 'dist'), assets, { recursive: true });
for (const junk of ['.git', '.nojekyll', '404.html']) {
  await fs.rm(path.join(assets, junk), { recursive: true, force: true });
}
await inlineEverything(assets);

step('编译资源');
const compiled = path.join(outDir, 'res.zip');
await run(path.join(buildTools, 'aapt2.exe'), ['compile', '--dir', res, '-o', compiled]);

step('生成未签名 APK');
const unaligned = path.join(outDir, 'app-unaligned.apk');
await fs.mkdir(genDir, { recursive: true });
await run(path.join(buildTools, 'aapt2.exe'), [
  'link',
  '-o', unaligned,
  '-I', androidJar,
  '--manifest', manifest,
  '-A', assets,
  '--java', genDir,
  '--min-sdk-version', '24',
  '--target-sdk-version', '34',
  '--version-code', VERSION_CODE,
  '--version-name', VERSION_NAME,
  compiled,
]);

step('编译 Java');
await fs.mkdir(classesDir, { recursive: true });
const javaFiles = [...(await walk(javaSrc)), ...(await walk(genDir))].filter((f) => f.endsWith('.java'));
await run(path.join(jdkHome, 'bin', 'javac.exe'), [
  '-source', '8',
  '-target', '8',
  '-nowarn',
  // 不能用 -bootclasspath：那样 javac 找不到 LambdaMetafactory，lambda 一律编译失败。
  // 改成普通 classpath 提供 android.jar，lambda 交给 d8 反糖化。
  '-classpath', androidJar,
  '-encoding', 'UTF-8',
  '-d', classesDir,
  ...javaFiles,
]);

step('转成 dex');
const classesJar = path.join(outDir, 'classes.jar');
await run(path.join(jdkHome, 'bin', 'jar.exe'), ['cf', classesJar, '-C', classesDir, '.']);
await fs.mkdir(dexDir, { recursive: true });
await run(path.join(buildTools, 'd8.bat'), [
  '--lib', androidJar,
  '--min-api', '24',
  '--output', dexDir,
  classesJar,
]);

step('把 dex 塞进 APK');
await run(path.join(jdkHome, 'bin', 'jar.exe'), ['uf', unaligned, '-C', dexDir, 'classes.dex']);

step('对齐');
const aligned = path.join(outDir, 'app-aligned.apk');
await run(path.join(buildTools, 'zipalign.exe'), ['-f', '-p', '4', unaligned, aligned]);

step('签名');
try {
  await fs.access(keystore);
} catch {
  await run(path.join(jdkHome, 'bin', 'keytool.exe'), [
    '-genkeypair',
    '-keystore', keystore,
    '-alias', 'cuoti',
    '-keyalg', 'RSA',
    '-keysize', '2048',
    '-validity', '10000',
    '-storepass', 'cuoti2026',
    '-keypass', 'cuoti2026',
    '-dname', 'CN=Cuoti,OU=Personal,O=Cuoti,L=Hengyang,ST=Hunan,C=CN',
  ]);
}
const finalApk = path.join(outDir, APK_NAME);
await run(path.join(buildTools, 'apksigner.bat'), [
  'sign',
  '--ks', keystore,
  '--ks-pass', 'pass:cuoti2026',
  '--key-pass', 'pass:cuoti2026',
  '--min-sdk-version', '24',
  '--out', finalApk,
  aligned,
]);

const stat = await fs.stat(finalApk);
console.log(`\n✅ 打包完成`);
console.log(`   文件：${finalApk}`);
console.log(`   大小：${(stat.size / 1024 / 1024).toFixed(1)} MB`);
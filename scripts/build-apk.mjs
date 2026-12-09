/**
 * 把错题本打成一个能直接装到手机上的 APK。
 *
 * 不依赖 Gradle：javac + d8 + aapt2 + apksigner 一路手工走完，
 * 好处是不用下载几百兆的构建框架，也不需要管理员权限。
 *
 * 用法：node scripts/build-apk.mjs
 * 产物：android/build/cuoti-1.1.apk
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const sdkRoot = process.env.ANDROID_SDK_ROOT || 'C:\\Users\\asnll\\AppData\\Local\\AndroidDev\\sdk';
const jdkHome = process.env.JAVA_HOME || 'C:\\Users\\asnll\\AppData\\Local\\AndroidDev\\jdk-17.0.2';
const buildTools = path.join(sdkRoot, 'build-tools', '34.0.0');
const androidJar = path.join(sdkRoot, 'platforms', 'android-34', 'android.jar');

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
await run('npx', ['vite', 'build'], {
  cwd: root,
  env: { ...process.env, BUILD_STATIC: '1' },
});

step('把前端产物拷进 assets');
await fs.rm(assets, { recursive: true, force: true });
await fs.mkdir(assets, { recursive: true });
await fs.cp(path.join(root, 'dist'), assets, { recursive: true });
for (const junk of ['.git', '.nojekyll', '404.html']) {
  await fs.rm(path.join(assets, junk), { recursive: true, force: true });
}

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
  '--version-code', '1',
  '--version-name', '1.0',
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
const finalApk = path.join(outDir, 'cuoti-1.1.apk');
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
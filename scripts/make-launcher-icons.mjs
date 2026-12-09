import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const res = "android/app/src/main/res";
const svg = await fs.readFile("public/app-icon.svg");
const sizes = { "mipmap-mdpi": 48, "mipmap-hdpi": 72, "mipmap-xhdpi": 96, "mipmap-xxhdpi": 144, "mipmap-xxxhdpi": 192 };
for (const [dir, size] of Object.entries(sizes)) {
  await fs.mkdir(path.join(res, dir), { recursive: true });
  await sharp(svg, { density: 384 }).resize(size, size).png().toFile(path.join(res, dir, "ic_launcher.png"));
}
console.log("图标已生成：" + Object.keys(sizes).join(", "));

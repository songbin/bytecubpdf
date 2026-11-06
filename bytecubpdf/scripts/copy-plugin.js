// 开发环境启动前自动复制 Python 打包产物到 execute 目录
// 与 electron-builder.yml 生产环境的映射保持一致:
//   ../bytecub-plugin/dist/bytecubplugin.exe -> execute/bytecubplugin.exe
const fs = require('fs');
const path = require('path');

const sourcePath = path.resolve(__dirname, '..', '..', 'bytecub-plugin', 'dist', 'bytecubplugin.exe');
const destDir = path.resolve(__dirname, '..', 'execute');
const destPath = path.join(destDir, 'bytecubplugin.exe');

if (!fs.existsSync(sourcePath)) {
  console.warn('[copy-plugin] 未找到 Python 打包产物:', sourcePath);
  console.warn('[copy-plugin] 请先在 bytecub-plugin 目录执行打包(如: pyinstaller bytecubplugin.spec)');
  // 不阻断 dev 启动,保持与之前一致的行为:主进程启动后会自行提示"子程序不存在"
  process.exit(0);
}

const sourceStat = fs.statSync(sourcePath);
if (fs.existsSync(destPath)) {
  const destStat = fs.statSync(destPath);
  // 大小一致且修改时间一致(2秒容差,兼容FAT32的2秒精度)则视为同一产物,跳过复制
  if (
    destStat.size === sourceStat.size &&
    Math.abs(destStat.mtimeMs - sourceStat.mtimeMs) < 2000
  ) {
    console.log('[copy-plugin] 产物未变化,跳过复制:', destPath);
    process.exit(0);
  }
}

fs.mkdirSync(destDir, { recursive: true });
fs.copyFileSync(sourcePath, destPath);
// 以源文件的修改时间作为目标文件时间,保证下次能通过时间戳比对跳过
fs.utimesSync(destPath, sourceStat.atime, sourceStat.mtime);

const sizeMB = (fs.statSync(destPath).size / 1024 / 1024).toFixed(1);
console.log(`[copy-plugin] 已复制: ${sourcePath}`);
console.log(`[copy-plugin] 目标: ${destPath} (${sizeMB} MB)`);

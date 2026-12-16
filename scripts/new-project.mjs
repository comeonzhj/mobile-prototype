#!/usr/bin/env node
/**
 * 生成原型项目骨架。
 *
 *   node scripts/new-project.mjs ./proto-coffee --name "每日咖啡"
 *   node scripts/new-project.mjs ./proto-coffee --name "每日咖啡" --no-placeholder
 *
 * 产出：
 *   <dir>/project.json
 *   <dir>/tokens.css
 *   <dir>/pages/01-home.html   （占位页，正式生成时可覆盖或删除）
 *   <dir>/notes/
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(HERE, '..');

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const target = process.argv[2];
if (!target || target.startsWith('--')) {
  console.error(`
用法：node scripts/new-project.mjs <目标目录> --name "产品名" [--no-placeholder]

  目标目录不存在会自动创建。
  已存在且非空时只补缺失文件，不覆盖已有内容。
`);
  process.exit(1);
}

const dir = path.resolve(target);
const name = arg('--name', path.basename(dir));
const noPlaceholder = process.argv.includes('--no-placeholder');

function ensure(p) {
  fs.mkdirSync(p, { recursive: true });
}

function rel(p) {
  const r = path.relative(process.cwd(), p);
  return r.startsWith('..') ? p : r;
}

function writeIfAbsent(file, content) {
  if (fs.existsSync(file)) {
    console.log(`  跳过（已存在）：${rel(file)}`);
    return false;
  }
  fs.writeFileSync(file, content, 'utf8');
  console.log(`  写入：${rel(file)}`);
  return true;
}

ensure(dir);
ensure(path.join(dir, 'pages'));
ensure(path.join(dir, 'notes'));

const project = {
  name,
  platform: 'ios',
  viewport: { width: 375, height: 812 },
  modules: [{ id: 'main', label: '主导航', summary: '待补充' }],
  pages: [
    {
      id: 'home',
      title: '首页',
      module: 'main',
      file: 'pages/01-home.html',
      entry: true,
      summary: '待补充'
    }
  ]
};

writeIfAbsent(path.join(dir, 'project.json'), JSON.stringify(project, null, 2) + '\n');

const tokensSrc = path.join(SKILL_ROOT, 'references', 'tokens-template.css');
if (fs.existsSync(tokensSrc)) {
  const css = fs.readFileSync(tokensSrc, 'utf8').replace(/· <产品名>/, `· ${name}`);
  writeIfAbsent(path.join(dir, 'tokens.css'), css);
}

if (!noPlaceholder) {
  const placeholder = `<!doctype html>
<html lang="zh-CN" data-proto-state="default">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>首页</title>
<link rel="stylesheet" href="../tokens.css">
<style>
  .stub {
    flex: 1;
    display: grid;
    place-items: center;
    text-align: center;
    padding: 40px;
  }
  .stub h1 { margin: 0 0 8px; font-size: var(--fs-lg); font-weight: 600; }
  .stub p { margin: 0; color: var(--muted); font-size: var(--fs-sm); line-height: 1.7; }
</style>
</head>
<body>

<div class="screen">
  <div class="statusbar">
    <span>9:41</span>
    <span class="icons">
      <svg viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5" width="3" height="7" rx="1"/><rect x="10" y="2.5" width="3" height="9.5" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg>
      <svg viewBox="0 0 26 12" fill="none" stroke="currentColor" stroke-width="1.2"><rect x=".6" y=".6" width="21" height="10.8" rx="3"/><rect x="2.2" y="2.2" width="15" height="7.6" rx="1.8" fill="currentColor" stroke="none"/></svg>
    </span>
  </div>

  <div class="stub">
    <div>
      <h1>${name}</h1>
      <p>这是占位页，按规划替换成真实界面。<br>记得同步更新 proto-meta。</p>
    </div>
  </div>

  <div class="homebar"></div>
</div>

<script type="application/json" id="proto-meta">
{
  "id": "home",
  "title": "首页",
  "module": "main",
  "summary": "待补充",
  "states": [
    {
      "id": "default",
      "label": "默认态",
      "summary": "待补充",
      "enter": "待补充"
    }
  ],
  "regions": []
}
</script>

</body>
</html>
`;
  writeIfAbsent(path.join(dir, 'pages', '01-home.html'), placeholder);
}

console.log(`
骨架就绪：${dir}

下一步：
  1. 按原型规划改 project.json 的 modules / pages
  2. 逐页写 pages/NN-<id>.html，严格按 references/page-contract.md
  3. 启动：node ${rel(path.join(SKILL_ROOT, 'scaffold', 'server.js'))} ${rel(dir)}
`);

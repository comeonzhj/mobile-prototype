# 移动原型工作室

一个 Agent Skill：把需求文档变成可点击的移动端原型，附带能看、能标注、能收集修订意见的本地脚手架。

## 装法

```bash
cp -r prototype-App ~/.workbuddy/skills/mobile-prototype
```

目录名要与 `SKILL.md` frontmatter 里的 `name`（`mobile-prototype`）一致。

装完后在对话里说"帮我做一个 XX 的移动端原型"即可触发。

## 结构

```
SKILL.md                      作业流程
references/
  page-contract.md            页面与脚手架的通信契约
  planning.md                 原型规划模板
  page-authoring.md           单页写作规范与自检清单
  tokens-template.css         视觉规范模板
  revision-loop.md            修订建议处理流程
scaffold/
  server.js                   零依赖 Node 服务（静态托管 + 修订落盘 + SSE）
  public/                     画布前端（原生 HTML/CSS/JS，无框架）
scripts/
  new-project.mjs             生成项目骨架
examples/
  daily-coffee/               完整示例：3 页、6 个状态、可跑
```

## 手动起一个示例

```bash
node scaffold/server.js examples/daily-coffee
```

浏览器打开打印出的地址。左侧选页，右上切"画布"看全貌：**一行一个页面，横向摊开这页的每个状态**，行标题左侧列出这页和别的页面的跳转关系，把鼠标放到某个关系标签上，目标行会整行点亮。右侧看状态和功能标注，点"修订"可以标注元素。

## 修订监听

```bash
node scaffold/server.js --watch examples/daily-coffee --timeout 300
node scaffold/server.js --status examples/daily-coffee
```

## 约束

- 无 npm 依赖，Node 18+ 直接跑
- 原型页零外部资源，断网可用
- 服务只监听 127.0.0.1，不对外暴露

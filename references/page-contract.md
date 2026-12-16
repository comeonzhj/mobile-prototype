# 原型页契约（Page Contract）

脚手架与原型页之间只依赖这个契约。生成原型页时严格遵守，否则状态切换、标注、闪动交互全部失效。

---

## 1. 目录约定

一个原型项目（下称 `PROTO_DIR`）结构固定：

```
PROTO_DIR/
├── project.json            # 项目骨架：页面清单、功能模块、视觉 token 引用
├── tokens.css              # 视觉规范（脚手架与所有页面共用）
├── pages/
│   ├── 01-home.html        # 每个页面一个独立 HTML 文件，文件名 = 序号-页面id
│   ├── 02-search.html
│   └── ...
├── notes/                  # 可选的单页扩展说明（长文本放这里，短标注写页面内）
│   └── home.md
└── revisions/              # 由服务端创建，Agent 读取
    ├── pending/
    └── archive/
```

`project.json`：

```json
{
  "name": "产品名",
  "platform": "ios",
  "viewport": { "width": 375, "height": 812 },
  "modules": [
    { "id": "discover", "label": "内容发现", "summary": "…" }
  ],
  "pages": [
    { "id": "home", "title": "首页", "module": "discover", "file": "pages/01-home.html", "entry": true }
  ]
}
```

- `pages[].file` 相对 `PROTO_DIR`，必须以 `pages/` 开头。
- 有且只有一个 `entry: true`，作为单页视图默认加载页。
- 页面顺序即画布展开顺序，也即导航顺序。

---

## 2. 每个原型页的必备结构

```html
<!doctype html>
<html lang="zh-CN" data-proto-state="default">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <title>首页</title>
  <link rel="stylesheet" href="../tokens.css">
  <style>/* 本页样式，全内联，不引外部资源 */</style>
</head>
<body>
  <!-- 真实界面结构 -->
  <script type="application/json" id="proto-meta">{ …见第 3 节… }</script>
</body>
</html>
```

硬性要求：

1. **零外部依赖**：不引 CDN、不引远程字体、不引外链图片。图标用内联 SVG，图片用渐变/CSS 绘制或内联 data URI。
2. 页面尺寸固定为 viewport（默认 375×812），`body` 不出现横向滚动；内容超出时由内部滚动容器滚动。
3. 必须包含 `<script type="application/json" id="proto-meta">`，且是合法 JSON（不能有注释、不能有尾逗号）。
4. `<html>` 上的 `data-proto-state` 初值必须是 `states` 里某个 `id`，通常是 `default`。
5. 不写 `<script>` 业务逻辑（除非确有必要做页内动效）；状态切换、标注、闪动、导航全部由脚手架注入的 runtime 处理。

---

## 3. `proto-meta` 结构

```json
{
  "id": "home",
  "title": "首页",
  "module": "discover",
  "summary": "用户进入 App 后的内容入口，承担推荐流浏览与搜索发起。",
  "states": [
    {
      "id": "default",
      "label": "默认态",
      "summary": "推荐流有数据",
      "enter": "冷启动进入首页、下拉刷新成功",
      "data": "GET /feed?cursor=0 返回 20 条",
      "events": ["下拉刷新", "上拉加载更多", "点击卡片进入详情"]
    },
    {
      "id": "empty",
      "label": "空态",
      "summary": "推荐流无数据",
      "enter": "新用户首次进入 / 接口返回空列表",
      "data": "GET /feed 返回 []",
      "events": ["点击「去逛逛」跳转分类页"]
    }
  ],
  "regions": [
    {
      "hit": "search",
      "label": "搜索入口",
      "type": "navigation",
      "note": "常驻顶部，点击进入搜索页",
      "nav": "search",
      "rules": ["未登录也可搜索", "输入框只读，点击整行跳转"],
      "states": ["default", "empty"]
    },
    {
      "hit": "card-feed",
      "label": "推荐流卡片",
      "type": "interaction",
      "note": "点击进入内容详情",
      "nav": "detail",
      "rules": ["曝光上报一次", "点击后带 itemId 跳转"],
      "states": ["default"]
    }
  ]
}
```

字段说明：

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` / `title` / `module` / `summary` | 是 | `id` 必须与 `project.json` 中该页 `id` 一致 |
| `states[]` | 是 | 至少一个，`id: "default"` 必须存在 |
| `states[].enter` | 是 | 什么条件/操作进入该状态 |
| `states[].data` | 否 | 该状态对应的数据来源与形态 |
| `states[].events` | 否 | 该状态下可发生的事件 |
| `regions[]` | 是 | 页面上的功能点/可交互区域，至少一个 |
| `regions[].hit` | 是 | 与 DOM 上 `data-hit` 的值一一对应，同页唯一 |
| `regions[].type` | 是 | `navigation` / `interaction` / `input` / `display` / `feedback` |
| `regions[].nav` | 否 | 点击后跳转的页面 `id` |
| `regions[].states` | 否 | 该区域在哪些状态可见，缺省为全部 |

---

## 4. DOM 标记约定

| 属性 | 作用 | 示例 |
|---|---|---|
| `data-hit="<hit>"` | 标记可交互区域，供闪动提示、标注定位、备注联动 | `<div data-hit="search">` |
| `data-nav="<page-id>"` | 点击跳转页面，自动加 `cursor: pointer` | `<button data-nav="detail">` |
| `data-when="<state-id>[,<state-id>]"` | 仅在指定状态显示，其余状态隐藏 | `<div data-when="empty">` |
| `data-hit-label="…"` | 可选，标注时给元素一个可读名字 | `data-hit-label="关闭按钮"` |

要点：

- 一个 `data-hit` 只标在**一个**元素上，标在最外层可点击容器，不要父子重复标。
- `data-when` 元素在非匹配状态下由 runtime 设为 `display:none`，不要自己在 CSS 里写死 `display`，避免冲突；需要动画时用 `opacity` / `transform`。
- 静态展示型内容（标题、正文、图表）不标 `data-hit`，它们是"不可交互区域"，点击时触发闪动提示。

---

## 5. 运行时行为（脚手架注入，生成时无需实现）

runtime 在每个原型页加载后注入，提供：

1. **状态切换**：`__proto.setState(id)`；同时给 `<html>` 写 `data-proto-state`、给 `document.body` 派发 `proto:statechange` 事件（`detail: { id }`）。
2. **`data-when` 显隐**：按当前状态自动切换。
3. **导航**：点击 `[data-nav]` 上报 `navigate` 事件，由脚手架切换页面。
4. **闪动提示**：点击非 `[data-hit]`、非表单、非 `[data-nav]` 的区域时，所有 `[data-hit]` 加 `.proto-flash`（600ms 后移除），提示"这里才是可操作的地方"。
5. **备注联动**：脚手架高亮某个 region 时，给对应 `[data-hit]` 加 `.proto-focus`。
6. **标注模式**：开启后拦截点击，计算元素稳定选择器，上报给脚手架。
7. **画布初始状态锁定**：URL 带 `?__s=<state-id>` 时，runtime 用它作为初始状态，忽略 `<html data-proto-state>`。脚手架的画布矩阵靠这个参数，让同一页面的多个状态各占一格、互不干扰地并排渲染。

生成页面时可以放心使用 `.proto-flash` / `.proto-focus` 的效果，但不要自己定义同名类。

页面不需要关心 `?__s`，也不需要写任何分支逻辑——它只影响初始状态，其余行为完全一致。

---

## 6. 稳定选择器格式（标注用，供 Agent 定位元素）

脚手架为被标注元素生成：

```
[data-hit="search"]        ← 命中 data-hit 时优先用这个
#id                        ← 有 id 时
body > div:nth-child(2) > button:nth-child(1)   ← 兜底路径
```

同时上报 `outerHTML` 摘要（截断 300 字符）与文本内容（截断 80 字符），Agent 修改原型时优先按 `data-hit` 定位，失败再用路径。

---

## 7. 修订数据格式（服务端落盘）

`revisions/pending/<batchId>.json`：

```json
{
  "batchId": "rev-1733812345678",
  "createdAt": "2026-12-09T15:52:36.000Z",
  "project": "产品名",
  "items": [
    {
      "pageId": "home",
      "pageTitle": "首页",
      "state": "default",
      "selector": "[data-hit=\"search\"]",
      "hit": "search",
      "label": "搜索入口",
      "text": "搜索",
      "outerHTML": "<div class=\"search-bar\" data-hit=\"search\">…</div>",
      "rect": { "x": 24, "y": 88, "w": 327, "h": 40 },
      "comment": "搜索框应该常驻在导航栏里，不要随内容滚动",
      "kind": "change",
      "status": "pending",
      "createdAt": "2026-12-09T15:52:30.000Z"
    }
  ]
}
```

`kind` 取值：`change`（修改）/ `remove`（删除）/ `add`（新增）/ `question`（提问）。

Agent 处理完一批后，把文件从 `pending/` 移到 `archive/`，并在同名前缀写 `archive/<batchId>.result.json` 记录处理结论。

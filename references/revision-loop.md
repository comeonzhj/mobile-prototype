# 修订闭环

用户在脚手架的「修订」模式里点元素、写建议，提交后落到磁盘。你要做的是读到它、判断、改页面、回话。

## 数据在哪

```
<项目目录>/revisions/pending/20261209-155844-rev-1796803124739.json
```

文件名 = `<时间戳>-<batchId>.json`。一个文件是一批，包含用户一次提交的全部建议。字段含义见 `page-contract.md` 第 7 节。

## 怎么拿到

三种方式，按场景选：

**1. 用户说"我提交了"** —— 直接读目录：

```bash
node <skill-dir>/scaffold/server.js --status <项目目录>
```

输出每条建议的页面、元素、意见，够你决定怎么改。要看完整字段（选择器、outerHTML、rect）就再读具体文件。

**2. 你想主动等** —— 长轮询：

```bash
node <skill-dir>/scaffold/server.js --watch <项目目录> --timeout 600
```

有提交立刻打印完整 JSON 并退出 0；600 秒内没有新提交退出 2；目录里已有待处理批次时立即打印并退出 0。

**3. 服务在跑，想加实时监听** —— 订阅 SSE：

```bash
curl -N http://127.0.0.1:<port>/api/events
```

`event: revision` 的 data 就是整批 JSON。适合一边改一边看用户新提交的场景。

不要用 `fs.watch` 之类的自研监听，`--watch` 已经够用，行为可预期。

## 怎么改

### 先分类

对每条建议判断归属：

| 类型 | 处理 |
|---|---|
| 视觉（间距、颜色、圆角、层级） | 改对应页面的 `<style>`，必要时改 `tokens.css` |
| 交互（点击行为、状态切换、动效） | 改 DOM 标记与 `data-*`，或补 `data-when` 状态 |
| 文案 | 直接改文本，同步更新 `regions[].label/note` |
| 结构（增删区块、拆页、合并页） | 改 HTML，同步更新 `project.json` 的 pages |
| 备注（标注写得不准） | 只改 `proto-meta` 的 `regions` |
| 后端逻辑、性能、真实数据 | 不改，在回复里说明"属于实现层，原型不体现" |

用户可能一条建议里混了两类，拆开处理。

### 定位元素

按这个优先级找：

1. `hit` 字段 → 搜 `data-hit="<hit>"`
2. `selector` → `[data-hit="..."]` 或 `#id` 或 nth-child 路径
3. `outerHTML` → 特征串匹配（比如 `class="searchbar"`）
4. `rect` + `pageId` → 兜底，按坐标找大致区域

改了元素的 `data-hit` 名字，记得同步改 `regions[].hit`，否则右侧面板会空。

### 改完自检

- 该页所有状态重新过一遍，改动能在这个状态的渲染下正常工作
- 新增的 `data-hit` 已登记到 `regions`
- 新增的 `data-nav` 目标页存在
- 如果改了 `tokens.css`，其他页面没被破坏

## 改完怎么回话

结构固定，不要写成散文：

```
读了 N 条修订，处理如下：

✅ 已改
· 首页 · 搜索框 —— 固定到导航栏，不随内容滚动
· 商品详情 · 加购按钮 —— 价格改为按规格与数量实时计算

⚠️ 未改
· 购物车 · 结算按钮 —— 建议"接入微信支付"，属于实现层，原型只到提交订单

🔍 需要你确认
· 首页 · 推荐流 —— 建议"改成双列瀑布流"，会连带影响详情页入口顺序，确认要改我再动

刷新浏览器即可看到（页面不缓存）。
```

## 归档

改完必须归档，否则下次 `--status` 还会看到旧建议：

```bash
mv <项目目录>/revisions/pending/<file>.json <项目目录>/revisions/archive/
```

同时写 `<项目目录>/revisions/archive/<batchId>.result.json`：

```json
{
  "batchId": "rev-1796803124739",
  "handledAt": "2026-12-09T16:20:00.000Z",
  "items": [
    { "selector": "[data-hit=\"search\"]", "comment": "搜索框应该常驻…", "result": "changed", "detail": "改为 sticky 定位，移出滚动容器" },
    { "selector": "[data-hit=\"pay\"]", "comment": "接入微信支付", "result": "skipped", "detail": "实现层，原型不体现" }
  ]
}
```

`result` 用 `changed` / `skipped` / `rejected` / `question`。

## 边界

- 不要一次改完所有建议再不回复。超过 8 条时分两轮，每轮给一次对照。
- 用户说"全部按我说的改"也别盲从：会破坏其他页面的改动要先说清楚代价。
- 建议之间互相矛盾时，指出冲突让用户裁决，不要自己选一个。
- 修订改的是**原型**，不是需求文档。需求本身有问题，指出来，改 `prototype-plan.md`，再改页面。

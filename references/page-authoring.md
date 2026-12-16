# 单页写作规范

## 骨架

```html
<!doctype html>
<html lang="zh-CN" data-proto-state="default">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>首页</title>
<link rel="stylesheet" href="../tokens.css">
<style>
  /* 本页所有样式写在这里，只用 tokens.css 里的变量 */
</style>
</head>
<body>
  <div class="screen"> … </div>
  <script type="application/json" id="proto-meta">{ … }</script>
</body>
</html>
```

`.screen` 固定 375×812、`overflow:hidden`、`display:flex; flex-direction:column`。中间内容区 `flex:1; overflow-y:auto`，其余部分不滚动。

## 标准布局层

按顺序叠，不是每页都要全有：

```
statusbar      高 54px，左侧 9:41，右侧信号/电池（内联 SVG）
navbar         高 44–48px，返回 + 标题 + 右侧操作
content        可滚动区
tabbar         高 78px，仅一级页面有
homebar        底部指示条，绝对定位
```

`statusbar` 和 `homebar` 每页都要有，直接用 tokens 里的高度变量。它们是真机感的来源，省掉会让原型看起来像网页。

## 零依赖的视觉素材

没有图片素材，用这些替代，效果足够：

| 需求 | 做法 |
|---|---|
| 商品图 | 径向渐变圆形 + `box-shadow` 内描边，模拟俯拍咖啡杯/盘子 |
| 头像 | 线性渐变的圆形 |
| 图标 | 内联 SVG，`stroke-width:1.6~1.8`，`fill:none`，24×24 viewBox |
| 插画/空态 | 圆形浅色底 + 一个居中线性 SVG |
| 图片占位 | 斜向渐变 + 半透明几何形状 |
| 阴影 | `0 14px 40px -12px rgba(28,25,23,.22)`，不要大面积实心阴影 |

不要用 emoji 当图标。不要用 `https://` 开头的任何资源。

## 状态写法

```html
<!-- 只在 default 显示 -->
<div data-when="default">…</div>

<!-- 只在 empty 显示 -->
<div data-when="empty">…</div>

<!-- 多个状态共用 -->
<div data-when="default,soldout">…</div>
```

注意：

- `data-when` 由 runtime 控制 `display`，页面 CSS 里不要给这些元素写 `display`，否则被覆盖。要动效改 `opacity` / `transform`。
- 同一块内容在多个状态间共享时，放在 `data-when` 外面；只在某个状态出现的东西才包进去。
- 状态之间切换时，滚动位置不会重置。如果切态后内容高度差异大，在页面里给滚动容器一个稳定的最小高度。

## 标记粒度

**`data-hit` 标在最外层可点容器**，不要父子都标。

```html
<!-- 对 -->
<div class="card" data-hit="card-1" data-nav="detail"> … </div>

<!-- 错：父子都标，闪动时两个框重叠 -->
<div class="card" data-hit="card-1" data-nav="detail">
  <div class="thumb" data-hit="card-1-thumb"></div>
</div>
```

一行里有两个独立操作时，拆成两个兄弟节点，不要嵌套：

```html
<div class="row">
  <div class="body" data-hit="row-open" data-nav="detail">…</div>
  <button class="qty-btn" data-hit="row-plus">+</button>
</div>
```

## 备注（regions）怎么写

这是原型给设计和前端看的地方，决定这份原型有没有用。

`note` 写**这个元素是什么、点了会怎样**，一句话。

`rules` 写**实现时必须知道的约束**：校验规则、边界值、联动、权限、失败处理、数据来源。不写"点击跳转"这种从界面就能看出来的东西。

对比：

```json
// 没用
{ "hit": "add-cart", "label": "加购", "note": "点击加购", "rules": ["点击后加入购物车"] }

// 有用
{ "hit": "add-cart", "label": "加入购物车", "note": "唯一主操作，点击写入本地购物车并弹轻提示，不跳页",
  "rules": ["未选必选规格时按钮置灰", "成功后按钮文案 600ms 内变为「已加入」", "库存不足时弹窗提示并刷新库存", "价格跟随规格与数量实时计算"] }
```

`type` 取值按元素性质选：跳页用 `navigation`，页内操作 `interaction`，输入控件 `input`，纯展示 `display`，提示/弹窗/Toast `feedback`。

`states` 只在区域不常驻时写。按钮在全状态下都在就不写；空态里才出现的"去逛逛"要写 `["empty"]`。

## 页面元信息

`summary` 一句话说清这页在整个产品里的位置，不要复述标题。

`states[].enter` 写**什么条件或操作会进入这个状态**，这是研发最容易漏的部分。

`states[].data` 写该状态对应的数据来源与形态（接口 + 关键字段），一句话。

`states[].events` 列该状态下可发生的事件，用短词，不超过 5 个。

## 自检清单

每写完一页，对照检查：

- [ ] 文件命名 `NN-页面id.html`，与 `project.json` 的 `file` 完全一致
- [ ] `<html data-proto-state="default">` 且 `default` 在 `states` 里存在
- [ ] `proto-meta` 是合法 JSON，`id` 与 `project.json` 一致
- [ ] 每个 `data-hit` 都在 `regions` 里有对应条目，每个 `regions[].hit` 都能在 DOM 里找到
- [ ] 每个 `data-nav` 指向的页面 id 在 `project.json` 里存在
- [ ] 页面里没有 `http://` / `https://` 外链资源
- [ ] 375 宽下没有横向滚动，没有元素溢出屏幕
- [ ] 每个状态单独看一遍：不是空白、不是残缺、关键操作都在
- [ ] `statusbar` 和 `homebar` 存在
- [ ] 点击页面上不作为操作的地方，有可交互区域闪动提示（依赖 `data-hit` 标注齐全）

## 常见错误

| 现象 | 原因 |
|---|---|
| 切状态后一片空白 | `data-when` 名字和 `states[].id` 对不上 |
| 空态和默认态同时显示 | 默认态那块的容器忘了包 `data-when="default"` |
| 标注点不到某个元素 | 元素没标 `data-hit`，标注会落到父级路径上 |
| 右侧面板没有功能列表 | `proto-meta` JSON 语法错（尾逗号、注释），控制台会打印解析失败 |
| 点击后闪动所有区域却没跳转 | 用了 `data-hit` 但没加 `data-nav` |
| 手机壳里出现双滚动条 | `body` 没设 `overflow:hidden`，或内容区没自己 `overflow-y:auto` |

## 多页一致性

同一类元素在所有页面必须长得一样：导航栏高度、返回按钮样式、卡片圆角、按钮主色、间距。改动某类元素的样式时，回到其他页面对齐，否则拼起来像两个人做的。

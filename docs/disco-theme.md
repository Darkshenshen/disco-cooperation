# Disco theme adaptation

The native panel uses the user-selected `disco-elysium-ui` system's **nocturne** palette, compact layout and host-controlled light/dark theme. Source is the local export whose README identifies `Darkshenshen/disco-elysium-ui-skill`, at `C:/Users/shenshengyi/Documents/Codex/2026-12-03/wo-z/outputs/disco-elysium-ui`.

The two palettes now copy source **1.0.2** `tokens.json` values unchanged, including the corrected nocturne light ink/muted/accent/line colors. Backgrounds are muted paper or plum-black; narrative text uses Georgia/Chinese serif fallbacks; controls retain system sans-serif. Only the two retained structural paper SVGs are copied unchanged under `ui/textures` and inlined by the offline build. These are opaque images: light uses `multiply`, dark uses `soft-light` on body, Graph and dialog backgrounds. No opacity reduction or transparent-overlay interpretation is applied. Source portraits are not tinted, cropped or filtered.

The dialogue transcript uses voice labels and serif previews separated by fine rules; each record opens its full text through a labeled detail action. Factual lifecycle/status entries use smaller system notes, rather than pretending to be spoken dialogue. Members and Graph share the same portrait source. Portrait containers keep 720:1000 proportions. Rectangular controls retain visible keyboard focus; current control sizes and typography are specified in the 1.3.0 section below. Long words and Chinese text wrap within the native panel.

CSS follows `data-theme` supplied by the MCP host, with system preference as the startup fallback. There is no external font request, independent theme script, persistent animation or page overflow clipping. Reduced-motion preference disables transitions and entrance effects. The existing interaction code and product wording remain owned by the UI module.

`tests/theme-contrast.test.mjs` computes WCAG luminance contrast for both actual CSS palettes: body/muted/accent text on both paper and surface, primary action labels, and necessary control boundaries. It additionally checks source 1.0.2's conservative light texture RGB minima `[180,171,156]` after multiply: the lowest nocturne text ratio is 4.633:1 and the lowest necessary boundary ratio is 3.110:1. Dark texture channels remain below neutral gray, so soft-light darkens the base; plain-background checks conservatively bound contrast for light foregrounds. Hash checks tie these assumptions to the exact texture bytes. Native rendering and responsive visual checks remain part of root's final acceptance.

Retained source assets:

| File | Bytes | SHA256 |
|---|---:|---|
| paper-light.svg | 77252 | a955f1fd095d8d0ca4f68c3661a5d6c797a78c6b2c38f15f64d57fbb9b252e37 |
| paper-dark.svg | 77240 | bc3bff4e9f0b163dd185b4d4376995dc854d7313b3a4ab86f2a35cadccdc99e0 |

The previous footer portrait-credit styles were removed when attribution moved into the copyright dialog. Existing text-button styles keep that entry accessible without displaying a permanent credit block.

## 当前设计：紧凑档案版（1.3.0）

本节是当前实现依据。保留 Disco 原画、nocturne 配色和纸张纹理，参考艺术设定集的人物研究页与地图边注组织信息。图形采用有编号的矩形肖像档案卡，已替代 1.2.0 蜂巢；不要依据后面的历史说明恢复蜂巢或团队切换下拉框。

### 标题、正文和控件

- Teammode 标题在桌面为 **18px**，窄栏为 **16px**。标题栏组合品牌、当前对话名称及刷新按钮；当前对话名称可以省略显示，但不会重新引入跨对话团队选择。
- 对话列表和消息预览为 **13px**，保留作者、接收者、顺序及时间层级。长对话最多显示五行，通过明确的「查看详情」按钮读取全文。
- 完整详情正文保留 **14px**、约 1.7 倍行高，供长文连续阅读；紧凑列表与完整阅读界面承担不同任务，不要求把详情机械缩到 13px。
- 桌面常规控件最小高度为 **36px**，粗指针设备提高至 **44px**。缩短标题栏、过滤区、工作流和回放区的留白，同时保留键盘焦点、原生控件语义和全部操作入口。

### 记录层级

真实成员消息继续使用头像与正文。团队创建、成员加入、连接和状态登记等生命周期记录使用 `.system-hint`：低对比度的单行「— 中文摘要 —」，没有卡片底色或大片边框。摘要过长时单行省略，整行按钮可通过鼠标或键盘打开原始记录详情，原始文本不被摘要覆盖。

进展、分派和验证等其他非对话记录使用 `.system-note.compact-note` 的小字、紧凑间距与细边线。阻塞记录额外使用 `.is-blocker` 的强调边线和标题，确保需要关注的信息仍然可辨。不能把系统状态伪装成成员发言。

### 肖像档案关系图

保留 `swarm-*` 类名作为渲染接口，类名不表示仍采用蜂巢。矩形档案卡为 220×108 图形单位，包含完整比例肖像、页码、名称、文字状态、最近记录和成员标识。`swarm-cell-index`、`swarm-cell-rule`、`swarm-cell-identifier` 分别承担编号、细分隔线与身份信息。

图区域宽度不足 560px 时单列，较宽时采用错位双列。SVG 宽度随容器变化，最大 660px 并居中，防止桌面把卡片小字无限放大；没有固定最大高度。连线经卡面外侧和列间留白路由。只有已记录的定向消息形成关系，箭头、计数和下方可访问的详情列表保留；不得补造通信。

位置与消息动效只响应真实新增记录或回放步进，没有循环装饰动画。减少动态效果偏好继续禁用过渡和进入效果。原画不裁切、不染色、不加滤镜。

### 验证证据及其边界

浏览器 fixture 使用合成记录、真实 MCP 服务与独立 iframe，在宿主给予的宽度内检验布局。360/720/1100 宽度、两个对话面板、四个标签页共 24 项检查没有文档横向溢出；计算字号为窄栏 16px／桌面 18px 标题及 13px 对话。原始指标保存在本次工作目录的 `work/isolation-fixture/layout-metrics.json`。相关主题对比度和对话测试通过；深浅主题、长文、单行提示及双向通信的综合视觉验收由主协调者按最终构建检查。

**浏览器验证不等于 Codex 原生侧栏显示验证。** fixture 可证明浏览器中的布局、交互和协议行为；构建、安装、工具调用成功或服务返回资源，只能证明对应步骤。声称原生界面已显示当前版本，还必须观察 Codex 实际面板及其版本对应的可见内容。宿主控制最终面板宽度，CSS 不强制扩大宿主，也不以隐藏页面横向溢出掩盖问题。

## 历史说明：Swarm composition（1.2.0，已被上节替代）

以下保留当时的设计沿革，不作为当前规范。其团队选择器、蜂巢布局和早期字号／间距已经被 1.2.1 对话隔离与 1.3.0 档案版更新。

The provided Antigravity screenshots guide information hierarchy while Disco colors, paper and original portraits remain. The app fills the width granted by the native host, with 720px as the primary composition and responsive layouts at 360px and 1100px; CSS never forces the host wider with a minimum width or hidden overflow. A compact toolbar combines brand, team selector and refresh. Four tabs lead to Overview, dialogue Board, compact member roster and the graph.

Overview uses goal, recorded completion details, expandable member workstreams, coordinator summary and a horizontal portrait selector. Desktop workstreams can use two columns above 900px; narrow layouts stay single-column. Only the portrait selector has its own horizontal scroll. Compact Board rows keep author/recipient together and sequence/time on the right, with an explicit full-detail action for truncated previews. Member rows put identity, role and recent-message context together; coordinator stays first.

Motion is finite and evidence-driven: a 180ms tab entrance, 260ms new-event/new-member entrance and one 900ms recent-activity emphasis. The UI applies these classes only to actual new records or tab changes, never every poll. Reduced-motion disables them. No looping decorative activity implies agents are working.

The Graph uses responsive SVG honeycomb cells with original portraits, visible keyboard focus, text status and distinct historical/blocked outlines. Its renderer owns evidence-triggered position and message motion; CSS provides no repeating graph animation. The SVG has no fixed maximum height, allowing larger layouts to retain their geometry within the available host width. The edge detail list remains available below the visualization.

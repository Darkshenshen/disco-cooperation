# Disco theme adaptation

## Disco Cooperation 1.0.6：收紧头像外侧留白

2026-12-09：阅读框左边距改为 `clamp(40px, 7vw, 56px)`，窄栏固定 40px。宽栏不再产生随窗口持续扩大的空景物带；头像中心仍落在阅读框左边缘，头像与正文间距统一为 14px。头像维持宽栏 64px、窄栏 52px，固定天际线、半透明阅读层和独立滚动结构保持不变。

## Disco Cooperation 1.0.5：统一主菜单天际线

2026-12-08：按照用户提供的壁纸及“不要选择场景”的补充，去掉场景工具栏、选择状态和偏好读写。浅深主题均使用同一张天际线，场景依旧固定且不重复，消息独立滚动。保留完整 3840×2160 构图的网页 JPEG，通过 CSS cover 和 54% 水平定位适应窗口。头像中心跟随墨窗左边缘，距舞台左侧至少 8px；宽栏不再把头像留在最外缘。以下多场景说明为历史记录。

## Disco Cooperation 1.0.4：固定场景与独立滚动

2026-12-07：看板分为固定场景、固定半透明墨窗、滚动消息三层。`cover / no-repeat` 只铺一张场景；可视区域随宿主高度调整，消息长度不受此限制。原有大肖像、三行展开、本会话记录和原生聊天入口保留。

复用来源 UI 包 1.0.3 的四张完整素材：马丁内斯、海岸浮冰、港口高处、废弃室内。场景选择按工作区和主聊天保存，同一聊天内的成员换代共享这一外观偏好，其他聊天不串用；无定时轮播。宿主禁用本地存储时仍在当前面板内记住选择。自动刷新保留阅读位置，加载较早记录维持原有阅读位置，停留底部时跟随新增消息。

CSS 只声明每个场景原件一次，避免多选择器重复内嵌；字节、原图哈希、取景与版权记录在背景清单中。以下 1.3.x 为 Teammode 兼容版历史记录，其纵向重复背景策略已由本版本替代。

## 当前来源：Disco UI 1.0.3 / Teammode 1.3.4

本轮核对日期为 **2026-12-04**。用户提供的本地风格包位于 `C:/Users/shenshengyi/Documents/Codex/2026-12-03/wo-z/outputs/disco-elysium-ui`；其 README 与 SKILL.md 均标注 **1.0.3**，文件更新时间为当天13:24。采用该版本的近黑色积墨、非规则磨损边框及连续对话流表现，仍以侧栏中的真实团队记录为内容，不复制示例台词或场景式游戏业务。

新材质 `assets/materials/dialogue-ink.svg`（1486字节）和 `dialogue-frame.svg`（1513字节）是原包原创 SVG，适用 MIT，不是从游戏提取的 UI。原始版权与完整许可随 `assets/disco/SOURCE_LICENSE.md` 保留，逐文件字节与 SHA256 记录在 `assets/disco/THIRD_PARTY.md`。按用户补充要求，现另采用`street`和`coast`两张实际游戏场景取景；它们内嵌官方截图，属于第三方图像，**不适用MIT**。原有24张技能肖像继续保留各自来源与权利说明。

1.0.3 的两张纸纹与本项目此前保存的1.0.2原件 **字节完全相同**，因此既有纸纹边界测量仍适用；新增积墨材质的半透明合成需要单独检查，不能借用纸纹的对比度结论。对话区文字、次要标签及系统提示均按最亮可能背景进行保守合成检查。系统提示保留30px紧凑行与原始详情入口；头像、记录原文和对话范围不因风格调整而改变。

项目内的四个原件分别位于 `ui/textures/paper-light.svg`、`ui/textures/paper-dark.svg`、`ui/materials/dialogue-ink.svg`、`ui/materials/dialogue-frame.svg`，均逐字节保留。对话背景使用 RGB(5,8,6)、0.83 不透明度；墨迹与边框是独立且不响应指针事件的装饰层，正文保持不透明。

### 用户补充：实际场景背景

选中原包`assets/backgrounds/street.svg`与`coast.svg`，逐字节复制到`ui/backgrounds/`。`assets/disco/backgrounds/manifest.json`只列出这两项，保留官方Steam来源、原包取景、SVG与内嵌JPEG校验信息；清单的`file`是相对于清单的项目源路径。内嵌JPEG保留原字节，运行时无独立JPEG或外网请求。

- 日间使用暖灰街景`url('./backgrounds/street.svg')`。原包取景为`[180,0,1500,790]`；已查看1918×1080原图，790px下边界避开底部HUD，并保留电车、道路和暖灰光线。
- 夜间使用冷绿海岸`url('./backgrounds/coast.svg')`。原包取景为`[0,40,1800,1000]`；已查看1920×1080原图，左侧码头、浮冰和开阔水面适合作为肖像外缘的景物。
- 场景铺在真实记录区后方，左侧肖像周围可见景物，右侧墨栏承载正文；不额外增加高横幅、虚构对话或可误认成功能控件的游戏HUD。CSS缩放取景不改变保存的素材原件，不能声称SVG场景属于MIT原创皮肤。

场景按容器宽度（至少800px）等比缩放、纵向重复，避免数百条历史记录把整张背景无限放大。保存的素材原件仍完整不变。

新增`tests/backgrounds.test.mjs`检查选中素材与原图嵌入哈希、取景尺寸、无外部图像依赖，以及使用现有esbuild SVG loader的离线内联完整性。实际侧栏构图、窄屏中文宽度与最新构建视觉验收由主协调者完成。

### 1.3.2 对话与成员详情

- 对话肖像宽屏为 **64px**，小于560px的窄栏为 **52px**；保留720:1000原始比例，不裁剪、不染色，肖像左侧露出真实场景，右侧积墨承载正文。
- 消息正文默认最多 **3行**。实际溢出时显示「展开全文／收起」，也可点击肖像或正文原位切换；短消息不显示无效展开控件，选中文本不误触展开。键盘焦点与减少动态效果偏好保持可用。
- 同一面板范围刷新时保留展开状态；更换会话、团队或授权token，以及清除scope时重置。刷新返焦在控件挂载后完成，并检查范围代次及用户是否已经移动焦点。
- 成员卡、主协调者及消息的「查看详情」进入该成员的**本会话记录**，显示职责、交付物和按时间排序的完整往来、分派、进展、阻塞、验证及状态；保留发件人、收件人、时间和记录类型。生命周期单行提示继续打开该条原始记录。
- 详情说明为「当前对话中已记录的往来与进度」，它与原生子agent聊天是两个入口。1.3.4沿用已实机验证的原生入口：通过`teammode_member_chat`验证当前scope、成员与官方App Server祖先链元数据，取得真实threadId后由`bridge.openLink`打开原生聊天；验证覆盖当前会话成员。没有映射或宿主拒绝时保留次级「本会话记录」并如实说明、允许重试。不能把agentPath猜作threadId，也不展示未采集工具历史或隐藏思考；不能外推为所有历史代理都有映射。
- 详情只使用已验证scope的snapshot；成员ID必须精确匹配，旧团队命名空间不会与当前成员混同。未知成员不返回历史，切换或清除scope时同步清空弹窗，历史原文不翻译、不改写。

### 代理生命周期与归档文案

界面中的archived是团队记录状态，不代表native运行时已退役或上下文已清空。普通followup沿用原代理；自动压缩是宿主上下文管理，不是侧栏刷新或归档触发的重置。当前native工具没有可调用的retire/reset接口，也没有可供侧栏显示的实际压缩阈值或次数，不增加虚假控制按钮。

成员、关系图与生命周期提示应明确写“记录已归档”；查看原生聊天与原生代理运行状态也必须分别说明。新增CLI执行用户授权的派工前规则：真实final与交接完成后空闲满1小时，或有可靠宿主用量达到80%，旧成员标记“逻辑退役（不再派工）”；运行中不退役，无任务不预先spawn，缺少指标记unknown。它记录独立状态，不是后台定时器或runtime close。新身份使用新task_name和`fork_turns:none`，新团队代次仍绑定同conversationId保存历史。完整机制、来源、CLI及可逆技能集成见[代理生命周期](agent-lifecycle.md)；不擅改用户全局设置或宿主归档状态。

### 1.3.2 验证

2026-12-04在长列表场景与刷新返焦修正稳定后，重新执行`npm run build`成功、完整`npm test` **74项通过、0失败**。覆盖三行展开状态、减少动态效果、快速切换、成员记录边界、场景原件、头像按需加载，以及既有协议、对话隔离、历史保留与回放。

HTML体积检查采用2MiB壳体预算加两张场景原件的base64预算；同时直接核对24张头像的完整base64均未嵌入HTML，避免用放宽体积限制掩盖头像全量加载。

主协调者已在本地浏览器QA完成360/720/1100宽度的24项布局无横向溢出检查，验证展开／收起、刷新保留、成员4条往来及清除scope无残留。最终长列表背景和返焦修正仍需按最新构建复核。上述是浏览器QA证据，不冒称原生宿主已显示当前版本。

### 1.3.1 初版构建与对比检查（加入场景前）

`npm run build` 成功，完整 `npm test` **62项通过、0失败**。原件哈希检查固定了材质假设；新的对比测试把白底与83%墨层合成，忽略只会压暗的积墨，再采用磨损层和粉尘层可能达到的最大透明度，逐通道向上取整得到背景上界 **#3b3d39**。这一上界比实际任一主题下的正文衬底更保守。

| 文字角色 | 色值 | 最低对比度 |
|---|---|---:|
| 作者与正文标签 | #ebe6d6 | 8.796:1 |
| 次要信息与系统提示 | #b8b9ac | 5.528:1 |
| 强调与详情入口 | #ff9a63 | 5.257:1 |
| 当前消息 | #faf4df | 9.971:1 |
| 历史消息 | #d1cdbf | 6.900:1 |

该测试不把磨损边框当作正文背景：正文有独立内边距，边框留在外缘。后续修改材质、透明度或前景颜色时需重新检查。浏览器中的窄屏、点击和视觉观感仍需通过最终QA验收，不能由数值测试替代。

上表保留1.3.1初版对比测量；下文1.3.0紧凑档案版的基础密度原则继续适用，消息行数、肖像宽度、背景与详情行为以本页1.3.2说明为准。视觉验收使用独立本地QA、360/720/1100宽度、明暗主题，以及已安装 **1.3.0** 的完整HTML作为基线。QA只复制当前对话明确指定团队中的消息，并将额外中文测试样例标明为构造数据；不读取或复制其他真实聊天的历史。浏览器QA不等同于原生侧栏验收。

## 既有纸纹与排版依据（1.3.0）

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

## 继承的基础设计：紧凑档案版（1.3.0）

本节记录1.3.0形成的基础设计；与上文冲突的消息交互以1.3.2为准。保留 Disco 原画、nocturne 配色和纸张纹理，参考艺术设定集的人物研究页与地图边注组织信息。图形采用有编号的矩形肖像档案卡，已替代 1.2.0 蜂巢；不要依据后面的历史说明恢复蜂巢或团队切换下拉框。

### 标题、正文和控件

- Teammode 标题在桌面为 **18px**，窄栏为 **16px**。标题栏组合品牌、当前对话名称及刷新按钮；当前对话名称可以省略显示，但不会重新引入跨对话团队选择。
- 对话列表和消息预览为 **13px**，保留作者、接收者、顺序及时间层级。1.3.0的五行预览已由1.3.2的三行原位展开替代；「查看详情」现在打开成员已记录往来。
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

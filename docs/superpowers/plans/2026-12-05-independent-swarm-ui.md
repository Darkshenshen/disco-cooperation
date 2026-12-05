# Independent Codex Swarm UI implementation plan

用户已明确要求把既有 UI 接回独立 codex-swarm，并保留会话隔离、成员对话、查看详情与视觉样式；沿用此前直接实施、测试后同步 GitHub 的授权。

Goal: 保留当前 Disco 面板，作为独立 Codex Swarm 的可选原生 MCP App 运行。
Architecture: 共享纯展示和宿主跳转代码；独立只读适配器读取 .codex-swarm；独立 server、工具命名空间、插件包和安装入口。保留原 Teammode 可用性，不在两种状态之间静默回退或复制历史。
Tech: Node24+,现有 MCP SDK/ext-apps/esbuild,原生 Codex metadata/openLink。

## 边界与接口

- A: src/codex-swarm-store.mjs + tests/codex-swarm-ui-store.test.mjs。export createCodexSwarmStore()，提供 listConversation(scope)、getConversationSnapshot(scope)，形状与现有UI一致。list只列当前团队；snapshot同conversation可合并代次，历史成员/事件加team命名空间，不混其他conversation。复用 skills/codex-swarm/scripts/session.mjs 校验绑定，绝不读 .omo、全局registry。goal映射概览；真实投递消息只投影一次，pending/unknown不伪装已送达。生命周期状态含completed/retired及交接，保留原生agentPath给详情解析。链接/损坏状态拒绝。缺少runtime state先明确错误，不自动init。
- B: src/panel-server.mjs（纯共享MCP注册核心）、src/server.mjs（原兼容入口）、src/codex-swarm-server.mjs（独立入口）、ui/app.js/其他必要UI配置文件、tests/codex-swarm-ui-protocol.test.mjs。独立入口export createServer({readMemberChatMetadata?})，UI_URI=ui://codex-swarm/sidebar.html，prefix=codex_swarm；5工具open/list/snapshot/member_chat/portraits。open只校验已有scope，不绑定其他数据。原工具保留。公共core不能import旧store。独立html路径dist/codex-swarm.html。前端构建注入globalThis.__PANEL_CONFIG__={name:'Codex Swarm',toolPrefix:'codex_swarm',version:'1.0.0'}；未注入默认旧配置。保留现有CSS/大肖像/三行折叠/轻量事件/本会话记录/原生跳转及防竞态。
- Root: scripts/build-swarm-ui.mjs、原build末尾调用新构建、plugins/codex-swarm-ui manifests、scripts/install-swarm-ui.ps1、package scripts、skill面板参考文档、README，整包验证/安装/原生尝试/视觉QA/最终Git同步。
- C: 独立验收A/B和整包，不修改实现，真实产物检查后accept。

## 验收

- [x] A专项先红再绿：两会话/同会话多代、重复成员、已送达与未知消息、生命周期、路径边界。
- [x] B专项先红再绿：独立五工具与URI、严格token范围、错误父会话拒绝、点击才解析元数据、验证后openLink，旧协议兼容。
- [x] 独立构建包搬离repo，空HOME、不提供旧skill/registry可初始化状态并开面板快照，图片资源可读。bundle不包含旧store运行依赖。
- [x] 完整回归和真实UI窄栏/宽栏、头像折叠/详情测试。不能把浏览器模拟openLink当实际宿主导航。
- [x] 使用新skill自身的生命周期和派工记录本次工作；安装独立插件并核验实际能力，遇宿主刷新边界如实报告。

Ruling: 保留现有视觉/组件而非重写；以独立插件提供宿主面板容器，它不依赖Teammode。面板只显示已持久登记的成员通信，不承诺读取未公开的内部思考文本；查看详情进入宿主原生子聊天。

实际结果与尚待宿主验证的边界见 docs/codex-swarm-ui-acceptance.md。

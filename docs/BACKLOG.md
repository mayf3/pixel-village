# Pixel Village 迭代 Backlog 与角色治理蓝图

本文档维护 `pixel-village` 的首批高价值切片清单（每次切片严格只动 1–2 个模块，由 `village-producer` 派单、独立 worktree 执行、`scripts/qa_gate.py` + `village-qa-auditor` 审计后 `git merge --ff-only`）。

## 一、角色权责、文件写入边界与 HR 查重建议

所有角色新增与职责扩展一律走 `svc-workflow` HR 域（`hr-onboarding`）正规工作流，严禁私建或直写配置：

| 角色代号 | 职责 | 严格文件写入边界 | HR 接入建议（以查重流程最终拍板为准） |
| :--- | :--- | :--- | :--- |
| `village-producer` | Backlog 切片、建单、写初始验收标准与禁止改动范围 | `docs/BACKLOG.md`、工作流上下文（不写业务代码） | 走 `hr-agent-onboarding-v1`（查重后如复用现有策划/制作人则转 `agent-role-upgrade-v1`） |
| `village-art-asset` | 地图无缝扩建、拼接缝优化、东区水流/灯笼光晕、2.5D 透明道具、色板统一 | 仅 `assets/` 与 `assets/manifest.json` | 走 `hr-agent-onboarding-v1`（查重对比 `agt_game-asset-agent`） |
| `village-char-forge` | 优化 `primitives/pixel-forge.js` 像素精度、2–4 帧迈步/待机动画、发型/服饰/桌子库 | 仅 `primitives/pixel-forge.js`（及对应单测） | 走 `hr-agent-onboarding-v1`（独立像素捏脸工匠） |
| `village-engine-ui` | `index.html` 渲染、动态避障寻路、手机微信竖屏适配、大榜单交互优化 | 仅 `index.html` | 走 `hr-agent-onboarding-v1`（查重对比 `agt_game-dev-agent`） |
| `village-systems-backend` | `primitives/village-primitives.js` 游戏性原语与 `server.py` SQLite 持久化/锁/防刷/备份 | 仅 `primitives/village-primitives.js`、`server.py` | 走 `hr-agent-onboarding-v1`（查重对比 `agt_agent-dev-engineer`） |
| `village-qa-auditor` | **只读权限**，运行 `scripts/qa_gate.py` 与视觉评审，输出 `PASS` / `REJECT` + 证据 | **禁止写入任何业务文件** | 优先走 `agent-role-upgrade-v1` 复用 `agt_qa-reviewer`（或查重 Human Request 拍板新建） |
| `village-release-ops` | 仅在 QA `PASS` 后执行 `git merge --ff-only`、前后端发布、`/village/api/health` 探活、SQLite 备份与回滚 | `deploy/`、`scripts/backup*` 与发布分支 | 优先走 `agent-role-upgrade-v1` 复用 `agt_itops-agent`（或查重 Human Request 拍板新建） |

---

## 二、首批 10 条高价值 Backlog 切片

### PV-01（推荐首单试点）：像素捏脸工坊画风升级 + 2 帧迈步/待机动画
- **对应工作流**：`pv_forge_polish_v1`
- **执行角色**：`village-char-forge`
- **改动范围**：仅 `primitives/pixel-forge.js`（及 `index.html` 中极小帧切换调用，若需拆分为两单则先做纯 forge 导出帧表）
- **核心目标**：提升捏脸像素精度使其与初始 4 角色（`aliang` / `likesheng` / `myf` / `xiaojunbiao`）描边、头部比例与暖色阴影对齐；`renderAvatar` 额外输出 2–4 帧走路/待机精灵帧，严格二值透明 `alpha ∈ {0, 255}`。
- **验收标准**：`python3 scripts/qa_gate.py` 全绿；新建角色在 42×68 尺寸下无半透明边缘像素；支持帧索引切换。
- **禁止改动**：不得修改 `server.py`、`assets/sprites/*.png`、`primitives/village-primitives.js`。

### PV-02（高优）：手机 / 微信默认轻量游玩视图 + 可切换 Studio 编辑模式
- **对应工作流**：`pv_feature_slice_ui_v1`
- **执行角色**：`village-engine-ui`
- **改动范围**：仅 `index.html`
- **核心目标**：视口宽度 `<= 820px` 或移动端 UA 时默认进入“轻量游玩视图”（隐藏左右编辑侧栏与 Studio 工具栏，保留全屏画布、触控拖拽平移、双指/按钮缩放、底部极简入口「大榜单 / 捏脸 / 进 Studio 编辑」），并支持一键切换回完整 3 栏 Studio 模式。
- **验收标准**：`python3 scripts/qa_gate.py --screenshots <dir>` 通过；`mobile_390x844.png` 无工具栏遮挡、画布占比 >= 80%；PC `1440x900.png` 无回归。
- **禁止改动**：不得修改 `server.py` 与 `primitives/`。

### PV-03（高优）：东区全景地图拼接缝优化 + 动态水流与灯笼光晕
- **对应工作流**：`pv_art_map_pipeline_v1`
- **执行角色**：`village-art-asset` → `village-engine-ui`
- **改动范围**：`assets/stage2_village_wide.jpg`、`assets/manifest.json`（美术）；`index.html` 东区水流粒子/灯笼坐标（集成）
- **核心目标**：消除 `x=1344` 处西区与东区的色温/地面拼接缝；在东区溪流与木台增加像素波纹动画，并在黄昏/夜晚模式补齐东区灯笼暖光晕。
- **验收标准**：`qa_gate.py` 全绿；PC 截图在 `x=1344` 接缝处视觉自然过渡，夜晚模式东西区灯笼均发光。
- **禁止改动**：不得改动路网拓扑连通性或后端接口。

### PV-04（高优）：新摆桌子/家具自动纳入动态避障寻路
- **对应工作流**：`pv_feature_slice_ui_v1`
- **执行角色**：`village-engine-ui`
- **改动范围**：仅 `index.html`
- **核心目标**：将玩家通过「家具工坊」新摆放的桌子/道具碰撞椭圆自动同步到寻路代价函数（对被道具覆盖的边/点动态绕行或局部避让），避免村民反复顶着新桌子卡死。
- **验收标准**：`qa_gate.py` 全绿；在广场中心摆放桌子后，村民寻路不再原地抖动卡住。
- **禁止改动**：不得修改 `server.py` 与 `assets/stage4_walk_nav.json`。

### PV-05（高优）：大榜单权限校验、限流防刷与管理能力
- **对应工作流**：`pv_feature_slice_backend_v1`
- **执行角色**：`village-systems-backend`
- **改动范围**：仅 `server.py`
- **核心目标**：为 `/api/board`、`/api/board/like`、`/api/board/comment` 增加基础 IP/会话频率限制、内容长度与 XSS 转义清洗、管理员 Token 删除/置顶接口，防止公网刷屏。
- **验收标准**：`qa_gate.py` 全绿；新增单测验证超频返回 `429`、非法管理 Token 返回 `401`、正常发帖/点赞/评论不受影响。
- **禁止改动**：不得破坏现有 `/api/state` JSON 结构与前端兼容性。

### PV-06（高优）：东区共享菜地浇水 + 体力/好感度/铜钱原语闭环
- **对应工作流**：`pv_feature_slice_backend_v1`
- **执行角色**：`village-systems-backend`（原语）→ 后续 UI 切片接入
- **改动范围**：仅 `primitives/village-primitives.js`、`server.py`（`/api/kv` 持久化菜地状态）
- **核心目标**：在 `village-primitives.js` 新增可复用的 `FarmPlotRegistry` 与 `RuleEngine` 规则：浇水消耗体力、推进作物生长阶段、互浇提升双方好感度、收获产出铜钱并触发 `farm:harvested` 事件（为 Phase 2 剧情原语预留订阅点）。
- **验收标准**：`qa_gate.py` 全绿；Node 无头脚本验证浇水→成长→收获→好感度/铜钱结算全链路。
- **禁止改动**：不得把业务逻辑硬编码进 `index.html` 渲染循环。

### PV-07：角色认领锁与多人在线身份持久化
- **对应工作流**：`pv_feature_slice_backend_v1`
- **执行角色**：`village-systems-backend`
- **改动范围**：仅 `server.py`、`primitives/village-primitives.js`
- **核心目标**：在 SQLite 增加 `char_claims` 表与轻量认领租约（防止多人同时覆盖同一群友角色档案），支持 `/api/claims` 查询与认领释放。
- **验收标准**：`qa_gate.py` 全绿；并发认领同一角色返回明确冲突码 `409`。

### PV-08：捏脸与家具工坊组件库扩充（古风/极客主题）
- **对应工作流**：`pv_forge_polish_v1`
- **执行角色**：`village-char-forge`
- **改动范围**：仅 `primitives/pixel-forge.js`
- **核心目标**：扩充发型/帽子 +4 款、服饰 +3 款、手持道具 +3 款、桌子/家具造型 +4 款（含烧烤摊、像素书架、木雕屏风、开源咖啡车），统一 2.5D 透视与碰撞盒参数。
- **验收标准**：`qa_gate.py` 全绿；遍历所有组合渲染均满足二值透明且无越界像素。

### PV-09：SQLite 自动定时备份与线上探活回滚脚本
- **对应工作流**：`pv_release_deploy_v1`（或 `pv_feature_slice_backend_v1`）
- **执行角色**：`village-systems-backend` / `village-release-ops`
- **改动范围**：仅 `deploy/`、`scripts/`
- **核心目标**：新增 `deploy/backup_sqlite.sh`（使用 SQLite `.backup` 在线热备，保留近 14 份）并在发布前自动触发；补齐 `/village/api/health` 探活失败自动回滚逻辑。
- **验收标准**：本地临时 SQLite 热备恢复校验通过；脚本 `bash -n` 零语法错误。

### PV-10：大榜单交互升级（筛选记忆、搜索、贴图压缩与移动端弹层）
- **对应工作流**：`pv_feature_slice_ui_v1`
- **执行角色**：`village-engine-ui`
- **改动范围**：仅 `index.html`
- **核心目标**：大榜单支持关键词搜索、发图前前端自动缩放压缩（防止 Base64 撑爆请求体）、移动端底部抽屉样式与防误触关闭。
- **验收标准**：`qa_gate.py --screenshots <dir>` 全绿；上传大图自动压缩至 `<= 256KB`。

# 像素客栈村（Pixel Village）产品与技术设计文档

## 1. 需求来源与核心愿景

结合群聊核心诉求，本项目定位为 **「《仙剑客栈》×《牧场物语》× AI Agent 模拟人生」的开源共建 2.5D 像素村**：

1. **氛围与题材**：中式客栈烟火气（《仙剑客栈》）+ 田园慢生活（《牧场物语》），采用 `storybook-ink` 故事书暖木像素画风（1px 深咖梅红结构描边 `#2b1d20`、柔和无描边地面铺砖与草地）。
2. **角色认领机制**：每个群友认领一名村民 NPC，自定义身份、性格、口头禅与故事线，所有角色配置集中在 `data/residents.json`，天然适合 GitHub PR 开源共建。
3. **Agent 自主模拟与交集**：每位 NPC 拥有独立作息、目标地点、心情与精力；在村中自由走动，偶遇其他村民时自动产生对话、记忆与好感度变化，形成持续演化的“村志”。
4. **Build in Public**：先做出立即可玩、能看懂、能认领角色的 MVP 抛砖引玉，激发群友想象力，再分阶段迭代。

---

## 2. 参考 `nb3-pixel-scene-craft` 的美术与工程管线

为了避免 AI 直接生图产生“像素汤（Pixel Soup）”、透视歪斜、无法做 2.5D 遮挡和越改越糊的问题，本项目从一开始就对齐 `nb3-pixel-scene-craft`（及 Pixel Barista 全家桶）的工程契约：

| 工程层 | 当前 Phase 1（程序化 MVP） | 升级 Phase 2（Pixel Barista 5.25× 精绘） |
| :--- | :--- | :--- |
| **投影规范** | 2:1 严格等距投影（tile 64×32） | 2:1 正交等距，32.0 ortho-px/m，角色 57px 标尺 |
| **底图架构** | Canvas2D 逐瓦片绘制草地/石板/溪流 | 只读 Clean Plate（SHA-256 锁定）+ 5.25× 多米诺无缝拼合 |
| **建筑与家具** | 独立的等距建筑与树木对象，按 `(x+y)` 深度排序 | Prop ID 零抗锯齿抠层 + 二值透明补丁层（换家具不伤底图） |
| **前景遮挡** | 建筑/树冠 Y-Sort 实时遮挡 | Depth16 16-bit 深度图 + Top-Overlay RGBA 栏杆/屋檐层 |
| **步行导航** | 二维 Walk Nav 网格 + A* 寻路 | 自动射线导出 SDF 步行导航网格 + 可交互座位锚点 |
| **动态水体** | 步进像素波纹（8 FPS） | `pixel-water-and-25d-layers` 7–9 FPS 零渗色水体帧 |
| **角色精灵** | 像素风等距小人（带行走帧与配色区分） | `nb3-pixel-character-craft` 8 向行走 + 14 套日常动作精灵表 |

---

## 3. 目录结构

```text
pixel-village/
├── index.html                 # 零依赖可玩 2.5D 等距像素村 MVP（直接浏览器打开）
├── data/
│   └── residents.json         # 群友认领的角色档案库（支持 PR 增量共建）
├── docs/
│   └── DESIGN.md              # 本设计文档
├── scripts/
│   └── install-skills.sh      # 一键安装 nb3-pixel-scene-craft 等开源像素 Skill
└── README.md                  # 项目主页与群友共建指南
```

---

## 4. 三阶段迭代路线图

### Phase 1 · 最小可玩闭环（已完成当前版本）
- 2:1 等距像素村地图：客栈、农田、溪流木桥、广场告示牌、茶摊、林木。
- 预置首批群友角色（阿良、肖俊飙、M_Y_F、理科生）+ 可认领空位。
- 本地轻量 Agent 状态机：昼夜作息、A* 寻路、偶遇对话、关系网、村志日志、手动派发指令。
- 网页端「+ 认领角色」并一键导出标准 JSON。

### Phase 2 · 高精像素世界升级（接入 Pixel Barista）
- 用 `tools/threejs_7pass_template.html` 搭建「像素客栈村」3D 灰盒，锁定 2:1 透视与 57px 角色身高。
- 跑 `nb3-pixel-scene-craft` 锁定 C0 种子块与 Clean Plate，生成客栈室内外与村口商业街。
- 用 `nb3-pixel-character-craft` 为认领角色的群友生成专属 8 向精灵表与坐下喝茶/种田动作。

### Phase 3 · 真实 LLM Generative Agents + 在线共建
- 接入后端（或定时跑批脚本），让每个角色的 Agent 每日基于人设与历史记忆生成新事件、新对话、客栈营收与农田收成。
- 支持 GitHub PR 自动校验 `data/residents.json` 并自动部署到公开网页（GitHub Pages / Vercel），真正实现 Build in Public。

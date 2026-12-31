<div align="center">
  <h1>🌳 MySQL InnoDB B+ Tree Visualizer</h1>
  <p>
    <strong>交互式数据库内核可视化工具</strong><br>
    <em>Interactive visualization of MySQL InnoDB B+ Tree index structures</em>
  </p>

  <p>
    <a href="#-核心特性-features">功能特性</a> •
    <a href="#-技术栈-tech-stack">技术栈</a> •
    <a href="#-快速开始-getting-started">快速开始</a> •
    <a href="#-使用指南-usage">使用指南</a>
  </p>

  <br>
</div>

## 📖 简介 (Introduction)

本项目是一个基于 React 和 D3.js 的教育工具，旨在通过可视化的方式揭示 **MySQL InnoDB** 存储引擎中 **B+树索引** 的工作原理。

通过动态的交互界面，用户可以直观地观察数据插入与删除时 B+ 树的分裂、借位与合并过程，理解**聚簇索引 (Clustered Index)** 与**非聚簇索引 (Secondary Index)** 的结构差异，并借助任意兼容 **OpenAI Chat Completions** 协议的大模型深入解析数据库内核概念。

## ✨ 核心特性 (Features)

### 1. 纯 SVG 双模式索引可视化与双树分屏
*   🔴 **聚簇索引 (Primary Key)**: 展示数据如何按主键 (ID) 排序存储。叶子节点包含完整的行数据 (Row Data)。
*   🔵 **非聚簇索引 (Secondary Index)**: 展示辅助索引 (如 Age) 的结构。叶子节点存储索引键值 + 主键 ID，直观演示**回表 (Row Lookup)** 的基础结构。
*   **纯 SVG 渲染**: 使用纯 SVG（无 `foreignObject`）配合 D3.js 实现缩放、拖拽与节点高亮，支持 3 / 4 / 5 阶动态切换。
*   **双树分屏对比**: 支持同时并排展示非聚簇索引与聚簇索引，直观对照回表路径。

### 2. 查询 / 回表动画、预设场景与撤销重做
*   **查询与回表步进动画**: 支持主键查询、二级索引回表查询及覆盖索引识别，按步骤高亮访问节点与命中键值。
*   **教学预设场景**: 内置多组预设数据（如顺序插入、相同 Age 触发二级索引分裂、三层树合并等），一键复现经典索引现象。
*   **实时增删与 Undo / Redo**: 支持手动添加/删除数据行与随机生成，配合历史栈随时撤销与重做。
*   **Dark Mode**: 支持浅色/暗色主题切换并自动持久化到本地。

### 3. 🤖 厂商中立的 AI 智能助教
采用标准 **OpenAI Chat Completions** 兼容协议接入（流式 SSE，支持非流式 JSON 降级与中断停止），不绑定任何特定厂商或模型：
*   **任意端点 (`Base URL`)**: 填写任意兼容 `/chat/completions` 的服务地址（自动剥离末尾斜杠与 `/chat/completions` 避免重复路径；远程强制 HTTPS，本机 `localhost` / `127.0.0.1` / `[::1]` 允许 HTTP）。
*   **本机免 Key (`API Key`)**: 远程 HTTPS 地址必填 API Key；本机服务可留空（填写时自动附带 `Authorization: Bearer` 头）。
*   **任意模型 (`Model`)**: 自由输入目标服务支持的任意模型 ID（无固定下拉限制），例如 `deepseek-chat`、`qwen-plus`、`llama3`、`glm-4`、`gpt-4o-mini` 等。
*   *场景示例*: 点击画布中的**叶子节点 (Leaf Page)** 或侧栏**「开始分析」**按钮获取上下文相关的 Markdown 解析；点击非叶子节点仅用于高亮节点及其子节点连线。

### 4. DDL 与 Schema 视图
*   实时生成当前结构的 SQL 语句 (`CREATE TABLE`, `CREATE INDEX`) 与 `INSERT` 语句流，并支持一键复制。

## 🔧 技术栈 (Tech Stack)

*   **Frontend**: [React 19](https://react.dev/), TypeScript (`strict` 模式)
*   **Styling**: [Tailwind CSS v4](https://tailwindcss.com/)（通过 `@tailwindcss/vite` 与 `@tailwindcss/typography` 本地构建打包，无外部 CDN 脚本依赖）
*   **Visualization**: [D3.js](https://d3js.org/) (纯 SVG 动态树状图)
*   **Markdown & Icons**: `react-markdown`, [Lucide React](https://lucide.dev/)
*   **AI Integration**: 标准 Fetch 调用 OpenAI Chat Completions 兼容接口（支持流式 SSE，无第三方厂商 SDK 依赖）
*   **Build & Test**: [Vite 6](https://vite.dev/), [Vitest](https://vitest.dev/), Testing Library, happy-dom, [Playwright](https://playwright.dev/)

## 🚀 快速开始 (Getting Started)

### 安装 (Installation)

1.  **克隆仓库**
    ```bash
    git clone https://github.com/4iKZ/MySQL-InnoDB-B-Tree-.git
    cd MySQL-InnoDB-B-Tree-
    ```

2.  **安装依赖**
    ```bash
    npm install
    ```

3.  **启动开发服务器**
    ```bash
    npm run dev
    ```

4.  打开浏览器访问 `http://127.0.0.1:3000` (或控制台提示的地址)。开发服务器默认仅绑定 `127.0.0.1`，避免暴露至局域网。

### 常用命令 (Scripts)

*   `npm run dev`: 启动本地开发服务器 (`127.0.0.1:3000`)
*   `npm run typecheck`: 执行 TypeScript 严格模式类型检查 (`tsc --noEmit`)
*   `npm run test:run`: 运行全部单元测试与组件测试（Vitest 单次模式）
*   `npm run test:e2e`: 运行 Playwright 端到端测试（`e2e/`）
*   `npm run build`: 先执行类型检查，再完成 Vite 生产构建与分包
*   `npm run preview`: 本地预览生产构建产物

## 📖 使用指南 (Usage)

### 界面导航
*   **聚簇索引 (PK)**: 查看主键索引树。
*   **非聚簇索引 (Age)**: 查看 Age 字段的辅助索引树。
*   **DDL & Index**: 查看对应的 SQL 定义。

### AI 配置与安全说明
点击右上角的 **设置 (Settings)** 图标，按需填写 3 项配置即可接入任意 OpenAI 兼容服务：
1.  **Base URL（必填）**: 例如远程 `https://your-api-endpoint/v1` 或本机 `http://localhost:11434/v1`（末尾可含或不含 `/chat/completions`，保存与请求时会自动规范化）。
2.  **API Key**: 远程 HTTPS 服务必填；本机地址（`localhost` / `127.0.0.1` / `[::1]`）可选，留空即可。
3.  **模型名称 / Model（必填）**: 自由输入目标服务支持的任意模型 ID，如 `deepseek-chat`、`qwen-plus`、`llama3`、`glm-4`、`gpt-4o-mini` 等。

> ⚠️ **安全说明**: 您填写的 API Key 会以**明文**保存在当前浏览器的同源 `localStorage` 中，并由浏览器直接发往您指定的目标端点，不会经过本项目后端。切勿在公共或不受信任的设备/浏览器环境保存高权限密钥。样式资源已改为本地构建，不再加载外部 Tailwind Play CDN 脚本，以降低第三方脚本同源执行风险并支持离线运行。

### 操作演示
> 💡 **Tip**: 点击图表中的 **"Leaf Page" (绿色叶子节点)** 或 AI 助教抽屉中的 **「开始分析」** 按钮可触发 AI 分析；点击蓝色非叶子节点仅高亮节点与子节点连线。

---

<div align="center">
  <p>Made with ❤️ by Frontend Engineer</p>
</div>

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

通过动态的交互界面，用户可以直观地观察数据插入时 B+ 树的分裂过程，理解**聚簇索引 (Clustered Index)** 与**非聚簇索引 (Secondary Index)** 的结构差异，并借助集成的大模型 (AI) 深入解析数据库内核概念。

## ✨ 核心特性 (Features)

### 1. 双模式索引可视化
*   🔴 **聚簇索引 (Primary Key)**: 展示数据如何按主键 (ID) 排序存储。叶子节点包含完整的行数据 (Row Data)。
*   🔵 **非聚簇索引 (Secondary Index)**: 展示辅助索引 (如 Age) 的结构。叶子节点存储索引键值 + 主键 ID，直观演示**回表 (Row Lookup)** 的基础结构。

### 2. 动态数据交互
*   **实时增删**: 手动添加或删除数据行，观察树结构的实时重组。
*   **🎲 随机生成**: 支持一键生成随机数据，快速构建复杂的 B+ 树结构，观察节点分裂 (Split) 和平衡过程。

### 3. 🤖 AI 智能助教
集成多模型 AI 支持，点击**叶子节点 (Leaf Page)** 或左侧「开始分析」按钮即可获取上下文相关的专业解释（点击非叶子节点仅用于高亮及其子节点连线，不会触发 AI 请求）：
*   **Google Gemini**: 默认支持（按需动态加载 `@google/genai` SDK）。
*   **SiliconFlow (硅基流动)**: 支持 DeepSeek 等 OpenAI 兼容模型。
*   **Ollama**: 支持通过 OpenAI 兼容接口接入本地 LLM（默认 Base URL 为 `http://localhost:11434/v1`；当前调用层要求 `apiKey` 非空，默认配置预填了占位值 `ollama`）。
*   *场景示例*: 点击非聚簇索引的叶子节点，AI 会解释为什么这里只有 ID 而没有完整数据。

### 4. DDL 与 Schema 视图
*   实时生成当前结构的 SQL 语句 (`CREATE TABLE`, `CREATE INDEX`).
*   展示当前的 `INSERT` 语句流，方便理解数据状态。

## 🔧 技术栈 (Tech Stack)

*   **Frontend**: [React 19](https://react.dev/), TypeScript (`strict` 模式)
*   **Styling**: [Tailwind CSS v4](https://tailwindcss.com/)（通过 `@tailwindcss/vite` 与 `@tailwindcss/typography` 本地构建打包，无外部 CDN 脚本依赖）
*   **Visualization**: [D3.js](https://d3js.org/) (用于绘制动态 SVG 树状图)
*   **Icons**: [Lucide React](https://lucide.dev/)
*   **AI SDK**: Google GenAI SDK (动态 `import()` 按需拆包), Custom Fetch for OpenAI-compatible APIs
*   **Build & Test**: [Vite 6](https://vite.dev/), [Vitest](https://vitest.dev/), Testing Library, happy-dom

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
*   `npm run test:run`: 运行全部单元测试与组件烟测（Vitest 单次模式）
*   `npm run typecheck`: 执行 TypeScript 严格模式类型检查 (`tsc --noEmit`)
*   `npm run build`: 先执行类型检查，再完成 Vite 生产构建与分包
*   `npm run preview`: 本地预览生产构建产物

## 📖 使用指南 (Usage)

### 界面导航
*   **聚簇索引 (PK)**: 查看主键索引树。
*   **非聚簇索引 (Age)**: 查看 Age 字段的辅助索引树。
*   **DDL & Index**: 查看对应的 SQL 定义。

### AI 配置与安全说明
点击右上角的 **设置 (Settings)** 图标配置 AI 服务：
1.  **Gemini**: 输入您的 Google API Key。
2.  **SiliconFlow**: 输入 API Token (Base URL 默认为 `https://api.siliconflow.cn/v1`)。
3.  **Ollama**: 确保本地 Ollama 服务已启动并允许跨域 (Base URL 默认为 `http://localhost:11434/v1`)。

> ⚠️ **安全说明**: 您填写的 API Key 会以**明文**保存在当前浏览器的同源 `localStorage` 中，并由浏览器直接发往目标 AI 服务商，不会经过本项目后端。切勿在公共或不受信任的设备/浏览器环境保存高权限密钥。样式资源已改为本地构建，不再加载外部 Tailwind Play CDN 脚本，以降低第三方脚本同源执行风险并支持离线运行。

### 操作演示
> 💡 **Tip**: 点击图表中的 **"Leaf Page" (绿色叶子节点)** 或左侧 **「开始分析」** 按钮可触发 AI 分析；点击蓝色非叶子节点仅高亮节点与子节点连线。

---

<div align="center">
  <p>Made with ❤️ by Frontend Engineer</p>
</div>

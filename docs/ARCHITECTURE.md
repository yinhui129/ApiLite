# ApiLite v3.0 架构设计文档

> **适用版本**：v3.0.0  
> **技术栈**：Tauri 2（Rust 后端） + React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + CodeMirror 6 + Vitest 5

---

## 1. 总体分层架构

ApiLite 采用 Tauri 2 的单窗口桌面架构：前端运行在系统 WebView 中，网络请求、长连接、文件持久化与系统对话框由 Rust 后端统一提供，并通过 Tauri 命令与事件通道交互。共享领域逻辑位于无 UI 依赖的 `src/common/`。

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    Renderer (React 19, src/renderer/src/)                │
│  App.tsx (壳层与全局状态) │ TitleBar │ ActivityBar │ Sidebar │ TabManager │
│  ApiWorkbench / SseWorkbench / WebSocketWorkbench / MqttWorkbench        │
│  FolderWorkbench │ HistoryPanel │ EnvModal │ ImportModal │ CurlImportModal│
│  SettingsModal │ ProjectModal │ CodeDrawer │ KeyValueTable / JsonCodeEditor│
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ tauriBridge.ts（invoke / listen）
┌───────────────────────────────────▼─────────────────────────────────────┐
│                    Tauri IPC 边界 (src-tauri/src/main.rs)                │
│  window_* · app_* · db_* · net_* · sse_* · ws_* · mqtt_* · dialog_* ·   │
│  shell_* 等命令与事件推送（sse:* / ws:* / mqtt:* / window:*）              │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ Rust 模块
┌───────────────────────────────────▼─────────────────────────────────────┐
│  src-tauri/src/                                                        │
│  main.rs (入口/窗口/托盘/命令注册) · file_db.rs (JSON 存储)                │
│  network.rs (HTTP/1.1 + HTTP/2) · sse.rs (SSE) · ws_proxy.rs (WebSocket)│
│  mqtt.rs (MQTT) · models.rs (数据结构) · state.rs (运行态)                │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼─────────────────────────────────────┐
│                共享领域层 (src/common/)                                  │
│  types.ts · paramUtils.ts · urlUtils.ts · headerConstants.ts            │
│  importers.ts · postmanExporter.ts · codeGenerator.ts · treeUtils.ts    │
│  responseFormatter.ts · responseUtils.ts · visualBodyUtils.ts           │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 2. 模块与目录职责

### 2.1 Rust 后端 (`src-tauri/src/`)

| 模块 | 职责说明 |
| :--- | :--- |
| `main.rs` | 应用入口与插件注册（dialog、os、opener）；创建 `main` 主窗口（初始 1280×820，最小 980×640；非 macOS 隐藏系统装饰，macOS 使用 Overlay 标题栏）；系统托盘；单实例锁与唤醒监听；窗口位置/尺寸保存与恢复；关闭到托盘；注册全部 Tauri 命令。 |
| `file_db.rs` | 本地明文 JSON 存储引擎：项目注册表、项目元数据、接口目录树、接口详情、环境变量、全局参数、窗口与工作区状态；采用临时文件 + rename 的原子写入并处理 Windows 文件占用回退；对项目/接口/环境 ID 做安全校验，阻止路径穿越；删除项目磁盘目录时要求目录具备项目结构标记。 |
| `network.rs` | 基于 `reqwest` 的请求引擎：支持 HTTP/1.1 与 HTTP/2（HTTPS ALPN 协商与 h2c 明文连接）、请求取消、重定向控制、超时与 SSL 证书校验选项、请求头与请求体组装，并输出实际发出的请求信息；同时提供在线文档 URL 拉取。证书校验默认开启。 |
| `sse.rs` | SSE 流式连接管理：基于 `reqwest` 流式读取，按流 ID 维护取消令牌；连接建立、数据块、结束与错误通过事件推送给前端；证书校验默认开启，可由选项关闭。 |
| `ws_proxy.rs` | WebSocket 连接代理：基于 `tokio-tungstenite`，支持自定义握手头与子协议、TLS 证书校验（默认开启）及连接生命周期管理，消息通过事件推送前端。 |
| `mqtt.rs` | 基于 `rumqttc` 的 MQTT 连接管理：连接、订阅、取消订阅、发布与断开，事件推送给前端。 |
| `models.rs` | Rust 侧数据结构（`ProjectInfo`、`ApiTreeNode`、`EnvironmentInfo`、`GlobalParams`、`RequestOptions`、`HttpResponseResult`、`WindowState` 等），通过 serde 序列化跨 IPC 传输。 |
| `state.rs` | 应用运行态（`AppState`）：存储引擎实例、进行中的请求与长连接句柄、托盘与退出标志等。 |

### 2.2 IPC 命令分组

命令在 `main.rs` 的 `tauri::generate_handler!` 中统一注册，前端通过 `src/renderer/src/bridge/tauriBridge.ts` 调用：

- **窗口与系统**：`window_minimize`、`window_maximize`、`window_close`、`window_is_maximized`、`app_show_main_window`、`app_quit`、`app_get_close_to_tray`、`app_set_close_to_tray`、`app_write_debug_log`
- **本地存储**：`db_list_projects`、`db_create_project`、`db_update_project`、`db_delete_project`、`db_get_project_tree`、`db_save_project_tree`、`db_get_api_detail`、`db_save_api_detail`、`db_delete_api`、`db_batch_import_apis`、`db_clear_project_apis`、`db_move_api`、`db_save_response_example`、`db_get_envs`、`db_save_env`、`db_delete_env`、`db_get_global_params`、`db_save_global_params`、`db_get_workspace_state`、`db_save_workspace_state`
- **网络**：`net_send_request`、`net_cancel_request`、`net_fetch_doc_url`
- **长连接**：`sse_start`、`sse_stop`、`ws_connect`、`ws_send`、`ws_disconnect`、`mqtt_connect`、`mqtt_subscribe`、`mqtt_unsubscribe`、`mqtt_publish`、`mqtt_disconnect`
- **对话框与系统**：`dialog_open_file`、`dialog_read_doc_file`、`dialog_select_directory`、`dialog_save_file`、`shell_open_path`、`shell_open_external`

事件通道（后端 → 前端）：`sse:connected`、`sse:chunk`、`sse:end`、`sse:error`、`ws:open`、`ws:message`、`ws:error`、`ws:close`、`mqtt:event`、`window:maximized-changed`。

### 2.3 共享领域层 (`src/common/`)

| 模块 | 职责说明 |
| :--- | :--- |
| `types.ts` | 全局类型定义（`ApiDetail`、`ApiTreeNode`、`ProjectInfo`、`EnvironmentInfo`、`GlobalParams`、`HttpResponseResult` 等）。 |
| `paramUtils.ts` | 公共参数继承（全局参数 + 目录公共参数 + Auth 注入 + 系统 Header）、同名覆盖检测与参数格式化。 |
| `urlUtils.ts` | URL 规范化、环境 `pre_url` 拼接、Query / Path 参数与 URL 双向同步解析。 |
| `headerConstants.ts` | 常用 HTTP Header 提示字典、HTTP/2 禁用逐跳头定义与 WebSocket 握手保留头校验。 |
| `importers.ts` | cURL 解析、Postman Collection v2/v2.1 导入、Swagger 2.0 / OpenAPI 3.0 / 3.1 转换（含 `basePath` / `host` 策略）。 |
| `postmanExporter.ts` | 导出为 Postman Collection。 |
| `codeGenerator.ts` | 多语言请求代码生成（cURL 含 `--http2`、Fetch、Axios、Python 等）。 |
| `responseFormatter.ts` / `responseUtils.ts` | 响应体美化与格式化、编码识别及 SSE 流消息聚合处理。 |
| `treeUtils.ts` / `visualBodyUtils.ts` | 目录树检索/排序/重组与可视化嵌套字段的双向转换。 |

### 2.4 前端渲染层 (`src/renderer/src/`)

- **壳层与拆分模块**：`App.tsx` 管理项目、环境、多标签页与业务状态，并把展示与副作用拆分到独立模块——`components/WorkbenchArea.tsx`（API/目录/SSE/WebSocket/MQTT 工作台与空状态渲染）、`components/AppModals.tsx`（项目、环境、导入、cURL 导入、设置弹窗挂载）、`hooks/useWorkspacePersistence.ts`（工作区快照、防抖保存与退出前 flush）、`hooks/useAppShortcuts.ts`（应用级快捷键）。`TitleBar.tsx` 为自定义标题栏；`ActivityBar.tsx` 提供 `apis` 与 `history` 两个导航入口；`Sidebar.tsx` 提供接口搜索、新建/导入面板与目录树；`TabManager.tsx` 管理标签页。
- **工作台**：
  - `ApiWorkbench.tsx`：HTTP/1.1 与 HTTP/2 调试工作台，配合 `RequestEditor.tsx`、`ResponseViewer.tsx`、`CodeDrawer.tsx`。
  - `SseWorkbench.tsx`：SSE 流式工作台，支持事件流与消息聚合视图、环形缓冲流控。
  - `WebSocketWorkbench.tsx`：WebSocket 全双工工作台，支持握手配置、心跳保活与连续帧消息流。
  - `MqttWorkbench.tsx`：MQTT 连接、订阅与发布工作台。
  - `FolderWorkbench.tsx`：目录元信息与目录级公共参数配置。
- **管理与辅助界面**：`EnvModal.tsx`（Cookie 管理器、全局参数、全局变量与环境管理）、`ImportModal.tsx` / `CurlImportModal.tsx`（多源导入）、`SettingsModal.tsx`（主题与字体缩放、请求超时与重定向、SSL 证书校验、托盘与版本检查）、`ProjectModal.tsx`（项目 CRUD 与删除确认）、`HistoryPanel.tsx`（请求历史）、`MoveToModal.tsx`、`JsonCodeEditor.tsx`、`KeyValueTable.tsx`、`VariableInput.tsx`、`VisualFieldEditor.tsx`、`VisualFieldModal.tsx`、`Tooltip.tsx`、`ErrorBoundary.tsx`、`FeedbackContext.tsx`。
- **工具层 (`utils/`)**：`scriptSandbox.ts`（脚本沙箱）、`workspaceState.ts`（工作区状态）、`requestHistory.ts`、`themePresets.ts` / `themeManager.ts`、`updateChecker.ts`（更新检查，当前未配置在线发布源）、`importHelpers.ts`、`apiFactories.ts`（新建接口与快捷请求的默认详情模板）。

---

## 3. 本地磁盘存储模型 (`FileDB`)

所有业务数据以人类可读的明文 JSON 存储，不依赖私有数据库或云端账号体系：

```text
<userData>/                                    # Windows: %APPDATA%\ApiLite\，macOS: ~/Library/Application Support/ApiLite/，Linux: ~/.config/ApiLite/
├── offline-projects.json                      # 本地项目注册表（支持自定义项目路径）
├── workspace-state.json                       # 工作区状态（当前项目、标签页、侧栏等）
├── window-state.json                          # 窗口位置与尺寸
└── offline-data/
    └── <project_id>/                          # 默认项目存储目录
        ├── project.json                       # 项目名称、简介、创建与更新时间
        ├── global_params.json                 # 全局 Header/Query/Body/Vars/Auth/Cookie/脚本
        ├── envs/
        │   ├── index.json                     # 环境索引列表
        │   └── <env_id>.json                  # 单环境配置（services 与变量 list）
        └── apis/
            ├── index.json                     # 目录树索引（folder 与 api 节点层级、排序）
            └── <target_id>.json               # 单个接口或目录的完整配置
```

**安全约束**：项目 ID、接口目标 ID 与环境 ID 在拼接文件名/目录名前都会经过合法性校验，非法 ID 直接拒绝读写；删除项目并勾选清理磁盘时，仅当目标目录确认属于本项目（包含 `project.json`、项目结构子目录或位于应用数据目录内）才会执行递归删除。前端对使用自定义路径的项目要求输入项目名称二次确认。

---

## 4. 主题与设计系统

- 样式基于 Tailwind CSS v4 与语义化 CSS 变量 Token，定义于 `src/renderer/src/index.css` 与 `src/renderer/src/utils/themePresets.ts`。
- 默认浅色预设为 **暖米白棕金 (`warm-ivory`)**，配套深色预设为 **黑曜暖金 (`warm-dark`)**，另提供 `default-light`、`default-dark`、`cyber-teal`、`midnight-purple`、`sunset-amber` 共 7 套主题，并通过 `themeManager.ts` 支持 90% ~ 120% 界面字体缩放。

---

## 5. 安全与网络默认值

- HTTP/HTTPS、SSE 与 WebSocket 的 TLS 证书校验**默认开启**（`rejectUnauthorized` 默认为 `true`），仅当用户在前端设置中显式关闭时才会跳过校验；
- 后端证书校验参数默认值为严格模式，前端各入口（请求发送、设置弹窗、WebSocket 工作台、SSE 工作台）统一读写同一配置键；
- 脚本在沙箱函数作用域内执行，通过受控上下文对象访问变量与响应数据；
- 应用不包含遥测上报；当前版本未配置在线发布源，更新检查不会发起任何外网请求。

---

## 6. 构建、测试与打包

- **前端测试**：`npm test`（Vitest，`vitest.config.mjs` 配置，覆盖导入器、代码生成、参数与 URL 工具、响应处理、主题、更新检查、工作区状态、接口模板与组件渲染等 15 个测试文件）；
- **后端测试**：`cd src-tauri && cargo test`（覆盖存储 CRUD、递归目录删除、ID 安全校验、项目删除保护、窗口状态与 URL 构建等）；
- **类型检查与前端构建**：`npm run typecheck`（`tsc --noEmit`）、`npm run build`（`tsc && vite build`，产物输出到 `dist/`）；
- **代码检查**：`npm run lint`（ESLint 10 + typescript-eslint，覆盖 `src/` 与 `tests/`；TypeScript 7 暂未提供供 typescript-eslint 使用的编译 API，依赖中 `typescript` 别名指向 `@typescript/typescript6` 兼容包，`@typescript/native` 别名提供 TS 7 的 `tsc`）；
- **持续集成**：`.github/workflows/ci.yml` 在推送与 PR 时运行类型检查、ESLint、Vitest 与 `cargo test`；
- **桌面打包**：`npm run tauri:build`（Tauri Bundler，Windows 默认目标为 NSIS 安装包，见 `src-tauri/tauri.conf.json`）；
- **应用标识**：`productName` 为 `ApiLite`，`identifier` 为 `com.apilite.app`，版本号 `3.0.0`。

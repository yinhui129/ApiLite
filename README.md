<p align="center">
  <img src="public/icon.png" width="108" height="108" alt="ApiLite logo">
</p>

<h1 align="center">ApiLite</h1>

<p align="center">
  <strong>专为开发者打造的纯本地、轻量级 API 研发与调试工作台</strong><br>
  <em>Tauri 2 + Rust 后端 · 零登录 · 零数据上报 · 100% 本地明文 JSON 存储</em>
</p>

<p align="center">
  <a href="README.md">简体中文</a> | <a href="README_EN.md">English</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="License">
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-blue?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/Privacy-100%25%20Local-success?style=flat-square" alt="Privacy">
  <img src="https://img.shields.io/badge/Zero-Telemetry-brightgreen?style=flat-square" alt="Zero Telemetry">
</p>

---

## 为什么选择 ApiLite？

现有 API 调试工具正转向强制云端同步与账号登录，而 ApiLite 选择了另一条路：

- **无需登录**：打开即用，无网或弱网环境同样可用；
- **数据留在本机**：所有的 Authorization 凭证、API Key、Cookie 与接口定义只保存在你的硬盘上，不上传任何第三方服务；
- **明文 JSON 存储**：项目文件夹即项目，易于迁入 Git 管理、备份与迁移；
- **轻量高效**：基于 Tauri 2 与系统 WebView，安装包小、内存占用低；
- **多协议调试**：HTTP/1.1、HTTP/2、SSE、WebSocket 与 MQTT。

---

## 核心功能

### 本地明文 JSON 存储

所有业务数据以标准、人类可读的 JSON 文件保存在本地：

```text
<userData>/                                    # Windows: %APPDATA%\ApiLite\，macOS: ~/Library/Application Support/ApiLite/，Linux: ~/.config/ApiLite/
├── offline-projects.json                      # 本地项目注册表（支持自定义项目路径）
├── workspace-state.json                       # 工作区状态（当前项目、标签页、侧栏折叠等）
├── window-state.json                          # 窗口位置与尺寸
└── offline-data/
    └── <project_id>/                          # 默认项目存储目录
        ├── project.json                       # 项目名称、简介、创建与更新时间
        ├── global_params.json                 # 全局 Header/Query/Body/Vars/Cookie 与脚本配置
        ├── envs/
        │   ├── index.json                     # 环境索引
        │   └── <env_id>.json                  # 环境变量组（支持多服务前置 URL）
        └── apis/
            ├── index.json                     # 目录树索引（目录与接口层级、排序）
            └── <target_id>.json               # 单个接口或目录的完整配置
```

- 可将项目指定到任意自定义文件夹，直接纳入 Git 进行协作与版本管理；
- 支持多项目切换、编辑项目名称与简介、解绑管理或彻底删除本地文件夹。

### HTTP / HTTPS 接口调试

- 支持 **HTTP/1.1** 与 **HTTP/2**（HTTPS ALPN 协商与 h2c 明文连接）；
- 方法覆盖 GET、POST、PUT、DELETE、PATCH、OPTIONS、HEAD 等，支持取消进行中的请求；
- 多种请求体模式：`none`、`form-data`、`x-www-form-urlencoded`、`json` / `raw`、`binary`、`msgpack`；
- 变量占位符 `{{variable}}` 可用于 URL、Query、Headers、Auth 与 Body，并提供输入联想与悬停求值预览；
- 公共参数继承（全局参数、目录公共参数与系统 Header）、参数覆盖提示与批量编辑；
- 鉴权：继承父级、Bearer Token、Basic Auth、API Key；
- 前置（Pre-request）与 tests 脚本沙箱（基于受限函数作用域，详见 `src/renderer/src/utils/scriptSandbox.ts`）；
- 响应查看、请求历史与底层实际请求报文还原。

### SSE 流式推送调试

- 卡片视图与原始报文视图双视图，支持事件筛选与折叠；
- 环形缓冲流控，长时间接收大量事件也不卡顿；
- 切换标签页后流式会话继续监听，关闭标签页才断开连接。

### WebSocket 全双工工作台

- 支持 `ws://` 与 `wss://`，可自定义 Headers 与子协议；
- 拖拽式分屏、自动心跳保活、消息方向筛选与关键字搜索、连续帧序号。

### MQTT 调试

- 后端基于 `rumqttc` 管理连接，支持连接、订阅、取消订阅、发布与断开，事件推送到前端工作台。

### 导入与代码生成

- **导入**：cURL 命令、Postman Collection v2/v2.1、Swagger 2.0 / OpenAPI 3.0 / 3.1（JSON / YAML，本地文件或在线 URL，支持 `$ref` 解包）；
- **导出**：Postman Collection 导出；
- **代码生成**：cURL、Fetch、Axios、Python 等请求代码，支持 `--http2` 标识。

### 主题与外观

- 内置 7 套主题预设：`warm-ivory`（暖米白棕金，默认）、`warm-dark`（黑曜暖金）、`default-dark`、`default-light`、`cyber-teal`、`midnight-purple`、`sunset-amber`；
- 支持 90% ~ 120% 界面字体缩放；
- 自定义标题栏与托盘最小化。

---

## 最新构建产物（Windows x64）

项目根目录已放置基于当前源码重新构建的最新 exe 产物：

- `ApiLite.exe`：免安装主程序，双击即可运行；
- `ApiLite_3.0.0_x64-setup.exe`：NSIS 安装包。

版本、构建时间、大小与 SHA256 校验值详见 [README_EXE.md](README_EXE.md)。

---

## 本地开发与构建

### 环境要求

- Node.js >= 20.0.0
- Rust 工具链（通过 [rustup](https://rustup.rs) 安装）
- Tauri 2 的系统依赖，详见 [Tauri 官方前置要求](https://v2.tauri.app/start/prerequisites/)

### 常用命令

```bash
# 安装依赖
npm install

# 启动前端开发服务器（http://localhost:5173）
npm run dev

# 启动完整桌面应用（含 Rust 后端）
npm run tauri:dev

# 运行前端单元测试（Vitest）
npm test

# 类型检查（不产出文件）
npm run typecheck

# ESLint 静态检查
npm run lint

# 类型检查与前端构建
npm run build

# 运行 Rust 后端单元测试
cd src-tauri && cargo test

# 打包桌面安装包
npm run tauri:build
```

打包产物由 Tauri 输出，Windows 默认目标为 NSIS 安装包（见 `src-tauri/tauri.conf.json`）。

### 项目结构

```text
.
├── src/
│   ├── common/                  # 跨端共享领域逻辑（导入器、代码生成、参数与 URL 工具等）
│   └── renderer/src/
│       ├── App.tsx              # 应用壳层与全局状态
│       ├── bridge/tauriBridge.ts# 前端调用 Tauri 命令的桥接层
│       ├── components/          # 各工作台与弹窗组件（WorkbenchArea、AppModals 等）
│       ├── hooks/               # 应用级 Hook（工作区持久化、快捷键）
│       └── utils/               # 主题、脚本沙箱、工作区状态、接口模板等工具
├── src-tauri/
│   ├── src/
│   │   ├── main.rs              # 应用入口与 Tauri 命令注册
│   │   ├── file_db.rs           # 本地 JSON 存储引擎
│   │   ├── network.rs           # HTTP/1.1 与 HTTP/2 请求引擎
│   │   ├── sse.rs               # SSE 流式连接管理
│   │   ├── ws_proxy.rs          # WebSocket 连接管理
│   │   ├── mqtt.rs              # MQTT 连接管理
│   │   ├── models.rs            # 数据模型
│   │   └── state.rs             # 应用运行态
│   └── tauri.conf.json          # Tauri 应用配置
├── tests/                       # 前端单元测试
├── .github/workflows/ci.yml     # CI：类型检查、ESLint、Vitest、Cargo test
└── docs/                        # 架构与需求文档
```

---

## 隐私与安全

- **纯本地**：核心调试与存储能力不依赖联网，也无需注册账号；
- **零遥测**：应用内不包含用户行为分析或统计上报；
- **证书校验默认开启**：HTTPS、WSS 与 SSE 连接默认验证服务端证书，仅在用户于设置中显式关闭 SSL 校验时放行；
- **路径与数据保护**：存储层校验项目、接口、环境 ID，拒绝路径穿越；删除自定义路径项目时需输入项目名二次确认。

---

## 文档

- [架构设计文档](docs/ARCHITECTURE.md)
- [产品需求文档 v2](docs/PRD_v2.md)

---

## 开源许可证

本项目遵循 [MIT License](LICENSE) 许可协议开源。

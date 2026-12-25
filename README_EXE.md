# ApiLite Windows 构建产物说明

本文档对应项目根目录中的最新构建产物，基于当前源码重新构建生成。

## 构建信息

| 项目 | 值 |
| --- | --- |
| 应用版本 | 3.0.0 |
| 构建时间 | 2026-12-25 |
| 目标平台 | Windows x64 |
| 构建命令 | `npm run tauri:build` |
| 工具链 | Node.js v24.19.0 / Rust 1.100.1 / Tauri CLI 2.13 |
| 构建源目录 | `src-tauri/target/release/` |

## 根目录产物

| 文件 | 说明 | 大小 | SHA256 |
| --- | --- | --- | --- |
| `ApiLite.exe` | 主程序可执行文件，免安装，双击即可运行 | 20,393,984 字节（19.46 MiB） | `F0CF03881C5737E9EEC6F82905FDBB682D4522551BEB48AB5E420FEF00F4FB54` |
| `ApiLite_3.0.0_x64-setup.exe` | NSIS 安装包（perMachine 安装模式） | 4,849,669 字节（4.62 MiB） | `5C635589BC31EC70B90224DCA969BEC23D8044DDECC9AEC6D7CAF5D3B9927749` |

## 使用方式

- **免安装运行**：直接双击根目录 `ApiLite.exe`。前端资源已随 Tauri 一起打包进可执行文件，无需额外部署 `dist/` 目录。
- **安装到系统**：运行 `ApiLite_3.0.0_x64-setup.exe`，按向导完成安装（perMachine 模式需要管理员权限）。
- **运行环境**：Windows 10/11 x64，需系统已安装 Microsoft Edge WebView2 Runtime（Windows 11 默认内置）；无需联网、无需登录。
- **数据存储**：默认位于 `%APPDATA%\ApiLite\`，全部为本地明文 JSON 文件；可在应用内将项目指向任意自定义目录。

## 重新构建

```bash
npm install
npm run tauri:build
```

构建完成后，主程序输出在 `src-tauri/target/release/ApiLite.exe`，安装包输出在 `src-tauri/target/release/bundle/nsis/ApiLite_3.0.0_x64-setup.exe`。

更多功能、开发命令与架构说明见 [README.md](README.md)、[README_EN.md](README_EN.md) 与 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

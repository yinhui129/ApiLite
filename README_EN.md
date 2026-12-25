<p align="center">
  <img src="public/icon.png" width="108" height="108" alt="ApiLite logo">
</p>

<h1 align="center">ApiLite</h1>

<p align="center">
  <strong>A lightweight, local-first API development and debugging workbench.</strong><br>
  <em>Tauri 2 + Rust backend · No Login · No Telemetry · 100% Local Plaintext JSON</em>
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

## Why ApiLite?

Modern API clients increasingly push mandatory cloud sync and account login. ApiLite takes a different approach:

- **No login required**: open and use, including in offline or air-gapped environments;
- **Data stays on your machine**: authorization credentials, API keys, cookies and endpoint definitions remain on your local disk;
- **Plaintext JSON storage**: a project folder is a project, easy to put under Git, back up or migrate;
- **Lightweight**: built on Tauri 2 with the system WebView — small installers and low memory usage;
- **Multi-protocol debugging**: HTTP/1.1, HTTP/2, SSE, WebSocket and MQTT.

---

## Key Features

### Local Plaintext JSON Storage

All business data is stored as standard, human-readable JSON files:

```text
<userData>/                                    # Windows: %APPDATA%\ApiLite\, macOS: ~/Library/Application Support/ApiLite/, Linux: ~/.config/ApiLite/
├── offline-projects.json                      # Local project registry (supports custom project paths)
├── workspace-state.json                       # Workspace state (active project, tabs, sidebar, etc.)
├── window-state.json                          # Window position and size
└── offline-data/
    └── <project_id>/                          # Default project directory
        ├── project.json                       # Project name, description and timestamps
        ├── global_params.json                 # Global Header/Query/Body/Vars/Cookie and scripts
        ├── envs/
        │   ├── index.json                     # Environment index
        │   └── <env_id>.json                  # Environment variables (with multi-service base URLs)
        └── apis/
            ├── index.json                     # Tree index (folders and endpoints, ordering)
            └── <target_id>.json               # Full endpoint or folder configuration
```

- Place a project in any custom folder and manage it with Git;
- Switch between multiple projects, edit names/descriptions, unbind from management or delete the local folder.

### HTTP / HTTPS Debugging

- **HTTP/1.1** and **HTTP/2** (HTTPS ALPN negotiation and plaintext h2c);
- GET, POST, PUT, DELETE, PATCH, OPTIONS, HEAD, plus request cancellation;
- Body modes: `none`, `form-data`, `x-www-form-urlencoded`, `json` / `raw`, `binary`, `msgpack`;
- `{{variable}}` placeholders in URL, Query, Headers, Auth and Body, with auto-complete and hover evaluation preview;
- Shared parameter inheritance (global params, folder params, system headers), override indicators and batch editing;
- Auth: inherit from folder, Bearer Token, Basic Auth, API Key;
- Pre-request and test scripts with a sandbox runner (see `src/renderer/src/utils/scriptSandbox.ts`);
- Response viewer, request history and actual wire-request inspection.

### SSE (Server-Sent Events) Streaming

- Card view and raw frame view, with event filtering and expandable payloads;
- Ring buffer flow control keeps the UI responsive under high-frequency streams;
- Streaming continues in the background when switching tabs and stops when the tab is closed.

### WebSocket Full-Duplex Workbench

- `ws://` and `wss://` with custom handshake headers and subprotocols;
- Draggable split panels, automatic heartbeat ping, direction filtering, keyword search and frame sequence numbers.

### MQTT Debugging

- Backed by `rumqttc`: connect, subscribe, unsubscribe, publish and disconnect, with events pushed to the workbench.

### Import and Code Generation

- **Import**: cURL commands, Postman Collection v2/v2.1, Swagger 2.0 / OpenAPI 3.0 / 3.1 (JSON / YAML, local file or remote URL, with `$ref` dereferencing);
- **Export**: Postman Collection export;
- **Code generation**: cURL (with `--http2`), Fetch, Axios, Python and more.

### Themes and Appearance

- 7 built-in theme presets: `warm-ivory` (default), `warm-dark`, `default-dark`, `default-light`, `cyber-teal`, `midnight-purple`, `sunset-amber`;
- UI font scaling from 90% to 120%;
- Custom title bar and minimize-to-tray support.

---

## Development & Building

### Prerequisites

- Node.js >= 20.0.0
- Rust toolchain (installed via [rustup](https://rustup.rs))
- Tauri 2 system dependencies — see [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

### Common Commands

```bash
# Install dependencies
npm install

# Start the frontend dev server (http://localhost:5173)
npm run dev

# Start the full desktop app (with the Rust backend)
npm run tauri:dev

# Run frontend unit tests (Vitest)
npm test

# Type-check only (no emit)
npm run typecheck

# ESLint
npm run lint

# Type-check and build the frontend
npm run build

# Run Rust backend unit tests
cd src-tauri && cargo test

# Package the desktop app
npm run tauri:build
```

Packaging is produced by Tauri Bundler; the Windows default target is an NSIS installer (see `src-tauri/tauri.conf.json`).

### Project Structure

```text
.
├── src/
│   ├── common/                  # Shared domain logic (importers, codegen, param & URL utils, etc.)
│   └── renderer/src/
│       ├── App.tsx              # App shell and global state
│       ├── bridge/tauriBridge.ts# Bridge to Tauri commands
│       ├── components/          # Workbenches and modals
│       └── utils/               # Themes, script sandbox, workspace state, etc.
├── src-tauri/
│   ├── src/
│   │   ├── main.rs              # Entry point and Tauri command registration
│   │   ├── file_db.rs           # Local JSON storage engine
│   │   ├── network.rs           # HTTP/1.1 and HTTP/2 engine
│   │   ├── sse.rs               # SSE stream management
│   │   ├── ws_proxy.rs          # WebSocket proxy
│   │   ├── mqtt.rs              # MQTT management
│   │   ├── models.rs            # Data models
│   │   └── state.rs             # Runtime state
│   └── tauri.conf.json          # Tauri configuration
├── tests/                       # Frontend unit tests
└── docs/                        # Architecture and PRD documents
```

---

## Privacy & Security

- **Local-first**: core debugging and storage work without network access or an account;
- **Zero telemetry**: no analytics or usage reporting;
- **Certificate verification on by default**: HTTPS, WSS and SSE connections validate server certificates unless the user explicitly disables SSL verification in Settings;
- **Path and data protection**: project, endpoint and environment IDs are validated in the storage layer to block path traversal; deleting a custom-path project requires typing the project name to confirm.

---

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Product Requirements Document v2](docs/PRD_v2.md)

---

## License

This project is licensed under the [MIT License](LICENSE).

# Tauri Vue 设备控制台

基于 Tauri 2 + Vue 3 + TypeScript + Vite + Element Plus 的桌面设备调试工具，包含串口/TCP、WebSocket、MQTT、SQLite 示例，以及设置中心、权限、axios 请求封装、Tauri 日志和自动更新。

## 开发

```sh
pnpm install
pnpm dev
pnpm tauri dev
pnpm build
pnpm build:test
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 浏览器界面预览 |
| `pnpm tauri dev` | 桌面开发：串口、TCP、WebSocket、MQTT、SQLite、通知、更新 |
| `pnpm build` | 生产构建 |
| `pnpm build:test` | 测试环境构建，保留 sourcemap 且不压缩 |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | Rust 单元测试 |

## 环境与更新

- `.env`：应用名称、默认语言、GitHub 仓库。
- `.env.development` / `.env.test` / `.env.production`：API 地址 `VITE_API_BASE`、官网地址 `VITE_OFFICIAL_URL`；测试和生产环境还可配置更新检查延迟 `VITE_UPDATE_STARTUP_DELAY` 和自动重启延迟 `VITE_UPDATE_RESTART_DELAY`（单位秒，默认 10 / 30）。
- 自动更新使用 Tauri 官方 `tauri-plugin-updater`，更新源和公钥配置在 `src-tauri/tauri.conf.json`，更新清单为 GitHub Releases 的 `latest.json`。
- 更新日志优先读取 GitHub Releases API；API 限流或请求失败时回退读取仓库 `CHANGELOG.md`。

## 项目结构

| 路径 | 说明 |
| --- | --- |
| `src/App.vue`、`src/components`、`src/views` | Element Plus 主框架、设置中心与示例页面 |
| `src/api`、`src/utils/request.ts` | axios 请求封装与接口示例 |
| `src/directives`、`src/stores/user.ts` | 权限指令、用户态与路由权限 |
| `src/router`、`src/menu`、`src/i18n` | 路由、菜单与双语文案 |
| `src/stores` | 主题、语言、侧栏、通知、自动更新、设备配置 |
| `src/services` | 串口/TCP、MQTT、SQLite、桌面能力与更新日志调用 |
| `src/utils/logger.ts` | Tauri 日志，通过 Rust `app_log` 按日期写入日志目录 |
| `src-tauri` | Rust 后端命令、插件权限与 Tauri 配置 |
| `.github/workflows/release.yml` | macOS 构建与 GitHub Releases 发布流水线 |
| `.github/workflows/repair-updater-json.yml` | 手动修复已发布版本的 `latest.json` 下载地址 |

SQLite 数据库位于应用数据目录 `database/app.sqlite3`，日志位于应用日志目录 `YYYY-MM-DD.log`，MQTT 密码仅保存在当前页面内存中。

## 发布

发布流水线位于 `.github/workflows/release.yml`，推送 `v*` 标签后自动构建 macOS 安装包并创建已发布的 GitHub Release；发布时由 `scripts/release-notes.mjs` 从 `CHANGELOG.md` 提取当前版本章节写入 Release 正文。

### 首次配置

在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中配置：

| 类型 | 名称 | 内容 |
| --- | --- | --- |
| Variable | `TAURI_UPDATER_PUBLIC_KEY` | 更新签名公钥 `.key.pub` 的内容，需与 `src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey` 一致 |
| Secret | `TAURI_SIGNING_PRIVATE_KEY` | 更新签名私钥 `.key` 的内容 |
| Secret | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 私钥口令，没有则留空 |

首次生成签名密钥：

```sh
mkdir -p ~/.tauri
pnpm tauri signer generate -w ~/.tauri/tauri-vue.key
```

已经有可用密钥时不要重新生成，否则旧版本无法验证新更新。更换仓库时同步修改 `.env` 的 `VITE_GITHUB_REPOSITORY`、各环境文件的 `VITE_OFFICIAL_URL`、`src-tauri/tauri.conf.json` 的 `endpoints` 以及 `src-tauri/capabilities/default.json` 的外链权限。

### 发布新版本

以发布 `0.1.1` 为例：

1. 将 `package.json` 的 `version` 改为 `0.1.1`，并在 `CHANGELOG.md` 中增加 `## 0.1.1` 条目。
2. 提交版本改动并推送 `main`：

```sh
git add package.json CHANGELOG.md
git commit -m "Release v0.1.1"
git push origin main
```

3. 打标签并推送，触发发布流水线：

```sh
git tag -a v0.1.1 -m "Release v0.1.1"
git push origin v0.1.1
```

4. 打开 GitHub **Actions → Desktop release**，等待 macOS 构建完成，生成 `app` 和 `dmg` 安装包。Windows 和 Linux 构建当前已在流水线中注释停用，需要时取消注释即可恢复。
5. 流水线会把 `CHANGELOG.md` 中当前版本章节写入 Release 正文并直接创建已发布 Release，无需手动 Publish。可到 **Releases** 检查安装包、签名文件和 `latest.json`；发布完成后已安装的旧版本即可在 **设置 → 关于** 中检查到更新，并在「更新日志」中看到该正文内容。

注意：

- 标签必须严格等于 `v` + `package.json` 中的 `version`，否则流水线报错 `Tag and app version differ`。
- `CHANGELOG.md` 必须包含与 `package.json` 版本对应的 `## 版本号` 章节（如 `## 0.1.1`），否则流水线读取更新日志失败。
- 流水线在构建结束后会把 `latest.json` 中的 `api.github.com` 资产地址改写为 GitHub Releases 直链，避免匿名 API 限流导致更新下载 403。已发布版本可手动运行 **Repair updater manifest** 工作流修复。
- `TAURI_UPDATER_PUBLIC_KEY`、`TAURI_SIGNING_PRIVATE_KEY` 等未配置时流水线会失败。
- 当前只构建 Apple Silicon macOS（`aarch64-apple-darwin`）；需要 Intel macOS、Linux 或 Windows 时再恢复对应的矩阵项。

### 本地打包

```sh
pnpm tauri build --bundles app,dmg
```

产物位于 `src-tauri/target/release/bundle/`。可以先用旧版本安装包安装，再发布新版本，在 **设置 → 关于** 中验证检查更新、下载、重启安装和桌面通知。

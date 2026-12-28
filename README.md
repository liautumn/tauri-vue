# Tauri Vue 设备控制台

基于 Tauri 2、Vue 3、TypeScript、Vite 和 Quasar 的桌面工具。应用启动时最大化并使用原生窗口标题栏。

## 开发

```sh
pnpm install --frozen-lockfile
pnpm tauri dev
pnpm build
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

`pnpm dev` 提供浏览器版界面预览。串口、TCP、WebSocket、MQTT、SQLite 和桌面通知需要通过 `pnpm tauri dev` 验证。各平台的系统依赖参见 Tauri 的开发环境文档。

## 环境配置

通用配置保存在 `.env`，包括应用名称、默认语言和 GitHub 仓库。开发、测试、生产分别加载 `.env.development`、`.env.test`、`.env.production`。各环境的 API 基础地址使用 `VITE_API_BASE`，测试与生产地址为占位值，当前设备示例通过 Tauri 调用本机能力。

使用 `pnpm tauri:build:test` 打包测试环境，使用 `pnpm tauri build` 打包生产环境。`VITE_` 变量会公开在前端。签名私钥和口令通过 Actions Secrets 注入。更换发布仓库时，同时更新 Tauri 更新端点和链接权限。

## 项目结构

| 目录 | 职责 |
| --- | --- |
| `src/layouts`、`src/views` | 用 Quasar 布局、表单、弹窗和表格组成各个页面 |
| `src/router`、`src/i18n`、`src/stores` | 路由与菜单权限、双语文案、应用和示例设置 |
| `src/services`、`src/composables` | 类型化的 Tauri 调用与设备页面共用逻辑 |
| `src-tauri/src` | 串口/TCP、MQTT、SQLite 与活动日志 |
| `src-tauri/capabilities` | 主窗口可用的 Tauri 插件权限 |

SQLite 示例在应用数据目录的 `database/app.sqlite3` 中保存记录。活动日志按日期写入系统提供的应用日志目录。MQTT 密码只存放在当前页面内存中。反馈在 GitHub 问题编辑器中提交，选中的图片可复制后粘贴到编辑器。

## 发布与更新

更新源使用 `liautumn/tauri-vue` 的 GitHub Releases。各版本的变化记录在[更新日志](CHANGELOG.md)。

### 配置签名

首次配置时，在项目根目录生成 Tauri 更新签名密钥。已经发布支持更新的版本时，继续使用原来的密钥对。

```sh
mkdir -p ~/.tauri
pnpm tauri signer generate -w ~/.tauri/tauri-vue.key
```

在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中设置以下值。

| 类型 | 名称 | 内容 |
| --- | --- | --- |
| Variable | `TAURI_UPDATER_PUBLIC_KEY` | `.key.pub` 文件的完整内容 |
| Secret | `TAURI_SIGNING_PRIVATE_KEY` | `.key` 文件的完整内容 |
| Secret | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 私钥口令（如果设置了口令） |

### 配置 HTTPS 推送凭据

1. 在 GitHub 账号的 **Settings → Developer settings → Personal access tokens → Fine-grained tokens** 中点击 **Generate new token**。
2. **Resource owner** 选 `liautumn`，**Repository access** 选 **Only select repositories**，再选 `tauri-vue`。在 **Repository permissions** 中把 **Contents** 设为 **Read and write**。
3. 推送提示 `Username` 时输入 `liautumn`。提示 `Password` 时粘贴个人访问令牌（PAT）并回车。终端粘贴时不会显示字符。令牌只在终端提示处输入。

### 推送已有标签

例如本地已有 `v0.1.0`，先检查标签所指提交的 `package.json`，确认 `version` 为 `0.1.0`。

```sh
git show v0.1.0:package.json
```

确认后直接推送标签。遇到 `Invalid username or token` 时，按上节配置令牌，再运行这条命令。

```sh
git -c credential.username=liautumn push origin v0.1.0
```

### 发布新版本

以发布 `0.1.1` 为例，先在 `main` 提交本次要发布的功能改动，再把 `package.json` 的 `version` 改为 `0.1.1`，并在 `CHANGELOG.md` 添加对应条目。应用界面、安装包和工作流都读取 `package.json` 的版本。

创建标签前，可以检查本地和远端是否已存在同名标签。如果已有标签，先按上节检查它指向的版本。如果版本不匹配，请换一个未使用的版本号，并同步修改版本号、更新日志和下面命令里的标签。

```sh
git tag --list v0.1.1
git ls-remote --tags origin refs/tags/v0.1.1
```

```sh
git add package.json CHANGELOG.md
git diff --cached --stat
git commit -m "Release v0.1.1" &&
git -c credential.username=liautumn push origin main &&
git tag -a v0.1.1 -m "Release v0.1.1" &&
git -c credential.username=liautumn push origin v0.1.1
```

### 检查构建和发布草稿

1. 推送标签后，在 GitHub 仓库的 **Actions → Desktop release** 打开对应版本的运行记录，确认 Linux、macOS 和 Windows 构建都成功。
2. 到 **Releases** 打开该版本的草稿，检查安装包、签名和 `latest.json`。
3. 将 `CHANGELOG.md` 中对应版本的条目复制到 Release 正文，再点击 **Publish release**。已安装的旧版本可以在发布后发现更新，应用内的「更新日志」也从这里读取。

Linux x86_64 发布 DEB 和 RPM，macOS 分别发布 Apple Silicon 和 Intel 版本，Windows x86_64 发布 NSIS 安装版和独立运行版。

### 本地打包和应用内更新

在 macOS 本地打包 `.app` 和 `.dmg` 用于试装，产物位于 `src-tauri/target/release/bundle/`。

```sh
pnpm tauri build --bundles app,dmg
```

使用 GitHub 发布的安装版时，在 **设置 → 关于** 依次点击 **检查更新 → 下载 → 安装**。「自动更新」开启后会定期检查并通知，发现新版后可在界面下载安装。Windows 独立运行版通过下载新版 `.exe` 手动更新。

## 图标

原生安装包使用 `src-tauri/icons` 中的 Tauri 图标。使用 1024×1024 的 PNG 源图重新生成时运行 `pnpm tauri icon src-tauri/app-icon.png`。导航和设置中的 Logo 使用 `public/logo.png`。

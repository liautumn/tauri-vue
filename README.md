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

更新源使用当前仓库 `liautumn/tauri-vue` 的 GitHub Releases。请将 Tauri 更新签名公钥设为仓库变量 `TAURI_UPDATER_PUBLIC_KEY`，私钥及其口令分别存入 Actions Secrets `TAURI_SIGNING_PRIVATE_KEY` 与 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。公钥是密钥文件的内容。更新安装包须由同一把私钥签名。

同步更新 `package.json`、`src-tauri/Cargo.toml` 和 `src-tauri/tauri.conf.json` 中的版本，然后推送匹配的 `v<版本>` 标签。发布工作流生成安装包、签名和 `latest.json`，并上传到 GitHub Releases 草稿。确认各平台构建成功后发布草稿。日常开发构建可以检查更新日志，签名更新流程使用发布构建。

## 图标

原生安装包使用 `src-tauri/icons` 中的 Tauri 图标。使用 1024×1024 的 PNG 源图重新生成时运行 `pnpm tauri icon src-tauri/app-icon.png`。导航和设置中的 Logo 使用 `public/logo.png`。

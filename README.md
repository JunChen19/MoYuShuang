# 摸鱼爽

摸鱼爽是一个社区应用，提供公屏聊天、吃瓜发帖、每日签到、游戏时长申报、小鱼干榜单和管理看台。前端使用 React 和 Vite，认证、数据库、存储和服务端入口使用 Supabase。游戏截图自动复核可运行在独立的私有 OCR 进程中。

[打开摸鱼爽](https://junchen19.github.io/MoYuShuang/)

## 游客与账号

- 游客打开摸鱼大厅即可预览公屏消息、吃瓜故事和排行榜，也可以从桌面侧栏或手机底栏直接进入这些页面。
- 通过「登录 / 注册」使用用户名和密码加入社区。登录后可签到领小鱼干、发消息、发帖和申报游戏时长。
- 注册和登录依赖已部署的 Supabase 数据库迁移及 `account` 函数。发布时按[账号验收](docs/design/features/identity-profile.md#验收)检查生产站点连接的项目。

## 本机启动

需要 Node.js 22.12+、Supabase CLI 和 Docker。按[本机配置](docs/operations.md#本机配置)准备 Edge Function 环境变量、启动本机 Supabase，再填写前端环境变量。运行 `npm run dev`，打开 Vite 打印的本机地址。

## 检查与部署

```sh
npm run build
npm run test:db
```

每次功能更新同步修改本 README，提交并推送到 GitHub，确认对应版本已发布到 GitHub Pages。推送 `main` 会触发现有发布工作流。

- [运行与部署](docs/operations.md)
- [游戏截图 OCR 服务](services/game-review/README.md)
- [首版设计评审](docs/design/README.md)

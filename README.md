# 摸鱼爽

摸鱼爽是一个社区应用，提供公屏聊天、吃瓜发帖、每日签到、游戏时长申报、小鱼干榜单和管理看台。前端使用 React 和 Vite，认证、数据库、存储和服务端入口使用 Supabase。游戏截图自动复核可运行在独立的私有 OCR 进程中。

[打开摸鱼爽](https://junchen19.github.io/MoYuShuang/)

## 本机启动

需要 Node.js 22.12+、Supabase CLI 和 Docker。按[本机配置](docs/operations.md#本机配置)准备 Edge Function 环境变量、启动本机 Supabase，再填写前端环境变量。运行 `npm run dev`，打开 Vite 打印的本机地址。

## 检查与部署

```sh
npm run build
npm run test:db
```

- [运行与部署](docs/operations.md)
- [游戏截图 OCR 服务](services/game-review/README.md)
- [首版设计评审](docs/design/README.md)

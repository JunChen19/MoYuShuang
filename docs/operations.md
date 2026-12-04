# 摸鱼爽运行与部署

## 本机配置

1. 在仓库根目录执行 `npm ci`。按下文的 [Edge 变量](#edge-变量) 用本机专用值创建 `supabase/functions/.env`，然后执行 `supabase start`。如果本机堆栈已启动，执行 `supabase migration up --local` 应用待执行迁移，并在另一终端运行 `supabase functions serve --env-file supabase/functions/.env` 以载入函数环境变量和热更新。API 默认使用端口 `54321`，Studio 使用 `54323`。[Supabase 本机函数运行方式](https://supabase.com/docs/guides/functions/development-environment)
2. 用 `supabase status` 查看本机 API URL 和 publishable key（旧版 CLI 显示为 anon key）。在仓库根目录创建 `.env.local`，将它们分别填到 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`。仓库提供的默认值指向远程项目，本机联调需显式指定本机值。
3. 执行 `npm run dev`，打开 Vite 打印的地址。普通用户可自行注册。管理员首登和截图自动复核需要按下文另行配置。
4. `npm run build` 执行 TypeScript 检查并生成 `dist/`，可用 `npm run preview` 本机预览。`npm run test:db` 使用 PGlite 验证迁移、业务事务、身份与权限及自动复核队列。结束本机联调后执行 `supabase stop`。

### Edge 变量

本机与生产使用独立的值。Supabase 在函数运行时注入 `SUPABASE_URL`、`SUPABASE_ANON_KEY` 和 `SUPABASE_SERVICE_ROLE_KEY`。浏览器构建只需要 API URL 和公开 key。[Supabase 函数环境变量](https://supabase.com/docs/guides/functions/secrets)

| 环境变量 | 用途 |
| --- | --- |
| `ACCOUNT_EMAIL_DOMAIN` | 用于内部身份地址的项目控制域名。为该域禁用邮件投递，并在同一环境中保持此域名稳定。 |
| `ACCOUNT_HMAC_VERSION` | 新账号使用的映射版本，对应 `ACCOUNT_HMAC_KEYS` 的一个键。只允许英文字母、数字、下划线和连字符，最多 32 个字符。 |
| `ACCOUNT_HMAC_KEYS` | 版本到密钥的 JSON 对象。每个密钥至少 32 字节，使用密钥管理器生成的独立随机值。 |
| `ACCOUNT_BOOTSTRAP_TOKEN` | 管理员首次交接时临时注入的高熵令牌，至少 32 字节。 |
| `GAME_REVIEW_WORKER_SECRET` | OCR worker 网关专用密钥。函数与私有进程使用同一个随机值，至少 32 个字符。 |

轮换身份 HMAC 密钥时，先将新版本和密钥加到 `ACCOUNT_HMAC_KEYS`，再切换 `ACCOUNT_HMAC_VERSION`。现有账号按创建时的版本登录。保留所有仍被账号引用的旧版本及其密钥，并用旧账号登录和新账号注册验证轮换。

## 生产部署

### 后端

1. 在专用 Supabase 项目中启用 Auth 和 Storage，设置生产站点 URL，关闭原生公开注册和 Email signup，将 Auth 最低密码长度配置为至少 8，并使其与首次初始化口令兼容。确认项目 API 暴露 `public`，并在应用迁移前启用 `pg_cron`。`supabase/config.toml` 是本机配置，托管项目在 Dashboard 中核对对应设置。
2. 登录 Supabase CLI，链接部署目标，预览迁移后执行迁移。以下命令适用于 Supabase CLI 3，从仓库根目录执行，替换项目引用。[Supabase CLI 命令](https://supabase.com/docs/reference/cli/introduction)

   ```sh
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push --remote --dry-run
   supabase db push --remote
   ```

3. 在 Dashboard 的 Edge Function Secrets 中配置 [Edge 变量](#edge-变量)，或使用 `supabase secrets set --env-file /secure/path/edge.env` 导入由密钥管理器生成的受保护文件。按仓库配置部署三个函数，保留 `verify_jwt = false`。

   ```sh
   supabase functions deploy account
   supabase functions deploy verify-game-files
   supabase functions deploy game-review-worker
   ```

   `account` 接收公开注册与登录请求，由函数执行频控和凭据校验。`verify-game-files` 用 Auth 验证 Bearer 会话后核验提交者的私有截图。`game-review-worker` 验证专用网关密钥，按任务租约授权访问。
4. 从受限环境执行[管理员首次交接](#管理员首次交接)，然后按需启动 [OCR 服务](#ocr-服务与截图保留)。

### 前端

仓库 Settings → Pages 的发布源为 Deploy from a branch，分支选 `gh-pages`，目录选 `/(root)`。推送到 `main` 会触发 `Deploy GitHub Pages` 工作流，也可在 Actions 中选择 `main` 手动触发。工作流使用 Node.js 24 和 `npm ci` 安装锁定的依赖，把生成的 `dist/` 与 `.nojekyll` 同步到 `gh-pages`，通过普通提交保留分支历史。[GitHub Pages 分支发布](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

工作流用默认 `GITHUB_TOKEN` 推送发布分支，然后通过 Pages API 显式请求构建。即使产物和当前分支一致，工作流仍会发出请求，便于重试。发布状态见 Actions 中 GitHub 生成的 `pages build and deployment` 记录。[Pages 构建请求 API](https://docs.github.com/en/rest/pages/pages#request-a-github-pages-build)

如需切换前端连接的 Supabase 项目，在 Settings → Secrets and variables → Actions → Variables 中设置仓库变量 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`。缺省时使用源码中的远程项目 URL 和公开 key。

Pages 构建可在本机通过 `npm run build -- --base=/MoYuShuang/` 生成，再用 `npm run preview -- --base=/MoYuShuang/` 验证。Pages 使用 URL 片段保存前端路由。发布后，从站点首页进入 `/MoYuShuang/#/chat`、`/MoYuShuang/#/stories`、`/MoYuShuang/#/profile` 和 `/MoYuShuang/#/admin`，并刷新各页面。[摸鱼爽首页](https://junchen19.github.io/MoYuShuang/)

本机默认启动以及 `npm run build` 的根路径构建仍使用 `/chat` 等常规路由。将根路径构建部署到其他静态站点时，为页面请求配置 `/index.html` 的 SPA 回退，并优先返回真实静态文件。

## 管理员首次交接

由受限进程注入下列环境变量，执行 `node scripts/bootstrap-admin.mjs`。本机可使用环回地址的 HTTP，生产使用 HTTPS。

| 环境变量 | 用途 |
| --- | --- |
| `SUPABASE_URL` | 目标项目 API 基础地址。 |
| `SUPABASE_PUBLISHABLE_KEY` | 目标项目的公开 API key。脚本按需转发为 `apikey` 请求头，本机网关需要此值。 |
| `ACCOUNT_BOOTSTRAP_TOKEN` | 与目标项目 `account` 函数相同的交接令牌。 |
| `ADMIN_INITIAL_PASSWORD` | 临时初始口令，至少 8 个字符，最多 72 字节。 |
| `ADMIN_NEW_PASSWORD` | 管理员日常登录的新口令，至少 9 个字符，最多 72 字节，须与初始口令不同。 |

脚本初始化唯一的保留账号 `admin`，验证初始口令后撤销初始化会话并改密。完成后用新口令登录管理看台，确认旧口令失效，再从函数运行时移除 `ACCOUNT_BOOTSTRAP_TOKEN`。也可在已核对的链接项目上执行 `supabase secrets unset ACCOUNT_BOOTSTRAP_TOKEN`。重复初始化会保留已完成的改密结果。口令、令牌和服务密钥通过受限环境交付，源码、前端变量和部署日志只记录非敏感状态。

## OCR 服务与截图保留

在私有主机安装 Python 3.10+、Tesseract 5，以及 `eng` 和 `chi_sim` 语言包。执行 `python -m pip install -r services/game-review/requirements.txt`，从密钥管理器注入 `GAME_REVIEW_WORKER_SECRET`，把 `GAME_REVIEW_WORKER_URL` 指向目标项目的 `/functions/v1/game-review-worker` 完整地址。可用 `TESSERACT_COMMAND` 指定可执行文件。用服务管理器运行 `python services/game-review/worker.py` 并配置进程退出后重启。[OCR 配置和本机测试](../services/game-review/README.md)

- 自动复核默认关闭。需要启用时在管理看台打开开关，下一北京时间整点开始受理仍待人工审核的申报。每次领取租约为 3 分钟，重试耗尽的任务转人工。关闭自动复核后保留 worker 轮询可继续清理截图。
- 未关联申报的上传在 24 小时后到期。已通过或驳回的申报证据在结案 30 天后进入清理，待审证据随申报保留。当前实现由 worker 的领取请求触发清理检查，检查间隔至少 5 分钟，调用 Storage 删除私有原图后才清理数据库凭证。停止 worker 进程会暂停这条定期清理路径，重启后继续处理。
- 游戏申报以北京时间使用日计入日榜。通过后按日分钟数每满或不足 60 分钟计 2 个小鱼干，例如 66 分钟得 4 个。人工审核与自动通过共用同一笔积分逻辑，撤销通过时冲销原贡献。截图清理保留申报和积分流水。[小鱼干规则](design/features/points-rankings.md)

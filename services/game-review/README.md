# 游戏截图自动复核

数据库在北京时间整点登记游戏申报批次，私有 OCR 进程领取待审修订。开关默认关闭。部署后在管理看台启用，下一整点开始处理当时仍待审的申报。内容举报由站务人工处理。

## 部署

1. 在 Supabase 启用 pg_cron，再应用迁移并部署 Edge Function `game-review-worker`。迁移通过命名任务登记每分钟触发；由数据库取当前北京时间整点并用唯一约束防止重复登记。共用数据库应以迁移部署角色创建调度。
2. 如果应用迁移时 pg_cron 尚未启用，启用后以迁移部署角色执行以下语句。开发环境缺少 pg_cron 时，worker 轮询也会触发同一整点登记逻辑。

   ```sql
   select cron.schedule(
     'moyu-game-auto-review',
     '* * * * *',
     'select private.auto_review_tick()'
   );
   ```
3. 在 Edge Function 和私有 worker 上通过密钥管理器写入同一随机 `GAME_REVIEW_WORKER_SECRET`，建议至少 32 字节随机熵。Edge Function 由 Supabase 注入服务身份。它验证专用密钥并提供领取任务、签发对象链接和提交结论三项操作。截图签名有效期为 30 秒，只签发当前领取的私有原图。生产环境使用 HTTPS 并关闭包含查询字符串和请求头的访问日志。
4. 在项目控制的私有主机安装 Python 3.10+、Tesseract 5 和 `eng`、`chi_sim` 语言包，确认 `tesseract --list-langs` 能列出两种语言。使用 `python -m pip install -r services/game-review/requirements.txt` 安装图像解码依赖。
5. 将 `GAME_REVIEW_WORKER_URL` 设为项目 API 网关的 `/functions/v1/game-review-worker` 完整 HTTPS 地址。开发环境允许本机 HTTP。如果 API 网关要求 `apikey`，可在 worker 设置 `SUPABASE_PUBLISHABLE_KEY` 为项目公钥。worker 仅在请求 Edge 网关时发送该请求头，下载私有截图时使用短时签名链接。Tesseract 非默认位置时，设置 `TESSERACT_COMMAND`。运行 `python services/game-review/worker.py`，使用服务管理器在进程退出时重启。

私有 worker 的环境只需要专用密钥和 API 网关地址。原图在内存解码，OCR 通过标准输入和输出运行，审计记录只保留任务标识、规则版本、分钟合计和原因分类。任务租约为三分钟，失败最多处理三次，耗尽后交给人工。工作进程重启后，过期租约会自动回收。

## 规则范围

规则 1 只识别 `rules.py` 中列出的日视图标题、明细段和游戏别名。每张截图应有明确的完整日期、应用名称和整数时长。分类合计、含糊日期、小时小数、未知应用、截断行，以及同一款游戏出现在多张截图，都转人工。识别核对的是截图中的可见信息。上线启用前，应使用自己的设备截图校准标题、行分组和置信度。扩大模板或白名单时更新规则版本和测试，先部署支持相应版本的 worker 再启用新规则。

## 本地核验

```sh
node services/game-review/test-queue.mjs
python -m unittest discover -s services/game-review -p 'test_*.py'
```

数据库测试使用 PGlite，覆盖默认关闭、整点登记、权限、重复提交、关闭后重启、人工先审、用户修订、过期重领、故障转人工以及 66 分钟入账 4 分。Python 测试覆盖置信度、日期、游戏白名单、时长和重复截图。安装 Tesseract、所需语言包及测试字体时，Python 同时运行基于渲染图像的 OCR 检查。

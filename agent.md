# 代理协作约定

- 总控按功能点拆分交付任务，每项功能使用一个独立子代理，统一指定模型 `gpt-6.2-sol`。
- 每个子代理负责本功能的实现、验证与特性文档同步，明确跨功能接口和依赖。
- 总控负责集成、整体验收和获授权的部署，并汇报各项结果。

## 功能更新交付

- 每次功能更新都要同步更新根目录的 `README.md`，让功能说明、使用方式和相关配置与实际行为一致。
- 将功能变更和对应文档一并提交并推送到 GitHub。按仓库现有流程更新 GitHub Pages，并确认对应提交的部署成功、页面可访问。

## GitHub SSH 推送

- 本仓库使用已在 GitHub 登记且对 `JunChen19/MoYuShuang` 有写权限的 SSH 密钥推送。
- 为 `origin` 单独设置 SSH 推送地址，拉取可继续使用现有的 HTTPS 地址。

  ```powershell
  git remote set-url --push origin ssh://git@ssh.github.com:443/JunChen19/MoYuShuang.git
  git push --dry-run origin main
  git push origin main
  ```

- 通过 `ssh.github.com` 的 443 端口使用 SSH。首次连接时按 [GitHub 官方指纹](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints) 核对主机密钥。需要代理时使用本机环境变量 `HTTPS_PROXY`，避免把代理口令写入 SSH 命令或配置。
- 推送到 `main` 后检查 GitHub Pages 工作流和线上站点。

# Numbot AI

[![CI](https://github.com/b8vipvip/numbotai/actions/workflows/ci.yml/badge.svg)](https://github.com/b8vipvip/numbotai/actions/workflows/ci.yml)

面向 `numbot.cn` 的中英文多模态模型官网、体验页和邀请制 API 网关。首版面向单台服务器和有限数量的受邀用户。仓库不包含模型权重、生产密钥或用户数据。

[访问 GitHub Pages 静态官网](https://b8vipvip.github.io/numbotai/) · [产品中心](https://b8vipvip.github.io/numbot/products/) · [模型示例](https://b8vipvip.github.io/numbotai/#play) · [API 文档](https://b8vipvip.github.io/numbotai/#docs)

本仓库维护模型官网。产品目录由 [numbot](https://github.com/b8vipvip/numbot) 维护，首页、导航和页脚都可以直接进入产品中心。该仓库也包含整合版官网与网关。

![Numbot AI 官网主视觉](public/sky.webp)

## 三种运行状态

| 状态 | 配置 | 访客可见内容 |
| --- | --- | --- |
| 展示 | 默认值或单独托管 `pages-dist/` | 首页、三组静态示例、API 文档、价格状态、数据与隐私、使用条款。静态托管没有服务端接口 |
| 邀请测试 | 填写上游地址、模型 ID、真实数据处理说明，按需启用图片 | 使用受邀密钥查看本月用量，发起多轮对话、上传图片、停止生成。未连接的访客仍然可以看示例 |
| 平台接入 | 完成实测与审核准备，填写真实元数据，再开启 `PROVIDER_LISTING` | `GET /v1/models` 发布 OpenRouter v2.4 目录格式，平台接入仍需单独申请 |

模型 ID `numbot-multimodal` 是可以替换的公开别名。网页示例由人工预设，不是评测结果。文本价格、图片价格和联系地址默认留空。未配置 API 时，服务端返回空模型列表。

## 本地启动

使用 Node.js 24 的当前补丁版本。项目使用 Node 内置 HTTP、Fetch、SQLite 和测试模块，无需安装 npm 依赖。

```bash
cp .env.example .env
chmod 600 .env
npm run check
npm start
```

打开 [本地首页](http://127.0.0.1:3000/)。页面路由为 `/#play`、`/#docs`、`/#pricing`、`/#console`、`/#privacy` 和 `/#terms`。前端资源使用相对路径，可部署到项目子目录。GitHub Actions 在推送 main 或发起 PR 后运行测试、构建 Docker 镜像、检查容器健康状态及 Caddy 配置。

## GitHub Pages 静态官网

公开站点由 `gh-pages` 分支根目录发布。请在 `main` 修改 `public/` 中的源码。主分支的 CI 通过后会重新生成静态目录，产物变化时快进更新发布分支并请求 GitHub 构建。发布失败时可从 Actions 重新运行。仅主分支推送具备发布权限。

本地运行 `npm run build:pages` 生成 `pages-dist/`。构建只输出 HTML、CSS、浏览器脚本、图片、站点地图、robots.txt 和 `.nojekyll`。可通过 `PAGES_BASE_URL` 调整规范网址。页面中的 API 示例沿用计划中的服务地址，静态版不连接网关、不接收密钥，也不发送推理请求。实际推理及账户功能仍需独立服务。

## 架构

```mermaid
flowchart TD
  Browser["浏览器"] --> Edge["Caddy · numbot.cn"]
  Client["开发者或平台"] --> Edge
  Edge --> Web["官网与公开配置"]
  Edge --> Gateway["Node.js API 网关"]
  Gateway --> DB["SQLite · 密钥摘要、限流和月度用量"]
  Gateway --> Model["自部署推理服务"]
  Model -->|JSON 或 SSE| Gateway
```

- `public/` 提供响应式页面、示例、代码复制、费用估算和密钥控制台。仅语言偏好写入本地存储。密钥和对话保存在当前页面内存，断开连接或刷新即清空。
- `src/config.js` 生成可公开配置和模型目录。`src/chat.js` 验证请求，向固定上游转发，映射模型 ID，处理流式增量和 Token 用量。用户密钥不会发送给上游。
- `src/store.js` 使用 SQLite WAL。表内保存随机密钥的 SHA-256 摘要、标签、启用状态、限流计数与月度汇总，不写入消息正文或图片。标签使用内部编号即可。检查代理、推理服务和宿主机的实际日志策略后再发布隐私说明。

| 请求 | 权限 | 用途 |
| --- | --- | --- |
| `GET /healthz` | 公开 | 网关存活和推理配置状态。没有主动探测上游 |
| `GET /api/config` | 公开 | 站点展示字段，禁止在公开字段中填写凭据 |
| `GET /v1/models` | 公开 | 模型发现 |
| `POST /v1/chat/completions` | Bearer | 文本或图文输入，文本输出，支持 SSE |
| `GET /api/usage` | Bearer | 当前密钥本月的 UTC 用量 |

## 连接已有模型

在部署服务器的 `.env` 配置真实值，修改后重启服务。不要将此文件放入 Git、前端或镜像。

| 配置 | 说明 |
| --- | --- |
| `UPSTREAM_BASE_URL` | 完整上游前缀，通常以 `/v1` 结尾。网关追加 `/chat/completions`。使用 HTTPS，仅本机回环允许 HTTP。容器中的回环地址指向容器自身 |
| `UPSTREAM_MODEL`、`UPSTREAM_API_KEY` | 上游实际模型名称与服务端专用凭据。无认证的本机推理可留空凭据 |
| `PUBLIC_MODEL` | 发给开发者的模型 ID，文档、网关和目录同步更新 |
| `DATA_POLICY_ZH`、`DATA_POLICY_EN` | 对外展示的中英文数据处理说明。说明谁运营、日志范围、提示词和图片的保留期限、训练用途、处理地区和联系渠道。接入前根据实际情况审定条款与说明 |
| `CONTACT_EMAIL` | 对外邮箱，配置后启用邮件申请入口 |
| `IMAGE_INPUT` | 经实测确认上游支持内嵌图片后改为 `true` |
| `OUTPUT_LIMIT`、`REQUESTS_PER_MINUTE` | 网关默认每次最多输出 2048 Token，每个密钥每个自然分钟最多 20 次对话尝试，按上游能力调整 |
| `INPUT_PRICE`、`OUTPUT_PRICE` | 每百万文本 Token 的美元价格，成对配置后展示费用估算。空值表示尚未公布 |
| `IMAGE_PRICE` | 按张计价时每张美元价格。若实际上按视觉 Token 计费，先适配计量和模型目录，避免重复计算 |

上游须支持 Chat Completions 的文本输出、`max_tokens`、`temperature`、`top_p` 和 `stream_options.include_usage`。两种模式均应返回真实 `prompt_tokens` 和 `completion_tokens`。流式响应还要有结束原因和 `[DONE]`。网关拒绝缺失用量的完整成功响应，不估算 Token。已开始的异常流发送 error 事件。上游请求超时为 120 秒。

每次请求最多 64 条消息、4 张内嵌图、每张 4 MiB，整个 JSON 请求体最多 8 MiB。图片采用 Base64 数据 URL，支持 JPEG、PNG、WebP，拒绝远程 URL。首版没有音视频、图像生成、工具调用和任意上游参数透传。

## 部署到 numbot.cn

1. 在具备 Docker Compose 的服务器上检出仓库并配置 `.env`。若只启用官网，保留默认展示配置。
2. 将 `numbot.cn` 的 A 记录指向该服务器。如配置 AAAA，确保 IPv6 路由也可用。确认现有网站及反向代理不会冲突，开放 TCP 80 和 443。
3. 在项目目录启动。Caddy 负责 HTTPS，应用容器仅向 Compose 内网提供 3000 端口。

```bash
docker compose config --quiet
docker compose up -d --build --wait
curl -fsS https://numbot.cn/healthz
curl -fsS https://numbot.cn/v1/models
```

已有 HTTPS 反代时可直接运行 `npm start`，将同一域名的全部路径代理到 `127.0.0.1:3000`。关闭代理的 SSE 缓冲，读超时应大于 120 秒。更新时保留 `usage` 与 `certificates` 卷，更新前备份数据和配置。数据库备份可在停止写入后复制完整数据目录，或使用 SQLite 在线备份。回退时检出上一个已验证提交并重建，禁止删除生产数据卷。

### 签发和撤销密钥

```bash
docker compose exec app npm run keys -- issue pilot-001
docker compose exec app npm run keys -- list
docker compose exec app npm run keys -- list 2026-12
docker compose exec app npm run keys -- revoke KEY_ID
```

非容器部署去掉 `docker compose exec app` 前缀。密钥只在签发时显示一次，私下交付给对应用户。撤销操作使用 `id`，对后续请求生效。用量按成功完成时的 UTC 月份统计。失败和中断不计入完成请求数，上游可能已消耗算力。

### 联调验收

在有 Node.js 24 的可信 Bash 终端执行。使用临时测试密钥，`PUBLIC_MODEL` 与服务器一致。此命令发送两次真实的短文本推理请求，可能消耗额度。

```bash
read -rsp "Numbot API key " NUMBOT_API_KEY
echo
SITE_ORIGIN=https://numbot.cn NUMBOT_API_KEY="$NUMBOT_API_KEY" npm run verify
unset NUMBOT_API_KEY
```

验收命令检查模型列表、普通响应、SSE 增量、结束标志和用量。随后在控制台验证真实图片、多轮追问、停止生成、密钥撤销和用量隔离。CI 使用本地模拟上游，不代表生产模型实测。

## OpenRouter 上架准备

参阅 [官方申请页](https://openrouter.ai/providers/apply) 与 [提供商技术规范](https://openrouter.ai/docs/guides/providers/integration)。以下流程不自动提交申请。

1. 核实模型授权、准确名称、真实上下文、最大输出、功能范围、部署地区及定价。若模型在 Hugging Face 上有对应条目，发布目录前补充 `hugging_face_id`。
2. 准备公司域名邮箱、月度开票与对账能力，公开真实隐私与数据处理政策。对外材料不要承诺未经验证的性能或留存策略。
3. 填写 `CONTEXT_LENGTH`、`MODEL_CREATED`（真实 Unix 秒）、`DATACENTER_COUNTRY`（两位大写国家代码）、`DATACENTER_REGION` 和价格。核对目录与实际部署后设置 `PROVIDER_LISTING=true`。网关将每百万 Token 的美元价格转换为逐 Token 十进制字符串。
4. 再次运行验收，核对 `https://numbot.cn/v1/models` 与官方 schema，使用单独的合作方密钥做限速和容量测试，测量首字延时、吞吐、错误率和可用性。通过平台的正式流程递交资料、完成审核与试流量。

## 扩容与商业化边界

首版提供邀请制访问及月度用量统计。用户自助注册、充值、扣费、发票和平台结算尚未接通。付费开放前增加按请求 ID 去重的计量明细、费率版本、预算预扣与结算、失败与断流对账、风控和告警。多实例部署前将密钥与账本迁移到共享事务数据库，使用集中式限流，并对模型服务设置独立的并发保护。

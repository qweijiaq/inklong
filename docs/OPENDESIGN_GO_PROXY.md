# 在 OpenDesign 里使用 OpenCode Go

OpenDesign 0.22.x 的 BYOK OpenCode Go 路径有一个已知问题：请求没有带 `x-opencode-session`，网关会返回：

```text
400: Request is missing x-opencode-session and cannot be routed efficiently
```

这不是你的 key 配置错了。

## 方案 A：用 Local CLI / OpenCode 模式（最简单）

在 OpenDesign 里不要选 BYOK OpenCode，而选 **Local CLI / OpenCode** 或 agent `opencode`，让 OpenCode 自己发请求：

1. 在终端运行 `opencode`
2. `/connect` → OpenCode Go → 粘贴 key
3. `/models` 选模型
4. OpenDesign 里选 OpenCode 本地运行模式

这样 `x-opencode-session` 由 OpenCode 自己带，不经过 OpenDesign 的 BYOK 转发。

## 方案 B：本地代理（继续用 BYOK）

本项目带了一个小代理，专门补这个头：

```bash
cd ~/Desktop/illustrated-book
npm run proxy:go
```

它会监听：

```text
http://127.0.0.1:8791/v1
```

默认会读取本项目的 `.data/config.json` 里的 key；也可以显式传：

```bash
OPENCODE_API_KEY=oc_sk_... npm run proxy:go
```

然后在 OpenDesign 的 BYOK 里填：

| 字段 | 值 |
| --- | --- |
| Base URL | `http://127.0.0.1:8791/v1` |
| API Key | 你的 `oc_sk_...` |
| Protocol | OpenAI Chat Completions / OpenAI-compatible |
| Model | `deepseek-v4.1-flash`、`glm-5.3-flash` 等 Chat 模型 |

代理会自动加：

```text
x-opencode-session: ses_...
user-agent: opendesign-go-proxy/1.0
Authorization: Bearer oc_sk_...
```

`Fetch models` 和普通 Chat 请求都已经实测可用。

## 注意

- 代理默认把 `/v1/chat/completions` 转发到 Go 的 OpenAI 路径。
- Anthropic wire 的模型（如 MiniMax）走 `/v1/messages`，代理也做了映射，但 OpenDesign 的 BYOK 面板不一定支持切换 wire；优先用 Chat 模型。
- 代理只监听 `127.0.0.1`，不会暴露到局域网。
- 一个代理进程使用一个稳定 session id；如果重启代理，session 会变。对正常使用没有影响，只是 prompt cache 会重新建立。

# Docker Proxy

统一的 Docker Registry 反向代理入口，支持 Cloudflare Workers、Cloudflare Pages（Workers 模式）和 EdgeOne Makers Edge Functions。

## 1. 修改源站

编辑 `_worker.js` 文件最前面的配置区：

```js
const CONFIG = {
  ORIGIN: "http://docker-proxy.haoges.cn:5000",
  AUTO_LIBRARY_NAMESPACE: true,
  FORWARD_CLIENT_IP: true,
  ADD_PROXY_HEADERS: true,
};
```

- `ORIGIN`：源站地址，必须包含 `http://` 或 `https://`，不要添加路径。
- `AUTO_LIBRARY_NAMESPACE`：把简写的 `/v2/nginx/manifests/latest` 改写为 `/v2/library/nginx/manifests/latest`。多段命名空间（如 `/v2/user/nginx/...`）不会被改写。
- `FORWARD_CLIENT_IP`：透传客户端 IP。
- `ADD_PROXY_HEADERS`：增加 `X-Proxy-Cache: BYPASS` 和 `X-Proxy-Upstream` 诊断头。这里不代表边缘缓存已启用。

## 2. Cloudflare Workers 一键部署

1. 将本仓库 Fork 到自己的 GitHub 账号。
2. 点击下方按钮，选择 Fork 后的仓库并授权部署。
3. 部署完成后，可在 Workers 控制台绑定自定义域名。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/haoges/docker-proxy)

也可在 Cloudflare Dashboard 的 Workers & Pages 中导入 Git 仓库，入口文件为 `_worker.js`。

## 3. Cloudflare Pages

使用 Workers/Pages 的 Git 集成部署模式，项目根目录保留 `_worker.js`。不要把它作为普通静态站点发布；需要启用 Pages Functions/Worker 运行入口。

## 4. EdgeOne Makers

本仓库已提供入口文件：

```
edge-functions/
└── [[default]].js
```

它会导入根目录的 `_worker.js` 并调用同一套代理逻辑。通过 Makers 导入 Git 仓库时，确保项目包含根目录的 `_worker.js` 和 `edge-functions/[[default]].js`，按 Edge Functions 项目方式部署，并将请求路由覆盖到该函数。

EdgeOne Makers Edge Functions 当前有请求体大小 1 MB、CPU 时间片 200 ms 等平台限制；适合 Docker 镜像拉取代理，不适合大体积镜像 Push。部署前请核对平台最新配额和网络策略。

## 5. 请求行为

- 透传请求方法、查询参数、认证头、Range 等请求头。
- 支持 GET、HEAD、POST、PUT、PATCH、DELETE、OPTIONS。
- 保留上游 HTTP 状态码和响应头。
- 不自动跟随上游重定向，Blob 的 3xx/307 Location 会原样返回给 Docker 客户端。
- 不启用边缘缓存，避免错误缓存认证 Token、Manifest 或私有内容。
- 源站固定在代码配置中，不接受客户端传入的目标 URL，避免形成开放代理。

## 6. 测试

部署后执行：

```bash
curl -i https://你的代理域名/v2/
docker pull 你的代理域名/library/alpine:latest
```

如果源站要求特定 Host，请在源站侧配置对应虚拟主机；本实现默认让 Fetch 根据源站 URL 自动生成 Host，而不是沿用访问代理时的 Host。

## License

MIT

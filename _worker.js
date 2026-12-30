/**
 * Docker Registry 反向代理
 * 兼容 Cloudflare Workers / Cloudflare Pages Functions（_worker.js）。
 * EdgeOne Makers 使用 edge-functions/[[default]].js 入口复用本文件。
 */

// ======================== 用户配置区（优先修改这里） ========================
const CONFIG = {
  // 源站地址：填写协议、域名及端口，不要在末尾添加路径。
  ORIGIN: "http://docker-proxy.haoges.cn:5000",

  // 将 /v2/nginx/manifests/... 转换为 /v2/library/nginx/manifests/...
  // 仅匹配单段镜像名，不会改写 user/image 这类命名空间。
  AUTO_LIBRARY_NAMESPACE: true,

  // 是否透传客户端 IP 信息。
  FORWARD_CLIENT_IP: true,

  // 是否返回代理诊断响应头。
  ADD_PROXY_HEADERS: true,
};
// ==========================================================================

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function normalizeOrigin(value) {
  const origin = new URL(value);
  if (!["http:", "https:"].includes(origin.protocol)) {
    throw new Error("ORIGIN 仅支持 http:// 或 https://");
  }
  if (origin.username || origin.password) {
    throw new Error("请勿在 ORIGIN URL 中嵌入账号密码");
  }
  return origin;
}

function rewritePath(pathname) {
  if (!CONFIG.AUTO_LIBRARY_NAMESPACE) return pathname;

  // 只处理 /v2/<单段名称>/(manifests|blobs)，保留后续路径。
  return pathname.replace(
    /^\/v2\/([^/]+)\/(manifests|blobs)(?=\/|$)/,
    "/v2/library/$1/$2"
  );
}

function copyRequestHeaders(request, incomingUrl) {
  const headers = new Headers(request.headers);

  // 由 fetch 根据目标 URL 生成 Host，避免把代理域名错误传给源站。
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
  headers.delete("host");

  if (CONFIG.FORWARD_CLIENT_IP) {
    const clientIp =
      request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-real-ip");

    if (clientIp && !headers.has("x-real-ip")) {
      headers.set("x-real-ip", clientIp);
    }

    const forwardedFor = request.headers.get("x-forwarded-for");
    if (clientIp) {
      headers.set(
        "x-forwarded-for",
        forwardedFor ? `${forwardedFor}, ${clientIp}` : clientIp
      );
    }
  }

  headers.set("x-forwarded-host", incomingUrl.host);
  headers.set("x-forwarded-proto", incomingUrl.protocol.slice(0, -1));
  return headers;
}

function copyResponseHeaders(upstreamHeaders) {
  const headers = new Headers(upstreamHeaders);
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
  return headers;
}

export async function handleRequest(request) {
  let origin;
  try {
    origin = normalizeOrigin(CONFIG.ORIGIN);
  } catch (error) {
    return new Response(`Proxy configuration error: ${error.message}`, {
      status: 500,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(origin.href);
  targetUrl.pathname =
    rewritePath(incomingUrl.pathname);
  targetUrl.search = incomingUrl.search;

  const method = request.method.toUpperCase();
  if (method === "CONNECT" || method === "TRACE") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { allow: "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS" },
    });
  }

  const headers = copyRequestHeaders(request, incomingUrl);

  let upstreamResponse;
  try {
    const upstreamRequest = new Request(targetUrl.toString(), {
      method,
      headers,
      body: ["GET", "HEAD"].includes(method) ? undefined : request.body,
      redirect: "manual",
    });

    // manual 保留上游 301/302/307/308，尤其是 Docker Blob CDN 重定向。
    upstreamResponse = await fetch(upstreamRequest, { redirect: "manual" });
  } catch (error) {
    return new Response("Bad Gateway: upstream request failed", {
      status: 502,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const responseHeaders = copyResponseHeaders(upstreamResponse.headers);
  if (CONFIG.ADD_PROXY_HEADERS) {
    responseHeaders.set("x-proxy-cache", "BYPASS");
    responseHeaders.set("x-proxy-upstream", origin.host);
  }

  const noBody =
    method === "HEAD" ||
    upstreamResponse.status === 204 ||
    upstreamResponse.status === 304;

  return new Response(noBody ? null : upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

export default {
  fetch(request) {
    return handleRequest(request);
  },
};

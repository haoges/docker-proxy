/**
 * EdgeOne Makers Edge Functions 通用入口
 * [[default]] 用于匹配未被其他函数路由处理的请求。
 */
import { handleRequest } from "../_worker.js";

export function onRequest(context) {
  return handleRequest(context.request);
}

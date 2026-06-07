# 修复 AI Hub API Key 认证问题

## 问题根因
oneday-proxy 不转发 Authorization 请求头，导致 AI Hub 网关收不到 API Key，返回 400 "无效的api key"。

## 解决方案：改用 webpack devServer proxy

webpack devServer proxy 运行在 Node.js 进程中，可以完全控制请求头转发。

### 实施步骤

1. **修改 `webpack.config.js`**：配置 devServer proxy 规则
   - 路径: `/aihub-api/` → `https://ai-llm-gateway.amap.com/`
   - 添加 `changeOrigin: true`
   - 在 `onProxyReq` 中注入 `Authorization: Bearer {key}` 请求头

2. **修改 `src/services/imageEngine.ts`**：
   - 去掉 oneday-proxy，改用 `/aihub-api/v1/images/generations`
   - 通过自定义 header（如 `x-aihub-key`）把 key 从前端传到 devServer proxy
   - proxy 的 onProxyReq 中读取该 header，转换为 Authorization header

3. **修改 `src/services/skinEngine.ts`**：同样改为使用 devServer proxy

4. **重启开发服务器**：因为修改了 webpack.config.js

### 关键文件
- `/home/project/webpack.config.js`
- `/home/project/src/services/imageEngine.ts`
- `/home/project/src/services/skinEngine.ts`

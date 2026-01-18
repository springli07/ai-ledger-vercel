import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { connectToDatabase } from "./db.js";
import { registerAuthPlugin } from "./plugins/auth.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerUserRoutes } from "./routes/users.js";
import { registerAiRoutes } from "./routes/ai.js";
import { registerCategoryRoutes } from "./routes/categories.js";
import { registerTransactionRoutes } from "./routes/transactions.js";

// 创建 Fastify 实例
const app = Fastify({ logger: true });

let isInitialized = false;

const initApp = async () => {
  if (isInitialized) return;

  await connectToDatabase();

  await app.register(cors, {
    origin: true,
    credentials: true
  });

  await app.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024
    }
  });

  await registerAuthPlugin(app);
  await registerAuthRoutes(app);
  await registerUserRoutes(app);
  await registerCategoryRoutes(app);
  await registerTransactionRoutes(app);
  await registerAiRoutes(app);

  app.get("/health", async () => {
    return { status: "ok" };
  });

  await app.ready();
  isInitialized = true;
};

// Vercel Serverless Handler
export default async function handler(req: VercelRequest, res: VercelResponse) {
  await initApp();

  // 将 Vercel 请求转换为 Fastify 可处理的格式
  const response = await app.inject({
    method: req.method as "GET" | "POST" | "PUT" | "DELETE" | "PATCH" | "OPTIONS",
    url: req.url?.replace(/^\/api/, "") || "/",
    headers: req.headers as Record<string, string>,
    payload: req.body ? JSON.stringify(req.body) : undefined
  });

  // 设置响应头
  const headers = response.headers;
  Object.entries(headers).forEach(([key, value]) => {
    if (value) res.setHeader(key, value as string);
  });

  // 返回响应
  res.status(response.statusCode).send(response.body);
}

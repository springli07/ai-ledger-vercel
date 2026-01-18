import { config } from "dotenv";
import { z } from "zod";

config();

// 默认密钥配置（生产环境建议通过环境变量覆盖）
const DEFAULT_SECRETS = {
  JWT_ACCESS_SECRET: "ufCdYH3aBSnPqI63GTFeoffj4Zud0uA5lbN4o59qj4U=",
  JWT_REFRESH_SECRET: "iVkeH10IQnYMyXnnm1wuhQw20zt8+8JqPjklfvfH+4c=",
  ENCRYPTION_KEY_BASE64: "g0l5QEC5DKCyuiU1G/eatUvhtXn67wZH77i4sn4X+VE="
};

const envSchema = z.object({
  PORT: z.string().optional().default("4000"),
  MONGO_URI: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(1).default(DEFAULT_SECRETS.JWT_ACCESS_SECRET),
  JWT_REFRESH_SECRET: z.string().min(1).default(DEFAULT_SECRETS.JWT_REFRESH_SECRET),
  ENCRYPTION_KEY_BASE64: z.string().min(1).default(DEFAULT_SECRETS.ENCRYPTION_KEY_BASE64)
});

export const env = envSchema.parse(process.env);

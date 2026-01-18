import { FastifyInstance } from "fastify";
import { z } from "zod";
import { User, type UserDocument } from "../models/User";

const providerSchema = z.object({
  providerType: z.string().optional(),
  baseUrl: z.string().optional(),
  model: z.string().optional(),
  apiKey: z.string().optional()
});

const settingsSchema = z.object({
  showThinking: z.boolean().optional(),
  thinkingBudget: z.number().int().min(256).max(16384).optional(),
  provider: providerSchema.optional()
});

export const registerUserRoutes = async (app: FastifyInstance) => {
  const sanitizeUser = (user: UserDocument) => {
    const plain = user.toObject();
    // Check both apiKey and legacy apiKeyEncrypted
    const hasApiKey = !!(plain.settings?.provider?.apiKey || plain.settings?.provider?.apiKeyEncrypted);
    // 不返回 apiKey 明文给前端
    const provider = plain.settings?.provider ? {
      providerType: plain.settings.provider.providerType,
      baseUrl: plain.settings.provider.baseUrl,
      model: plain.settings.provider.model,
      hasApiKey
    } : undefined;

    return {
      id: plain._id.toString(),
      email: plain.email,
      settings: {
        showThinking: plain.settings?.showThinking,
        thinkingBudget: plain.settings?.thinkingBudget,
        provider
      }
    };
  };

  app.get(
    "/users/me",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const user = await User.findById(userId);

      if (!user) {
        return reply.code(404).send({ message: "User not found" });
      }

      return reply.send(sanitizeUser(user));
    }
  );

  app.patch(
    "/users/me",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const updates = settingsSchema.parse(request.body);

      const user = await User.findById(userId);
      if (!user) {
        return reply.code(404).send({ message: "User not found" });
      }

      // 更新 showThinking 和 thinkingBudget
      if (updates.showThinking !== undefined) {
        user.settings.showThinking = updates.showThinking;
      }
      if (updates.thinkingBudget !== undefined) {
        user.settings.thinkingBudget = updates.thinkingBudget;
      }

      // 更新 provider
      if (updates.provider) {
        if (!user.settings.provider) {
          user.settings.provider = {
            providerType: "siliconflow",
            baseUrl: "https://api.siliconflow.cn/v1",
            model: "Qwen/Qwen3-VL-30B-A3B-Thinking"
          };
        }

        if (updates.provider.providerType) {
          user.settings.provider.providerType = updates.provider.providerType;
        }
        if (updates.provider.baseUrl) {
          user.settings.provider.baseUrl = updates.provider.baseUrl;
        }
        if (updates.provider.model) {
          user.settings.provider.model = updates.provider.model;
        }
        if (updates.provider.apiKey) {
          user.settings.provider.apiKey = updates.provider.apiKey;
        }
      }

      user.markModified("settings");
      await user.save();

      return reply.send(sanitizeUser(user));
    }
  );
};

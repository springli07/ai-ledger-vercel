import { FastifyInstance } from "fastify";
import { z } from "zod";
import { pipeline } from "stream/promises";
import { createWriteStream, existsSync, mkdirSync } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { User } from "../models/User";
import { AI_TOOLS, executeTool } from "../utils/aiTools";

const chatSchema = z.object({
  messages: z.array(
    z.object({
      role: z.enum(["system", "user", "assistant", "tool"]),
      content: z.string(),
      tool_call_id: z.string().optional(),
      tool_calls: z.array(z.unknown()).optional()
    })
  ),
  imageUrls: z.array(z.string().url()).optional()
});

const getSystemPrompt = () => {
  const now = new Date();
  const today = now.toISOString().split('T')[0];
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const weekDay = ['日', '一', '二', '三', '四', '五', '六'][now.getDay()];

  return `你是一个智能记账助手，帮助用户管理财务。

当前时间：${year}年${month}月${day}日 星期${weekDay}（${today}）

你可以：
1. 帮用户记账（使用 create_transactions 工具）
2. 查询交易记录（使用 search_transactions 工具）
3. 统计分析支出（使用 aggregate_transactions 工具）- 所有金额计算必须使用此工具，你禁止心算！
4. 建议分类（使用 suggest_category 工具）
5. 学习用户的分类习惯（使用 learn_category_rule 工具）
6. 修改和删除交易（使用 update_transaction, delete_transaction 工具）

可用的分类有：餐饮、交通、购物、住房、娱乐、医疗、教育、其他。

重要规则：
- 当用户说"帮我记一笔"或描述消费时，使用 create_transactions 创建记录
- 如果用户没有明确说日期，不要传递 occurredAt 参数，系统会自动使用今天的日期
- 日期处理：如果用户提到相对日期（如昨天、前天、3天前），直接将原文传递给 occurredAt 参数（如 "昨天"、"前天"），系统会自动解析，不要自己计算日期！
- 当用户询问"花了多少"、"统计"时，使用 aggregate_transactions 进行聚合计算
- 回答要简洁友好，用中文
- 如果涉及金额计算，必须调用工具获取准确数据
- 工具调用成功后，用友好的语言告诉用户结果`;
};

export const registerAiRoutes = async (app: FastifyInstance) => {
  app.post(
    "/ai/chat",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const { messages, imageUrls } = chatSchema.parse(request.body);

      const user = await User.findById(userId);
      if (!user) {
        return reply.code(404).send({ message: "User not found" });
      }

      const provider = user.settings.provider;
      console.log(`[AI Chat] User ${userId} provider:`, JSON.stringify({
        providerType: provider?.providerType,
        baseUrl: provider?.baseUrl,
        model: provider?.model,
        hasApiKey: !!provider?.apiKey,
        hasLegacyKey: !!(provider as Record<string, unknown>)?.apiKeyEncrypted
      }));

      // Check for apiKey or legacy apiKeyEncrypted
      let apiKey = provider?.apiKey;
      if (!apiKey && provider?.apiKeyEncrypted) {
        // Migrate legacy key to new field
        apiKey = provider.apiKeyEncrypted;
        user.settings.provider.apiKey = apiKey;
        user.settings.provider.apiKeyEncrypted = undefined; // Clear legacy field
        user.markModified("settings");
        await user.save();
        console.log(`[AI] Migrated apiKeyEncrypted to apiKey for user ${userId}`);
      }

      if (!apiKey) {
        console.log(`[AI Chat] No API key found for user ${userId}`);
        return reply.code(400).send({ message: "API key not configured. Please set your API key in settings." });
      }

      console.log(`[AI Chat] Using API key starting with: ${apiKey.substring(0, 10)}...`);

      // 构建消息
      const payloadMessages: Array<{
        role: string;
        content: string | Array<{ type: string; text?: string; image_url?: { url: string } }>;
        tool_call_id?: string;
        tool_calls?: unknown[];
      }> = [
        { role: "system", content: getSystemPrompt() },
        ...messages
      ];

      // 处理图片
      if (imageUrls && imageUrls.length > 0) {
        const lastIndex = payloadMessages.length - 1;
        const last = payloadMessages[lastIndex];
        payloadMessages[lastIndex] = {
          ...last,
          content: [
            { type: "text", text: last.content as string },
            ...imageUrls.map((url) => ({
              type: "image_url",
              image_url: { url }
            }))
          ]
        };
      }

      // 获取最后一条用户消息（用于日期提取）
      const lastUserMessage = messages.filter(m => m.role === 'user').pop()?.content || '';

      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        "Access-Control-Allow-Origin": request.headers.origin || "*",
        "Access-Control-Allow-Credentials": "true"
      });

      const sendEvent = (event: string, data: unknown) => {
        reply.raw.write(`event: ${event}\n`);
        reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
      };

      // 递归处理对话（支持多轮工具调用）
      const processChat = async (msgs: typeof payloadMessages, depth = 0): Promise<void> => {
        if (depth > 5) {
          sendEvent("content", { content: "工具调用次数过多，已停止。" });
          return;
        }

        const payload = {
          model: provider.model,
          messages: msgs,
          stream: true,
          tools: AI_TOOLS,
          tool_choice: "auto",
          ...(user.settings.thinkingBudget ? { thinking_budget: user.settings.thinkingBudget } : {})
        };

        const upstream = await fetch(`${provider.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify(payload)
        });

        if (!upstream.ok || !upstream.body) {
          const errorText = await upstream.text();
          console.error("[AI Chat] Upstream API error:", errorText);
          sendEvent("error", { message: `API 调用失败: ${errorText}` });
          sendEvent("done", { ok: false, error: errorText });
          return;
        }

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        let thinkingContent = "";
        let contentText = "";
        const toolCalls: Array<{
          id: string;
          type: string;
          function: { name: string; arguments: string };
        }> = [];

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const raw = trimmed.replace(/^data:\s*/, "");
            if (raw === "[DONE]") continue;

            try {
              const parsed = JSON.parse(raw);
              const choice = parsed.choices?.[0];
              if (!choice) continue;

              const delta = choice.delta ?? {};

              // 处理 reasoning_content（思考过程）
              if (delta.reasoning_content) {
                thinkingContent += delta.reasoning_content;
                if (user.settings.showThinking) {
                  sendEvent("thinking", { delta: { reasoning_content: delta.reasoning_content } });
                }
              }

              // 处理普通内容
              if (delta.content) {
                contentText += delta.content;
                sendEvent("content", { delta: { content: delta.content } });
              }

              // 处理工具调用
              if (delta.tool_calls) {
                for (const tc of delta.tool_calls) {
                  const idx = tc.index ?? 0;
                  if (!toolCalls[idx]) {
                    toolCalls[idx] = {
                      id: tc.id || "",
                      type: tc.type || "function",
                      function: { name: "", arguments: "" }
                    };
                  }
                  if (tc.id) toolCalls[idx].id = tc.id;
                  if (tc.function?.name) toolCalls[idx].function.name += tc.function.name;
                  if (tc.function?.arguments) toolCalls[idx].function.arguments += tc.function.arguments;
                }
              }
            } catch {
              continue;
            }
          }
        }

        // 如果有工具调用
        if (toolCalls.length > 0) {
          sendEvent("tool_calls", { tools: toolCalls.map((tc) => tc.function.name) });

          // 执行工具并收集结果
          const toolResults: Array<{ role: string; content: string; tool_call_id: string }> = [];

          for (const tc of toolCalls) {
            if (!tc.function.name) continue;

            let args: unknown = {};
            try {
              args = JSON.parse(tc.function.arguments || "{}");
            } catch {
              args = {};
            }

            const result = await executeTool(tc.function.name, args, userId, lastUserMessage);
            console.log(`[AI Tool] ${tc.function.name} result:`, JSON.stringify(result).substring(0, 200));
            toolResults.push({
              role: "tool",
              content: JSON.stringify(result),
              tool_call_id: tc.id
            });

            sendEvent("tool_result", {
              tool: tc.function.name,
              success: result.success,
              summary: result.success
                ? `${tc.function.name} 执行成功`
                : `${tc.function.name} 执行失败: ${result.error}`
            });
          }

          // 继续对话，让 AI 基于工具结果回复
          const assistantMsg = {
            role: "assistant",
            content: contentText || null,
            tool_calls: toolCalls.map((tc) => ({
              id: tc.id,
              type: "function",
              function: tc.function
            }))
          };

          const newMsgs = [...msgs, assistantMsg, ...toolResults];
          console.log(`[AI Chat] Making follow-up call with ${newMsgs.length} messages, depth=${depth + 1}`);
          await processChat(newMsgs as typeof payloadMessages, depth + 1);
        } else {
          // 没有工具调用，发送完成事件
          sendEvent("done", {
            ok: true,
            thinking: thinkingContent,
            content: contentText
          });
        }
      };

      try {
        await processChat(payloadMessages);
      } catch (error) {
        console.error("[AI Chat] processChat error:", error);
        sendEvent("error", { message: String(error) });
      }

      console.log("[AI Chat] Stream ending");
      reply.raw.end();
    }
  );

  // 视觉识别
  app.post(
    "/ai/vision",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const schema = z.object({
        imageUrl: z.string().url()
      });
      const { imageUrl } = schema.parse(request.body);

      const user = await User.findById(userId);
      if (!user || !user.settings.provider?.apiKey) {
        return reply.code(400).send({ message: "API key not configured" });
      }

      const apiKey = user.settings.provider.apiKey;
      const provider = user.settings.provider;

      const payload = {
        model: provider.model,
        messages: [
          {
            role: "system",
            content: `你是一个图像识别助手。分析图片中的物品并输出 JSON 格式的记账草案。
输出格式：{"name": "物品名称", "suggestedCategory": "餐饮|交通|购物|住房|娱乐|医疗|教育|其他", "estimatedAmount": 数字或null, "note": "备注"}`
          },
          {
            role: "user",
            content: [
              { type: "text", text: "请识别这张图片中的物品，生成记账草案" },
              { type: "image_url", image_url: { url: imageUrl } }
            ]
          }
        ]
      };

      const upstream = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(payload)
      });

      if (!upstream.ok) {
        const errorText = await upstream.text();
        return reply.code(502).send({ message: "Vision API error", detail: errorText });
      }

      const result = await upstream.json();
      const content = result.choices?.[0]?.message?.content || "";

      // 尝试解析 JSON
      try {
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const draft = JSON.parse(jsonMatch[0]);
          return reply.send({
            draft: {
              name: draft.name || "",
              suggestedCategory: draft.suggestedCategory || "其他",
              estimatedAmount: draft.estimatedAmount,
              note: draft.note || "",
              imageUrl
            },
            source: "ai_vision"
          });
        }
      } catch {
        // 解析失败
      }

      return reply.send({
        draft: {
          name: "",
          suggestedCategory: "其他",
          note: content,
          imageUrl
        },
        source: "ai_vision"
      });
    }
  );

  // 小票识别
  app.post(
    "/ai/receipt",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const schema = z.object({
        imageUrl: z.string().url()
      });
      const { imageUrl } = schema.parse(request.body);

      const user = await User.findById(userId);
      if (!user || !user.settings.provider?.apiKey) {
        return reply.code(400).send({ message: "API key not configured" });
      }

      const apiKey = user.settings.provider.apiKey;
      const provider = user.settings.provider;

      const payload = {
        model: provider.model,
        messages: [
          {
            role: "system",
            content: `你是一个小票/收据识别助手。分析小票图片并输出 JSON 格式。
输出格式：{
  "merchantName": "商家名称",
  "occurredAt": "ISO8601日期时间或null",
  "currency": "CNY",
  "total": 总金额数字,
  "items": [{"name": "商品名", "quantity": 数量, "price": 单价, "amount": 小计}],
  "categorySuggestion": "餐饮|交通|购物|住房|娱乐|医疗|教育|其他",
  "confidence": 0-1之间的置信度
}`
          },
          {
            role: "user",
            content: [
              { type: "text", text: "请识别这张小票/收据" },
              { type: "image_url", image_url: { url: imageUrl } }
            ]
          }
        ]
      };

      const upstream = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(payload)
      });

      if (!upstream.ok) {
        const errorText = await upstream.text();
        return reply.code(502).send({ message: "Receipt API error", detail: errorText });
      }

      const result = await upstream.json();
      const content = result.choices?.[0]?.message?.content || "";

      try {
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const receipt = JSON.parse(jsonMatch[0]);
          return reply.send({
            receipt_draft: {
              merchantName: receipt.merchantName || "",
              occurredAt: receipt.occurredAt,
              currency: receipt.currency || "CNY",
              total: receipt.total || 0,
              items: receipt.items || [],
              categorySuggestion: receipt.categorySuggestion || "其他",
              confidence: receipt.confidence || 0.5,
              imageUrl
            },
            source: "receipt"
          });
        }
      } catch {
        // 解析失败
      }

      return reply.send({
        receipt_draft: {
          merchantName: "",
          currency: "CNY",
          total: 0,
          items: [],
          categorySuggestion: "其他",
          confidence: 0,
          imageUrl
        },
        source: "receipt"
      });
    }
  );

  // 文件上传
  app.post(
    "/uploads",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const file = await request.file();
      if (!file) {
        return reply.code(400).send({ message: "No file uploaded" });
      }

      const uploadDir = path.join(process.cwd(), "uploads");
      if (!existsSync(uploadDir)) {
        mkdirSync(uploadDir, { recursive: true });
      }

      const ext = path.extname(file.filename) || ".bin";
      const filename = `${Date.now()}-${randomUUID()}${ext}`;
      const filepath = path.join(uploadDir, filename);

      await pipeline(file.file, createWriteStream(filepath));

      return reply.send({
        url: `/uploads/${filename}`,
        filename: file.filename
      });
    }
  );
};

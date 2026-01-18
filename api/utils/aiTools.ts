import { z } from "zod";
import { Types } from "mongoose";
import { Transaction } from "../models/Transaction";
import { Category } from "../models/Category";
import { CategoryRule, isValidKeyword } from "../models/CategoryRule";
import { initializeDefaultCategories } from "../routes/categories";

// 工具定义（发送给 AI 的）
export const AI_TOOLS = [
  {
    type: "function",
    function: {
      name: "create_transactions",
      description: "创建一条或多条交易记录。用于用户说'记账'、'花了'、'买了'等场景。",
      parameters: {
        type: "object",
        properties: {
          transactions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                amount: { type: "number", description: "金额（正数）" },
                type: { type: "string", enum: ["income", "expense"], description: "收入或支出" },
                categoryName: { type: "string", description: "分类名称，如餐饮、交通、购物等" },
                description: { type: "string", description: "描述" },
                merchant: { type: "string", description: "商家名称" },
                occurredAt: { type: "string", description: "发生时间。重要：如果用户说了相对日期（如'昨天'、'前天'、'3天前'），请直接传递中文原文（如'昨天'），不要自己计算日期！系统会自动处理。如不传则默认今天。" },
                tags: { type: "array", items: { type: "string" }, description: "标签" },
                note: { type: "string", description: "备注" }
              },
              required: ["amount", "categoryName"]
            }
          }
        },
        required: ["transactions"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "update_transaction",
      description: "更新一条交易记录",
      parameters: {
        type: "object",
        properties: {
          transactionId: { type: "string", description: "交易ID" },
          amount: { type: "number", description: "金额" },
          type: { type: "string", enum: ["income", "expense"] },
          categoryName: { type: "string", description: "分类名称" },
          description: { type: "string" },
          merchant: { type: "string" },
          occurredAt: { type: "string" },
          tags: { type: "array", items: { type: "string" } },
          note: { type: "string" }
        },
        required: ["transactionId"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "delete_transaction",
      description: "删除一条交易记录",
      parameters: {
        type: "object",
        properties: {
          transactionId: { type: "string", description: "交易ID" }
        },
        required: ["transactionId"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "search_transactions",
      description: "搜索交易记录。用于用户查询'我买了什么'、'这个月花了多少'等场景。",
      parameters: {
        type: "object",
        properties: {
          startDate: { type: "string", description: "开始日期 ISO8601" },
          endDate: { type: "string", description: "结束日期 ISO8601" },
          categoryName: { type: "string", description: "分类名称" },
          type: { type: "string", enum: ["income", "expense"] },
          minAmount: { type: "number" },
          maxAmount: { type: "number" },
          keyword: { type: "string", description: "搜索关键词" },
          merchant: { type: "string" },
          limit: { type: "number", description: "返回数量限制，默认20" }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "aggregate_transactions",
      description: "聚合统计交易。用于用户问'这个月餐饮花了多少'、'各分类支出占比'等场景。所有金额计算必须使用此工具，禁止AI心算！",
      parameters: {
        type: "object",
        properties: {
          startDate: { type: "string", description: "开始日期 ISO8601" },
          endDate: { type: "string", description: "结束日期 ISO8601" },
          categoryName: { type: "string", description: "分类名称筛选" },
          type: { type: "string", enum: ["income", "expense"] },
          groupBy: { type: "string", enum: ["category", "day", "week", "month", "year"], description: "分组方式" },
          operation: { type: "string", enum: ["sum", "count", "avg"], description: "聚合操作" }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "suggest_category",
      description: "根据商家或描述建议分类",
      parameters: {
        type: "object",
        properties: {
          merchant: { type: "string" },
          description: { type: "string" }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "learn_category_rule",
      description: "学习分类规则，当用户指定某商家或关键词应该归入某分类时调用",
      parameters: {
        type: "object",
        properties: {
          categoryName: { type: "string", description: "分类名称" },
          merchant: { type: "string", description: "商家名称" },
          keyword: { type: "string", description: "关键词" }
        },
        required: ["categoryName"]
      }
    }
  }
];

// 白名单校验
const ALLOWED_TOOLS = new Set([
  "create_transactions",
  "update_transaction",
  "delete_transaction",
  "search_transactions",
  "aggregate_transactions",
  "suggest_category",
  "learn_category_rule"
]);

// Zod 校验 schemas
const createTransactionsArgsSchema = z.object({
  transactions: z.array(
    z.object({
      amount: z.number().positive(),
      type: z.enum(["income", "expense"]).optional().default("expense"),
      categoryName: z.string().min(1),
      description: z.string().optional(),
      merchant: z.string().optional(),
      occurredAt: z.string().optional(),
      tags: z.array(z.string()).optional(),
      note: z.string().optional()
    })
  )
});

const updateTransactionArgsSchema = z.object({
  transactionId: z.string().min(1),
  amount: z.number().positive().optional(),
  type: z.enum(["income", "expense"]).optional(),
  categoryName: z.string().optional(),
  description: z.string().optional(),
  merchant: z.string().optional(),
  occurredAt: z.string().optional(),
  tags: z.array(z.string()).optional(),
  note: z.string().optional()
});

const deleteTransactionArgsSchema = z.object({
  transactionId: z.string().min(1)
});

const searchTransactionsArgsSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  categoryName: z.string().optional(),
  type: z.enum(["income", "expense"]).optional(),
  minAmount: z.number().optional(),
  maxAmount: z.number().optional(),
  keyword: z.string().optional(),
  merchant: z.string().optional(),
  limit: z.number().int().min(1).max(100).optional().default(20)
});

const aggregateTransactionsArgsSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  categoryName: z.string().optional(),
  type: z.enum(["income", "expense"]).optional(),
  groupBy: z.enum(["category", "day", "week", "month", "year"]).optional(),
  operation: z.enum(["sum", "count", "avg"]).optional().default("sum")
});

const suggestCategoryArgsSchema = z.object({
  merchant: z.string().optional(),
  description: z.string().optional()
});

const learnCategoryRuleArgsSchema = z.object({
  categoryName: z.string().min(1),
  merchant: z.string().optional(),
  keyword: z.string().optional()
});

// 从用户消息中提取相对日期
const extractRelativeDateFromMessage = (message: string): string | null => {
  const relativeDates = [
    { pattern: /昨天/, value: '昨天' },
    { pattern: /前天/, value: '前天' },
    { pattern: /大前天/, value: '大前天' },
    { pattern: /(\d+)\s*天前/, value: (m: RegExpMatchArray) => `${m[1]}天前` },
    { pattern: /今天/, value: '今天' },
    { pattern: /明天/, value: '明天' },
    { pattern: /上周([一二三四五六日天])/, value: (m: RegExpMatchArray) => `上周${m[1]}` },
    { pattern: /本周([一二三四五六日天])/, value: (m: RegExpMatchArray) => `本周${m[1]}` },
  ];

  for (const { pattern, value } of relativeDates) {
    const match = message.match(pattern);
    if (match) {
      return typeof value === 'function' ? value(match) : value;
    }
  }
  return null;
};

// 辅助函数：安全解析日期，支持相对日期
const parseDate = (dateStr?: string): Date => {
  if (!dateStr) return new Date();

  const now = new Date();
  const lowerStr = dateStr.toLowerCase().trim();

  // 处理中文相对日期
  if (lowerStr === '今天' || lowerStr === 'today') {
    return now;
  }
  if (lowerStr === '昨天' || lowerStr === 'yesterday') {
    return new Date(now.getTime() - 24 * 60 * 60 * 1000);
  }
  if (lowerStr === '前天' || lowerStr === '前日') {
    return new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
  }
  if (lowerStr === '大前天') {
    return new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
  }
  if (lowerStr === '明天' || lowerStr === 'tomorrow') {
    return new Date(now.getTime() + 24 * 60 * 60 * 1000);
  }

  // 处理"X天前"格式
  const daysAgoMatch = lowerStr.match(/(\d+)\s*天前/);
  if (daysAgoMatch) {
    const days = parseInt(daysAgoMatch[1], 10);
    return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  }

  // 处理"上周X"格式
  const lastWeekMatch = lowerStr.match(/上周([一二三四五六日天])/);
  if (lastWeekMatch) {
    const dayMap: Record<string, number> = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 0, '天': 0 };
    const targetDay = dayMap[lastWeekMatch[1]] ?? 0;
    const currentDay = now.getDay();
    const diff = currentDay - targetDay + 7;
    return new Date(now.getTime() - diff * 24 * 60 * 60 * 1000);
  }

  // 处理"本周X"格式
  const thisWeekMatch = lowerStr.match(/本周([一二三四五六日天])/);
  if (thisWeekMatch) {
    const dayMap: Record<string, number> = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 0, '天': 0 };
    const targetDay = dayMap[thisWeekMatch[1]] ?? 0;
    const currentDay = now.getDay();
    const diff = targetDay - currentDay;
    return new Date(now.getTime() + diff * 24 * 60 * 60 * 1000);
  }

  try {
    const parsed = new Date(dateStr);
    // 检查是否是有效日期
    if (!isNaN(parsed.getTime())) {
      // 严格检查：如果日期与当前日期相差超过30天，认为是AI计算错误，返回今天
      const diffDays = Math.abs((parsed.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
      if (diffDays > 30) {
        console.warn(`[parseDate] Date ${dateStr} is ${Math.round(diffDays)} days from today, likely AI error. Using today.`);
        return now;
      }
      return parsed;
    }
  } catch {
    // 解析失败
  }

  // 如果解析失败，返回当前时间
  console.warn(`[parseDate] Could not parse date: ${dateStr}, using today.`);
  return new Date();
};

// 工具执行器
export const executeTool = async (
  toolName: string,
  args: unknown,
  userId: string,
  userMessage?: string
): Promise<{ success: boolean; data?: unknown; error?: string }> => {
  // 白名单校验
  if (!ALLOWED_TOOLS.has(toolName)) {
    return { success: false, error: `Unknown tool: ${toolName}` };
  }

  // 调试日志
  console.log(`[AI Tool] ${toolName}:`, JSON.stringify(args, null, 2));

  try {
    await initializeDefaultCategories(userId);

    switch (toolName) {
      case "create_transactions": {
        const { transactions } = createTransactionsArgsSchema.parse(args);
        const results = [];

        // 从用户消息中提取相对日期（作为后备）
        const userRelativeDate = userMessage ? extractRelativeDateFromMessage(userMessage) : null;
        if (userRelativeDate) {
          console.log(`[AI Tool] Extracted relative date from user message: ${userRelativeDate}`);
        }

        for (const tx of transactions) {
          const category = await Category.findOne({ userId, name: tx.categoryName });
          if (!category) {
            results.push({ error: `Category not found: ${tx.categoryName}` });
            continue;
          }

          // 智能日期处理：
          // 1. 如果AI提供了日期，先尝试解析
          // 2. 如果AI日期明显错误（超过30天）且用户消息包含相对日期，使用用户的相对日期
          // 3. 否则使用AI提供的日期或默认今天
          let occurredAt: Date;
          if (tx.occurredAt) {
            const aiDate = new Date(tx.occurredAt);
            const now = new Date();
            const diffDays = Math.abs((aiDate.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));

            if (diffDays > 30 && userRelativeDate) {
              // AI日期明显错误，使用用户消息中的相对日期
              console.log(`[AI Tool] AI date ${tx.occurredAt} is ${Math.round(diffDays)} days off, using user's relative date: ${userRelativeDate}`);
              occurredAt = parseDate(userRelativeDate);
            } else {
              occurredAt = parseDate(tx.occurredAt);
            }
          } else if (userRelativeDate) {
            // AI没提供日期但用户提到了相对日期
            occurredAt = parseDate(userRelativeDate);
          } else {
            occurredAt = new Date();
          }

          const transaction = new Transaction({
            userId,
            categoryId: category._id,
            amount: tx.amount,
            type: tx.type,
            description: tx.description || "",
            merchant: tx.merchant || "",
            tags: tx.tags || [],
            occurredAt,
            note: tx.note || "",
            source: "ai_chat"
          });
          await transaction.save();

          // 学习规则
          if (tx.merchant || tx.description) {
            await learnRule(userId, category._id.toString(), tx.merchant, tx.description);
          }

          results.push({
            id: transaction._id.toString(),
            amount: tx.amount,
            category: tx.categoryName,
            description: tx.description,
            occurredAt: occurredAt.toISOString()
          });
        }

        return { success: true, data: { created: results } };
      }

      case "update_transaction": {
        const parsed = updateTransactionArgsSchema.parse(args);
        const transaction = await Transaction.findOne({ _id: parsed.transactionId, userId });

        if (!transaction) {
          return { success: false, error: "Transaction not found" };
        }

        if (parsed.categoryName) {
          const category = await Category.findOne({ userId, name: parsed.categoryName });
          if (!category) {
            return { success: false, error: `Category not found: ${parsed.categoryName}` };
          }
          transaction.categoryId = category._id;
        }

        if (parsed.amount !== undefined) transaction.amount = parsed.amount;
        if (parsed.type) transaction.type = parsed.type;
        if (parsed.description !== undefined) transaction.description = parsed.description;
        if (parsed.merchant !== undefined) transaction.merchant = parsed.merchant;
        if (parsed.occurredAt) transaction.occurredAt = parseDate(parsed.occurredAt);
        if (parsed.tags) transaction.tags = parsed.tags;
        if (parsed.note !== undefined) transaction.note = parsed.note;

        await transaction.save();
        return { success: true, data: { updated: transaction._id.toString() } };
      }

      case "delete_transaction": {
        const { transactionId } = deleteTransactionArgsSchema.parse(args);
        const transaction = await Transaction.findOne({ _id: transactionId, userId });

        if (!transaction) {
          return { success: false, error: "Transaction not found" };
        }

        await transaction.deleteOne();
        return { success: true, data: { deleted: transactionId } };
      }

      case "search_transactions": {
        const params = searchTransactionsArgsSchema.parse(args);
        const filter: Record<string, unknown> = { userId };

        if (params.categoryName) {
          const category = await Category.findOne({ userId, name: params.categoryName });
          if (category) filter.categoryId = category._id;
        }
        if (params.type) filter.type = params.type;
        if (params.merchant) filter.merchant = new RegExp(params.merchant, "i");

        if (params.startDate || params.endDate) {
          filter.occurredAt = {};
          if (params.startDate) (filter.occurredAt as Record<string, Date>).$gte = new Date(params.startDate);
          if (params.endDate) (filter.occurredAt as Record<string, Date>).$lte = new Date(params.endDate);
        }

        if (params.minAmount !== undefined || params.maxAmount !== undefined) {
          filter.amount = {};
          if (params.minAmount !== undefined) (filter.amount as Record<string, number>).$gte = params.minAmount;
          if (params.maxAmount !== undefined) (filter.amount as Record<string, number>).$lte = params.maxAmount;
        }

        if (params.keyword) {
          filter.$or = [
            { description: new RegExp(params.keyword, "i") },
            { merchant: new RegExp(params.keyword, "i") }
          ];
        }

        const transactions = await Transaction.find(filter)
          .populate("categoryId", "name icon")
          .sort({ occurredAt: -1 })
          .limit(params.limit);

        return {
          success: true,
          data: {
            count: transactions.length,
            transactions: transactions.map((t) => ({
              id: t._id.toString(),
              amount: t.amount,
              type: t.type,
              category: (t.categoryId as unknown as { name: string })?.name,
              description: t.description,
              merchant: t.merchant,
              occurredAt: t.occurredAt
            }))
          }
        };
      }

      case "aggregate_transactions": {
        const params = aggregateTransactionsArgsSchema.parse(args);
        const match: Record<string, unknown> = { userId: new Types.ObjectId(userId) };

        if (params.categoryName) {
          const category = await Category.findOne({ userId, name: params.categoryName });
          if (category) match.categoryId = category._id;
        }
        if (params.type) match.type = params.type;

        if (params.startDate || params.endDate) {
          match.occurredAt = {};
          if (params.startDate) (match.occurredAt as Record<string, Date>).$gte = new Date(params.startDate);
          if (params.endDate) (match.occurredAt as Record<string, Date>).$lte = new Date(params.endDate);
        }

        let groupId: unknown = null;
        if (params.groupBy === "category") {
          groupId = "$categoryId";
        } else if (params.groupBy === "day") {
          groupId = { $dateToString: { format: "%Y-%m-%d", date: "$occurredAt" } };
        } else if (params.groupBy === "week") {
          groupId = { $dateToString: { format: "%Y-W%V", date: "$occurredAt" } };
        } else if (params.groupBy === "month") {
          groupId = { $dateToString: { format: "%Y-%m", date: "$occurredAt" } };
        } else if (params.groupBy === "year") {
          groupId = { $dateToString: { format: "%Y", date: "$occurredAt" } };
        }

        const accumulator =
          params.operation === "count"
            ? { $sum: 1 }
            : params.operation === "avg"
            ? { $avg: "$amount" }
            : { $sum: "$amount" };

        const pipeline: unknown[] = [
          { $match: match },
          {
            $group: {
              _id: groupId,
              value: accumulator,
              count: { $sum: 1 }
            }
          },
          { $sort: { _id: 1 } }
        ];

        if (params.groupBy === "category") {
          pipeline.push({
            $lookup: {
              from: "categories",
              localField: "_id",
              foreignField: "_id",
              as: "category"
            }
          });
          pipeline.push({ $unwind: { path: "$category", preserveNullAndEmptyArrays: true } });
        }

        const results = await Transaction.aggregate(pipeline);

        const formatted = results.map((r) => ({
          label: params.groupBy === "category" ? r.category?.name || "未知" : r._id,
          value: Math.round(r.value * 100) / 100,
          count: r.count
        }));

        const total = formatted.reduce((sum, item) => sum + item.value, 0);

        return {
          success: true,
          data: {
            total: Math.round(total * 100) / 100,
            totalCount: formatted.reduce((sum, item) => sum + item.count, 0),
            groups: formatted,
            chartType: params.groupBy === "category" ? "pie" : "bar",
            labels: formatted.map((f) => f.label),
            series: formatted.map((f) => f.value)
          }
        };
      }

      case "suggest_category": {
        const { merchant, description } = suggestCategoryArgsSchema.parse(args);

        // 先按 merchant 规则
        if (merchant) {
          const rule = await CategoryRule.findOne({
            userId,
            ruleType: "merchant",
            pattern: merchant.toLowerCase()
          });
          if (rule) {
            const category = await Category.findById(rule.categoryId);
            return {
              success: true,
              data: { category: category?.name, source: "merchant", message: "基于商家习惯推荐" }
            };
          }
        }

        // keyword 规则
        const text = `${merchant || ""} ${description || ""}`.toLowerCase();
        const keywords = text.split(/\s+/).filter(isValidKeyword);
        if (keywords.length > 0) {
          const rule = await CategoryRule.findOne({
            userId,
            ruleType: "keyword",
            pattern: { $in: keywords }
          });
          if (rule) {
            const category = await Category.findById(rule.categoryId);
            return {
              success: true,
              data: { category: category?.name, source: "keyword", message: "基于关键词习惯推荐" }
            };
          }
        }

        // 默认
        const defaultCat = await Category.findOne({ userId, name: "其他" });
        return {
          success: true,
          data: { category: defaultCat?.name || "其他", source: "default", message: "默认分类" }
        };
      }

      case "learn_category_rule": {
        const { categoryName, merchant, keyword } = learnCategoryRuleArgsSchema.parse(args);
        const category = await Category.findOne({ userId, name: categoryName });

        if (!category) {
          return { success: false, error: `Category not found: ${categoryName}` };
        }

        await learnRule(userId, category._id.toString(), merchant, keyword);
        return { success: true, data: { learned: { categoryName, merchant, keyword } } };
      }

      default:
        return { success: false, error: `Unhandled tool: ${toolName}` };
    }
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: `Validation error: ${error.message}` };
    }
    return { success: false, error: String(error) };
  }
};

// 辅助函数：学习规则
const learnRule = async (
  userId: string,
  categoryId: string,
  merchant?: string,
  keyword?: string
) => {
  if (merchant && merchant.trim().length >= 2) {
    const pattern = merchant.toLowerCase().trim();
    await CategoryRule.findOneAndUpdate(
      { userId, ruleType: "merchant", pattern },
      {
        $set: { categoryId },
        $inc: { hitCount: 1 },
        $setOnInsert: { confidence: 1.0 }
      },
      { upsert: true }
    );
    return;
  }

  if (keyword && isValidKeyword(keyword)) {
    await CategoryRule.findOneAndUpdate(
      { userId, ruleType: "keyword", pattern: keyword.toLowerCase() },
      {
        $set: { categoryId },
        $inc: { hitCount: 1 },
        $setOnInsert: { confidence: 0.8 }
      },
      { upsert: true }
    );
  }
};

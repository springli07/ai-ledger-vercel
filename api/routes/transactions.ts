import { FastifyInstance } from "fastify";
import { z } from "zod";
import { Types } from "mongoose";
import { Transaction } from "../models/Transaction";
import { Category } from "../models/Category";
import { CategoryRule, isValidKeyword } from "../models/CategoryRule";
import { initializeDefaultCategories } from "./categories";

const createTransactionSchema = z.object({
  categoryId: z.string().min(1),
  amount: z.number().positive(),
  type: z.enum(["income", "expense"]).optional(),
  description: z.string().optional(),
  merchant: z.string().optional(),
  tags: z.array(z.string()).optional(),
  occurredAt: z.string().datetime().optional(),
  source: z.enum(["manual", "ai_chat", "ai_vision", "receipt", "import"]).optional(),
  note: z.string().optional(),
  imageUrl: z.string().optional()
});

const updateTransactionSchema = z.object({
  categoryId: z.string().optional(),
  amount: z.number().positive().optional(),
  type: z.enum(["income", "expense"]).optional(),
  description: z.string().optional(),
  merchant: z.string().optional(),
  tags: z.array(z.string()).optional(),
  occurredAt: z.string().datetime().optional(),
  note: z.string().optional()
});

const querySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  categoryId: z.string().optional(),
  type: z.enum(["income", "expense"]).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  minAmount: z.coerce.number().optional(),
  maxAmount: z.coerce.number().optional(),
  keyword: z.string().optional(),
  merchant: z.string().optional(),
  tags: z.string().optional(),
  sort: z.enum(["occurredAt", "-occurredAt", "amount", "-amount"]).optional()
});

export const suggestCategory = async (
  userId: string,
  merchant?: string,
  description?: string
): Promise<{ categoryId: string; source: "merchant" | "keyword" | "default" } | null> => {
  await initializeDefaultCategories(userId);

  // 1. 先按 merchant 精确匹配规则
  if (merchant) {
    const merchantRule = await CategoryRule.findOne({
      userId,
      ruleType: "merchant",
      pattern: merchant.toLowerCase()
    }).sort({ confidence: -1, hitCount: -1 });

    if (merchantRule) {
      return { categoryId: merchantRule.categoryId.toString(), source: "merchant" };
    }
  }

  // 2. 按 keyword 模糊匹配
  const text = `${merchant || ""} ${description || ""}`.toLowerCase();
  const keywords = text.split(/\s+/).filter(isValidKeyword);

  if (keywords.length > 0) {
    const keywordRule = await CategoryRule.findOne({
      userId,
      ruleType: "keyword",
      pattern: { $in: keywords }
    }).sort({ confidence: -1, hitCount: -1 });

    if (keywordRule) {
      return { categoryId: keywordRule.categoryId.toString(), source: "keyword" };
    }
  }

  // 3. 返回默认分类"其他"
  const defaultCategory = await Category.findOne({ userId, name: "其他" });
  if (defaultCategory) {
    return { categoryId: defaultCategory._id.toString(), source: "default" };
  }

  return null;
};

export const learnCategoryRule = async (
  userId: string,
  categoryId: string,
  merchant?: string,
  description?: string
) => {
  // 优先学习 merchant 规则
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

  // 否则学习 keyword 规则
  if (description) {
    const keywords = description
      .toLowerCase()
      .split(/\s+/)
      .filter(isValidKeyword);

    for (const keyword of keywords.slice(0, 3)) {
      await CategoryRule.findOneAndUpdate(
        { userId, ruleType: "keyword", pattern: keyword },
        {
          $set: { categoryId },
          $inc: { hitCount: 1 },
          $setOnInsert: { confidence: 0.8 }
        },
        { upsert: true }
      );
    }
  }
};

export const registerTransactionRoutes = async (app: FastifyInstance) => {
  // 获取交易列表
  app.get(
    "/transactions",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const query = querySchema.parse(request.query);

      const filter: Record<string, unknown> = { userId };

      if (query.categoryId) filter.categoryId = query.categoryId;
      if (query.type) filter.type = query.type;
      if (query.merchant) filter.merchant = new RegExp(query.merchant, "i");
      if (query.tags) filter.tags = { $in: query.tags.split(",") };

      if (query.startDate || query.endDate) {
        filter.occurredAt = {};
        if (query.startDate) (filter.occurredAt as Record<string, Date>).$gte = new Date(query.startDate);
        if (query.endDate) (filter.occurredAt as Record<string, Date>).$lte = new Date(query.endDate);
      }

      if (query.minAmount !== undefined || query.maxAmount !== undefined) {
        filter.amount = {};
        if (query.minAmount !== undefined) (filter.amount as Record<string, number>).$gte = query.minAmount;
        if (query.maxAmount !== undefined) (filter.amount as Record<string, number>).$lte = query.maxAmount;
      }

      if (query.keyword) {
        filter.$or = [
          { description: new RegExp(query.keyword, "i") },
          { merchant: new RegExp(query.keyword, "i") },
          { note: new RegExp(query.keyword, "i") }
        ];
      }

      const sortField = query.sort?.replace("-", "") || "occurredAt";
      const sortOrder = query.sort?.startsWith("-") ? -1 : (query.sort ? 1 : -1);

      const skip = (query.page - 1) * query.limit;

      const [transactions, total] = await Promise.all([
        Transaction.find(filter)
          .populate("categoryId", "name icon color")
          .sort({ [sortField]: sortOrder })
          .skip(skip)
          .limit(query.limit),
        Transaction.countDocuments(filter)
      ]);

      return reply.send({
        data: transactions,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit)
        }
      });
    }
  );

  // 获取单个交易
  app.get(
    "/transactions/:id",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const { id } = request.params as { id: string };

      const transaction = await Transaction.findOne({ _id: id, userId })
        .populate("categoryId", "name icon color");

      if (!transaction) {
        return reply.code(404).send({ message: "Transaction not found" });
      }

      return reply.send(transaction);
    }
  );

  // 创建交易
  app.post(
    "/transactions",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const data = createTransactionSchema.parse(request.body);

      const category = await Category.findOne({ _id: data.categoryId, userId });
      if (!category) {
        return reply.code(400).send({ message: "Invalid category" });
      }

      const transaction = new Transaction({
        ...data,
        userId,
        occurredAt: data.occurredAt ? new Date(data.occurredAt) : new Date()
      });
      await transaction.save();

      // 学习分类规则
      await learnCategoryRule(userId, data.categoryId, data.merchant, data.description);

      const populated = await transaction.populate("categoryId", "name icon color");
      return reply.code(201).send(populated);
    }
  );

  // 更新交易
  app.patch(
    "/transactions/:id",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const { id } = request.params as { id: string };
      const data = updateTransactionSchema.parse(request.body);

      const transaction = await Transaction.findOne({ _id: id, userId });
      if (!transaction) {
        return reply.code(404).send({ message: "Transaction not found" });
      }

      if (data.categoryId) {
        const category = await Category.findOne({ _id: data.categoryId, userId });
        if (!category) {
          return reply.code(400).send({ message: "Invalid category" });
        }

        // 用户修改分类时，学习规则
        if (transaction.categoryId.toString() !== data.categoryId) {
          await learnCategoryRule(
            userId,
            data.categoryId,
            data.merchant || transaction.merchant,
            data.description || transaction.description
          );
        }
      }

      Object.assign(transaction, {
        ...data,
        occurredAt: data.occurredAt ? new Date(data.occurredAt) : transaction.occurredAt
      });
      await transaction.save();

      const populated = await transaction.populate("categoryId", "name icon color");
      return reply.send(populated);
    }
  );

  // 删除交易
  app.delete(
    "/transactions/:id",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const { id } = request.params as { id: string };

      const transaction = await Transaction.findOne({ _id: id, userId });
      if (!transaction) {
        return reply.code(404).send({ message: "Transaction not found" });
      }

      await transaction.deleteOne();
      return reply.code(204).send();
    }
  );

  // 获取分类建议
  app.post(
    "/transactions/suggest-category",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const { merchant, description } = z
        .object({
          merchant: z.string().optional(),
          description: z.string().optional()
        })
        .parse(request.body);

      const suggestion = await suggestCategory(userId, merchant, description);
      if (!suggestion) {
        return reply.code(404).send({ message: "No suggestion available" });
      }

      const category = await Category.findById(suggestion.categoryId);
      return reply.send({
        category,
        source: suggestion.source,
        message:
          suggestion.source === "merchant"
            ? "基于商家习惯推荐"
            : suggestion.source === "keyword"
            ? "基于关键词习惯推荐"
            : "默认分类"
      });
    }
  );

  // 获取统计聚合
  app.post(
    "/transactions/aggregate",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const schema = z.object({
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        categoryId: z.string().optional(),
        type: z.enum(["income", "expense"]).optional(),
        groupBy: z.enum(["category", "day", "week", "month", "year"]).optional(),
        operation: z.enum(["sum", "count", "avg"]).optional().default("sum")
      });
      const params = schema.parse(request.body);

      const match: Record<string, unknown> = { userId: new Types.ObjectId(userId) };

      if (params.categoryId) match.categoryId = new Types.ObjectId(params.categoryId);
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

      // 计算总和
      const total = results.reduce((sum, item) => sum + (item.value || 0), 0);
      const totalCount = results.reduce((sum, item) => sum + (item.count || 0), 0);

      // Transform results to include label field for frontend compatibility
      const groups = results.map((item) => {
        let label = "";
        if (params.groupBy === "category") {
          label = item.category?.name || "未知分类";
        } else {
          // For day/week/month/year, _id is already the date string
          label = item._id || "";
        }
        return {
          _id: item._id,
          label,
          value: Math.round((item.value || 0) * 100) / 100,
          count: item.count || 0
        };
      });

      return reply.send({
        data: {
          total: Math.round(total * 100) / 100,
          totalCount,
          groups
        },
        params
      });
    }
  );
};

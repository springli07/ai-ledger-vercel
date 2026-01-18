import { FastifyInstance } from "fastify";
import { z } from "zod";
import { Category, DEFAULT_CATEGORIES } from "../models/Category";

const createCategorySchema = z.object({
  name: z.string().min(1).max(50),
  icon: z.string().optional(),
  color: z.string().optional(),
  sortOrder: z.number().int().optional()
});

const updateCategorySchema = z.object({
  name: z.string().min(1).max(50).optional(),
  icon: z.string().optional(),
  color: z.string().optional(),
  sortOrder: z.number().int().optional()
});

export const initializeDefaultCategories = async (userId: string) => {
  const existing = await Category.countDocuments({ userId });
  if (existing > 0) return;

  await Category.insertMany(
    DEFAULT_CATEGORIES.map((cat) => ({
      ...cat,
      userId,
      isDefault: true
    }))
  );
};

export const registerCategoryRoutes = async (app: FastifyInstance) => {
  // 获取所有分类
  app.get(
    "/categories",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;

      // 首次访问时初始化默认分类
      await initializeDefaultCategories(userId);

      const categories = await Category.find({ userId }).sort({ sortOrder: 1 });
      return reply.send(categories);
    }
  );

  // 创建分类
  app.post(
    "/categories",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const data = createCategorySchema.parse(request.body);

      const existing = await Category.findOne({ userId, name: data.name });
      if (existing) {
        return reply.code(409).send({ message: "Category already exists" });
      }

      const category = new Category({
        ...data,
        userId,
        isDefault: false
      });
      await category.save();

      return reply.code(201).send(category);
    }
  );

  // 更新分类
  app.patch(
    "/categories/:id",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const { id } = request.params as { id: string };
      const data = updateCategorySchema.parse(request.body);

      const category = await Category.findOne({ _id: id, userId });
      if (!category) {
        return reply.code(404).send({ message: "Category not found" });
      }

      if (data.name && data.name !== category.name) {
        const existing = await Category.findOne({ userId, name: data.name });
        if (existing) {
          return reply.code(409).send({ message: "Category name already exists" });
        }
      }

      Object.assign(category, data);
      await category.save();

      return reply.send(category);
    }
  );

  // 删除分类
  app.delete(
    "/categories/:id",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const userId = request.user.sub;
      const { id } = request.params as { id: string };

      const category = await Category.findOne({ _id: id, userId });
      if (!category) {
        return reply.code(404).send({ message: "Category not found" });
      }

      if (category.isDefault) {
        return reply.code(400).send({ message: "Cannot delete default category" });
      }

      await category.deleteOne();
      return reply.code(204).send();
    }
  );
};

import { Schema, model, type InferSchemaType } from "mongoose";

const CategorySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true },
    icon: { type: String, default: "📁" },
    color: { type: String, default: "#6366f1" },
    isDefault: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0 }
  },
  { timestamps: true }
);

CategorySchema.index({ userId: 1, name: 1 }, { unique: true });

export type CategoryDocument = InferSchemaType<typeof CategorySchema>;

export const Category = model("Category", CategorySchema);

export const DEFAULT_CATEGORIES = [
  // 支出分类
  { name: "餐饮", icon: "🍔", color: "#f97316", sortOrder: 0 },
  { name: "交通", icon: "🚗", color: "#3b82f6", sortOrder: 1 },
  { name: "购物", icon: "🛒", color: "#ec4899", sortOrder: 2 },
  { name: "住房", icon: "🏠", color: "#8b5cf6", sortOrder: 3 },
  { name: "娱乐", icon: "🎮", color: "#10b981", sortOrder: 4 },
  { name: "医疗", icon: "💊", color: "#ef4444", sortOrder: 5 },
  { name: "教育", icon: "📚", color: "#06b6d4", sortOrder: 6 },
  { name: "通讯", icon: "📱", color: "#6366f1", sortOrder: 7 },
  { name: "服饰", icon: "👔", color: "#f472b6", sortOrder: 8 },
  { name: "美容", icon: "💄", color: "#fb7185", sortOrder: 9 },
  { name: "运动", icon: "🏃", color: "#22c55e", sortOrder: 10 },
  { name: "旅行", icon: "✈️", color: "#0ea5e9", sortOrder: 11 },
  { name: "宠物", icon: "🐱", color: "#f59e0b", sortOrder: 12 },
  { name: "礼物", icon: "🎁", color: "#a855f7", sortOrder: 13 },
  { name: "社交", icon: "🍻", color: "#eab308", sortOrder: 14 },
  { name: "数码", icon: "💻", color: "#64748b", sortOrder: 15 },
  { name: "家居", icon: "🛋️", color: "#78716c", sortOrder: 16 },
  { name: "水电", icon: "💡", color: "#fbbf24", sortOrder: 17 },
  // 收入分类
  { name: "工资", icon: "💰", color: "#22c55e", sortOrder: 18 },
  { name: "奖金", icon: "🎉", color: "#84cc16", sortOrder: 19 },
  { name: "投资", icon: "📈", color: "#14b8a6", sortOrder: 20 },
  { name: "兼职", icon: "💼", color: "#0891b2", sortOrder: 21 },
  { name: "红包", icon: "🧧", color: "#dc2626", sortOrder: 22 },
  { name: "退款", icon: "↩️", color: "#059669", sortOrder: 23 },
  // 其他
  { name: "其他", icon: "📦", color: "#6b7280", sortOrder: 99 }
];

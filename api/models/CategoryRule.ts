import { Schema, model, type InferSchemaType } from "mongoose";

const CategoryRuleSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    categoryId: { type: Schema.Types.ObjectId, ref: "Category", required: true },
    ruleType: { type: String, enum: ["merchant", "keyword"], required: true },
    pattern: { type: String, required: true },
    confidence: { type: Number, default: 1.0 },
    hitCount: { type: Number, default: 1 }
  },
  { timestamps: true }
);

CategoryRuleSchema.index({ userId: 1, ruleType: 1, pattern: 1 }, { unique: true });

export type CategoryRuleDocument = InferSchemaType<typeof CategoryRuleSchema>;

export const CategoryRule = model("CategoryRule", CategoryRuleSchema);

const SHORT_WORDS = new Set(["的", "了", "在", "是", "有", "和", "与", "a", "an", "the", "on", "in", "at"]);

export const isValidKeyword = (word: string): boolean => {
  if (word.length < 2) return false;
  if (SHORT_WORDS.has(word.toLowerCase())) return false;
  return true;
};

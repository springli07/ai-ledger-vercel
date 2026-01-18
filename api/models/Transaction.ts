import { Schema, model, type InferSchemaType } from "mongoose";

const TransactionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    categoryId: { type: Schema.Types.ObjectId, ref: "Category", required: true },
    amount: { type: Number, required: true },
    type: { type: String, enum: ["income", "expense"], default: "expense" },
    description: { type: String, default: "" },
    merchant: { type: String, default: "" },
    tags: { type: [String], default: [] },
    occurredAt: { type: Date, default: Date.now },
    source: {
      type: String,
      enum: ["manual", "ai_chat", "ai_vision", "receipt", "import"],
      default: "manual"
    },
    note: { type: String, default: "" },
    imageUrl: { type: String }
  },
  { timestamps: true }
);

TransactionSchema.index({ userId: 1, occurredAt: -1 });
TransactionSchema.index({ userId: 1, categoryId: 1 });
TransactionSchema.index({ userId: 1, merchant: 1 });
TransactionSchema.index({ userId: 1, description: "text", merchant: "text" });

export type TransactionDocument = InferSchemaType<typeof TransactionSchema>;

export const Transaction = model("Transaction", TransactionSchema);

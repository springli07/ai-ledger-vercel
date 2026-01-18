import { Schema, model, type InferSchemaType } from "mongoose";

const ProviderSchema = new Schema(
  {
    providerType: { type: String, required: true },
    baseUrl: { type: String, required: true },
    model: { type: String, required: true },
    apiKey: { type: String },
    apiKeyEncrypted: { type: String } // Legacy field for migration
  },
  { _id: false }
);

const SettingsSchema = new Schema(
  {
    showThinking: { type: Boolean, default: true },
    thinkingBudget: { type: Number, default: 4096 },
    provider: {
      type: ProviderSchema,
      default: {
        providerType: "siliconflow",
        baseUrl: "https://api.siliconflow.cn/v1",
        model: "Qwen/Qwen3-VL-30B-A3B-Thinking"
      }
    }
  },
  { _id: false }
);

const UserSchema = new Schema(
  {
    email: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true },
    settings: { type: SettingsSchema, default: () => ({}) }
  },
  { timestamps: true }
);

export type UserDocument = InferSchemaType<typeof UserSchema>;

export const User = model("User", UserSchema);

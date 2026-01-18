import { Schema, model, type InferSchemaType } from "mongoose";

const RefreshTokenSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    token: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    createdAt: { type: Date, default: Date.now }
  },
  { timestamps: false }
);

export type RefreshTokenDocument = InferSchemaType<typeof RefreshTokenSchema>;

export const RefreshToken = model("RefreshToken", RefreshTokenSchema);

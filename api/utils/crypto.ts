import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import { env } from "../config/env";

const key = Buffer.from(env.ENCRYPTION_KEY_BASE64, "base64");

const assertKey = () => {
  if (key.length !== 32) {
    throw new Error("ENCRYPTION_KEY_BASE64 must be 32 bytes base64");
  }
};

export const encryptSecret = (value: string) => {
  assertKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${tag.toString("base64")}.${ciphertext.toString("base64")}`;
};

export const decryptSecret = (payload: string) => {
  assertKey();
  const [ivB64, tagB64, dataB64] = payload.split(".");
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error("Invalid encrypted payload");
  }
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const data = Buffer.from(dataB64, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(data), decipher.final()]);
  return plaintext.toString("utf8");
};

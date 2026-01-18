import mongoose from "mongoose";
import { env } from "./config/env";

export const connectToDatabase = async () => {
  if (mongoose.connection.readyState === 1) {
    return;
  }

  await mongoose.connect(env.MONGO_URI);
};

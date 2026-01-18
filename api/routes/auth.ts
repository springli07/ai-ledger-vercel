import { FastifyInstance } from "fastify";
import { z } from "zod";
import { randomUUID } from "crypto";
import { User } from "../models/User";
import { RefreshToken } from "../models/RefreshToken";
import bcrypt from "bcryptjs";
import { env } from "../config/env";

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8)
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1)
});

const createTokens = async (app: FastifyInstance, userId: string) => {
  const accessToken = app.jwt.sign({ sub: userId, type: "access" }, { expiresIn: "15m" });
  const refreshToken = app.jwt.sign(
    { sub: userId, type: "refresh", jti: randomUUID() },
    { expiresIn: "30d", secret: env.JWT_REFRESH_SECRET }
  );

  await RefreshToken.create({
    userId,
    token: refreshToken,
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
  });

  return { accessToken, refreshToken };
};

export const registerAuthRoutes = async (app: FastifyInstance) => {
  app.post("/auth/register", async (request, reply) => {
    const { email, password } = credentialsSchema.parse(request.body);

    const existing = await User.findOne({ email });
    if (existing) {
      return reply.code(409).send({ message: "Email already in use" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({ email, passwordHash });

    const tokens = await createTokens(app, user.id);

    return reply.code(201).send({
      user: { id: user.id, email: user.email, settings: user.settings },
      ...tokens
    });
  });

  app.post("/auth/login", async (request, reply) => {
    const { email, password } = credentialsSchema.parse(request.body);

    const user = await User.findOne({ email });
    if (!user) {
      return reply.code(401).send({ message: "Invalid credentials" });
    }

    const matches = await bcrypt.compare(password, user.passwordHash);
    if (!matches) {
      return reply.code(401).send({ message: "Invalid credentials" });
    }

    const tokens = await createTokens(app, user.id);

    return reply.send({
      user: { id: user.id, email: user.email, settings: user.settings },
      ...tokens
    });
  });

  app.post("/auth/refresh", async (request, reply) => {
    const { refreshToken } = refreshSchema.parse(request.body);

    const stored = await RefreshToken.findOne({ token: refreshToken });
    if (!stored || stored.expiresAt.getTime() < Date.now()) {
      return reply.code(401).send({ message: "Invalid refresh token" });
    }

    try {
      const payload = app.jwt.verify(refreshToken, { secret: env.JWT_REFRESH_SECRET }) as {
        sub: string;
        type: string;
      };
      if (payload.type !== "refresh") {
        return reply.code(401).send({ message: "Invalid refresh token" });
      }

      await RefreshToken.deleteOne({ token: refreshToken });

      const tokens = await createTokens(app, payload.sub);
      return reply.send(tokens);
    } catch (error) {
      return reply.code(401).send({ message: "Invalid refresh token" });
    }
  });

  app.post("/auth/logout", async (request, reply) => {
    const { refreshToken } = refreshSchema.parse(request.body);
    await RefreshToken.deleteOne({ token: refreshToken });
    return reply.send({ ok: true });
  });
};

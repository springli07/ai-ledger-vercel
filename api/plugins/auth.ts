import { FastifyInstance } from "fastify";
import fastifyJwt from "@fastify/jwt";
import { env } from "../config/env";

export const registerAuthPlugin = async (app: FastifyInstance) => {
  await app.register(fastifyJwt, {
    secret: env.JWT_ACCESS_SECRET
  });

  app.decorate("authenticate", async (request, reply) => {
    try {
      await request.jwtVerify();
    } catch (error) {
      return reply.code(401).send({ message: "Unauthorized" });
    }
  });
};

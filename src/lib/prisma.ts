import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// Only create a pool when we need a new client, including during hot reloads.
function createPrismaClient() {
  const configuredMax = Number(process.env.DATABASE_POOL_MAX ?? 5);
  if (
    !Number.isInteger(configuredMax) ||
    configuredMax < 1 ||
    configuredMax > 50
  ) {
    throw new Error("DATABASE_POOL_MAX must be an integer between 1 and 50");
  }
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: configuredMax,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    application_name: "gearpack",
  });
  return new PrismaClient({ adapter: new PrismaPg(pool) });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

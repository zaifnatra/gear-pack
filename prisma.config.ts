import { config } from 'dotenv'
import { defineConfig } from 'prisma/config'

// Keep CLI commands consistent with Next.js without overriding explicit CI env.
config({ path: '.env.local', quiet: true })
config({ quiet: true })

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'ts-node --compiler-options {"module":"CommonJS"} prisma/seed.ts',
  },
  datasource: {
    url: process.env.DIRECT_URL || process.env.DATABASE_URL,
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
})

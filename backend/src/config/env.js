const path = require('path');
const dotenv = require('dotenv');
const { z } = require('zod');

// Single .env file at the repository root. In Docker, variables are injected
// by docker compose and this file simply won't exist (dotenv ignores that).
dotenv.config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

const postgresUrl = z
  .string()
  .regex(/^postgres(ql)?:\/\/.+/, 'must be a postgres:// or postgresql:// connection URL');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
    TRUST_PROXY: z.stringbool().default(false),

    DATABASE_URL: postgresUrl,
    TEST_DATABASE_URL: postgresUrl.optional(),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),

    JWT_SECRET: z
      .string()
      .min(32, 'must be at least 32 characters')
      .refine((s) => !/replace_with|change_me|your_/i.test(s), 'must be replaced with a real random secret'),
    JWT_EXPIRES_IN: z
      .string()
      .regex(/^\d+[mhd]$/, 'must look like 30m, 8h or 1d')
      .default('8h'),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
    // Secure cookies are only sent over HTTPS. Defaults to true in production.
    COOKIE_SECURE: z.stringbool().optional(),
    // General limit for all /api requests per IP per 15 minutes.
    API_RATE_LIMIT_MAX: z.coerce.number().int().min(50).default(1000),

    // Simulated payment gateway (no real money ever moves).
    PAYMENT_SIMULATOR_MODE: z.enum(['success', 'fail']).default('success'),
    PAYMENT_SIMULATOR_LATENCY_MS: z.coerce.number().int().min(0).max(10_000).default(300),

    // AI: 'mock' needs no API key (tests, reviewers); 'gemini' calls Google Gemini.
    LLM_PROVIDER: z.enum(['mock', 'gemini']).default('mock'),
    // unavailable = the mock AI fails every call (demo/test of an LLM outage).
    MOCK_LLM_MODE: z.enum(['normal', 'unavailable']).default('normal'),
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL: z.string().min(1).default('gemini-2.5-flash'),
    GEMINI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),
    GEMINI_EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-001'),
    // auto = use Gemini embeddings (pgvector) when a real key is set, else keyword search
    RAG_EMBEDDINGS: z.enum(['auto', 'off']).default('auto'),
    AI_MAX_TOOL_ITERATIONS: z.coerce.number().int().min(1).max(10).default(5),
    CHAT_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(15),

    // Simulated order fulfilment: placed → shipped → delivered automatically.
    ORDER_AUTO_FULFILMENT: z.stringbool().default(true),
    ORDER_AUTO_SHIP_SECONDS: z.coerce.number().int().min(5).default(60),
    ORDER_AUTO_DELIVER_SECONDS: z.coerce.number().int().min(5).default(120),
    // Lets an ADMIN back-date a delivery (to demo expired return windows).
    // Defaults to off in production.
    ORDER_BACKDATING_ENABLED: z.stringbool().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.LLM_PROVIDER === 'gemini' && !isRealGeminiKey(env.GEMINI_API_KEY)) {
      ctx.addIssue({ code: 'custom', path: ['GEMINI_API_KEY'], message: 'is required when LLM_PROVIDER=gemini (or set LLM_PROVIDER=mock)' });
    }
    if (env.NODE_ENV !== 'test') return;
    // Safety net: tests drop and recreate the schema, so they must never
    // run against a database that is not clearly a test database.
    if (!env.TEST_DATABASE_URL) {
      ctx.addIssue({ code: 'custom', path: ['TEST_DATABASE_URL'], message: 'is required when NODE_ENV=test' });
    } else if (!databaseName(env.TEST_DATABASE_URL).endsWith('_test')) {
      ctx.addIssue({ code: 'custom', path: ['TEST_DATABASE_URL'], message: 'database name must end with _test' });
    }
  });

function isRealGeminiKey(key) {
  return typeof key === 'string' && key.length >= 20 && !/your_|replace|change_me/i.test(key);
}

/** '30m' | '8h' | '1d' → seconds */
function durationToSeconds(value) {
  const amount = Number(value.slice(0, -1));
  const unit = value.slice(-1);
  return amount * { m: 60, h: 3600, d: 86400 }[unit];
}

function databaseName(url) {
  try {
    return new URL(url).pathname.replace(/^\//, '');
  } catch {
    return '';
  }
}

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // Fail fast at boot: a misconfigured server must never start silently.
  // Only variable names and messages are printed — never values.
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

const env = parsed.data;
const isTest = env.NODE_ENV === 'test';
const databaseUrl = isTest ? env.TEST_DATABASE_URL : env.DATABASE_URL;

const config = Object.freeze({
  nodeEnv: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  isTest,
  port: env.PORT,
  logLevel: isTest ? 'silent' : env.LOG_LEVEL,
  corsOrigins: env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean),
  trustProxy: env.TRUST_PROXY,
  db: Object.freeze({
    url: databaseUrl,
    name: databaseName(databaseUrl),
    poolMax: env.DB_POOL_MAX,
  }),
  auth: Object.freeze({
    jwtSecret: env.JWT_SECRET,
    jwtExpiresInSeconds: durationToSeconds(env.JWT_EXPIRES_IN),
    jwtIssuer: 'ecom-support-api',
    jwtAudience: 'ecom-support-web',
    bcryptRounds: env.BCRYPT_ROUNDS,
    cookieName: 'access_token',
    cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
  }),
  rateLimit: Object.freeze({
    apiMax: env.API_RATE_LIMIT_MAX,
  }),
  payment: Object.freeze({
    simulatorMode: env.PAYMENT_SIMULATOR_MODE,
    simulatorLatencyMs: env.PAYMENT_SIMULATOR_LATENCY_MS,
  }),
  orders: Object.freeze({
    autoFulfilment: env.ORDER_AUTO_FULFILMENT,
    autoShipAfterSeconds: env.ORDER_AUTO_SHIP_SECONDS,
    autoDeliverAfterSeconds: env.ORDER_AUTO_DELIVER_SECONDS,
    backdatingEnabled: env.ORDER_BACKDATING_ENABLED ?? env.NODE_ENV !== 'production',
  }),
  ai: Object.freeze({
    provider: env.LLM_PROVIDER,
    mockMode: env.MOCK_LLM_MODE,
    geminiApiKey: env.GEMINI_API_KEY, // never logged, never sent to the browser
    geminiModel: env.GEMINI_MODEL,
    geminiTimeoutMs: env.GEMINI_TIMEOUT_MS,
    maxToolIterations: env.AI_MAX_TOOL_ITERATIONS,
    embeddingModel: env.GEMINI_EMBEDDING_MODEL,
    embeddingsEnabled: env.RAG_EMBEDDINGS === 'auto' && isRealGeminiKey(env.GEMINI_API_KEY),
    chatRateLimitPerMinute: env.CHAT_RATE_LIMIT_PER_MINUTE,
  }),
});

module.exports = config;

// Runs before every test file (and globalSetup), before any app module loads.
// Tests never depend on secrets from your real .env file.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-jwt-secret-not-used-anywhere-else-0123456789';
process.env.JWT_EXPIRES_IN = '1h';
process.env.BCRYPT_ROUNDS = '4'; // fast hashing in tests; production uses 12
process.env.COOKIE_SECURE = 'false';
process.env.PAYMENT_SIMULATOR_LATENCY_MS = '0';
process.env.PAYMENT_SIMULATOR_MODE = 'success';
process.env.LLM_PROVIDER = 'mock';
process.env.CHAT_RATE_LIMIT_PER_MINUTE = '1000';
// Tests never call Google APIs, even if your .env has a real key.
process.env.GEMINI_API_KEY = '';
process.env.RAG_EMBEDDINGS = 'off';
// The fulfilment job is tested by calling it directly, never on a timer.
process.env.ORDER_AUTO_FULFILMENT = 'false';
process.env.ORDER_BACKDATING_ENABLED = 'true';

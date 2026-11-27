# CartCare

An online store with a built-in AI support assistant.

Customers can shop, place orders and then chat with the CartCare assistant when something goes wrong: "Where is my order?", "Can I return this?", "I want a refund". The assistant looks up the real order, reads the actual return policy and can prepare a refund. Support staff get their own console to pick up anything the assistant shouldn't handle alone.

I built this for the *Secure DevOps & Full-Stack AI* assignment. The question I kept coming back to was simple: **what happens when you let an AI anywhere near money?** Most of the interesting work in this project is the answer to that.

---

## How a refund actually works

This is the part I'm most careful about, so it's worth explaining first.

1. The customer asks for a refund in the chat.
2. The AI calls a tool that checks the order. The **backend** (not the AI) decides whether it's eligible: does the order belong to this customer, has it been delivered, is it still inside the return window for that product category, how much is left to refund?
3. If it's eligible, the AI can only **propose** the refund. The customer sees a card with **Confirm** and **Cancel** buttons. Typing "yes" in the chat isn't enough.
4. When the customer presses Confirm, the server checks every rule **again**, because things may have changed in between.
5. Refunds up to ₹5,000 are paid straight away (through a payment simulator). Anything above that goes to a human for approval.

So the AI is useful, since it understands the question and gathers the facts, but it never has the final say. Even if someone talks it into "approving" something, the backend simply won't do it.

## What's in it

**For customers**
- Product catalog, cart and checkout (payments are simulated, nothing real is charged)
- Order pages with a delivery timeline and which items can still be returned
- A chat assistant that shows what it's doing ("Checking your order…"), lets you tap one of your orders instead of typing the number, and shows order details as small cards
- A "Talk to a human" button that's always there
- Replies in English, Hindi or Hinglish, whichever you write in
- 👍 / 👎 on the assistant's answers
- Support tickets, notifications and a public return policy page

**For the support team**
- A dashboard with what needs attention right now
- A ticket queue with internal notes and replies to customers
- Escalations and refund reviews (approve, reject, or ask the customer for more information)
- Order management: mark orders as shipped or delivered
- An **AI quality** page: satisfaction rate, how often the guardrail had to correct the assistant, prompt-injection attempts, and the latest 👎 answers with the customer's comments
- For admins only: staff accounts and a full audit log

## Built with

- **Frontend:** React and Vite (plain JavaScript), React Router, Axios, Tailwind CSS, Lucide icons
- **Backend:** Node.js and Express 5, Zod for validation, pino for logging
- **Database:** PostgreSQL 16 with pgvector, using plain SQL migrations
- **AI:** Google Gemini through `@google/genai`, with function calling for the tools and embeddings for policy search
- **Testing:** Jest and Supertest
- **Infrastructure:** Docker Compose for the database

The backend is a modular monolith: routes → controllers → services → repositories. Business rules live in the services, and all SQL lives in the repositories, so it's easy to find where a decision is made.

```
backend/
  src/              the API (routes, controllers, services, repositories, middleware)
  src/ai/           the assistant: system prompt, tools, guardrails, Gemini + mock providers
  src/rag/          policy chunking, embeddings and retrieval
  db/migrations/    numbered SQL migrations
  db/catalog/       products.json for the catalog import
  policies/         return-policy.md, the document the assistant reads
  scripts/          migrate, reset, seed, create admin, import products, index the policy
  tests/            unit and integration tests
frontend/
  src/              pages, components, layouts, API client, auth and cart context
docker-compose.yml
.env.example
```

## Database schema

![CartCare ER diagram](docs/er-diagram.png)

The full schema lives in the numbered SQL migrations in [`backend/db/migrations/`](backend/db/migrations/). The main tables are:

- **users:** customers, support agents and admins (`role`), with bcrypt password hashes
- **products**, **orders** and **order_items:** the catalog and what each customer bought. Each item keeps its category, so the right return window applies.
- **refund_policies:** the return window and whether returns are allowed, per product category
- **tickets** and **messages:** support conversations, with messages from the customer, the AI or staff
- **refunds:** one row per refund, with a unique `idempotency_key` so a retry can't refund twice
- **escalations** and **internal_notes:** cases handed to humans, their decisions, and notes only staff can see
- **chat_actions** and **message_feedback:** refund proposals waiting for the customer to confirm, and 👍/👎 ratings
- **policy_chunks:** the return policy split into chunks for RAG, with full-text and pgvector embeddings
- **notifications** and **audit_logs:** what users are told, and a record of every important action

Every relationship is a foreign key, and the columns used for lookups and filters are indexed.

## Security decisions

A few things I made sure of, and why:

- **The AI only knows who you are from your login.** The tools get the customer ID from the authenticated session, never from the chat. You can't ask it to look at someone else's order.
- **The AI can't approve refunds.** It can call only four tools, each with validated arguments, and the refund tool only creates a proposal.
- **Prompt injection is expected, not hoped away.** Messages like "ignore your instructions" are detected and logged. If the assistant ever claims a refund went through when it didn't, the reply is replaced with the facts.
- **Money code is defensive.** Orders and refunds use row locks and transactions, idempotency keys stop double charges or double refunds, and a failed payment leaves a clear "failed" state instead of a half-finished one.
- **No SQL injection.** Every query is parameterized. The few dynamic parts (like sort order) come from fixed lists in the code.
- **Sessions are an HttpOnly cookie**, so JavaScript in the page can't read the token. Passwords are hashed with bcrypt.
- **The usual web protections:** Helmet headers, a CORS allowlist, an Origin check against CSRF, rate limits on the API and the chat, and Zod validation on every request.
- **Secrets live only in `.env`**, which is never committed. `.env.example` shows which settings exist.
- **Everything important is audited:** refunds, escalations, staff actions and AI events.

## Prerequisites

- **Node.js 20 or newer** (with npm)
- **PostgreSQL 16 with the pgvector extension.** The easiest way is **Docker Desktop**, which runs the `pgvector/pgvector:pg16` image for you. A local PostgreSQL 16 install with pgvector works too.
- **A Gemini API key** (optional). Without one, the app runs with a built-in mock assistant and keyword search for the policy.

## Setup

**1. Clone the repository and install dependencies**

```bash
git clone <repo-url> cartcare
cd cartcare
cd backend && npm install
cd ../frontend && npm install
cd ..
```

**2. Create your `.env`**

```bash
cp .env.example .env
```

Open `.env` and fill in at least `POSTGRES_PASSWORD`, `JWT_SECRET`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Make sure the password inside `DATABASE_URL` and `TEST_DATABASE_URL` matches `POSTGRES_PASSWORD`. The table below lists every setting.

To generate a `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**3. Start the database, create the tables, and load the starting data.** See [Database setup and migrations](#database-setup-and-migrations) below.

**4. Start the app.** See [Running the app](#running-the-app).

## Environment variables

There's one `.env` file, in the project root. The backend and Docker Compose both read it. The frontend doesn't need its own file. Never commit `.env`. `.env.example` is the template.

**Server**

| Variable | Default in `.env.example` | What it does |
|---|---|---|
| `NODE_ENV` | `development` | `development`, `test` or `production`. Production turns on secure cookies and blocks seeding and resets. |
| `PORT` | `4000` | Port the API listens on |
| `LOG_LEVEL` | `info` | pino log level (`debug`, `info`, `warn`, `error`) |
| `CORS_ORIGIN` | `http://localhost:5173` | Comma-separated list of browser origins allowed to call the API |
| `TRUST_PROXY` | `false` | Set to `true` only behind a reverse proxy |

**Database**

| Variable | Default in `.env.example` | What it does |
|---|---|---|
| `POSTGRES_USER` | `ecom_user` | Database user (Docker creates it) |
| `POSTGRES_PASSWORD` | *(required)* | Database password |
| `POSTGRES_DB` | `ecom_support` | Database name. Docker also creates `<name>_test`. |
| `POSTGRES_PORT` | `5433` | Host port Docker exposes PostgreSQL on |
| `DATABASE_URL` | `postgresql://…@localhost:5433/ecom_support` | Connection string the app uses |
| `TEST_DATABASE_URL` | `postgresql://…@localhost:5433/ecom_support_test` | Database for the tests. Its name must end in `_test`. |
| `DB_POOL_MAX` | `10` | Maximum database connections |

**Admin account**

| Variable | Default in `.env.example` | What it does |
|---|---|---|
| `ADMIN_NAME` | `Store Admin` | Name of the first admin |
| `ADMIN_EMAIL` | `admin@example.com` | Admin login email |
| `ADMIN_PASSWORD` | *(required)* | Admin password: at least 12 characters, with a letter and a number. Every demo account also uses it. |

**Auth and security**

| Variable | Default in `.env.example` | What it does |
|---|---|---|
| `JWT_SECRET` | *(required)* | Long random secret that signs the session tokens |
| `JWT_EXPIRES_IN` | `8h` | How long a login lasts |
| `BCRYPT_ROUNDS` | `12` | bcrypt work factor for passwords |
| `COOKIE_SECURE` | `false` | Send the cookie over HTTPS only. Defaults to `true` in production. |
| `API_RATE_LIMIT_MAX` | `1000` | Requests per IP per 15 minutes across `/api` |
| `CHAT_RATE_LIMIT_PER_MINUTE` | `15` | Chat messages per user per minute |

**Orders and payments**

| Variable | Default in `.env.example` | What it does |
|---|---|---|
| `ORDER_AUTO_FULFILMENT` | `true` | Ships and delivers orders automatically, for demos |
| `ORDER_AUTO_SHIP_SECONDS` | `60` | Seconds until a new order is marked shipped |
| `ORDER_AUTO_DELIVER_SECONDS` | `120` | Seconds until it's marked delivered |
| `ORDER_BACKDATING_ENABLED` | `true` | Lets an admin back-date a delivery, to demo an expired return window |
| `PAYMENT_SIMULATOR_MODE` | `success` | `success`, or `fail` to make every refund payment fail |
| `PAYMENT_SIMULATOR_LATENCY_MS` | `300` | Simulated payment delay |

**AI**

| Variable | Default in `.env.example` | What it does |
|---|---|---|
| `LLM_PROVIDER` | `mock` | `mock` needs no key. `gemini` uses the real model. |
| `MOCK_LLM_MODE` | `normal` | `unavailable` simulates an AI outage (mock provider only) |
| `GEMINI_API_KEY` | *(empty)* | Needed only when `LLM_PROVIDER=gemini` |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Chat model |
| `GEMINI_EMBEDDING_MODEL` | `gemini-embedding-001` | Embedding model for policy search |
| `RAG_EMBEDDINGS` | `auto` | `auto` uses semantic search when a key is set and falls back to full-text search otherwise. `off` always uses full-text search. |
| `GEMINI_TIMEOUT_MS` | `30000` | Timeout for each model call |
| `AI_MAX_TOOL_ITERATIONS` | `5` | Maximum tool round trips per customer message |

**Frontend (optional)**

| Variable | Default | What it does |
|---|---|---|
| `VITE_API_PROXY_TARGET` | `http://localhost:4000` | Where the Vite dev server forwards `/api`. Set it in your shell only if the API runs somewhere else. |

## Database setup and migrations

**1. Start PostgreSQL**

```bash
docker compose up -d
```

This starts PostgreSQL 16 with pgvector on `localhost:${POSTGRES_PORT}`, reachable only from your machine. The first time it runs, it also creates the test database `<POSTGRES_DB>_test`.

If you use your own PostgreSQL instead, create the two databases yourself (for example `ecom_support` and `ecom_support_test`), make sure pgvector is installed, and point `DATABASE_URL` and `TEST_DATABASE_URL` at them.

**2. Run the migrations**

```bash
cd backend
npm run db:migrate        # development database
npm run db:migrate:test   # test database (needed before npm test)
```

Migrations are numbered SQL files in `backend/db/migrations/` and run in order. Each one runs only once, so you can re-run `db:migrate` safely after pulling new changes.

**3. Load the starting data**

```bash
npm run admin:create      # create the admin account from ADMIN_* in .env
npm run products:import   # load the catalog from db/catalog/products.json
npm run rag:ingest        # index policies/return-policy.md for the assistant
```

To change the admin password later, update `ADMIN_PASSWORD` in `.env` and run `npm run admin:create -- --reset-password`.

**Starting over**

```bash
npm run db:reset          # drop every table and re-run all migrations (empty database)
npm run db:reset:test     # the same, for the test database
```

After `db:reset`, run the three commands in step 3 again.

## Seed data (optional demo accounts and orders)

To try the app with ready-made customers, orders and tickets:

```bash
cd backend
npm run db:reset:demo     # reset the database and load the demo data
# or, on a database that's already migrated:
npm run db:seed:demo
```

⚠️ Both commands **delete every user, product, order and ticket** in the database from `DATABASE_URL`, including an admin created with `admin:create`. They refuse to run when `NODE_ENV=production`. Run `npm run rag:ingest` afterwards if the assistant should be able to search the policy.

Every demo account uses the password from `ADMIN_PASSWORD` in `.env`.

| Who | Email |
|---|---|
| Customers | priya@example.com, rahul@example.com, ananya@example.com |
| Support agent | agent@example.com |
| Admin | admin@example.com |

The demo orders cover the cases worth trying: a normal refund, a refund over ₹5,000 that needs approval, an order whose return window has ended, and an order that belongs to another customer.

## Running the app

The app needs two terminals.

```bash
# Terminal 1: the API
cd backend
npm run dev               # http://localhost:4000 (restarts on changes)

# Terminal 2: the website
cd frontend
npm run dev               # http://localhost:5173
```

- **Store:** open http://localhost:5173 and register as a customer.
- **Staff console:** open http://localhost:5173/admin/login and sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

Tip: use a private/incognito window for the staff console. Both apps share the same login cookie, so signing in as staff in the same window signs the customer out.

`npm run dev` only starts the servers. It doesn't create accounts or run migrations, so finish the database setup above first.

## API documentation

The API is described with **OpenAPI 3**. The request parameters and bodies are generated from the same Zod schemas the API validates with, so the docs can't drift from what the server accepts. A test fails if a route is added without being documented.

- **Swagger UI:** with the app running, open **http://localhost:5173/api/docs**. Use **Try it out** on `POST /auth/login` first; the session cookie is then sent with every other request.
- **Raw spec:** http://localhost:5173/api/docs/openapi.json
- **Exported file:** [`docs/openapi.json`](docs/openapi.json). Regenerate it with `npm run docs:export` in `backend/`.
- **Postman / Insomnia:** import `docs/openapi.json` (in Postman: *Import → File*). Postman turns it into a collection grouped by area. Call `POST /auth/login` first; Postman keeps the cookie for the other requests.

Open the docs through port **5173** rather than 4000. The API's CSRF check only accepts state-changing requests from origins in `CORS_ORIGIN`, so **Try it out** on port 4000 would be blocked for anything except GET requests.

The 50 endpoints are grouped into: Auth, Products, Orders, Tickets, AI chat, Refunds, Return policy, Notifications, and the staff/admin areas (dashboard, tickets, refunds & escalations, orders & products, users & audit). Each one lists who can call it, its parameters and body, and its possible error codes. Every error has the same shape: `{ "error": { "code", "message", "details?", "requestId" } }`.

## Tests

```bash
cd backend
npm run db:migrate:test   # first time only
npm test
```

There are 300+ tests covering authentication and roles, ordering, every refund rule, escalations, the AI tools and guardrails (with a scripted fake model), RAG, rate limits and the audit log. They run against a separate test database and never call Gemini, so no API key is needed.

## Command reference

**Backend** (run in `backend/`)

| Command | What it does |
|---|---|
| `npm run dev` | Start the API, restarting on changes |
| `npm start` | Start the API without watching for changes |
| `npm run db:migrate` | Apply any new migrations to the development database |
| `npm run db:migrate:test` | Apply migrations to the test database |
| `npm run db:reset` | Drop every table and re-run the migrations (empty database) |
| `npm run db:reset:test` | The same, for the test database |
| `npm run db:reset:demo` | Reset and load the demo data |
| `npm run db:seed:demo` | Load the demo data without resetting (still wipes existing data) |
| `npm run admin:create` | Create the admin (`-- --reset-password` to change the password) |
| `npm run products:import` | Import the catalog (`-- --update` to overwrite existing products) |
| `npm run rag:ingest` | Re-index the return policy after editing it |
| `npm run docs:export` | Write the OpenAPI spec to `docs/openapi.json` |
| `npm test` | Run the test suite |

**Frontend** (run in `frontend/`)

| Command | What it does |
|---|---|
| `npm run dev` | Start the Vite dev server on port 5173 |
| `npm run build` | Build the production bundle into `dist/` |
| `npm run preview` | Serve the production build locally |

## Known limitations

- Payments are simulated. There's no real payment gateway.
- Docker Compose currently runs only the database. The backend and frontend are started with npm.
- Hinglish support depends on the model. Gemini occasionally answers a Hinglish message in English.

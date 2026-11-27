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

## Running it locally

You'll need **Node.js 20+**, **Docker Desktop** (or your own PostgreSQL 16 with pgvector), and optionally a **Gemini API key**. Without a key, the app can run with a built-in mock assistant.

**1. Settings**

```bash
cp .env.example .env
```

Open `.env` and fill in at least `POSTGRES_PASSWORD`, `JWT_SECRET`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`. For the real assistant, set `LLM_PROVIDER=gemini` and add your `GEMINI_API_KEY`. Otherwise use `LLM_PROVIDER=mock`. Check that `DATABASE_URL` and `TEST_DATABASE_URL` point at your database.

**2. Database**

```bash
docker compose up -d
```

**3. Backend**

```bash
cd backend
npm install
npm run db:migrate        # create the tables
npm run admin:create      # create the admin account from .env
npm run products:import   # load the product catalog
npm run rag:ingest        # index the return policy for the assistant
npm run dev               # runs on http://localhost:4000
```

**4. Frontend** (in a second terminal)

```bash
cd frontend
npm install
npm run dev               # runs on http://localhost:5173
```

Now open **http://localhost:5173** and register as a customer. The staff console is at **http://localhost:5173/admin/login**, where you sign in with the admin details from your `.env`.

Tip: use a private/incognito window for the staff console. Both apps share the same login cookie, so signing in as staff in the same window signs the customer out.

### Want sample data instead?

```bash
cd backend
npm run db:reset:demo
```

⚠️ This **deletes everything** in the database from `DATABASE_URL` and loads demo data. All demo accounts use the password from `SEED_USER_PASSWORD` in `.env`.

| Who | Email |
|---|---|
| Customers | priya@example.com, rahul@example.com, ananya@example.com |
| Support agent | agent@example.com |
| Admin | admin@example.com |

The demo orders cover the cases worth trying: a normal refund, a refund over ₹5,000 that needs approval, an order whose return window has ended, and an order that belongs to another customer.

## Tests

```bash
cd backend
npm run db:migrate:test   # first time only
npm test
```

There are 300+ tests covering authentication and roles, ordering, every refund rule, escalations, the AI tools and guardrails (with a scripted fake model), RAG, rate limits and the audit log. They run against a separate test database and never call Gemini, so no API key is needed.

## Handy commands (backend)

| Command | What it does |
|---|---|
| `npm run dev` | Start the API, restarting on changes |
| `npm run db:migrate` | Apply any new migrations |
| `npm run db:reset` | Recreate all tables, empty |
| `npm run db:reset:demo` | Recreate and load demo data |
| `npm run admin:create` | Create the admin (`-- --reset-password` to change the password) |
| `npm run products:import` | Import the catalog (`-- --update` to overwrite existing products) |
| `npm run rag:ingest` | Re-index the return policy after editing it |
| `npm test` | Run the test suite |

## Known limitations

- Payments are simulated. There's no real payment gateway.
- Docker Compose currently runs only the database. The backend and frontend are started with npm.
- Hinglish support depends on the model. Gemini occasionally answers a Hinglish message in English.

## Demo

_Video link coming soon._

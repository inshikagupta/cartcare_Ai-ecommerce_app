-- 001: Extensions and shared helper functions.
-- gen_random_uuid() is built into PostgreSQL 13+, no extension needed.

CREATE EXTENSION IF NOT EXISTS citext;   -- case-insensitive text (emails)
CREATE EXTENSION IF NOT EXISTS pg_trgm;  -- fast ILIKE search on ticket subjects
CREATE EXTENSION IF NOT EXISTS vector;   -- pgvector, for RAG embeddings

-- Keeps updated_at current on every UPDATE.
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

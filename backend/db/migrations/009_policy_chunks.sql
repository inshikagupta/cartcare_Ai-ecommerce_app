-- 009: RAG store for the return-policy document (filled in Phase 9).
-- Hybrid retrieval: vector similarity when embeddings exist (Gemini key set),
-- PostgreSQL full-text search otherwise.

CREATE TABLE policy_chunks (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_file    VARCHAR(200) NOT NULL,
  -- NULL = general rules that apply to every category.
  category       VARCHAR(30)  REFERENCES refund_policies (category) ON UPDATE CASCADE,
  section_title  VARCHAR(200) NOT NULL,
  chunk_index    INTEGER      NOT NULL CHECK (chunk_index >= 0),
  content        TEXT         NOT NULL,
  content_hash   CHAR(64)     NOT NULL,
  content_tsv    TSVECTOR     GENERATED ALWAYS AS
                 (to_tsvector('english', section_title || ' ' || content)) STORED,
  embedding      VECTOR(768),
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE (source_file, chunk_index)
);

CREATE INDEX idx_policy_chunks_category ON policy_chunks (category);
CREATE INDEX idx_policy_chunks_tsv ON policy_chunks USING gin (content_tsv);
CREATE INDEX idx_policy_chunks_embedding ON policy_chunks
  USING hnsw (embedding vector_cosine_ops);

CREATE TRIGGER trg_policy_chunks_updated_at
  BEFORE UPDATE ON policy_chunks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

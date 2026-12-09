CREATE TABLE IF NOT EXISTS "runtime_records" (
    "collection" VARCHAR(80) NOT NULL,
    "record_id" VARCHAR(255) NOT NULL,
    "payload" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "runtime_records_pkey" PRIMARY KEY ("collection", "record_id")
);

CREATE INDEX IF NOT EXISTS "idx_runtime_records_collection"
ON "runtime_records"("collection");

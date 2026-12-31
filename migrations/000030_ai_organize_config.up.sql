CREATE TABLE user_ai_configs (
    owner_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('openai','deepseek','qwen','ollama','custom')),
    base_url TEXT NOT NULL,
    api_key_ciphertext BYTEA,
    api_key_nonce BYTEA,
    api_key_hint TEXT NOT NULL DEFAULT '',
    text_model TEXT NOT NULL,
    vision_model TEXT NOT NULL DEFAULT '',
    detect_dependencies BOOLEAN NOT NULL DEFAULT true,
    suggest_dates_estimates BOOLEAN NOT NULL DEFAULT true,
    context_scope TEXT NOT NULL DEFAULT 'current_folder',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((api_key_ciphertext IS NULL) = (api_key_nonce IS NULL)),
    CHECK (octet_length(api_key_nonce) = 12)
);

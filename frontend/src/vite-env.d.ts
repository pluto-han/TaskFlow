/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEFAULT_STORAGE_MODE?: "local" | "remote";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

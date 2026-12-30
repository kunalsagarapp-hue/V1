/// <reference types="vite/client" />

declare const __VARKYRO_BUILD_VERSION__: string;
declare const __VARKYRO_BUILD_COMMIT__: string;
declare const __VARKYRO_BUILD_TIME__: string;

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_APP_URL?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_BUILD_COMMIT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

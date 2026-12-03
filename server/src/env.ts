import type { BaselineMode, ProviderName } from './config';

export interface Env {
  DB: D1Database;
  /** the exported PWA (app/dist) */
  ASSETS?: Fetcher;
  /** data.go.kr Decoding key (secret) */
  DATA_GO_KR_KEY?: string;
  /** bearer token for /api/admin/* (secret) */
  ADMIN_TOKEN?: string;
  /** overrides every region's provider, e.g. "mock" for local development */
  PROVIDER?: ProviderName | '';
  /** "nominal" (N stops × 2 min, default) or "hybrid" (historical profile when available) */
  BASELINE_MODE?: BaselineMode;
}

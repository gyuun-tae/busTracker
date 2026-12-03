import type { ProviderName } from './config';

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
  /** "bis" (default: what bus apps show, see core/bis.ts), "nominal" (N stops × 2 min) or "hybrid" (historical profile) */
  BASELINE_MODE?: string;
}

import type { RegionConfig } from '../config';
import type { Env } from '../env';
import { gjbisProvider } from './gjbis';
import { mockProvider } from './mock';
import { tagoProvider } from './tago';
import type { TransitProvider } from './types';

export function getProvider(env: Env, region: RegionConfig, onCall: (op: string) => void = () => {}): TransitProvider {
  const name = env.PROVIDER || region.provider;
  if (name === 'mock') return mockProvider();
  if (!env.DATA_GO_KR_KEY) throw new Error('DATA_GO_KR_KEY secret is not set');
  if (name === 'gjbis') return gjbisProvider(env.DATA_GO_KR_KEY, onCall);
  return tagoProvider(env.DATA_GO_KR_KEY, region.tagoCityCode ?? '', onCall);
}

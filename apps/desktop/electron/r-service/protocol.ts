export const RESPONSE_PREFIX = '@@SGS@@';
export const PROGRESS_PREFIX = '@@SGS-PROGRESS@@';

export interface RProgress {
  id: string;
  pct: number;
  message: string;
}

export interface RReply<T = unknown> {
  result: T;
  warnings: string[];
  ms: number;
}

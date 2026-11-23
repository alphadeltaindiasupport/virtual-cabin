import { readFileSync } from 'node:fs';

/** Raw SimBrief JSON (trimmed from SimBrief's public demo OFP, CYUL → LFBO, A21N). */
export const SAMPLE = JSON.parse(readFileSync(new URL('./fixtures/simbrief-sample.json', import.meta.url), 'utf8'));

export const MIN = 60_000;

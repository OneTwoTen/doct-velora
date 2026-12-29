import { Elysia } from 'elysia';
import { summarize } from '../bench-common';

/** Bare Elysia 1.4.34 baseline matching the fixture typed JSON API workload (R1, R5). */
export function createBareElysiaBaseline() {
  return new Elysia({ name: 'bare-elysia-baseline' }).get('/api/items', () => ({
    ok: true as const,
    items: [{ id: 'item-1', title: 'Typed API', description: 'Eden inferred response' }],
  }));
}

export async function runBareElysiaBaseline(warmup = 100, runs = 7, requestsPerRun = 3000) {
  const app = createBareElysiaBaseline();
  const request = new Request('http://127.0.0.1/api/items');
  const measure = async (count: number): Promise<number[]> => {
    const out: number[] = [];
    for (let i = 0; i < count; i += 1) {
      const started = performance.now();
      const response = await app.handle(request);
      await response.arrayBuffer();
      out.push(performance.now() - started);
    }
    return out;
  };
  await measure(warmup);
  const perRun: number[][] = [];
  for (let i = 0; i < runs; i += 1) perRun.push(await measure(requestsPerRun));
  return summarize(perRun.flat());
}

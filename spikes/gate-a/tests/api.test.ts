import { describe, expect, test } from 'bun:test';
import { treaty } from '@elysiajs/eden';
import { createApp, type App } from '../server/app.ts';
import { createItemsService } from '../server/services/items.ts';

function makeClient() {
  const app = createApp({ items: createItemsService() });
  return { app, client: treaty<App>(app) };
}

describe('US1 — Single-Server JSON API & typed Eden contract', () => {
  test('GET /api/health returns 200 application/json with deterministic payload', async () => {
    const { app } = makeClient();
    const res = await app.handle(new Request('http://localhost/api/health'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  test('GET /api/items returns 200 application/json with deterministic API Item shape', async () => {
    const { app } = makeClient();
    const res = await app.handle(new Request('http://localhost/api/items'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const body = await res.json();
    expect(body).toEqual({
      items: [
        { id: 1, title: 'Alpha item', status: 'active' },
        { id: 2, title: 'Beta item', status: 'pending' },
        { id: 3, title: 'Gamma item', status: 'archived' },
      ],
    });
  });

  test('per-instance service factory has no shared mutable global state', async () => {
    const a = createItemsService();
    const b = createItemsService();
    const first = a.list();
    first[0]!.title = 'MUTATED';
    expect(a.list()[0]!.title).toBe('Alpha item');
    expect(b.list()[0]!.title).toBe('Alpha item');
  });

  test('GET /api/items/:id returns 200 for existing id, 400 for non-integer, 404 for missing', async () => {
    const { app } = makeClient();
    const ok = await app.handle(new Request('http://localhost/api/items/2'));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ item: { id: 2, title: 'Beta item', status: 'pending' } });

    const bad = await app.handle(new Request('http://localhost/api/items/abc'));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe('INVALID_ID');

    const missing = await app.handle(new Request('http://localhost/api/items/999'));
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.code).toBe('ITEM_NOT_FOUND');
  });

  test('unknown API path returns structured JSON 404, not HTML fallback', async () => {
    const { app } = makeClient();
    const res = await app.handle(new Request('http://localhost/api/does-not-exist'));
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
    const body = await res.json();
    expect(body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(typeof body.error.message).toBe('string');
  });

  test('@elysiajs/eden treaty<App> infers typed response data (no any)', async () => {
    const { client } = makeClient();
    const health = await client.api.health.get();
    expect(health.status).toBe(200);
    if (!health.data) throw new Error('Expected health data');
    // Compile-time assertion: health.data.status is 'ok' literal, not `any`.
    const status: 'ok' = health.data.status;
    expect(status).toBe('ok');

    const items = await client.api.items.get();
    expect(items.status).toBe(200);
    if (!items.data) throw new Error('Expected items data');
    // Compile-time assertion on inferred item fields (no `any`).
    const firstItem: { id: number; title: string; status: 'active' | 'archived' | 'pending' } =
      items.data.items[0]!;
    expect(firstItem.id).toBe(1);

    const one = await client.api.items({ id: '1' }).get();
    expect(one.status).toBe(200);
    if (!one.data) throw new Error('Expected item data');
    const id: number = one.data.item.id;
    expect(id).toBe(1);
  });
});

import { treaty } from '@elysiajs/eden';
import type { Elysia } from 'elysia';

/** Zero-codegen typed client surface via @elysiajs/eden@1.4.9 `typeof app` inference. */
export function createClient<App extends Elysia>(origin: string, headers?: Record<string, string>) {
  return treaty<App>(origin, headers === undefined ? undefined : { headers });
}

export { treaty };

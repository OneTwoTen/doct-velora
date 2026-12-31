import { describe, expect, test } from 'bun:test';
import { evaluatePolicy } from '../src/policy';

const request = new Request('http://localhost/protected');
const principal = { id: 'u1', roles: ['admin'] };

describe('V01 — shared policy evaluator', () => {
  test('public allows null principal without invoking the hook', async () => {
    let hookCalls = 0;
    const result = await evaluatePolicy({
      principal: null,
      policy: 'public',
      request,
      policyHook: () => {
        hookCalls += 1;
        return false;
      },
    });
    expect(result).toEqual({ allowed: true });
    expect(hookCalls).toBe(0);
  });

  test('null principal denies all non-public policies even when hook returns true', async () => {
    for (const policy of ['authenticated', 'admin']) {
      const result = await evaluatePolicy({
        principal: null,
        policy,
        request,
        policyHook: () => true,
      });
      expect(result).toEqual({ allowed: false, status: 401 });
    }
  });

  test('hook is authoritative for authenticated and custom policies', async () => {
    const seen: string[] = [];
    const hook = (ctx: { policy: string }) => {
      seen.push(ctx.policy);
      return ctx.policy === 'admin';
    };
    expect(await evaluatePolicy({ principal, policy: 'authenticated', request, policyHook: hook }))
      .toEqual({ allowed: false, status: 403 });
    expect(await evaluatePolicy({ principal, policy: 'admin', request, policyHook: hook }))
      .toEqual({ allowed: true });
    expect(seen).toEqual(['authenticated', 'admin']);
  });

  test('hook throw or async false denies with 403', async () => {
    expect(await evaluatePolicy({
      principal,
      policy: 'admin',
      request,
      policyHook: () => { throw new Error('VELORA_SERVER_SECRET'); },
    })).toEqual({ allowed: false, status: 403 });
    expect(await evaluatePolicy({
      principal,
      policy: 'admin',
      request,
      policyHook: async () => false,
    })).toEqual({ allowed: false, status: 403 });
  });

  test('no-hook defaults preserve authenticated allow and role checks', async () => {
    expect(await evaluatePolicy({ principal, policy: 'authenticated', request }))
      .toEqual({ allowed: true });
    expect(await evaluatePolicy({ principal, policy: 'admin', request }))
      .toEqual({ allowed: true });
    expect(await evaluatePolicy({ principal, policy: 'editor', request }))
      .toEqual({ allowed: false, status: 403 });
    expect(await evaluatePolicy({ principal, policy: 'admin', request, requireHookForRole: true }))
      .toEqual({ allowed: false, status: 403 });
    expect(await evaluatePolicy({ principal: {} as typeof principal, policy: 'admin', request }))
      .toEqual({ allowed: false, status: 403 });
  });
});

import { Elysia } from 'elysia';
import { policyDenial } from '@doct-velora/transport-elysia';
import type { Principal } from '@doct-velora/core';

/** External Elysia auth plugin: derives principal from request headers (no Velora identity provider). */
export const authPlugin = new Elysia({ name: 'fixture-auth' })
  .derive({ as: 'scoped' }, ({ request }) => {
    const id = request.headers.get('x-principal-id');
    const rolesHeader = request.headers.get('x-principal-roles');
    const principal: Principal | null = id === null
      ? null
      : {
          id,
          roles: (rolesHeader ?? 'reader').split(',').map((role) => role.trim()).filter(Boolean),
        };
    return { principal };
  });

/**
 * External Elysia policy macro: typed route option `policy` resolves to 401 / 403 structured denials.
 * Standard Schema / TypeBox request validation remains owned by Elysia.
 */
export const policyPlugin = new Elysia({ name: 'fixture-policy' })
  .macro({
    policy(policy: string) {
      return {
        beforeHandle: ({ request, status }) => {
          if (policy === 'public') return;
          const id = request.headers.get('x-principal-id');
          const rolesHeader = request.headers.get('x-principal-roles');
          const typedPrincipal: Principal | null = id === null
            ? null
            : { id, roles: (rolesHeader ?? 'reader').split(',').map((r) => r.trim()).filter(Boolean) };
          if (typedPrincipal === null) {
            return status(401, policyDenial(401, 'Supply x-principal-id to authenticate.'));
          }
          if (policy !== 'authenticated' && !typedPrincipal.roles.includes(policy)) {
            return status(403, policyDenial(403, `Principal requires the "${policy}" role.`));
          }
        },
      };
    },
  });

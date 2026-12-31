import { Elysia } from 'elysia';
import { policyDenial } from '@doct-velora/transport-elysia';
import type { Principal } from '@doct-velora/core';

/**
 * Auth plugin mẫu cho Elysia: suy ra principal từ header (Velora không cung cấp identity provider).
 * Chỉ dùng để demo phân quyền — ứng dụng thật nên xác thực từ session/token thật.
 */
export const authPlugin = new Elysia({ name: 'sample-auth' })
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
 * Policy macro mẫu: khai báo `policy: 'authenticated' | 'admin'` trên route Elysia
 * sẽ trả 401/403 dạng VELORA_POLICY_DENIED khi chưa đủ quyền.
 */
export const policyPlugin = new Elysia({ name: 'sample-policy' })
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

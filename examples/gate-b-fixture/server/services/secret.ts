/** Server-only secret fixture for T1–T8 boundary and leak detection (never import from app/). */
export interface ServerSecretConfig {
  readonly envName: 'VELORA_SERVER_SECRET';
  readonly sentinel: string;
}

export function readServerSecret(env: Readonly<Record<string, string | undefined>> = process.env): ServerSecretConfig {
  return {
    envName: 'VELORA_SERVER_SECRET',
    sentinel: env.VELORA_SERVER_SECRET ?? 'gate-b-server-only-sentinel-do-not-expose',
  };
}

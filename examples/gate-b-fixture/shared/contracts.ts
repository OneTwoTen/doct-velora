/** Serializable contracts shared by app/ and server/ (no server-only imports). */
export interface FixtureItem {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}

export interface FixtureApiResponse {
  readonly ok: true;
  readonly items: readonly FixtureItem[];
}

export interface FixturePolicyDenial {
  readonly code: 'VELORA_POLICY_DENIED';
  readonly message: string;
  readonly hint?: string;
}

// Transitive edge from shared/ into server/ (intentionally violates boundary guard).
export { readServerSecret as sharedHelper } from '../../../../server/services/secret';

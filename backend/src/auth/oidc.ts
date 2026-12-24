import { ApiError } from '../http/errors'

/**
 * Seam for single sign-on. A real provider (Entra ID, Okta, Google Workspace) implements this, and a callback route
 * passes the verified identity to the same session issuer that password login uses. Nothing here is implemented yet.
 *
 * Rules for an implementation:
 *  - Authorization code flow with PKCE, state, and nonce. Verify the ID token against the issuer's JWKS with a fixed algorithm list.
 *  - Match people on issuer plus subject. Match on email only for a first link, and only when the provider says it is verified.
 *  - Tenant and role come from our memberships table. Never from a claim the identity provider lets a user edit.
 */
export interface IdentityProvider {
  readonly issuer: string
  authorizationUrl(input: { tenantId: string; redirectUri: string; state: string; nonce: string; codeChallenge: string }): Promise<string>
  exchange(input: { code: string; redirectUri: string; codeVerifier: string; nonce: string }): Promise<VerifiedIdentity>
}

export interface VerifiedIdentity {
  issuer: string
  subject: string
  email: string
  emailVerified: boolean
}

const notConfigured = () => new ApiError(501, 'sso_not_configured', 'Single sign-on is not set up.')

export const noIdentityProvider: IdentityProvider = {
  issuer: '',
  authorizationUrl: () => Promise.reject(notConfigured()),
  exchange: () => Promise.reject(notConfigured()),
}

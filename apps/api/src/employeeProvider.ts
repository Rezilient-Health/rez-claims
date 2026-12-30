import * as oidc from 'openid-client';
import { compareEmployeeRegistration } from '@rez-claims/contracts';

export type Attempt = { state: string; nonce: string; verifier: string };
export type IdentityProvider = {
  origin: string;
  valid(): boolean;
  authorize(attempt: Attempt): Promise<URL>;
  redeem(
    reply: URL,
    attempt: Attempt,
  ): Promise<{ subject: string; group: string; expires: number }>;
};

export function oktaTestProvider(
  record: {
    expected: {
      issuer: string;
      callback: string;
      signedOut: string;
      clientId: string;
      audience: string;
      environment: string;
    };
    supplied: unknown;
  },
  secret: string,
  transport?: oidc.CustomFetch,
): IdentityProvider {
  const { expected, supplied } = structuredClone(record);
  const valid = () => !compareEmployeeRegistration(expected, supplied).problems.length;
  if (!valid() || expected.environment !== 'test' || !secret.trim())
    throw Error('TEST_REGISTRATION');
  const { issuer, clientId, callback } = expected;
  const { origin } = new URL(callback);
  const server = new URL(issuer);
  if (
    clientId !== expected.audience ||
    callback !== origin + '/api/employee/callback' ||
    expected.signedOut !== origin + '/signed-out' ||
    !/^\/oauth2\/[A-Za-z0-9_-]+$/.test(server.pathname)
  )
    throw Error('TEST_REGISTRATION');

  // Only the registered custom authorization server. No user-supplied discovery location.
  const config = new oidc.Configuration(
    {
      issuer,
      authorization_endpoint: issuer + '/v1/authorize',
      token_endpoint: issuer + '/v1/token',
      jwks_uri: issuer + '/v1/keys',
    },
    clientId,
    { id_token_signed_response_alg: 'RS256' },
    oidc.ClientSecretBasic(secret),
  );
  if (transport) config[oidc.customFetch] = transport;
  config.timeout = 10;
  oidc.enableNonRepudiationChecks(config);
  return {
    origin,
    valid,
    async authorize({ state, nonce, verifier }) {
      if (!valid()) throw Error('REGISTRATION_EXPIRED');
      return oidc.buildAuthorizationUrl(config, {
        redirect_uri: callback,
        response_type: 'code',
        scope: 'openid groups',
        state,
        nonce,
        code_challenge_method: 'S256',
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        prompt: 'login',
      });
    },
    async redeem(reply, { state, nonce, verifier }) {
      if (!valid() || reply.origin + reply.pathname !== callback) throw Error('INVALID_CALLBACK');
      const result = await oidc.authorizationCodeGrant(config, reply, {
        pkceCodeVerifier: verifier,
        expectedState: state,
        expectedNonce: nonce,
        idTokenExpected: true,
      });
      const claims = result.claims();
      const groups = claims?.groups;
      if (
        !claims ||
        claims.aud !== clientId ||
        claims.iss !== issuer ||
        claims.employee !== true ||
        !claims.sub ||
        !Number.isSafeInteger(claims.exp) ||
        !Number.isSafeInteger(claims.iat) ||
        Math.abs(Date.now() / 1000 - claims.iat) > 120 ||
        !Array.isArray(groups) ||
        groups.length !== 1 ||
        typeof groups[0] !== 'string' ||
        claims.role !== undefined
      )
        throw Error('EMPLOYEE_REQUIRED');
      return { subject: claims.sub, group: groups[0], expires: claims.exp * 1000 };
    },
  };
}

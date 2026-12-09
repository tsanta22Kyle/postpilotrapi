import { jwtVerify, type JWTVerifyGetKey } from 'jose';

export async function verifyToken(
  token: string,
  key: CryptoKey | JWTVerifyGetKey,
  issuer: string,
  audience: string,
): Promise<string> {
  const options = {
    issuer,
    audience,
    algorithms: ['ES256', 'RS256'],
    requiredClaims: ['sub', 'exp', 'iss', 'aud'],
  };
  const result =
    typeof key === 'function'
      ? await jwtVerify(token, key, options)
      : await jwtVerify(token, key, options);
  if (
    !result.payload.sub ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      result.payload.sub,
    )
  )
    throw new Error('Invalid subject');
  return result.payload.sub;
}

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet } from 'jose';
import { verifyToken } from './token.js';

@Injectable()
export class AuthService {
  private readonly issuer: string;
  private readonly audience: string;
  private readonly keys: ReturnType<typeof createRemoteJWKSet>;
  constructor(config: ConfigService) {
    this.issuer = config.getOrThrow<string>('SUPABASE_JWT_ISSUER');
    this.audience = config.getOrThrow<string>('SUPABASE_JWT_AUDIENCE');
    this.keys = createRemoteJWKSet(
      new URL(`${this.issuer}/.well-known/jwks.json`),
    );
  }
  verify(token: string): Promise<string> {
    return verifyToken(token, this.keys, this.issuer, this.audience);
  }
}

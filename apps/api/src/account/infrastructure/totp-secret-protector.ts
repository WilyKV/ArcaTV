import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class TotpSecretProtector {
  constructor(private readonly config: ConfigService) {}

  encrypt(userId: string, secret: string): string {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), nonce);
    cipher.setAAD(Buffer.from(userId, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return ['v1', nonce.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join('.');
  }

  decrypt(userId: string, stored: string): string {
    // Accounts already using TOTP keep their authenticator during rollout.
    if (/^[A-Z2-7]+$/u.test(stored)) {
      return stored;
    }
    const [version, nonce, tag, ciphertext, extra] = stored.split('.');
    if (version !== 'v1' || nonce === undefined || tag === undefined || ciphertext === undefined || extra !== undefined) {
      throw new Error('Invalid stored TOTP secret');
    }
    const decipher = createDecipheriv('aes-256-gcm', this.key(), Buffer.from(nonce, 'base64url'), { authTagLength: 16 });
    decipher.setAAD(Buffer.from(userId, 'utf8'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
  }

  private key(): Buffer {
    const configured = this.config.get<string>('TOTP_ENCRYPTION_KEY');
    if (configured !== undefined) {
      return Buffer.from(configured, 'hex');
    }
    const root = this.config.getOrThrow<string>('JWT_ACCESS_SECRET');
    return Buffer.from(hkdfSync('sha256', root, 'ArcaTV', 'account-totp-v1', 32));
  }
}

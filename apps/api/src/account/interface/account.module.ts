import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';

import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { EmailAllowlistPolicy } from '../domain/email-allowlist-policy.js';
import { CloudAccessPolicy } from '../domain/cloud-access-policy.js';
import { ChangePasswordUseCase } from '../application/use-cases/change-password.use-case.js';
import {
  ConfirmTwoFactorUseCase,
  DisableTwoFactorUseCase,
  EnrollTwoFactorUseCase,
} from '../application/use-cases/two-factor.use-cases.js';
import { DeleteAccountUseCase } from '../application/use-cases/delete-account.use-case.js';
import { ExportAccountDataUseCase } from '../application/use-cases/export-account-data.use-case.js';
import { GetMeUseCase } from '../application/use-cases/get-me.use-case.js';
import { LoginUseCase } from '../application/use-cases/login.use-case.js';
import { LogoutUseCase } from '../application/use-cases/logout.use-case.js';
import { RefreshUseCase } from '../application/use-cases/refresh.use-case.js';
import { RegisterUseCase } from '../application/use-cases/register.use-case.js';
import { Argon2PasswordHasher } from '../infrastructure/argon2-password-hasher.js';
import { JwtTokenService } from '../infrastructure/jwt-token.service.js';
import { RegistrationInvitationService } from '../infrastructure/registration-invitation.service.js';
import { NodeCryptoIdGenerator } from '../infrastructure/node-crypto-id-generator.js';
import { PrismaAccountDataExporter } from '../infrastructure/prisma-account-data-exporter.js';
import { PrismaRefreshTokenRepository } from '../infrastructure/prisma-refresh-token.repository.js';
import { PrismaUserRepository } from '../infrastructure/prisma-user.repository.js';
import { Sha256RefreshTokenHasher } from '../infrastructure/sha256-refresh-token-hasher.js';
import { SystemClock } from '../infrastructure/system-clock.js';
import { buildOtpauthUri, generateBase32Secret, verifyTotp } from '../infrastructure/totp.js';
import { TotpSecretProtector } from '../infrastructure/totp-secret-protector.js';
import { AccountController } from './account.controller.js';

/** Brute-force lockout thresholds (InitialPrompt.md §10). */
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

/** Access/refresh token lifetimes. */
const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Splits the raw `AUTH_ALLOWED_EMAILS` CSV env value into a list of email
 * strings. The env schema deliberately leaves this string unparsed (see
 * env.schema.ts); an empty/undefined value yields an empty list, which
 * `EmailAllowlistPolicy` treats as "no restriction configured".
 */
function parseAllowedEmails(raw: string | undefined): string[] {
  if (raw === undefined) {
    return [];
  }
  return raw
    .split(',')
    .map((email) => email.trim())
    .filter((email) => email.length > 0);
}

@Module({
  // Per-IP throttling dedicated to /auth/* (InitialPrompt.md §10): the
  // 'default' named throttler (LOGIN threshold) only ever applies to
  // handlers explicitly guarded with `@UseGuards(ThrottlerGuard)` (i.e.
  // login/register) — other routes (health, refresh, logout) are unaffected
  // since the guard never runs for them. The register route overrides this
  // default's limit downward via `@Throttle` (see account.controller.ts).
  // Thresholds sit above the cumulative call counts the existing
  // account.integration-spec.ts suite makes against one app instance.
  //
  // `ThrottlerModule.forRoot(THROTTLER_CONFIG)` is imported here (rather than
  // once, centrally, in AppModule) so this module stays independently
  // testable — see THROTTLER_CONFIG's doc comment (throttler.config.ts) for
  // why importing the exact same shared constant from CatalogModule too
  // keeps both modules' registrations conflict-free once composed together.
  imports: [PrismaModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [AccountController],
  providers: [
    {
      provide: PrismaUserRepository,
      inject: [PrismaService, TotpSecretProtector],
      useFactory: (prisma: PrismaService, secrets: TotpSecretProtector): PrismaUserRepository =>
        new PrismaUserRepository(prisma, {
          maxFailedAttempts: MAX_FAILED_ATTEMPTS,
          lockoutDurationMs: LOCKOUT_DURATION_MS,
        }, secrets),
    },
    TotpSecretProtector,
    PrismaRefreshTokenRepository,
    PrismaAccountDataExporter,
    { provide: Argon2PasswordHasher, useFactory: (): Argon2PasswordHasher => new Argon2PasswordHasher() },
    { provide: SystemClock, useFactory: (): SystemClock => new SystemClock() },
    {
      provide: Sha256RefreshTokenHasher,
      useFactory: (): Sha256RefreshTokenHasher => new Sha256RefreshTokenHasher(),
    },
    {
      provide: NodeCryptoIdGenerator,
      useFactory: (): NodeCryptoIdGenerator => new NodeCryptoIdGenerator(),
    },
    // Plain JwtService instance (no JwtModule registration): the secret is
    // resolved lazily per-sign-call (see JwtTokenService) instead of at
    // module bootstrap, so a missing JWT_ACCESS_SECRET only breaks actually
    // signing in — it never prevents unrelated modules from starting up.
    { provide: JwtService, useFactory: (): JwtService => new JwtService() },
    {
      provide: JwtTokenService,
      inject: [JwtService, ConfigService],
      useFactory: (jwtService: JwtService, config: ConfigService): JwtTokenService =>
        new JwtTokenService(jwtService, {
          accessTokenTtlSeconds: ACCESS_TOKEN_TTL_SECONDS,
          refreshTokenTtlMs: REFRESH_TOKEN_TTL_MS,
          getAccessTokenSecret: () => config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        }),
    },
    {
      provide: EmailAllowlistPolicy,
      inject: [ConfigService],
      useFactory: (config: ConfigService): EmailAllowlistPolicy =>
        EmailAllowlistPolicy.fromCsv(config.get<string>('AUTH_ALLOWED_EMAILS')),
    },
    {
      provide: CloudAccessPolicy,
      inject: [ConfigService],
      useFactory: (config: ConfigService): CloudAccessPolicy =>
        new CloudAccessPolicy(parseAllowedEmails(config.get<string>('AUTH_ADMIN_EMAILS'))),
    },
    RegistrationInvitationService,
    {
      provide: RegisterUseCase,
      inject: [PrismaUserRepository, Argon2PasswordHasher, EmailAllowlistPolicy, RegistrationInvitationService],
      useFactory: (
        userRepository: PrismaUserRepository,
        passwordHasher: Argon2PasswordHasher,
        policy: EmailAllowlistPolicy,
        invitation: RegistrationInvitationService,
      ): RegisterUseCase => new RegisterUseCase({ userRepository, passwordHasher, policy, invitation }),
    },
    {
      provide: LoginUseCase,
      inject: [
        PrismaUserRepository,
        Argon2PasswordHasher,
        Sha256RefreshTokenHasher,
        PrismaRefreshTokenRepository,
        JwtTokenService,
        SystemClock,
        NodeCryptoIdGenerator,
        EmailAllowlistPolicy,
      ],
      useFactory: (
        userRepository: PrismaUserRepository,
        passwordHasher: Argon2PasswordHasher,
        refreshTokenHasher: Sha256RefreshTokenHasher,
        refreshTokenRepository: PrismaRefreshTokenRepository,
        tokenService: JwtTokenService,
        clock: SystemClock,
        idGenerator: NodeCryptoIdGenerator,
        policy: EmailAllowlistPolicy,
      ): LoginUseCase =>
        new LoginUseCase({
          userRepository,
          passwordHasher,
          refreshTokenHasher,
          refreshTokenRepository,
          tokenService,
          clock,
          idGenerator,
          policy,
          totpVerifier: { verify: (secret, code, now): boolean => verifyTotp(secret, code, now) },
          lockout: { maxFailedAttempts: MAX_FAILED_ATTEMPTS, lockoutDurationMs: LOCKOUT_DURATION_MS },
        }),
    },
    {
      provide: RefreshUseCase,
      inject: [PrismaRefreshTokenRepository, Sha256RefreshTokenHasher, JwtTokenService, SystemClock],
      useFactory: (
        refreshTokenRepository: PrismaRefreshTokenRepository,
        refreshTokenHasher: Sha256RefreshTokenHasher,
        tokenService: JwtTokenService,
        clock: SystemClock,
      ): RefreshUseCase =>
        new RefreshUseCase({ refreshTokenRepository, refreshTokenHasher, tokenService, clock }),
    },
    {
      provide: LogoutUseCase,
      inject: [PrismaRefreshTokenRepository, Sha256RefreshTokenHasher],
      useFactory: (
        refreshTokenRepository: PrismaRefreshTokenRepository,
        refreshTokenHasher: Sha256RefreshTokenHasher,
      ): LogoutUseCase => new LogoutUseCase({ refreshTokenRepository, refreshTokenHasher }),
    },
    {
      provide: GetMeUseCase,
      inject: [PrismaUserRepository, CloudAccessPolicy],
      useFactory: (userRepository: PrismaUserRepository, cloudAccessPolicy: CloudAccessPolicy): GetMeUseCase =>
        new GetMeUseCase({ userRepository, cloudAccessPolicy }),
    },
    {
      provide: DeleteAccountUseCase,
      inject: [PrismaUserRepository, Argon2PasswordHasher],
      useFactory: (
        userRepository: PrismaUserRepository,
        passwordHasher: Argon2PasswordHasher,
      ): DeleteAccountUseCase => new DeleteAccountUseCase({ userRepository, passwordHasher }),
    },
    {
      provide: ExportAccountDataUseCase,
      inject: [PrismaAccountDataExporter],
      useFactory: (exporter: PrismaAccountDataExporter): ExportAccountDataUseCase =>
        new ExportAccountDataUseCase({ exporter }),
    },
    {
      provide: ChangePasswordUseCase,
      inject: [PrismaUserRepository, Argon2PasswordHasher],
      useFactory: (
        userRepository: PrismaUserRepository,
        passwordHasher: Argon2PasswordHasher,
      ): ChangePasswordUseCase => new ChangePasswordUseCase({ userRepository, passwordHasher }),
    },
    {
      provide: EnrollTwoFactorUseCase,
      inject: [PrismaUserRepository, Argon2PasswordHasher, TotpSecretProtector, SystemClock],
      useFactory: (
        userRepository: PrismaUserRepository, passwordHasher: Argon2PasswordHasher,
        secrets: TotpSecretProtector, clock: SystemClock,
      ): EnrollTwoFactorUseCase =>
        new EnrollTwoFactorUseCase({
          userRepository,
          passwordHasher,
          secrets,
          clock,
          verifier: { verify: verifyTotp },
          secretGenerator: { generate: (): string => generateBase32Secret() },
          uriBuilder: { build: (secret, label): string => buildOtpauthUri(secret, label, 'ArcaTV') },
        }),
    },
    {
      provide: ConfirmTwoFactorUseCase,
      inject: [PrismaUserRepository, TotpSecretProtector, SystemClock],
      useFactory: (
        userRepository: PrismaUserRepository, secrets: TotpSecretProtector, clock: SystemClock,
      ): ConfirmTwoFactorUseCase =>
        new ConfirmTwoFactorUseCase({
          userRepository,
          secrets,
          verifier: { verify: verifyTotp },
          clock,
        }),
    },
    {
      provide: DisableTwoFactorUseCase,
      inject: [PrismaUserRepository, Argon2PasswordHasher, TotpSecretProtector, SystemClock],
      useFactory: (
        userRepository: PrismaUserRepository,
        passwordHasher: Argon2PasswordHasher,
        secrets: TotpSecretProtector,
        clock: SystemClock,
      ): DisableTwoFactorUseCase =>
        new DisableTwoFactorUseCase({ userRepository, passwordHasher, secrets, clock, verifier: { verify: verifyTotp } }),
    },
  ],
  exports: [RegistrationInvitationService, CloudAccessPolicy],
})
export class AccountModule {}

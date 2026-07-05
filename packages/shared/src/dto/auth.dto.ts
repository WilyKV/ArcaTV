import type {
  AccessTokenResponse,
  LoginRequest,
  RegisterRequest,
  RegisterResponse,
} from '../contracts/auth.contract.js';

/** DTO aliases re-exported for consumers that prefer importing from `dto/`. */
export type RegisterRequestDto = RegisterRequest;
export type RegisterResponseDto = RegisterResponse;
export type LoginRequestDto = LoginRequest;
export type AccessTokenResponseDto = AccessTokenResponse;

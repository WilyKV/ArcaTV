import {
  accessTokenResponseSchema,
  meResponseSchema,
  registerResponseSchema,
  twoFactorEnrollResponseSchema,
  type AccessTokenResponse,
  type ChangePasswordRequest,
  type EnrollTwoFactorRequest,
  type LoginRequest,
  type MeResponse,
  type RegisterRequest,
  type RegisterResponse,
  type TwoFactorEnrollResponse,
} from '@arcatv/shared';

import { apiRequest, apiRequestParsed } from '../client.js';

export async function register(input: RegisterRequest): Promise<RegisterResponse> {
  return apiRequestParsed(registerResponseSchema, '/auth/register', {
    method: 'POST',
    auth: false,
    body: input,
  });
}

export async function login(input: LoginRequest): Promise<AccessTokenResponse> {
  return apiRequestParsed(accessTokenResponseSchema, '/auth/login', {
    method: 'POST',
    auth: false,
    body: input,
  });
}

export async function refresh(): Promise<AccessTokenResponse> {
  return apiRequestParsed(accessTokenResponseSchema, '/auth/refresh', {
    method: 'POST',
    auth: false,
  });
}

export async function logout(): Promise<void> {
  await apiRequest('/auth/logout', { method: 'POST', auth: false });
}

export async function getMe(): Promise<MeResponse> {
  return apiRequestParsed(meResponseSchema, '/auth/me', { auth: true });
}

export async function changePassword(input: ChangePasswordRequest): Promise<void> {
  await apiRequest('/auth/password', { auth: true, method: 'PATCH', body: input });
}

export async function enrollTwoFactor(body: EnrollTwoFactorRequest): Promise<TwoFactorEnrollResponse> {
  return apiRequestParsed(twoFactorEnrollResponseSchema, '/auth/2fa/enroll', { auth: true, method: 'POST', body });
}

export async function confirmTwoFactor(code: string): Promise<void> {
  await apiRequest('/auth/2fa/confirm', { auth: true, method: 'POST', body: { code } });
}

export async function disableTwoFactor(password: string, totp: string): Promise<void> {
  await apiRequest('/auth/2fa/disable', { auth: true, method: 'POST', body: { password, totp } });
}

export async function deleteAccount(password: string): Promise<void> {
  await apiRequest('/auth/me', { auth: true, method: 'DELETE', body: { password } });
}

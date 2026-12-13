import { useMutation, type UseMutationResult } from '@tanstack/react-query';

import type { ChangePasswordRequest } from '@arcatv/shared';

import { changePassword } from '../../../lib/api/endpoints/auth.api.js';

export function useChangePassword(): UseMutationResult<void, Error, ChangePasswordRequest> {
  return useMutation({ mutationFn: (input: ChangePasswordRequest) => changePassword(input) });
}

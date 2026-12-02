import type { JsonObject } from '@harrier/core';
import { runtime } from '../../../../client/runtime/app';

export type ResetPasswordResponse = Record<string, never>;
export type ResetPasswordResult = [JsonObject, undefined] | [undefined, ResetPasswordResponse];

export const resetPassword = async (
  baseUrl: string,
  authDict: JsonObject,
  newPassword: string
): Promise<ResetPasswordResult> => {
  const result = await runtime.auth.setPassword(baseUrl, authDict, newPassword, false);
  if (!result.ok) throw result.error;
  if (result.value.auth) return [result.value.auth, undefined];
  return [undefined, (result.value.response ?? {}) as ResetPasswordResponse];
};

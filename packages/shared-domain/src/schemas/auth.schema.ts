import { z } from 'zod';
import { USER_ROLES } from '../enums';
import { normalizeUsername } from '../normalization';

const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Kullanıcı adı en az 3 karakter olmalıdır')
  .max(64, 'Kullanıcı adı en fazla 64 karakter olabilir')
  .transform(normalizeUsername);

const passwordSchema = z
  .string()
  .min(8, 'Şifre en az 8 karakter olmalıdır')
  .max(128, 'Şifre en fazla 128 karakter olabilir');

export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1, 'Şifre zorunludur'),
});
export type LoginDto = z.infer<typeof loginSchema>;

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1, 'Yenileme anahtarı zorunludur'),
});
export type RefreshTokenDto = z.infer<typeof refreshTokenSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Mevcut şifre zorunludur'),
  newPassword: passwordSchema,
});
export type ChangePasswordDto = z.infer<typeof changePasswordSchema>;

export const authUserSchema = z.object({
  id: z.string().min(1),
  username: z.string(),
  fullName: z.string(),
  role: z.enum(USER_ROLES),
  isActive: z.boolean(),
});
export type AuthUserDto = z.infer<typeof authUserSchema>;

export const authTokensResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string().optional(),
  user: authUserSchema,
});
export type AuthTokensResponseDto = z.infer<typeof authTokensResponseSchema>;

export const createUserSchema = z.object({
  username: usernameSchema,
  fullName: z.string().trim().min(2, 'Ad soyad en az 2 karakter olmalıdır').max(120),
  password: passwordSchema,
  role: z.enum(USER_ROLES),
  isActive: z.boolean().default(true),
});
export type CreateUserDto = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  password: passwordSchema.optional(),
  role: z.enum(USER_ROLES).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateUserDto = z.infer<typeof updateUserSchema>;

export const userQuerySchema = z.object({
  search: z.string().trim().optional(),
  role: z.enum(USER_ROLES).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type UserQueryDto = z.infer<typeof userQuerySchema>;

import { z } from 'zod'

export const LoginSchema = z.object({
  login: z.string().trim().min(1, 'Enter your email or username.').max(254),
  password: z.string().min(1, 'Enter your password.').max(128),
})
export const RegistrationSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(254),
  username: z
    .string()
    .trim()
    .min(3)
    .max(25)
    .regex(/^[a-zA-Z0-9_]+$/, 'Use letters, numbers, and underscores for your username.'),
  password: z.string().min(8, 'Use at least 8 characters for your password.').max(128),
  fullName: z.string().trim().min(1, 'Enter your name.').max(50),
})
export const ResetSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(254),
})

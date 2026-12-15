import { z } from 'zod';

export const IST_TIMEZONE = 'Asia/Kolkata';

export const loginBodySchema = z.object({
  emailOrPhone: z.string().trim().min(1, 'Enter your email or phone.'),
  password: z.string().min(1, 'Enter your password.'),
});

export type LoginBody = z.infer<typeof loginBodySchema>;

export { formatInrFromPaise, isPaise, parseInrToPaise } from './money';

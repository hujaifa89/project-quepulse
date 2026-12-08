import { z } from 'zod';

export const StaffSignInSchema = z.strictObject({
  email: z
    .string()
    .trim()
    .min(1, 'Email is required.')
    .email('Enter a valid email address.'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password is too long.'),
});

export const StaffSignUpSchema = z.strictObject({
  fullName: z
    .string()
    .trim()
    .min(2, 'Please enter your professional name as registered.')
    .max(120, 'Name is too long.'),
  email: z
    .string()
    .trim()
    .min(1, 'Enter a valid Bangladeshi mobile number (+880 1XXXXXXXXX) or clinic email.')
    .email('Enter a valid clinic email address for account activation.'),
  password: z
    .string()
    .min(
      8,
      'Password must be at least 8 characters with at least one number and uppercase symbol.',
    )
    .max(128, 'Password is too long.'),
  acceptedTerms: z.boolean().refine((v) => v === true, {
    message:
      'You must agree to the healthcare data protection terms to activate live serials.',
  }),
});

export type StaffSignInInput = z.infer<typeof StaffSignInSchema>;
export type StaffSignUpInput = z.infer<typeof StaffSignUpSchema>;

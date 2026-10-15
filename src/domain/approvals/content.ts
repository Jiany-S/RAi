import { z } from 'zod';
/** The manual terminal must display the exact approved content without cursor/control escapes. */
export const draftContentSchema = z
  .string()
  .min(1)
  .max(8000)
  .refine(
    (text) =>
      !/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(
        text,
      ),
  );

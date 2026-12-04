import { z } from 'zod';

/** Response marker only; it contains no attachment or temporary URL data. */
export const nativeFileContract = 'provided-file-https@1';

/** Keep the exact four-field host schema; string/union alternatives break file-param scanning. */
export const selectedFileSchema = z
  .strictObject({
    download_url: z
      .string()
      .min(1)
      .max(8192)
      .regex(
        /^https:\/\/[^\s]+$/u,
        'A temporary HTTPS file URL supplied by the host is required.',
      )
      .describe(
        'Temporary HTTPS download URL supplied by ChatGPT after attachment materialization; never an opaque file ID, sandbox path or invented URL.',
      ),
    file_id: z
      .string()
      .min(1)
      .max(512)
      .refine((value) => !/[\x00-\x20\x7f]/u.test(value)),
    mime_type: z.string().min(1).max(128).optional(),
    file_name: z.string().min(1).max(255).optional(),
  })
  .describe(
    'The user-selected attachment resolved by the ChatGPT file-parameter adapter. Do not manually construct a provided-file object. If the host cannot materialize it, use the review panel upload or ChatGPT file picker.',
  );

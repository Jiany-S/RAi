import { z } from 'zod';
/**
 * The manual terminal must display the exact approved content without cursor/control escapes.
 * Tab and newline are allowed. Rejected: C0 controls, DEL, C1 controls (U+0080-U+009F, including
 * CSI U+009B and NEL U+0085), Arabic letter mark, zero-width and directional marks (U+200B-U+200F),
 * line/paragraph separators, bidi embeddings/overrides/isolates and the byte order mark.
 */
export const draftContentSchema = z
  .string()
  .min(1)
  .max(8000)
  .refine(
    (text) =>
      !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/u.test(
        text,
      ),
  );

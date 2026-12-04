import { z } from 'zod';

const projectPage =
  /^\/projects\/([A-Fa-f0-9-]{36})(?:\/review(?:\?reviewId=[a-f0-9]{32}(?:&revision=[a-f0-9]{64})?)?)?$/;
const projectId = z.uuid();

/** Only browser navigation for existing project and review page routes. */
export const projectLoginReturnPath = z
  .string()
  .max(180)
  .refine((path) => {
    const match = projectPage.exec(path);
    return match?.[0] === path && projectId.safeParse(match[1]).success;
  });

export function parseProjectLoginReturnPath(url: string) {
  // Native ChatGPT adds this tracking field when opening a review link.
  const canonical = url.replace(/[?&]utm_source=chatgpt\.com$/, '');
  return projectLoginReturnPath.safeParse(canonical);
}

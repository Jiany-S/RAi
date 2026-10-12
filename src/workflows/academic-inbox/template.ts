import type { z } from 'zod';
import type { Project } from '../../domain/project-profile/contracts.js';
import type { emailSchema } from '../contracts.js';

type Email = z.infer<typeof emailSchema>;

const MAX_SUBJECT_CHARS = 200;
const MAX_EXCERPT_CHARS = 500;

/** One bounded line of untrusted text: control characters collapsed, links neutralized, truncated. */
function quotable(text: string, max: number): string {
  const flat = text
    .replace(/https?:\/\/\S*/gi, '[link removed]')
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 3)}...`;
}

/**
 * Deterministic offline draft: a fixed acknowledgement plus the email quoted as data.
 * Nothing in the email is interpreted, followed or turned into an action or link.
 */
export function renderTemplateDraft({
  email,
  project,
}: {
  email: Pick<Email, 'subject' | 'body'>;
  project: Pick<Project, 'title'>;
}): string {
  const subject = quotable(email.subject.text, MAX_SUBJECT_CHARS);
  const excerpt = quotable(email.body.text, MAX_EXCERPT_CHARS);
  return [
    'Hello,',
    '',
    `Thank you for your message "${subject}". I have received it and will review it in the context of the project "${quotable(project.title, 200)}".`,
    'I will reply properly once I have had a chance to read it carefully.',
    '',
    'Your message, quoted for reference:',
    `> ${excerpt}`,
    '',
    'Best regards',
  ].join('\n');
}

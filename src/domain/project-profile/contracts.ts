import { z } from 'zod';

export const httpUrlSchema = z.url().refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
  );
});
/** Submitted provenance is a source claim, not independent verification or executable policy. */
export const sourceSchema = z.strictObject({
  kind: z.enum(['manual', 'document', 'openalex', 'eml', 'fixture']),
  reference: z.string().trim().min(1).max(512),
  recordedAt: z.iso.datetime(),
  url: httpUrlSchema.optional(),
  locator: z.string().trim().min(1).max(256).optional(),
});
export const factSchema = z.strictObject({
  text: z.string().trim().min(1).max(4000),
  source: sourceSchema,
});
export const profileSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  aims: z.array(factSchema).min(1).max(20),
  methods: z.array(factSchema).min(1).max(20),
  keywords: z
    .array(factSchema.extend({ text: z.string().trim().min(1).max(100) }))
    .min(1)
    .max(50),
  context: z.array(factSchema).max(20).default([]),
});
export const projectSchema = profileSchema.extend({
  id: z.uuid(),
  ownerId: z.uuid(),
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const projectIdSchema = z.strictObject({ projectId: z.uuid() });
export const updateProjectSchema = profileSchema.extend({
  expectedVersion: z.number().int().positive(),
});
export const listProjectsSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  after: z.uuid().optional(),
});
export const projectPageSchema = z.strictObject({
  projects: z.array(projectSchema),
  nextCursor: z.uuid().optional(),
});
export type SourceReference = z.infer<typeof sourceSchema>;
export type ProjectProfile = z.infer<typeof profileSchema>;
export type Project = z.infer<typeof projectSchema>;
export type ProjectPage = z.infer<typeof projectPageSchema>;
export type ProjectQuery = z.infer<typeof listProjectsSchema>;

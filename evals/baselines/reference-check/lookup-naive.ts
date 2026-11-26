import type { Query, Reference } from './input.js';
import { lookup } from './lookup-abstain.js';

// naive: treats lookup failure as fabrication; 0.9 is arbitrary
export const NAIVE_LABEL =
  'naive: treats lookup failure as fabrication; 0.9 is arbitrary';
export const lookupNaive = (references: readonly Reference[], request: Query) =>
  lookup(references, request, 'fabricated');

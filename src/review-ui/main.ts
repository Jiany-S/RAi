import {
  runCitationReview,
  citationReviewStartupFailed,
} from '../mcp/citation-review-main.js';

void runCitationReview([...process.argv.slice(2), '--panel-only']).catch(
  citationReviewStartupFailed,
);

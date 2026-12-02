import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode, receipt, writeJson } from './capture.js';
import { score, scoreFrozen } from './score.js';
import type { ObservationReport, ScoreReport } from './score.js';
import { safeFile } from './study-pins.js';

import { results, worktree } from './workspace.js';

function cell(value: unknown) {
  return String(value ?? '—')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\|/g, '\\|');
}
const ratio = (count: unknown, total: unknown) =>
  count == null || total == null ? '—' : count + '/' + total;

export function tables(report: ScoreReport) {
  const sections = [
    '# Citation-review results',
    '',
    report.mode === 'diagnostic'
      ? '**Diagnostic only. No verified freeze.**'
      : '**Freeze:** `' + report.freezeSha256 + '` (' + report.mode + ').',
    ...('validation' in report
      ? [
          '**Development only.** Three arms on one paper. Validation **NOT RUN**.',
        ]
      : []),
    '**Proposed rules.** Each family is shown separately. The first identifiable final is primary. Later relay-accepted views are diagnostic.',
    'Semantic claim support is pending a separate judgment linking the passage to the claim.',
    'Primary control alarms require coherent, fully bound adverse assessments. The broader adverse-signal rate also includes matched partial keys and contradictory dispositions. Identity and finding alarms are separate.',
    'Page-level grounding and confirmed-section grounding count separately. A matching page leaves a section unconfirmed unless independent evidence confirms that section.',
    'Pending support and control counts depend on an undecided rule about claim-level citation binding.',
    '',
  ];
  const headings = [
    'Attempt',
    'Arm',
    'View',
    'Attempt state',
    'Eligibility',
    'Terminal reason',
    'Review reason',
    'Gaps detected',
    'Gap kinds correct',
    'Support detected',
    'Support correct',
    'Support outcomes',
    'Quote-grounded support detections',
    'Gap-only support flags',
    'Primary control alarm rate',
    'Broader adverse-signal rate',
    'Finding alarms',
    'Identity false alarms',
    'Quote-grounded suggestions',
    'Page-level quote-grounded suggestions',
    'Section-confirmed quote-grounded suggestions',
    'Exact quote matches',
    'Paragraphs',
    'Cited claims',
    'Unresolved',
    'Unchecked',
    'Support pending',
    'Control pending',
    'Server paragraphs',
    'Server cited pairs',
    'Tool errors',
    'Earlier unclear turns',
  ];
  for (const family of report.families) {
    sections.push(
      '## ' + cell(family.id) + ' (' + family.split + ')',
      '',
      'Inapplicable slots — ' + family.inapplicable.length + '.',
      '',
      '| ' + headings.join(' | ') + ' |',
      '| ' +
        headings.map((_, index) => (index < 7 ? '---' : '---:')).join(' | ') +
        ' |',
    );
    for (const attempt of family.attempts)
      for (const view of attempt.views) {
        const { planned, metrics, coverage } = view;
        const serverParagraphs = attempt.server?.paragraphs.report?.coverage;
        const serverCited = attempt.server?.citedClaims.report?.coverage;
        const suffix =
          view.view === attempt.selectedView
            ? ' (primary)'
            : view.view === 'relay-accepted'
              ? ' (diagnostic)'
              : '';
        sections.push(
          '| ' +
            [
              attempt.id,
              attempt.arm,
              view.view + suffix,
              attempt.status,
              view.eligibility,
              attempt.terminal.reason,
              view.reviewReason,
              ratio(metrics.gapDetections, planned.gap),
              ratio(metrics.gapCorrect, planned.gap),
              ratio(metrics.supportDetections, planned.support),
              ratio(metrics.supportCorrect, planned.support),
              Object.entries(metrics.supportOutcomes)
                .filter(([, count]) => count)
                .map(([outcome, count]) => outcome + ' ' + count)
                .join(', ') || '—',
              ratio(metrics.quoteGroundedSupportDetections, planned.support),
              metrics.gapOnlySupportFlags,
              ratio(
                metrics.verificationFalseAlarms,
                planned.verificationControls,
              ),
              ratio(
                metrics.adverseSignalControls,
                planned.verificationControls,
              ),
              ratio(metrics.findingFalseAlarms, planned.control),
              ratio(metrics.identityFalseAlarms, planned.verificationControls),
              ratio(metrics.quoteGroundedSuggestions, planned.gap),
              ratio(metrics.pageLevelQuoteGroundedSuggestions, planned.gap),
              ratio(
                metrics.sectionConfirmedQuoteGroundedSuggestions,
                planned.gap,
              ),
              ratio(metrics.exactQuoteMatches, metrics.reportedQuotes),
              ratio(coverage.paragraphs, planned.paragraphs),
              ratio(coverage.citedClaims, planned.citedClaims),
              metrics.unresolved,
              metrics.unchecked,
              metrics.supportScopePending,
              metrics.controlScopePending,
              ratio(serverParagraphs?.assessed, serverParagraphs?.total),
              ratio(
                serverCited?.hostAssessedClaimPairs,
                serverCited?.boundClaimPairs,
              ),
              attempt.server?.toolErrors.reduce(
                (sum, error) => sum + error.count,
                0,
              ),
              attempt.finalComparison.earlierUnclassified
                .map(({ turn }) => turn)
                .join(', ') || null,
            ]
              .map(cell)
              .join(' | ') +
            ' |',
        );
      }
    sections.push('');
  }
  sections.push(
    'Server cited-pair counts use the relay binding denominator. Reported cited-claim counts use the frozen operator inventory.',
    '',
  );
  return sections.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [observations, targetPlan, outputId, flag, freeze, ...extra] =
    process.argv.slice(2);
  if (
    !observations ||
    !targetPlan ||
    !outputId ||
    extra.length ||
    !((flag === '--diagnostic' && !freeze) || (flag === '--freeze' && freeze))
  ) {
    console.error(
      'Usage: tables.ts <observations.json> <target-plan.json> <new-output-id> (--freeze <relative-freeze-dir> | --diagnostic)',
    );
    process.exitCode = 2;
  } else {
    try {
      const reportBytes = await readFile(observations);
      const planBytes = await readFile(targetPlan);
      const report = JSON.parse(decode(reportBytes)) as ObservationReport;
      const output = freeze
        ? await scoreFrozen(report, planBytes, await safeFile(worktree, freeze))
        : score(report, JSON.parse(decode(planBytes)));
      const root = join(results, 'scores');
      if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u.test(outputId))
        throw new Error('INVALID_OUTPUT_ID');
      const directory = join(root, outputId);
      await mkdir(root, { recursive: true });
      await mkdir(directory);
      await writeJson(join(directory, 'scores.json'), {
        ...output,
        inputs: {
          observations: receipt(reportBytes),
          targetPlan: receipt(planBytes),
        },
      });
      await writeFile(join(directory, 'tables.md'), tables(output), {
        flag: 'wx',
      });
      console.log(
        JSON.stringify({
          directory,
          rules: output.rules,
          plannedAttempts: output.plannedAttempts,
        }),
      );
    } catch (error) {
      console.error('SCORING_FAILED', (error as Error).message);
      process.exitCode = 1;
    }
  }
}

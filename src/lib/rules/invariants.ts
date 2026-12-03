export interface FunnelStatsInput {
  totalImported: number;
  droppedBlank: number;
  droppedMalformed: number;
  droppedDuplicate: number;
  remainingAfterPreprocessing: number;
  companyFit: number;
  companyNoFit: number;
  titleFit: number;
  titleNoFit: number;
  droppedPersonalEmail: number;
  droppedDomainMismatch: number;
  finalQualified: number;
}

export interface InvariantCheckResult {
  valid: boolean;
  violations: string[];
}

export function checkFunnelInvariants(stats: FunnelStatsInput): InvariantCheckResult {
  const violations: string[] = [];

  const preprocessSum =
    stats.droppedBlank +
    stats.droppedMalformed +
    stats.droppedDuplicate +
    stats.remainingAfterPreprocessing;
  if (stats.totalImported !== preprocessSum) {
    violations.push(
      `Preprocessing invariant failed: imported (${stats.totalImported}) != blank (${stats.droppedBlank}) + malformed (${stats.droppedMalformed}) + duplicate (${stats.droppedDuplicate}) + remaining (${stats.remainingAfterPreprocessing}) [${preprocessSum}]`,
    );
  }

  const companySum = stats.companyFit + stats.companyNoFit;
  if (stats.remainingAfterPreprocessing !== companySum) {
    violations.push(
      `Company-fit invariant failed: remaining (${stats.remainingAfterPreprocessing}) != companyFit (${stats.companyFit}) + companyNoFit (${stats.companyNoFit}) [${companySum}]`,
    );
  }

  const titleSum = stats.titleFit + stats.titleNoFit;
  if (stats.companyFit !== titleSum) {
    violations.push(
      `Title-fit invariant failed: companyFit (${stats.companyFit}) != titleFit (${stats.titleFit}) + titleNoFit (${stats.titleNoFit}) [${titleSum}]`,
    );
  }

  const finalizeSum =
    stats.droppedPersonalEmail + stats.droppedDomainMismatch + stats.finalQualified;
  if (stats.titleFit !== finalizeSum) {
    violations.push(
      `Finalize invariant failed: titleFit (${stats.titleFit}) != personal (${stats.droppedPersonalEmail}) + domainMismatch (${stats.droppedDomainMismatch}) + qualified (${stats.finalQualified}) [${finalizeSum}]`,
    );
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}

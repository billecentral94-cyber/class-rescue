import {
  BreakingPointStep,
  ResilienceAnalytics,
  Resource,
  SimulationResult,
} from '../../shared/types.js';

function pct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

/**
 * Computes genuine resilience analytics strictly from persisted SimulationResult records.
 * Never invents numbers when no simulations exist.
 */
export function computeResilienceAnalytics(
  results: SimulationResult[],
  resources: Resource[],
  thresholdPct = 80
): ResilienceAnalytics {
  const uniqueRuns = new Set(results.map((r) => r.runId));
  const total = results.length;

  const outcomeDistribution = {
    full_recovery: 0,
    partial_recovery: 0,
    unrecoverable: 0,
    no_impact: 0,
  };

  let totalAffected = 0;
  let totalRecovered = 0;
  let totalCost = 0;
  let worstCost = 0;
  let totalChanges = 0;
  let totalMs = 0;

  const bySeverity = new Map<number, SimulationResult[]>();
  const resourceStats = new Map<
    string,
    { appeared: number; failed: number; totalCost: number }
  >();

  for (const r of results) {
    outcomeDistribution[r.outcome] += 1;
    totalAffected += r.affectedSessions;
    totalRecovered += r.recoveredSessions;
    totalCost += r.recoveryCost;
    if (r.recoveryCost > worstCost) worstCost = r.recoveryCost;
    totalChanges += r.timetableChanges;
    totalMs += r.executionMs;

    if (!bySeverity.has(r.severity)) bySeverity.set(r.severity, []);
    bySeverity.get(r.severity)!.push(r);

    const isFail = r.outcome === 'partial_recovery' || r.outcome === 'unrecoverable';
    const seenIds = new Set(r.events.map((e) => e.resourceId));
    for (const id of seenIds) {
      const cur = resourceStats.get(id) ?? { appeared: 0, failed: 0, totalCost: 0 };
      cur.appeared += 1;
      if (isFail) cur.failed += 1;
      cur.totalCost += r.recoveryCost;
      resourceStats.set(id, cur);
    }
  }

  // Whole-scenario feasibility = full_recovery + no_impact
  const feasibleScenarios =
    outcomeDistribution.full_recovery + outcomeDistribution.no_impact;

  // Breaking point curve across severity levels
  const breakingPointCurve: BreakingPointStep[] = [...bySeverity.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([severity, list]) => {
      const feasCount = list.filter(
        (x) => x.outcome === 'full_recovery' || x.outcome === 'no_impact'
      ).length;
      const aff = list.reduce((acc, x) => acc + x.affectedSessions, 0);
      const rec = list.reduce((acc, x) => acc + x.recoveredSessions, 0);
      const avgCost =
        list.length > 0
          ? Math.round((list.reduce((acc, x) => acc + x.recoveryCost, 0) / list.length) * 10) / 10
          : 0;
      const feasibilityRatePct = pct(feasCount, list.length);
      return {
        severity,
        scenariosTested: list.length,
        feasibilityRatePct,
        sessionRecoveryRatePct: aff > 0 ? pct(rec, aff) : 100,
        avgRecoveryCost: avgCost,
        breachesThreshold: feasibilityRatePct < thresholdPct,
      };
    });

  const firstBreach = breakingPointCurve.find((b) => b.breachesThreshold);

  const bottleneckResources = resources
    .map((r) => {
      const s = resourceStats.get(r.id) ?? { appeared: 0, failed: 0, totalCost: 0 };
      return {
        resourceId: r.id,
        resourceName: r.name,
        resourceType: r.type,
        roomKind: r.roomKind,
        scenariosAppeared: s.appeared,
        failedScenarios: s.failed,
        failureFrequencyPct: pct(s.failed, s.appeared),
        avgCostWhenInvolved:
          s.appeared > 0 ? Math.round((s.totalCost / s.appeared) * 10) / 10 : 0,
      };
    })
    .filter((b) => b.scenariosAppeared > 0)
    .sort(
      (a, b) =>
        b.failureFrequencyPct - a.failureFrequencyPct ||
        b.avgCostWhenInvolved - a.avgCostWhenInvolved
    );

  const hardestScenarios = [...results]
    .sort((a, b) => b.recoveryCost - a.recoveryCost || b.unresolvedSessions - a.unresolvedSessions)
    .slice(0, 8);

  const costTrend = results
    .slice(0, 30)
    .reverse()
    .map((r, index) => ({
      index: index + 1,
      scenarioName: r.scenarioName,
      recoveryCost: r.recoveryCost,
      outcome: r.outcome,
      severity: r.severity,
    }));

  return {
    totalRuns: uniqueRuns.size,
    totalScenariosEvaluated: total,
    sessionRecoveryRatePct: totalAffected > 0 ? pct(totalRecovered, totalAffected) : total > 0 ? 100 : 0,
    wholeScenarioFeasibilityRatePct: pct(feasibleScenarios, total),
    partialRecoveryRatePct: pct(outcomeDistribution.partial_recovery, total),
    unrecoverableRatePct: pct(outcomeDistribution.unrecoverable, total),
    noImpactRatePct: pct(outcomeDistribution.no_impact, total),
    avgRecoveryCost: total > 0 ? Math.round((totalCost / total) * 10) / 10 : 0,
    worstCaseRecoveryCost: worstCost,
    avgTimetableChanges: total > 0 ? Math.round((totalChanges / total) * 100) / 100 : 0,
    avgExecutionMs: total > 0 ? Math.round((totalMs / total) * 100) / 100 : 0,
    thresholdPct,
    breakingPointSeverity: firstBreach ? firstBreach.severity : null,
    breakingPointCurve,
    outcomeDistribution,
    bottleneckResources,
    hardestScenarios,
    costTrend,
  };
}

import {
  AppState,
  ImpactRadarReport,
  ORDERED_SLOTS,
  RadarEdge,
  RadarNode,
  ResourceRiskDetail,
  SimulationResult,
} from '../../shared/types.js';
import { buildAvailabilitySet } from './validator.js';

/**
 * Builds the Academic Impact Radar dependency graph strictly from real timetable
 * entries, explicit availability records, and observed simulation failures.
 */
export function buildImpactRadar(
  state: AppState,
  simulationResults: SimulationResult[]
): ImpactRadarReport {
  const nodesMap = new Map<string, RadarNode>();
  const edges: RadarEdge[] = [];
  const availabilitySet = buildAvailabilitySet(state.freeAvailability);

  const ensureNode = (
    id: string,
    label: string,
    kind: RadarNode['kind']
  ): RadarNode => {
    if (!nodesMap.has(id)) {
      nodesMap.set(id, {
        id,
        label,
        kind,
        dependencyCount: 0,
        riskScore: 0,
        isSpof: false,
      });
    }
    return nodesMap.get(id)!;
  };

  // Seed slot & resource nodes
  for (const slot of ORDERED_SLOTS) {
    ensureNode(`slot:${slot}`, slot, 'slot');
  }
  for (const r of state.resources) {
    const kind = r.type === 'teacher' ? 'teacher' : r.roomKind === 'lab' ? 'lab' : 'room';
    ensureNode(`res:${r.id}`, r.name, kind);
  }

  // Build real edges from active timetable entries
  for (const entry of state.currentTimetable) {
    if (entry.status === 'unresolvable') continue;
    const tNode = ensureNode(`res:${entry.teacherId}`, entry.teacherId, 'teacher');
    const rNode = ensureNode(
      `res:${entry.roomId}`,
      entry.roomId,
      entry.requiresLab ? 'lab' : 'room'
    );
    const cNode = ensureNode(`class:${entry.className}`, entry.className, 'class');
    const sNode = ensureNode(`subj:${entry.subject}`, entry.subject, 'subject');
    const slotNode = ensureNode(`slot:${entry.slot}`, entry.slot, 'slot');

    edges.push(
      { source: tNode.id, target: sNode.id, relation: 'teaches', entryId: entry.id },
      { source: sNode.id, target: rNode.id, relation: 'uses_room', entryId: entry.id },
      { source: cNode.id, target: sNode.id, relation: 'attends', entryId: entry.id },
      { source: sNode.id, target: slotNode.id, relation: 'scheduled_at', entryId: entry.id }
    );
  }

  // Free availability edges
  for (const a of state.freeAvailability) {
    edges.push({
      source: `res:${a.resourceId}`,
      target: `slot:${a.slot}`,
      relation: 'free_at',
    });
  }

  // Dependency counts (excluding passive free_at edges)
  for (const e of edges) {
    if (e.relation === 'free_at') continue;
    const src = nodesMap.get(e.source);
    const tgt = nodesMap.get(e.target);
    if (src) src.dependencyCount += 1;
    if (tgt) tgt.dependencyCount += 1;
  }

  // Aggregate simulation failure frequency per resource
  const simMap = new Map<string, { samples: number; fails: number }>();
  for (const res of simulationResults) {
    const isFail = res.outcome === 'partial_recovery' || res.outcome === 'unrecoverable';
    const uniqueIds = new Set(res.events.map((e) => e.resourceId));
    for (const id of uniqueIds) {
      const cur = simMap.get(id) ?? { samples: 0, fails: 0 };
      cur.samples += 1;
      if (isFail) cur.fails += 1;
      simMap.set(id, cur);
    }
  }

  const spofResources: string[] = [];

  const resourceRisks: ResourceRiskDetail[] = state.resources.map((r) => {
    const usedEntries = state.currentTimetable.filter(
      (e) => e.status !== 'unresolvable' && (e.teacherId === r.id || e.roomId === r.id)
    );
    const freeSlots = ORDERED_SLOTS.filter((s) => availabilitySet.has(`${r.id}@${s}`)).length;

    // Count spare alternatives at each slot where `r` is actively scheduled
    let totalSpares = 0;
    let isSpof = false;
    for (const entry of usedEntries) {
      const alternatives = state.resources.filter((alt) => {
        if (alt.id === r.id || alt.type !== r.type) return false;
        if (entry.requiresLab && r.type === 'room' && alt.roomKind !== 'lab') return false;
        return availabilitySet.has(`${alt.id}@${entry.slot}`);
      });
      totalSpares += alternatives.length;
      if (alternatives.length === 0) {
        isSpof = true;
      }
    }

    if (isSpof) {
      spofResources.push(r.name);
    }

    // Structural Score (0..100) — completely traceable
    const sessionPoints = Math.min(50, usedEntries.length * 25);
    const labCriticality = r.roomKind === 'lab' && usedEntries.length > 0 ? 20 : 0;
    const spofPenalty = isSpof ? 25 : 0;
    const scarcityBonus = Math.round(((3 - freeSlots) / 3) * 15);
    const structuralScore = Math.min(100, sessionPoints + labCriticality + spofPenalty + scarcityBonus);

    const simStats = simMap.get(r.id);
    const hasSims = Boolean(simStats && simStats.samples > 0);
    const failureRatePct = hasSims
      ? Math.round((simStats!.fails / simStats!.samples) * 1000) / 10
      : null;
    const simulationScore = failureRatePct;

    const finalRiskScore = hasSims
      ? Math.round(0.45 * structuralScore + 0.55 * (simulationScore ?? 0))
      : structuralScore;

    const node = nodesMap.get(`res:${r.id}`);
    if (node) {
      node.riskScore = finalRiskScore;
      node.isSpof = isSpof;
    }

    const impactedClasses = [...new Set(usedEntries.map((e) => e.className))];
    const impactedSubjects = [...new Set(usedEntries.map((e) => e.subject))];

    const formulaBreakdown = hasSims
      ? `0.45 × Structural(${structuralScore} = ${sessionPoints} sessions + ${labCriticality} lab + ${spofPenalty} SPOF + ${scarcityBonus} scarcity) + 0.55 × SimFail(${simulationScore}% across ${simStats!.samples} runs) = ${finalRiskScore}`
      : `Structural(${structuralScore} = ${sessionPoints} sessions + ${labCriticality} lab + ${spofPenalty} SPOF + ${scarcityBonus} scarcity) [0 simulation samples yet]`;

    return {
      resourceId: r.id,
      resourceName: r.name,
      resourceType: r.type,
      roomKind: r.roomKind,
      scheduledSessions: usedEntries.length,
      freeSlots,
      spareAlternativesAtUsedSlots: totalSpares,
      isSinglePointOfFailure: isSpof,
      structuralScore,
      simulationScore,
      simulationSamples: simStats?.samples ?? 0,
      failureRatePct,
      finalRiskScore,
      impactedClasses,
      impactedSubjects,
      formulaBreakdown,
    };
  });

  resourceRisks.sort((a, b) => b.finalRiskScore - a.finalRiskScore);

  return {
    nodes: [...nodesMap.values()],
    edges,
    resourceRisks,
    spofResources,
    totalSimulationSamples: simulationResults.length,
    formulaDocumented:
      'Risk(r) = 0.45 * StructuralScore(r) + 0.55 * SimulationFailureRate(r). Without simulation data, Risk(r) equals StructuralScore(r) transparently.',
  };
}

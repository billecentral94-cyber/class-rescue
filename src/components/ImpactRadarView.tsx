import React, { useEffect, useState } from 'react';
import { Radar, ShieldAlert } from 'lucide-react';
import { ImpactRadarReport } from '../../shared/types';
import { fetchRadar } from '../api';

interface Props {
  refreshKey: number;
}

export function ImpactRadarView({ refreshKey }: Props) {
  const [radar, setRadar] = useState<ImpactRadarReport | null>(null);

  useEffect(() => {
    fetchRadar()
      .then(setRadar)
      .catch(() => setRadar(null));
  }, [refreshKey]);

  if (!radar) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">
        Loading Academic Impact Radar...
      </div>
    );
  }

  // Group nodes cleanly by column for crisp SVG dependency graph
  const teachers = radar.nodes.filter((n) => n.kind === 'teacher');
  const subjects = radar.nodes.filter((n) => n.kind === 'subject');
  const rooms = radar.nodes.filter((n) => n.kind === 'room' || n.kind === 'lab');
  const classes = radar.nodes.filter((n) => n.kind === 'class');

  const coords = new Map<string, { x: number; y: number }>();
  const place = (list: typeof teachers, x: number, height = 280) => {
    list.forEach((node, idx) => {
      const y = list.length === 1 ? height / 2 : 40 + (idx * (height - 80)) / (list.length - 1);
      coords.set(node.id, { x, y });
    });
  };
  place(teachers, 90);
  place(subjects, 290);
  place(rooms, 500);
  place(classes, 680);

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Radar className="w-4 h-4 text-indigo-600" />
            Academic Impact Radar
          </h2>
          <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
            Simulation samples: {radar.totalSimulationSamples}
          </span>
        </div>
        <p className="text-xs text-slate-600">
          <strong>Formula:</strong> {radar.formulaDocumented}
        </p>
        {radar.spofResources.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-xs font-semibold text-rose-700 inline-flex items-center gap-1">
              <ShieldAlert className="w-3.5 h-3.5" /> Single Points of Failure:
            </span>
            {radar.spofResources.map((name) => (
              <span
                key={name}
                className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800"
              >
                {name}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* SVG Dependency Graph */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 overflow-x-auto">
        <h3 className="text-sm font-bold text-slate-900 mb-3">Live Scheduling Dependency Graph</h3>
        <svg viewBox="0 0 770 290" className="w-full min-w-[640px] h-auto">
          {radar.edges
            .filter((e) => e.relation !== 'free_at' && e.relation !== 'scheduled_at')
            .map((e, i) => {
              const s = coords.get(e.source);
              const t = coords.get(e.target);
              if (!s || !t) return null;
              return (
                <line
                  key={i}
                  x1={s.x}
                  y1={s.y}
                  x2={t.x}
                  y2={t.y}
                  stroke={e.relation === 'uses_room' ? '#0ea5e9' : e.relation === 'attends' ? '#10b981' : '#94a3b8'}
                  strokeWidth={1.8}
                  strokeOpacity={0.65}
                />
              );
            })}

          {[
            ['Faculty', 90],
            ['Subjects', 290],
            ['Rooms / Labs', 500],
            ['Classes', 680],
          ].map(([label, x]) => (
            <text
              key={label}
              x={Number(x)}
              y={18}
              textAnchor="middle"
              className="fill-slate-400 text-[10px] font-semibold uppercase"
            >
              {label}
            </text>
          ))}

          {[...teachers, ...subjects, ...rooms, ...classes].map((node) => {
            const pos = coords.get(node.id);
            if (!pos) return null;
            const fill = node.isSpof
              ? '#ffe4e6'
              : node.kind === 'lab'
              ? '#e0f2fe'
              : node.kind === 'class'
              ? '#d1fae5'
              : '#f8fafc';
            const stroke = node.isSpof ? '#e11d48' : '#cbd5e1';
            return (
              <g key={node.id} transform={`translate(${pos.x}, ${pos.y})`}>
                <rect x={-52} y={-16} width={104} height={32} rx={10} fill={fill} stroke={stroke} strokeWidth={1.5} />
                <text y={4} textAnchor="middle" className="fill-slate-800 text-[11px] font-semibold">
                  {node.label}
                </text>
              </g>
            );
          })}
        </svg>
      </section>

      {/* Traceable Vulnerability Risk Table */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
        <h3 className="text-sm font-bold text-slate-900 mb-3">Resource Vulnerability Breakdown</h3>
        <div className="overflow-x-auto -mx-2 px-2">
          <table className="w-full min-w-[620px] text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2 px-3">Resource</th>
                <th className="py-2 px-3">Risk</th>
                <th className="py-2 px-3">SPOF</th>
                <th className="py-2 px-3">Formula Trace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {radar.resourceRisks.map((r) => (
                <tr key={r.resourceId}>
                  <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                    {r.resourceName}
                    <span className="ml-1 text-[10px] text-slate-400">
                      ({r.roomKind ?? r.resourceType})
                    </span>
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap">
                    <span
                      className={`font-bold px-2 py-0.5 rounded-full ${
                        r.finalRiskScore >= 60
                          ? 'bg-red-100 text-red-800'
                          : r.finalRiskScore >= 30
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {r.finalRiskScore}
                    </span>
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap">{r.isSinglePointOfFailure ? 'YES' : 'No'}</td>
                  <td className="py-2 px-3 text-slate-600 font-mono text-[11px] break-words">
                    {r.formulaBreakdown}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

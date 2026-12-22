import React, { useState } from 'react';
import {
  CalendarPlus,
  Download,
  FlaskConical,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  AppState,
  ORDERED_SLOTS,
  Resource,
  RoomKind,
  SLOT_SHORT_LABELS,
  TimeSlot,
  ValidationResult,
} from '../../shared/types';
import {
  addResource,
  addTimetableEntry,
  deleteResource,
  deleteTimetableEntry,
  toggleAvailability,
} from '../api';

interface Props {
  appState: AppState;
  onStateUpdated: (state: AppState, validation: ValidationResult, toastMsg: string) => void;
}

function getResourceName(resources: Resource[], id: string): string {
  return resources.find((r) => r.id === id)?.name ?? id;
}

export function ManageTimetableView({ appState, onStateUpdated }: Props) {
  const teachers = appState.resources.filter((r) => r.type === 'teacher');
  const rooms = appState.resources.filter((r) => r.type === 'room');

  const [slot, setSlot] = useState<TimeSlot>('10-11');
  const [className, setClassName] = useState('');
  const [subject, setSubject] = useState('');
  const [teacherId, setTeacherId] = useState(teachers[0]?.id ?? '');
  const [roomId, setRoomId] = useState(rooms[0]?.id ?? '');
  const [requiresLab, setRequiresLab] = useState(false);

  const [resName, setResName] = useState('');
  const [resType, setResType] = useState<'teacher' | 'room'>('teacher');
  const [roomKind, setRoomKind] = useState<RoomKind>('classroom');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAddLecture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!className.trim() || !subject.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const res = await addTimetableEntry({
        slot,
        className: className.trim(),
        subject: subject.trim(),
        teacherId,
        roomId,
        requiresLab,
      });
      setClassName('');
      setSubject('');
      setRequiresLab(false);
      onStateUpdated(res.state, res.validation, 'Lecture added and validated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add lecture.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLecture = async (id: string, label: string) => {
    if (!window.confirm(`Remove "${label}" from the timetable?`)) return;
    setError(null);
    setBusy(true);
    try {
      const res = await deleteTimetableEntry(id);
      onStateUpdated(res.state, res.validation, `Removed ${label}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove lecture.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resName.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const res = await addResource({
        name: resName.trim(),
        type: resType,
        ...(resType === 'room' ? { roomKind } : {}),
      });
      setResName('');
      onStateUpdated(res.state, res.validation, `Added ${resType === 'teacher' ? 'faculty' : roomKind} "${resName.trim()}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add resource.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteResource = async (r: Resource) => {
    if (!window.confirm(`Remove "${r.name}" from department resources?`)) return;
    setError(null);
    setBusy(true);
    try {
      const res = await deleteResource(r.id);
      onStateUpdated(res.state, res.validation, `Removed "${r.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove resource.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAvail = async (resourceId: string, targetSlot: TimeSlot, currentlyFree: boolean) => {
    setError(null);
    setBusy(true);
    try {
      const res = await toggleAvailability({
        resourceId,
        slot: targetSlot,
        free: !currentlyFree,
      });
      onStateUpdated(res.state, res.validation, 'Availability matrix updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update availability.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Department Schedule &amp; Resource Management</h2>
          <p className="text-xs text-slate-500">
            Configure lectures, faculty, classrooms, laboratories, and explicit free periods. Every change is validated against hard constraints.
          </p>
        </div>
        <a
          href="/api/timetable/export"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
        >
          <Download className="w-3.5 h-3.5" />
          Export Schedule JSON
        </a>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Add Lecture Form */}
        <form onSubmit={handleAddLecture} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <CalendarPlus className="w-4 h-4 text-indigo-600" />
            Add Lecture / Lab Session
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-medium text-slate-600">Class Group</span>
              <input
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                placeholder="e.g. TY-A"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                required
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-600">Subject</span>
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Operating Systems"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                required
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-600">Time Slot</span>
              <select
                value={slot}
                onChange={(e) => setSlot(e.target.value as TimeSlot)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
              >
                {ORDERED_SLOTS.map((s) => (
                  <option key={s} value={s}>{SLOT_SHORT_LABELS[s]}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-600">Faculty</span>
              <select
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
              >
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-600">Room / Lab</span>
              <select
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.roomKind})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 pt-5 cursor-pointer text-slate-700 font-medium">
              <input
                type="checkbox"
                checked={requiresLab}
                onChange={(e) => setRequiresLab(e.target.checked)}
                className="rounded"
              />
              Requires Laboratory
            </label>
          </div>
          <button
            type="submit"
            disabled={busy || !className.trim() || !subject.trim()}
            className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Validate &amp; Add Session
          </button>
        </form>

        {/* Add Resource Form */}
        <form onSubmit={handleAddResource} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-emerald-600" />
            Add Faculty / Room / Laboratory
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1 sm:col-span-2">
              <span className="font-medium text-slate-600">Name</span>
              <input
                value={resName}
                onChange={(e) => setResName(e.target.value)}
                placeholder="e.g. Sharma or Lab 3"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                required
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-600">Category</span>
              <select
                value={resType}
                onChange={(e) => setResType(e.target.value as 'teacher' | 'room')}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
              >
                <option value="teacher">Faculty Member</option>
                <option value="room">Room / Laboratory</option>
              </select>
            </label>
            {resType === 'room' && (
              <label className="space-y-1">
                <span className="font-medium text-slate-600">Room Type</span>
                <select
                  value={roomKind}
                  onChange={(e) => setRoomKind(e.target.value as RoomKind)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                >
                  <option value="classroom">Classroom</option>
                  <option value="lab">Laboratory</option>
                </select>
              </label>
            )}
          </div>
          <button
            type="submit"
            disabled={busy || !resName.trim()}
            className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Add Resource
          </button>
          <p className="text-[11px] text-slate-500">
            After adding a resource, toggle its available periods in the matrix below so the solver knows when it can be assigned.
          </p>
        </form>
      </div>

      {/* Active Schedule Entries */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          Scheduled Sessions ({appState.currentTimetable.length})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left min-w-[560px]">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2 px-3">Slot</th>
                <th className="py-2 px-3">Class</th>
                <th className="py-2 px-3">Subject</th>
                <th className="py-2 px-3">Faculty</th>
                <th className="py-2 px-3">Room</th>
                <th className="py-2 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {appState.currentTimetable.map((e) => (
                <tr key={e.id}>
                  <td className="py-2 px-3 font-semibold">{SLOT_SHORT_LABELS[e.slot]}</td>
                  <td className="py-2 px-3">{e.className}</td>
                  <td className="py-2 px-3">
                    <span className="inline-flex items-center gap-1">
                      {e.requiresLab && <FlaskConical className="w-3.5 h-3.5 text-sky-600" />}
                      {e.subject}
                    </span>
                  </td>
                  <td className="py-2 px-3">{getResourceName(appState.resources, e.teacherId)}</td>
                  <td className="py-2 px-3">{getResourceName(appState.resources, e.roomId)}</td>
                  <td className="py-2 px-3 text-right">
                    <button
                      disabled={busy}
                      onClick={() => handleDeleteLecture(e.id, `${e.className} ${e.subject}`)}
                      className="text-slate-400 hover:text-red-600 p-1"
                      title="Delete session"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive Availability Matrix */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Interactive Resource Availability Matrix
          </h3>
          <p className="text-xs text-slate-500">
            Click any cell to toggle whether a faculty member, classroom, or laboratory is explicitly registered as free during that period.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs min-w-[520px]">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2 px-3 text-left">Resource</th>
                <th className="py-2 px-3 text-left">Type</th>
                {ORDERED_SLOTS.map((s) => (
                  <th key={s} className="py-2 px-3 text-center">{SLOT_SHORT_LABELS[s]}</th>
                ))}
                <th className="py-2 px-3 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {appState.resources.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 px-3 font-semibold text-slate-900">{r.name}</td>
                  <td className="py-2 px-3 capitalize text-slate-500">{r.roomKind ?? 'faculty'}</td>
                  {ORDERED_SLOTS.map((s) => {
                    const isFree = appState.freeAvailability.some(
                      (a) => a.resourceId === r.id && a.slot === s
                    );
                    return (
                      <td key={s} className="py-2 px-3 text-center">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleAvail(r.id, s, isFree)}
                          className={`px-3 py-1 rounded-full text-[11px] font-semibold transition border ${
                            isFree
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                          }`}
                        >
                          {isFree ? 'Free' : 'Unavailable'}
                        </button>
                      </td>
                    );
                  })}
                  <td className="py-2 px-3 text-right">
                    <button
                      disabled={busy}
                      onClick={() => handleDeleteResource(r)}
                      className="text-slate-400 hover:text-red-600 p-1"
                      title="Remove resource"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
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

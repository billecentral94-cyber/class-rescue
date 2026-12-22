-- ClassRescue X — Exact AIgnite 2026 PDF Page 3 Seed Data
-- Idempotent seed script (safe to run multiple times without overwriting custom history).

insert into public.subjects (id, name, requires_lab) values
  ('dsa', 'DSA', false),
  ('dbms-lab', 'DBMS Lab', true),
  ('maths', 'Maths', false)
on conflict (id) do nothing;

insert into public.resources (id, name, aliases, type, room_kind, preferred_subjects) values
  ('patil', 'Patil', '["patil","patil sir","prof patil","prof. patil","mr patil","mr. patil"]'::jsonb, 'teacher', null, '["DSA"]'::jsonb),
  ('kulkarni', 'Kulkarni', '["kulkarni","kulkarni sir","kulkarni madam","kulkarni maam","prof kulkarni","prof. kulkarni"]'::jsonb, 'teacher', null, '["DBMS Lab"]'::jsonb),
  ('joshi', 'Joshi', '["joshi","joshi sir","joshi madam","prof joshi","prof. joshi"]'::jsonb, 'teacher', null, '["Maths"]'::jsonb),
  ('deshmukh', 'Deshmukh', '["deshmukh","deshmukh sir","deshmukh madam","prof deshmukh","prof. deshmukh"]'::jsonb, 'teacher', null, '[]'::jsonb),
  ('room-301', '301', '["301","room 301","class 301","classroom 301"]'::jsonb, 'room', 'classroom', '[]'::jsonb),
  ('room-302', '302', '["302","room 302","class 302","classroom 302"]'::jsonb, 'room', 'classroom', '[]'::jsonb),
  ('room-303', '303', '["303","room 303","class 303","classroom 303"]'::jsonb, 'room', 'classroom', '[]'::jsonb),
  ('lab-1', 'Lab 1', '["lab 1","lab1","lab-1","computer lab 1"]'::jsonb, 'room', 'lab', '[]'::jsonb),
  ('lab-2', 'Lab 2', '["lab 2","lab2","lab-2","computer lab 2"]'::jsonb, 'room', 'lab', '[]'::jsonb)
on conflict (id) do nothing;

-- Exact Free Periods Table (PDF rule: resource is free ONLY during periods listed here)
insert into public.availability (resource_id, slot) values
  ('joshi', '10-11'),
  ('joshi', '11-12'),
  ('deshmukh', '11-12'),
  ('deshmukh', '12-1'),
  ('kulkarni', '12-1'),
  ('room-303', '10-11'),
  ('room-303', '11-12'),
  ('room-303', '12-1'),
  ('lab-1', '12-1')
on conflict (resource_id, slot) do nothing;

-- Baseline Version 1
insert into public.timetable_versions (version, snapshot, is_baseline, summary, created_by)
values (
  1,
  '[
    {"id":"tt-1","slot":"10-11","className":"SY-A","subject":"DSA","teacherId":"patil","roomId":"room-301","requiresLab":false,"originalSlot":"10-11","originalTeacherId":"patil","originalRoomId":"room-301","status":"unchanged"},
    {"id":"tt-2","slot":"11-12","className":"SY-A","subject":"DBMS Lab","teacherId":"kulkarni","roomId":"lab-2","requiresLab":true,"originalSlot":"11-12","originalTeacherId":"kulkarni","originalRoomId":"lab-2","status":"unchanged"},
    {"id":"tt-3","slot":"11-12","className":"SY-B","subject":"DSA","teacherId":"patil","roomId":"room-302","requiresLab":false,"originalSlot":"11-12","originalTeacherId":"patil","originalRoomId":"room-302","status":"unchanged"},
    {"id":"tt-4","slot":"12-1","className":"SY-B","subject":"Maths","teacherId":"joshi","roomId":"room-302","requiresLab":false,"originalSlot":"12-1","originalTeacherId":"joshi","originalRoomId":"room-302","status":"unchanged"}
  ]'::jsonb,
  true,
  'Initial AIgnite 2026 PDF sample timetable',
  'seed'
)
on conflict (version) do nothing;

insert into public.timetable_entries (
  id, slot, class_name, subject, subject_id, teacher_id, room_id, requires_lab,
  original_slot, original_teacher_id, original_room_id, status, version
) values
  ('tt-1', '10-11', 'SY-A', 'DSA', 'dsa', 'patil', 'room-301', false, '10-11', 'patil', 'room-301', 'unchanged', 1),
  ('tt-2', '11-12', 'SY-A', 'DBMS Lab', 'dbms-lab', 'kulkarni', 'lab-2', true, '11-12', 'kulkarni', 'lab-2', 'unchanged', 1),
  ('tt-3', '11-12', 'SY-B', 'DSA', 'dsa', 'patil', 'room-302', false, '11-12', 'patil', 'room-302', 'unchanged', 1),
  ('tt-4', '12-1', 'SY-B', 'Maths', 'maths', 'joshi', 'room-302', false, '12-1', 'joshi', 'room-302', 'unchanged', 1)
on conflict (id) do nothing;

insert into public.system_meta (key, value)
values ('current_version', '1'::jsonb)
on conflict (key) do nothing;

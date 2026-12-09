DROP TABLE IF EXISTS timetable; DROP TABLE IF EXISTS section_faculty; DROP TABLE IF EXISTS students;
DROP TABLE IF EXISTS subjects; DROP TABLE IF EXISTS sections;
CREATE TABLE sections(
  id TEXT PRIMARY KEY,                 -- 'A'..'L'
  class_room TEXT NOT NULL,
  class_teacher TEXT NOT NULL,
  ds_lab_room TEXT NOT NULL,
  java_lab_b1 TEXT NOT NULL,           -- Java lab room for lab batch 1
  java_lab_b2 TEXT NOT NULL,           -- Java lab room for lab batch 2
  ds_lab_faculty TEXT                  -- NULL = same as DS theory faculty
);
CREATE TABLE subjects(code TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL); -- kind: th|lb|pj|ot
CREATE TABLE section_faculty(
  section TEXT NOT NULL REFERENCES sections(id),
  subject_code TEXT NOT NULL REFERENCES subjects(code),
  faculty TEXT NOT NULL,
  PRIMARY KEY(section, subject_code));
CREATE TABLE students(
  usn TEXT PRIMARY KEY,
  section TEXT NOT NULL REFERENCES sections(id),
  lab_batch INTEGER CHECK(lab_batch IN (1,2)));   -- NULL until known
CREATE INDEX idx_students_section ON students(section);
CREATE TABLE timetable(
  section TEXT NOT NULL REFERENCES sections(id),
  day INTEGER NOT NULL CHECK(day BETWEEN 0 AND 4),   -- 0=Mon
  slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 6), -- 7 teaching slots/day
  code TEXT NOT NULL,                                -- subject code, '-' = free
  PRIMARY KEY(section, day, slot));

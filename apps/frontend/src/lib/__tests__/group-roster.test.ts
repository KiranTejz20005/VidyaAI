import { expect, it } from 'vitest';
import { describeStudent, searchStudents, studentsNotInGroup, toEligibleStudent, toGroupStudentPayload } from '../group-roster';

const onRoster = toEligibleStudent({
  id: 'user-1', classStudentId: 'roster-1', name: 'Asha Rao', email: 'Asha@school.test', rollNo: '12', class: { grade: '10', section: 'A' },
});
const offRoster = toEligibleStudent({ id: 'user-2', name: 'Ben Okoro', email: 'ben@school.test', rollNo: 'N/A' });

it('sends the roster id as classStudentId, never the user id', () => {
  expect(toGroupStudentPayload(onRoster)).toEqual({
    userId: 'user-1', classStudentId: 'roster-1', name: 'Asha Rao', rollNo: '12', email: 'Asha@school.test',
  });
  expect(toGroupStudentPayload(offRoster)).toEqual({ userId: 'user-2', name: 'Ben Okoro', rollNo: '', email: 'ben@school.test' });
});

it('hides students who are already in the group', () => {
  const all = [onRoster, offRoster];
  expect(studentsNotInGroup(all, [{ id: 'g1', name: 'Asha', classStudentId: 'roster-1' }])).toEqual([offRoster]);
  expect(studentsNotInGroup(all, [{ id: 'g2', name: 'Ben', email: ' BEN@school.test ' }])).toEqual([onRoster]);
  expect(studentsNotInGroup(all, [])).toEqual(all);
});

it('searches and describes students', () => {
  expect(searchStudents([onRoster, offRoster], '10 - a')).toEqual([onRoster]);
  expect(searchStudents([onRoster, offRoster], ' ')).toHaveLength(2);
  expect(describeStudent(onRoster)).toBe('12 • 10 - A');
  expect(describeStudent(offRoster)).toBe('ben@school.test');
});

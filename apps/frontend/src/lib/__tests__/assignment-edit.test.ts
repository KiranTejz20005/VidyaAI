import { describe, expect, it } from 'vitest';
import { assignmentChanges, assignmentForm, isAssignmentLocked } from '../assignment-edit';

const assignment = { title: 'Cells', description: '', subject: 'Biology', dueDate: '2026-03-04T18:30:00.000Z' };

describe('assignment editing', () => {
  it('fills the form, and leaves a missing or bad date empty', () => {
    expect(assignmentForm(assignment).dueDate).toBe('2026-03-04');
    expect(assignmentForm({ ...assignment, dueDate: 'soon' }).dueDate).toBe('');
  });

  it('sends only changed fields, so an untouched due date keeps its time', () => {
    const original = assignmentForm(assignment);
    expect(assignmentChanges(original, { ...original })).toEqual({});
    expect(assignmentChanges(original, { ...original, title: ' Cells II ', description: 'Read ch. 3' })).toEqual({
      title: 'Cells II',
      description: 'Read ch. 3',
    });
    expect(assignmentChanges(original, { ...original, dueDate: '2026-03-10' })).toEqual({ dueDate: '2026-03-10' });
  });

  it('knows which states the server refuses to edit', () => {
    expect(['DRAFT', 'COMPLETED', 'FAILED'].some(isAssignmentLocked)).toBe(false);
    expect(['GENERATING', 'APPROVED', 'PUBLISHED'].every(isAssignmentLocked)).toBe(true);
  });
});

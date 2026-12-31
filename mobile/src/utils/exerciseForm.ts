import { partnerRowsEditable } from '@/src/utils/libraryAccess';
import type { PartnershipLike } from '@/src/utils/libraryAccess';

export type ExerciseForm = {
  name: string;
  bodyPart: string;
  category: string;
  weightType: string;
  restSeconds: string;
  defaultSets: string;
  defaultReps: string;
};

export type ExercisePayload = {
  name: string;
  bodyPart: string;
  category: string;
  weightType: string;
  restSeconds: number;
  defaultSets: number;
  defaultReps: number;
};

export type ExerciseLike = {
  name: string;
  bodyPart: string;
  category: string;
  weightType: string;
  restSeconds: number;
  defaultSets: number;
  defaultReps: number;
  owner?: 'starter' | 'mine' | 'partner';
};

export const BODY_PARTS: readonly string[] = ['chest', 'legs', 'back', 'shoulders', 'arms', 'core'];
export const CATEGORIES: readonly string[] = ['compound', 'isolation'];
export const WEIGHT_TYPES: readonly string[] = ['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight'];

export const emptyForm: ExerciseForm = {
  name: '',
  bodyPart: 'chest',
  category: 'compound',
  weightType: 'barbell',
  restSeconds: '90',
  defaultSets: '3',
  defaultReps: '10',
};

export function exerciseToForm(e: ExerciseLike): ExerciseForm {
  return {
    name: e.name,
    bodyPart: e.bodyPart,
    category: e.category,
    weightType: e.weightType,
    restSeconds: String(e.restSeconds),
    defaultSets: String(e.defaultSets),
    defaultReps: String(e.defaultReps),
  };
}

// The `||` fallbacks match the web body at exercise-database-section.tsx:91-99, so a blank or a
// non-numeric field gives the route default instead of NaN.
export function toPayload(form: ExerciseForm): ExercisePayload {
  return {
    name: form.name.trim(),
    bodyPart: form.bodyPart,
    category: form.category,
    weightType: form.weightType,
    restSeconds: parseInt(form.restSeconds) || 90,
    defaultSets: parseInt(form.defaultSets) || 3,
    defaultReps: parseInt(form.defaultReps) || 10,
  };
}

export function badgeLabel(owner: ExerciseLike['owner']): string {
  if (owner === 'mine') return 'Custom';
  if (owner === 'partner') return 'Partner';
  return 'DB';
}

// An allowlist, not a `!== 'partner'` deny, because `owner` is optional in the generated type.
export function isEditable(owner: ExerciseLike['owner'], partnership: PartnershipLike): boolean {
  if (owner === 'starter' || owner === 'mine') return true;
  if (owner === 'partner') return partnerRowsEditable(partnership);
  return false;
}

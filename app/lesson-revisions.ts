// Revision-aware routes are the default. Explicitly opt out only for a database
// that has not received the matching migrations; that legacy path is rollback-only.
export function lessonRevisionsEnabledFor(value: string | undefined = process.env.NEXT_PUBLIC_LESSON_REVISIONS) {
  return value !== 'false';
}

export const lessonRevisionsEnabled = lessonRevisionsEnabledFor();

export type CompletionRequirement = { assessmentId: string; minimumScore: number };
export type CompletionRules = { quizzes: CompletionRequirement[]; labs: CompletionRequirement[] };

// Percentages refer to exact published editions, never the latest family member.
export function normalizeCompletionRules(value: unknown): CompletionRules | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (Object.keys(body).length !== 2 || !Array.isArray(body.quizzes) || !Array.isArray(body.labs) ||
      body.quizzes.length + body.labs.length < 1 || body.quizzes.length + body.labs.length > 100) return null;
  const result: CompletionRules = { quizzes: [], labs: [] };
  for (const kind of ['quizzes', 'labs'] as const) {
    const seen = new Set<string>();
    for (const raw of body[kind] as unknown[]) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const item = raw as Record<string, unknown>;
      if (Object.keys(item).length !== 2 || typeof item.assessmentId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.assessmentId) ||
          typeof item.minimumScore !== 'number' || !Number.isInteger(item.minimumScore) || item.minimumScore < 1 || item.minimumScore > 100) return null;
      const assessmentId = item.assessmentId.toLowerCase();
      if (seen.has(assessmentId)) return null;
      seen.add(assessmentId);
      result[kind].push({ assessmentId, minimumScore: item.minimumScore });
    }
    result[kind].sort((a, b) => a.assessmentId.localeCompare(b.assessmentId, 'en'));
  }
  return result;
}

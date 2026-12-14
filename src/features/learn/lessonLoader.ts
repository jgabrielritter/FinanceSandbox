import type { LoaderFunctionArgs } from 'react-router';
import { loadLessonContent } from '@/domain/learning/lessonContent';
import type { LessonContent } from '@/domain/learning/types';

/**
 * Route loader for a lesson: fetches the module's lesson text alongside the
 * page code. Null for an unknown lesson (the page shows "not found"); a failed
 * fetch rejects and the route shows its load error.
 */
export async function lessonLoader({ params }: LoaderFunctionArgs): Promise<LessonContent | null> {
  return (await loadLessonContent(params.lessonId ?? '')) ?? null;
}

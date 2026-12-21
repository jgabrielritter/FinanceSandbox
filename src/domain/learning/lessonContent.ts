/**
 * Loads a lesson's text and knowledge check. Each module's content is its own
 * chunk, fetched the first time one of its lessons opens, so the catalogue
 * (curriculum.ts) can ship with the dashboard without the lesson text.
 */
import { CREDIT_CARDS_MODULE_ID, EVERYDAY_BANKING_MODULE_ID, FIRST_PAYCHECK_MODULE_ID, INVESTING_FOUNDATIONS_MODULE_ID, PORTFOLIO_MODULE_ID, getLesson } from './curriculum';
import type { LessonContent } from './types';

type ModuleContent = Readonly<Record<string, LessonContent>>;

const MODULE_CONTENT: Readonly<Record<string, () => Promise<{ CONTENT: ModuleContent }>>> = {
  [FIRST_PAYCHECK_MODULE_ID]: () => import('./lessons/firstPaycheck'),
  [EVERYDAY_BANKING_MODULE_ID]: () => import('./lessons/everydayBanking'),
  [CREDIT_CARDS_MODULE_ID]: () => import('./lessons/creditCards'),
  [INVESTING_FOUNDATIONS_MODULE_ID]: () => import('./lessons/investingFoundations'),
  [PORTFOLIO_MODULE_ID]: () => import('./lessons/portfolio'),
};

/** Module ids that have authored lesson content. */
export const MODULES_WITH_CONTENT: readonly string[] = Object.keys(MODULE_CONTENT);

/** Every lesson's content for one module, or undefined for a module without authored lessons. */
export async function loadModuleContent(moduleId: string): Promise<ModuleContent | undefined> {
  const load = MODULE_CONTENT[moduleId];
  return load ? (await load()).CONTENT : undefined;
}

/**
 * The content for a lesson, or undefined if no such lesson exists. Rejects
 * only if the module's chunk cannot be fetched (for example, offline after a
 * new release), which the lesson route reports as a page that could not load.
 */
export async function loadLessonContent(lessonId: string): Promise<LessonContent | undefined> {
  const lesson = getLesson(lessonId);
  if (!lesson) return undefined;
  return (await loadModuleContent(lesson.moduleId))?.[lessonId];
}

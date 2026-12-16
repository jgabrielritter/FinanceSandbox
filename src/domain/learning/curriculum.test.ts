import { allModules, getLesson, LESSONS, lessonsForModule } from './curriculum';
import { getExplanation } from './explanations';
import { loadLessonContent, loadModuleContent, MODULES_WITH_CONTENT } from './lessonContent';

/**
 * The catalogue ships in the main bundle and each module's lesson text loads
 * separately; these checks keep the two halves of every lesson in step.
 */
describe('curriculum and lesson content', () => {
  it('has content for exactly the modules with authored lessons', () => {
    const authored = [...new Set(LESSONS.map((l) => l.moduleId))].sort();
    expect([...MODULES_WITH_CONTENT].sort()).toEqual(authored);
  });

  it.each([...new Set(LESSONS.map((l) => l.moduleId))])('module %s: its content file holds exactly its own lessons', async (moduleId) => {
    const content = (await loadModuleContent(moduleId))!;
    expect(Object.keys(content).sort()).toEqual(lessonsForModule(moduleId).map((l) => l.id).sort());
  });

  it.each(LESSONS.map((l) => [l.id, l] as const))('lesson %s: content, check and references are consistent', async (_id, lesson) => {
    const content = await loadLessonContent(lesson.id);
    expect(content?.blocks.length).toBeGreaterThan(0);
    // A check counts towards a skill exactly when the lesson has one.
    expect(Boolean(content?.check)).toBe(Boolean(lesson.checkSkill));
    if (content?.check) {
      expect(content.check.options.filter((o) => o.correct)).toHaveLength(1);
      expect(new Set(content.check.options.map((o) => o.id)).size).toBe(content.check.options.length);
    }
    for (const block of content?.blocks ?? []) {
      if (block.type === 'explain') expect(getExplanation(block.conceptId), block.conceptId).toBeDefined();
    }
    for (const id of lesson.prerequisites) expect(getLesson(id), id).toBeDefined();
  });

  it('lists every lesson in its own module, and only there', () => {
    for (const module of allModules()) {
      for (const id of module.lessonIds) expect(getLesson(id)?.moduleId, id).toBe(module.id);
    }
    for (const lesson of LESSONS) {
      expect(allModules().filter((m) => m.lessonIds.includes(lesson.id)).map((m) => m.id)).toEqual([lesson.moduleId]);
    }
  });

  it('returns nothing for an unknown lesson', async () => {
    expect(await loadLessonContent('no-such-lesson')).toBeUndefined();
  });
});

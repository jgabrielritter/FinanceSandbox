import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLoaderData, useParams } from 'react-router';
import { getLesson, getModule, lessonsForModule } from '@/domain/learning/curriculum';
import type { KnowledgeCheck as Check, Lesson, LessonBlock } from '@/domain/learning/types';
import { useApi, useAppState } from '@/app/SimulationProvider';
import { Button, ButtonLink } from '@/ui/Button';
import { Explain } from '@/ui/Explain';
import { RadioGroup } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Badge, Callout, Section } from '@/ui/Layout';
import { useToast } from '@/ui/Toast';
import { NotFoundPage } from '@/features/shared/NotFoundPage';
import { usePageTitle } from '@/features/shared/usePageTitle';
import { TakeHomeDemo } from './TakeHomeDemo';
import { PayoffDemo } from './PayoffDemo';
import type { lessonLoader } from './lessonLoader';

function Block({ block }: { block: LessonBlock }) {
  switch (block.type) {
    case 'text':
      return <p className="font-serif text-[1.0625rem] leading-[1.7] text-ink">{block.body}</p>;
    case 'definition':
      return (
        <div className="border-l-2 border-primary pl-4">
          <p className="font-semibold text-ink">{block.term}</p>
          <p className="text-ink">{block.body}</p>
        </div>
      );
    case 'example':
      return (
        <figure className="rounded-[var(--radius-panel)] bg-sunken p-4">
          <figcaption className="mb-2 font-medium text-ink">{block.title}</figcaption>
          <table className="w-full text-sm">
            <caption className="sr-only">{block.title}</caption>
            <tbody>
              {block.rows.map(([label, value], i) => (
                <tr key={label} className={i === block.rows.length - 1 ? 'font-semibold' : 'border-b border-rule'}>
                  <th scope="row" className="py-1.5 text-left font-[inherit]">{label}</th>
                  <td className="num py-1.5 text-right">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {block.note ? <p className="mt-2 text-sm text-muted">{block.note}</p> : null}
        </figure>
      );
    case 'callout':
      return <Callout tone={block.tone} title={block.title}>{block.body}</Callout>;
    case 'take-home-demo':
      return <TakeHomeDemo grossAnnualCents={block.grossAnnualCents} />;
    case 'payoff-demo':
      return <PayoffDemo {...block} />;
    case 'explain':
      return <Explain conceptId={block.conceptId} />;
    case 'takeaways':
      return (
        <div className="rounded-[var(--radius-panel)] border border-rule p-4">
          <p className="font-serif text-lg font-semibold text-ink">Key takeaways</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {block.items.map((item) => (
              <li key={item} className="flex gap-2 text-ink"><Icon name="check" size={18} className="mt-0.5 shrink-0 text-positive" />{item}</li>
            ))}
          </ul>
        </div>
      );
  }
}

function KnowledgeCheck({ lesson, check }: { lesson: Lesson; check: Check }) {
  const api = useApi();
  const firstAnswer = useAppState((s) => s.learning.lessons[lesson.id]?.checkAnswer);
  const [choice, setChoice] = useState<string | undefined>(firstAnswer);
  const [result, setResult] = useState<{ correct: boolean; feedback: string }>();
  const [error, setError] = useState<string>();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!choice) return setError('Choose an answer first');
    setError(undefined);
    const r = await api.answerLessonCheck(lesson.id, choice);
    if (r.ok) setResult(r.value);
    else setError(r.error.message);
  };

  return (
    <Section id="check" title="Check your understanding" variant="sunken">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <RadioGroup
          legend={check.question}
          name={`check-${lesson.id}`}
          value={choice}
          onChange={(v) => { setChoice(v); setResult(undefined); setError(undefined); }}
          options={check.options.map((o) => ({ value: o.id, label: o.label }))}
          error={error}
        />
        <div aria-live="polite">
          {result ? (
            <Callout tone={result.correct ? 'success' : 'caution'} title={result.correct ? 'Correct' : 'Not quite'}>{result.feedback}</Callout>
          ) : null}
        </div>
        <Button type="submit" variant="secondary" className="self-start">Check answer</Button>
      </form>
    </Section>
  );
}

export function LessonPage() {
  const { lessonId = '' } = useParams();
  const lesson = getLesson(lessonId);
  // Text and knowledge check, fetched per module by the route loader.
  const content = useLoaderData<typeof lessonLoader>();
  const api = useApi();
  const toast = useToast();
  const progress = useAppState((s) => s.learning.lessons[lessonId]);
  usePageTitle(lesson?.title ?? 'Lesson not found');

  useEffect(() => {
    if (lesson) void api.startLesson(lesson.id);
  }, [api, lesson]);

  if (!lesson || !content) return <NotFoundPage />;
  const module = getModule(lesson.moduleId);
  const siblings = lessonsForModule(lesson.moduleId);
  const index = siblings.findIndex((l) => l.id === lesson.id);
  const next = siblings[index + 1];
  const completed = progress?.status === 'completed';
  const missingPrereqs = lesson.prerequisites.map((id) => getLesson(id)).filter((l): l is Lesson => Boolean(l));

  const complete = async () => {
    const r = await api.completeLesson(lesson.id);
    if (r.ok) toast({ tone: 'success', title: 'Lesson completed', body: next ? `Up next: ${next.title}` : 'You finished this module’s lessons.' });
  };

  return (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-3">
        <nav aria-label="Breadcrumb" className="text-sm text-muted">
          <Link to="/learn" className="hover:text-primary hover:underline">Learn</Link>
          <span aria-hidden="true"> / </span>
          {module ? <span>{module.title}</span> : null}
        </nav>
        <h1 className="font-serif text-3xl font-semibold text-ink md:text-4xl">{lesson.title}</h1>
        <p className="text-lg text-muted">{lesson.summary}</p>
        <div className="flex flex-wrap gap-2">
          <Badge>Lesson {index + 1} of {siblings.length}</Badge>
          <Badge>{lesson.estimatedMinutes} min</Badge>
          {completed ? <Badge tone="positive"><Icon name="check" size={12} />Completed</Badge> : null}
        </div>
      </header>

      <Section id="objectives" title="You will be able to" variant="sunken" headingLevel={2}>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-ink">{lesson.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
        {missingPrereqs.length ? (
          <p className="mt-3 text-sm text-muted">
            Builds on: {missingPrereqs.map((p, i) => <span key={p.id}>{i > 0 ? ', ' : ''}<Link to={`/learn/lesson/${p.id}`} className="text-primary hover:underline">{p.title}</Link></span>)}
          </p>
        ) : null}
      </Section>

      <div className="flex flex-col gap-5">
        {content.blocks.map((block, i) => <Block key={i} block={block} />)}
      </div>

      {content.check ? <KnowledgeCheck lesson={lesson} check={content.check} /> : null}

      {lesson.practice ? (
        <Section id="practice" title="Practice it">
          <p className="mb-3 text-ink">{lesson.practice.description}</p>
          <ButtonLink to={lesson.practice.to} variant="secondary" icon="play">{lesson.practice.label}</ButtonLink>
        </Section>
      ) : null}

      <footer className="flex flex-wrap items-center gap-3 border-t border-rule pt-5">
        {completed ? (
          <p className="flex items-center gap-2 text-positive"><Icon name="check" />You’ve completed this lesson.</p>
        ) : (
          <Button onClick={() => void complete()} icon="check">Mark lesson complete</Button>
        )}
        {next ? <ButtonLink to={`/learn/lesson/${next.id}`} variant={completed ? 'primary' : 'secondary'}>Next lesson: {next.title}</ButtonLink> : null}
        {!next && module?.exerciseId ? <ButtonLink to="/challenges/first-paycheck" variant={completed ? 'primary' : 'secondary'}>Go to the module challenge</ButtonLink> : null}
      </footer>
    </article>
  );
}

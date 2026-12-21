import { Link } from 'react-router';
import { DIVISIONS } from '@/domain/learning/curriculum';
import type { Division } from '@/domain/learning/types';
import { useAppState } from '@/app/SimulationProvider';
import { selectDivisionProgress } from '@/services/selectors';
import { Badge, PageHeader, Section } from '@/ui/Layout';
import { Meter } from '@/ui/Meter';
import { ModuleList } from './ModuleList';
import { usePageTitle } from '@/features/shared/usePageTitle';

function PlannedDivision({ division }: { division: Division }) {
  return (
    <li className="flex flex-col gap-2 border-t border-rule py-4 first:border-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="max-w-prose">
        <h3 className="font-serif text-base font-semibold text-ink">
          <Link to={`/learn/division/${division.id}`} className="hover:text-primary hover:underline">{division.title}</Link>
        </h3>
        <p className="text-sm text-muted">{division.description}</p>
      </div>
      <Badge>Planned for phase {division.plannedPhase}</Badge>
    </li>
  );
}

export function LearnPage() {
  usePageTitle('Learn');
  const progress = useAppState(selectDivisionProgress);
  const available = DIVISIONS.filter((d) => d.status === 'available');
  const planned = DIVISIONS.filter((d) => d.status === 'planned');

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Learn" description="Short lessons that connect directly to practice in the simulators. Start with Personal Finance or Investing; more divisions arrive in later phases." />
      {available.map((division) => {
        const p = progress.find((x) => x.divisionId === division.id);
        return (
          <Section
            key={division.id}
            id={`division-${division.id}`}
            title={division.title}
            description={division.description}
            actions={p ? <span className="num text-sm text-muted">{p.lessonsCompleted} of {p.lessonsTotal} lessons</span> : null}
          >
            {p ? <Meter className="mb-5 max-w-sm" value={p.lessonsCompleted} max={p.lessonsTotal} label={`${division.title} lessons completed`} valueText={`${p.lessonsCompleted} of ${p.lessonsTotal} lessons completed`} /> : null}
            <ModuleList division={division} />
          </Section>
        );
      })}
      <Section id="planned-divisions" title="Coming in later phases" description="These divisions share the same simulation engine and progress system. Their curricula are defined in the product documents but not yet built.">
        <ul>{planned.map((d) => <PlannedDivision key={d.id} division={d} />)}</ul>
      </Section>
    </div>
  );
}

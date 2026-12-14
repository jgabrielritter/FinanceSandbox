import { useParams } from 'react-router';
import { getDivision } from '@/domain/learning/curriculum';
import { ButtonLink } from '@/ui/Button';
import { Badge, Callout, PageHeader, Section } from '@/ui/Layout';
import { NotFoundPage } from '@/features/shared/NotFoundPage';
import { usePageTitle } from '@/features/shared/usePageTitle';
import { ModuleList } from './ModuleList';

export function DivisionPage() {
  const { divisionId = '' } = useParams();
  const division = getDivision(divisionId);
  usePageTitle(division?.title ?? 'Division not found');
  if (!division) return <NotFoundPage />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={division.title}
        description={division.description}
        meta={division.status === 'planned' ? <Badge>Planned for phase {division.plannedPhase}</Badge> : <Badge tone="primary">Available</Badge>}
        actions={<ButtonLink to="/learn" variant="secondary" size="sm">All divisions</ButtonLink>}
      />
      {division.status === 'planned' ? (
        <Callout tone="info" title="Not built yet">
          This division is part of the roadmap. Its simulated environment will be: {division.environment.toLowerCase()}. It will reuse the same ledger, accounts and progress tracking as Personal Finance.
        </Callout>
      ) : null}
      <Section id="modules" title="Modules">
        <ModuleList division={division} />
      </Section>
    </div>
  );
}

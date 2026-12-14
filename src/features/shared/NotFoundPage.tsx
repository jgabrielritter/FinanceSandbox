import { ButtonLink } from '@/ui/Button';
import { PageHeader } from '@/ui/Layout';
import { usePageTitle } from './usePageTitle';

export function NotFoundPage() {
  usePageTitle('Page not found');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="This page doesn’t exist" description="The link may be out of date. Your simulated accounts and progress are unaffected." />
      <ButtonLink to="/" className="self-start">Go to the dashboard</ButtonLink>
    </div>
  );
}

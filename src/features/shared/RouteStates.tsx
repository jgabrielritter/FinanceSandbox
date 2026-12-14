import { isRouteErrorResponse, useRouteError } from 'react-router';
import { Button, ButtonLink } from '@/ui/Button';
import { PageHeader } from '@/ui/Layout';
import { NotFoundPage } from './NotFoundPage';
import { usePageTitle } from './usePageTitle';

/** Shown inside the app shell while a page opened directly by URL fetches its code or content. */
export function PageLoading() {
  return <p role="status" className="text-muted">Loading page…</p>;
}

/**
 * Shown inside the app shell when a page's code or content cannot be fetched,
 * usually because the connection dropped or a newer release replaced the files.
 */
export function PageLoadError() {
  const error = useRouteError();
  usePageTitle('Page could not load');
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="This page couldn’t load"
        description="Part of the app could not be downloaded. Check your connection and reload. Your simulated accounts and progress are unaffected."
      />
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => window.location.reload()}>Reload page</Button>
        <ButtonLink to="/" variant="secondary">Go to the dashboard</ButtonLink>
      </div>
    </div>
  );
}

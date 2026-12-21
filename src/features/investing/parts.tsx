import { useApi } from '@/app/SimulationProvider';
import { formatPercentFromBps } from '@/domain/core/money';
import { Icon } from '@/ui/Icon';
import { Callout } from '@/ui/Layout';
import { cn } from '@/ui/cn';
import { useToast } from '@/ui/Toast';

/** Shown wherever prices appear: the data is synthetic and the instruments are fictional. */
export function DataNotice() {
  return (
    <Callout tone="info" title="Synthetic market data">
      Every fund and company here is fictional, and every price is generated for teaching. Nothing here is real market data, a forecast or investment advice.
    </Callout>
  );
}

/** A percentage change with its sign written out, so colour is never the only cue. */
export function ChangeText({ bps, className }: { bps: number; className?: string }) {
  const sign = bps > 0 ? '+' : bps < 0 ? '−' : '';
  return <span className={cn('num', bps > 0 ? 'text-positive' : bps < 0 ? 'text-negative' : 'text-muted', className)}>{sign}{formatPercentFromBps(Math.abs(bps), 1)}</span>;
}

export function WatchButton({ instrumentId, symbol, watching }: { instrumentId: string; symbol: string; watching: boolean }) {
  const api = useApi();
  const toast = useToast();
  const toggle = async () => {
    const result = await api.setWatching(instrumentId, !watching);
    if (!result.ok) toast({ tone: 'error', title: 'The watchlist could not be changed', body: result.error.message });
  };
  return (
    <button
      type="button"
      aria-pressed={watching}
      aria-label={`Watch ${symbol}`}
      onClick={() => void toggle()}
      className={cn('flex size-9 items-center justify-center rounded-full hover:bg-sunken', watching ? 'text-primary' : 'text-faint')}
    >
      <Icon name="star" size={18} fill={watching ? 'currentColor' : 'none'} />
    </button>
  );
}

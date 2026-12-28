// src/components/fundamental/ValuationPanel.tsx
'use client';
import { useEffect, useState } from 'react';
import type { ValuationResponse } from '@/lib/valuation';
import ValuationView from './ValuationView';

interface Props { ticker: string; }

export default function ValuationPanel({ ticker }: Props) {
  const [data, setData] = useState<ValuationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setData(null);
    fetch(`/api/valuation?symbol=${encodeURIComponent(ticker)}`)
      .then(r => r.json())
      .then((json: ValuationResponse) => {
        if (cancelled) return;
        if (json.error) setError(json.error);
        else setData(json);
      })
      .catch(() => { if (!cancelled) setError('Failed to load valuation framework'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [ticker]);

  if (loading) {
    return <div className="text-xs text-neutral-500 p-3">Loading valuation framework…</div>;
  }
  if (error) {
    return <div className="text-xs text-rose-400 p-3">Valuation error: {error}</div>;
  }
  if (!data) {
    return <div className="text-xs text-neutral-500 p-3">No valuation data for {ticker}.</div>;
  }
  return <ValuationView data={data} />;
}

import { useEffect, useState } from 'react';
import {
  supabase,
  type Score,
  isSupabaseConfigured,
  supabaseConfigError,
} from '@/lib/supabase';
import { Trophy, Loader2, RefreshCw } from 'lucide-react';

type Props = {
  refreshKey: number;
};

export default function Leaderboard({ refreshKey }: Props) {
  const [scores, setScores] = useState<Score[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);

    if (!supabase) {
      setError(supabaseConfigError);
      setLoading(false);
      return;
    }

    const { data, error } = await supabase
      .from('scores')
      .select('id, player, score, created_at')
      .order('score', { ascending: false });

    if (error) {
      setError('Could not load leaderboard');
    } else {
      setScores(data ?? []);
    }

    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [refreshKey]);

  const medals = ['🥇', '🥈', '🥉'];

  return (
    <div className="flex h-[75vh] w-full flex-col rounded-3xl border border-slate-200 bg-white shadow-sm sm:h-[80vh]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 p-4">
        <div className="flex items-center gap-2">
          <Trophy className="h-5 w-5 text-amber-500" />
          <h2 className="text-lg font-bold text-slate-800">Top Scores</h2>
        </div>

        <button
          onClick={load}
          disabled={loading}
          className="rounded-lg bg-slate-100 p-2 text-slate-500 transition hover:bg-slate-200 disabled:opacity-50"
          aria-label="Refresh leaderboard"
        >
          <RefreshCw
            className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
          />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 p-4">
        {!isSupabaseConfigured && !loading ? (
          <div className="flex h-full items-center justify-center text-center text-sm text-amber-600">
            Connect your Supabase project by adding your URL and anon key to
            your <code>.env</code> file.
          </div>
        ) : loading && scores.length === 0 ? (
          <div className="flex h-full items-center justify-center text-slate-400">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" />
            Loading...
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center text-center text-sm text-red-500">
            {error}
          </div>
        ) : scores.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-sm text-slate-400">
            No scores yet. Be the first!
          </div>
        ) : (
          <div className="h-full overflow-y-auto overscroll-contain rounded-2xl border border-slate-100 bg-slate-50 p-2 touch-pan-y">
            <ol className="space-y-2">
              {scores.map((s, i) => (
                <li
                  key={s.id}
                  className={`flex items-center justify-between rounded-xl px-4 py-3 transition ${
                    i < 3
                      ? 'border border-amber-100 bg-amber-50'
                      : 'bg-white'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="w-7 text-center font-bold text-slate-500">
                      {i < 3 ? medals[i] : i + 1}
                    </span>

                    <span className="truncate font-medium text-slate-700">
                      {s.player}
                    </span>
                  </div>

                  <span className="tabular-nums font-bold text-amber-600">
                    {s.score}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
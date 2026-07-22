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
  const primaryScores = scores.slice(0, 13);
  const extraScores = scores.slice(13);

  return (
    <div className="w-full max-h-[72vh] overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm sm:max-h-[78vh]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-3">
        <div className="flex items-center gap-2">
          <Trophy className="w-5 h-5 text-amber-500" />
          <h2 className="text-base font-bold text-slate-800">Top Scores</h2>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 transition-colors text-slate-500"
          aria-label="Refresh leaderboard"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {!isSupabaseConfigured && !loading ? (
        <p className="text-center py-6 text-amber-600 text-sm">
          Connect your Supabase project by adding your URL and anon key to the app&apos;s .env file.
        </p>
      ) : loading && scores.length === 0 ? (
        <div className="flex items-center justify-center py-8 text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin mr-2" />
          Loading...
        </div>
      ) : error ? (
        <p className="text-center py-6 text-red-500 text-sm">{error}</p>
      ) : scores.length === 0 ? (
        <p className="text-center py-6 text-slate-400 text-sm">
          No scores yet. Be the first!
        </p>
      ) : (
        <div className="flex h-full min-h-0 flex-col px-1 pb-1">
          <div className="overflow-hidden rounded-3xl border border-slate-100 bg-slate-50/80 p-1">
            <div className="max-h-[38vh] overflow-hidden">
              <ol className="space-y-1.5">
                {primaryScores.map((s, i) => (
                  <li
                    key={s.id}
                    className={`flex items-center justify-between rounded-lg bg-white px-3 py-2 text-sm ${
                      i < 3 ? 'bg-amber-50 border border-amber-100' : 'bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 text-center font-bold text-slate-400">
                        {i < 3 ? medals[i] : i + 1}
                      </span>
                      <span className="truncate text-slate-700 font-medium">{s.player}</span>
                    </span>
                    <span className="font-bold text-amber-600 tabular-nums">{s.score}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          {extraScores.length > 0 && (
            <div className="mt-3 flex h-[30vh] min-h-0 flex-col overflow-hidden rounded-3xl border border-slate-100 bg-slate-50/80 shadow-inner sm:h-[34vh]">
              <div className="border-b border-slate-200 px-3 py-2 text-xs uppercase tracking-[0.18em] text-slate-500">
                More scores
              </div>
              <div className="flex-1 overflow-y-auto px-1 pb-1 pt-2">
                <ol className="space-y-1.5">
                  {extraScores.map((s, i) => (
                    <li
                      key={s.id}
                      className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-sm"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 text-center font-bold text-slate-400">{i + 14}</span>
                        <span className="truncate text-slate-700 font-medium">{s.player}</span>
                      </span>
                      <span className="font-bold text-amber-600 tabular-nums">{s.score}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, supabaseConfigError } from '@/lib/supabase';
import Leaderboard from './Leaderboard';
import {
  Play,
  Gamepad2,
  Send,
  RotateCcw,
  Medal,
  Home,
  Settings,
  Trophy,
  X,
  Volume2,
  VolumeX,
  Gauge,
  Sun,
  Moon,
  Info,
} from 'lucide-react';

type Screen = 'menu' | 'ready' | 'playing' | 'gameover';
type TimeOfDay = 'day' | 'night' | 'cycle';
type Difficulty = 'easy' | 'normal' | 'hard';

const SETTINGS_KEY = 'flappy_settings';

type Settings = {
  difficulty: Difficulty;
  sound: boolean;
  timeOfDay: TimeOfDay;
};

const DEFAULT_SETTINGS: Settings = {
  difficulty: 'normal',
  sound: true,
  timeOfDay: 'cycle',
};

const DIFFICULTY_CONFIG: Record<
  Difficulty,
  { gravity: number; jump: number; pipeGap: number; pipeSpacing: number; pipeSpeed: number }
> = {
  easy: { gravity: 0.38, jump: -7.2, pipeGap: 200, pipeSpacing: 250, pipeSpeed: 2.0 },
  normal: { gravity: 0.45, jump: -7.8, pipeGap: 170, pipeSpacing: 220, pipeSpeed: 2.4 },
  hard: { gravity: 0.52, jump: -8.4, pipeGap: 145, pipeSpacing: 200, pipeSpeed: 2.9 },
};

const PIPE_W = 70;
const GROUND_H = 90;
const BIRD_X_RATIO = 0.28;
const BIRD_R = 16;

type Pipe = { x: number; gapY: number; passed: boolean };
type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
};
type Star = { x: number; y: number; r: number; tw: number };

export default function FlappyBird() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const dimsRef = useRef({ w: 400, h: 600 });
  const birdYRef = useRef(300);
  const birdVRef = useRef(0);
  const birdRotRef = useRef(0);
  const pipesRef = useRef<Pipe[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const starsRef = useRef<Star[]>([]);
  const frameRef = useRef(0);
  const cloudOffsetRef = useRef(0);
  const groundOffsetRef = useRef(0);
  const screenRef = useRef<Screen>('menu');
  const scoreRef = useRef(0);
  const rafRef = useRef<number>(0);
  const timeOfDayRef = useRef<TimeOfDay>('cycle');
  const dayNightProgressRef = useRef(0);
  const nextTransitionScoreRef = useRef(10);
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);

  const [screen, setScreen] = useState<Screen>('menu');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [playerName, setPlayerName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showNameInput, setShowNameInput] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [showOptions, setShowOptions] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showHowTo, setShowHowTo] = useState(false);

  // Load settings + best
  useEffect(() => {
    const storedBest = localStorage.getItem('flappy_best');
    if (storedBest) setBest(parseInt(storedBest, 10) || 0);
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } as Settings;
        setSettings(parsed);
        settingsRef.current = parsed;
        timeOfDayRef.current = parsed.timeOfDay;
      }
    } catch {
      /* ignore */
    }
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      settingsRef.current = next;
      if (patch.timeOfDay) {
        timeOfDayRef.current = patch.timeOfDay;
        if (patch.timeOfDay !== 'cycle') {
          dayNightProgressRef.current = patch.timeOfDay === 'night' ? 1 : 0;
        }
      }
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  // Sound
  const playSound = useCallback(
    (type: 'jump' | 'score' | 'hit') => {
      if (!settingsRef.current.sound) return;
      try {
        if (!audioCtxRef.current) {
          audioCtxRef.current = new (window.AudioContext ||
            (window as any).webkitAudioContext)();
        }
        const ac = audioCtxRef.current;
        if (ac.state === 'suspended') ac.resume();
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.connect(gain);
        gain.connect(ac.destination);

        if (type === 'jump') {
          osc.frequency.setValueAtTime(600, ac.currentTime);
          osc.frequency.exponentialRampToValueAtTime(900, ac.currentTime + 0.08);
          gain.gain.setValueAtTime(0.12, ac.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.1);
          osc.start();
          osc.stop(ac.currentTime + 0.1);
        } else if (type === 'score') {
          osc.frequency.setValueAtTime(880, ac.currentTime);
          osc.frequency.exponentialRampToValueAtTime(1320, ac.currentTime + 0.1);
          gain.gain.setValueAtTime(0.1, ac.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.15);
          osc.start();
          osc.stop(ac.currentTime + 0.15);
        } else if (type === 'hit') {
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(200, ac.currentTime);
          osc.frequency.exponentialRampToValueAtTime(50, ac.currentTime + 0.3);
          gain.gain.setValueAtTime(0.18, ac.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.3);
          osc.start();
          osc.stop(ac.currentTime + 0.3);
        }
      } catch {
        /* ignore */
      }
    },
    [],
  );

  // Resize canvas to fill container
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dimsRef.current = { w, h };
      starsRef.current = Array.from({ length: 70 }, () => ({
        x: Math.random() * w,
        y: Math.random() * (h - GROUND_H - 20),
        r: Math.random() * 1.3 + 0.3,
        tw: Math.random() * Math.PI * 2,
      }));
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  const setScreenBoth = useCallback((s: Screen) => {
    screenRef.current = s;
    setScreen(s);
  }, []);

  const reset = useCallback(() => {
    const { h } = dimsRef.current;
    birdYRef.current = h / 2;
    birdVRef.current = 0;
    birdRotRef.current = 0;
    pipesRef.current = [];
    particlesRef.current = [];
    frameRef.current = 0;
    scoreRef.current = 0;
    setScore(0);
    setSubmitted(false);
    setShowNameInput(false);
    setSubmitError(null);
    setPlayerName('');
    dayNightProgressRef.current =
      settingsRef.current.timeOfDay === 'night' ? 1 : 0;
    nextTransitionScoreRef.current = 10;
  }, []);

  function spawnJumpParticles() {
    const { w } = dimsRef.current;
    const bx = w * BIRD_X_RATIO;
    const y = birdYRef.current;
    for (let i = 0; i < 4; i++) {
      particlesRef.current.push({
        x: bx - 10,
        y: y + 8,
        vx: -1 - Math.random() * 1.5,
        vy: Math.random() * 2 - 1,
        life: 0,
        max: 20 + Math.random() * 10,
        color: '#fde68a',
      });
    }
  }

  function spawnHitParticles() {
    const { w } = dimsRef.current;
    const bx = w * BIRD_X_RATIO;
    const y = birdYRef.current;
    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1 + Math.random() * 4;
      particlesRef.current.push({
        x: bx,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        max: 30 + Math.random() * 20,
        color: Math.random() > 0.5 ? '#fbbf24' : '#f87171',
      });
    }
  }

  const jump = useCallback(() => {
    const s = screenRef.current;
    if (s === 'ready') {
      setScreenBoth('playing');
      birdVRef.current = DIFFICULTY_CONFIG[settingsRef.current.difficulty].jump;
      spawnJumpParticles();
      playSound('jump');
    } else if (s === 'playing') {
      birdVRef.current = DIFFICULTY_CONFIG[settingsRef.current.difficulty].jump;
      spawnJumpParticles();
      playSound('jump');
    }
  }, [setScreenBoth, playSound]);

  // Input handling
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault();
        if (screenRef.current === 'gameover' || screenRef.current === 'menu') return;
        jump();
      }
    };
    const onPointer = (e: PointerEvent) => {
      e.preventDefault();
      if (screenRef.current === 'gameover' || screenRef.current === 'menu') return;
      jump();
    };

    window.addEventListener('keydown', onKey);
    canvas.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      canvas.removeEventListener('pointerdown', onPointer);
    };
  }, [jump]);

  // Game loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      rafRef.current = requestAnimationFrame(draw);
      const s = screenRef.current;
      const { w, h } = dimsRef.current;
      frameRef.current++;

      const cfg = DIFFICULTY_CONFIG[settingsRef.current.difficulty];

      // Day/night logic
      const tod = settingsRef.current.timeOfDay;
      let target: number;
      if (tod === 'day') {
        target = 0;
      } else if (tod === 'night') {
        target = 1;
      } else {
        // cycle: based on scoreRef via timeOfDayRef tracking
        target = timeOfDayRef.current === 'night' ? 1 : 0;
      }
      dayNightProgressRef.current += (target - dayNightProgressRef.current) * 0.03;
      const dn = dayNightProgressRef.current;

      drawSky(ctx, w, h, dn);

      if (dn > 0.05) {
        ctx.globalAlpha = dn;
        drawStarsFn(ctx, starsRef.current, frameRef.current);
        ctx.globalAlpha = 1;
      }

      drawCelestial(ctx, w, h, dn);

      const cloudSpeed = s === 'playing' ? 0.3 : 0.12;
      cloudOffsetRef.current += cloudSpeed;
      ctx.globalAlpha = 1 - dn * 0.5;
      drawClouds(ctx, w, h, cloudOffsetRef.current);
      ctx.globalAlpha = 1;

      // Pipes
      if (s === 'playing') {
        const pipes = pipesRef.current;
        const last = pipes[pipes.length - 1];
        if (!last || last.x < w - cfg.pipeSpacing) {
          const gapY =
            100 + Math.random() * (h - GROUND_H - cfg.pipeGap - 140);
          pipes.push({ x: w + 20, gapY, passed: false });
        }
        for (const p of pipes) {
          p.x -= cfg.pipeSpeed;
          if (!p.passed && p.x + PIPE_W < w * BIRD_X_RATIO) {
            p.passed = true;
            scoreRef.current++;
            setScore(scoreRef.current);
            playSound('score');
            if (tod === 'cycle' && scoreRef.current >= nextTransitionScoreRef.current) {
              timeOfDayRef.current =
                timeOfDayRef.current === 'night' ? 'day' : 'night';
              nextTransitionScoreRef.current += 10;
            }
          }
        }
        pipesRef.current = pipes.filter((p) => p.x > -PIPE_W);
      }

      for (const p of pipesRef.current) {
        drawPipe(ctx, p.x, p.gapY, h, dn, cfg.pipeGap);
      }

      groundOffsetRef.current =
        (groundOffsetRef.current + (s === 'playing' ? cfg.pipeSpeed : 1)) % 40;
      drawGround(ctx, w, h, groundOffsetRef.current, dn);

      const bx = w * BIRD_X_RATIO;
      if (s === 'playing') {
        birdVRef.current += cfg.gravity;
        birdYRef.current += birdVRef.current;
        const target2 =
          birdVRef.current < 0
            ? -0.5
            : Math.min(Math.PI / 2, birdVRef.current * 0.08);
        birdRotRef.current += (target2 - birdRotRef.current) * 0.2;

        const by = birdYRef.current;
        if (by - BIRD_R < 0 || by + BIRD_R > h - GROUND_H) {
          gameOver();
        }
        for (const p of pipesRef.current) {
          const inX = bx + BIRD_R > p.x && bx - BIRD_R < p.x + PIPE_W;
          const inGap = by - BIRD_R > p.gapY && by + BIRD_R < p.gapY + cfg.pipeGap;
          if (inX && !inGap) {
            gameOver();
          }
        }
      } else if (s === 'ready') {
        birdYRef.current = h / 2 + Math.sin(frameRef.current * 0.06) * 8;
        birdRotRef.current = 0;
      } else if (s === 'gameover') {
        if (birdYRef.current < h - GROUND_H - BIRD_R) {
          birdVRef.current += cfg.gravity;
          birdYRef.current += birdVRef.current;
          birdRotRef.current = Math.min(Math.PI / 2, birdRotRef.current + 0.08);
        }
      } else if (s === 'menu') {
        birdYRef.current = h * 0.35 + Math.sin(frameRef.current * 0.05) * 12;
        birdRotRef.current = Math.sin(frameRef.current * 0.04) * 0.15;
      }

      // Particles
      const alive: Particle[] = [];
      for (const pt of particlesRef.current) {
        pt.life++;
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vy += 0.1;
        if (pt.life < pt.max) {
          const alpha = 1 - pt.life / pt.max;
          ctx.globalAlpha = alpha;
          ctx.fillStyle = pt.color;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
          ctx.fill();
          alive.push(pt);
        }
      }
      particlesRef.current = alive;
      ctx.globalAlpha = 1;

      drawBird(ctx, bx, birdYRef.current, birdRotRef.current);

      if (s === 'playing') {
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.strokeStyle = 'rgba(0,0,0,0.3)';
        ctx.lineWidth = 4;
        const scoreFontSize = Math.min(52, w * 0.13);
        ctx.font = `bold ${scoreFontSize}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        const txt = String(scoreRef.current);
        ctx.strokeText(txt, w / 2, 90);
        ctx.fillText(txt, w / 2, 90);
      }
    };

    function gameOver() {
      if (screenRef.current !== 'playing') return;
      spawnHitParticles();
      playSound('hit');
      setScreenBoth('gameover');
      const finalScore = scoreRef.current;
      if (finalScore > best) {
        setBest(finalScore);
        localStorage.setItem('flappy_best', String(finalScore));
      }
      if (finalScore > 0) setShowNameInput(true);
    }

    draw();
    return () => cancelAnimationFrame(rafRef.current);
  }, [best, setScreenBoth, playSound]);

  const startGame = () => {
    reset();
    setScreenBoth('ready');
  };

  const restart = () => {
    reset();
    setScreenBoth('ready');
  };

  const goMenu = () => {
    reset();
    setScreenBoth('menu');
  };

  const submitScore = async () => {
    const name = playerName.trim().slice(0, 14) || 'Anonymous';
    setSubmitting(true);
    setSubmitError(null);

    if (!supabase) {
      setSubmitting(false);
      setSubmitError(supabaseConfigError);
      return;
    }

    const { error } = await supabase
      .from('scores')
      .insert({ player: name, score: scoreRef.current });

    setSubmitting(false);
    if (error) {
      setSubmitError('Failed to submit. Try again.');
      return;
    }
    setSubmitted(true);
    setShowNameInput(false);
    setRefreshKey((k) => k + 1);
  };

  return (
    <div className="fixed inset-0 overflow-hidden bg-slate-950 select-none">
      <div ref={containerRef} className="absolute inset-0">
        <canvas ref={canvasRef} className="block w-full h-full touch-none" />
      </div>

      {/* ---------- MENU ---------- */}
      {screen === 'menu' && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center px-5 py-8 overflow-y-auto"
          style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="flex flex-col items-center gap-5 w-full max-w-sm my-auto">
            {/* Title */}
            <div className="text-center animate-[fadeIn_0.5s_ease]">
              <h1 className="text-4xl sm:text-5xl font-black text-white tracking-tight drop-shadow-[0_3px_8px_rgba(0,0,0,0.45)] flex items-center justify-center gap-2.5">
                <Gamepad2 className="w-10 h-10 sm:w-12 sm:h-12" />
                Flappy Boi
              </h1>
              <p className="text-white/70 text-xs sm:text-sm mt-1.5 font-medium">
                Tap, click, or press Space to flap
              </p>
            </div>

            {/* Best badge */}
            <div className="flex items-center gap-2 bg-white/10 backdrop-blur-md border border-white/20 rounded-full px-4 py-1.5">
              <Medal className="w-4 h-4 text-amber-300" />
              <span className="text-white/80 text-sm font-semibold">Best: {best}</span>
            </div>

            {/* Menu buttons */}
            <div className="flex flex-col gap-2.5 w-full max-w-[260px] animate-[fadeIn_0.6s_ease]">
              <MenuButton onClick={startGame} primary icon={Play}>
                Start
              </MenuButton>
              <MenuButton onClick={() => setShowOptions(true)} icon={Settings}>
                Options
              </MenuButton>
              <MenuButton onClick={() => setShowLeaderboard(true)} icon={Trophy}>
                Leaderboard
              </MenuButton>
              <MenuButton onClick={() => setShowHowTo(true)} icon={Info}>
                How to Play
              </MenuButton>
            </div>

            <p className="text-white/40 text-[10px] sm:text-xs text-center mt-1">
              Fly through pipes to score. Day turns to night every 10 points.
            </p>
          </div>
        </div>
      )}

      {/* ---------- READY ---------- */}
      {screen === 'ready' && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center bg-black/20 backdrop-blur-[2px] px-4"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          <div className="bg-white/90 rounded-2xl px-7 py-5 text-center shadow-xl max-w-[85%] animate-[fadeIn_0.3s_ease]">
            <Play className="w-9 h-9 text-sky-500 mx-auto mb-1.5" />
            <h2 className="text-lg font-bold text-slate-800 mb-1">Ready to Fly?</h2>
            <p className="text-sm text-slate-500 mb-3.5">Tap or press Space to start</p>
            <button
              onClick={() => {
                setScreenBoth('playing');
                birdVRef.current = DIFFICULTY_CONFIG[settingsRef.current.difficulty].jump;
                spawnJumpParticles();
                playSound('jump');
              }}
              className="bg-sky-500 hover:bg-sky-600 active:scale-95 text-white font-bold px-7 py-2.5 rounded-xl shadow-lg transition-all w-full"
            >
              Start Game
            </button>
            <button
              onClick={goMenu}
              className="mt-2 text-sm text-slate-400 hover:text-slate-600 font-medium transition-colors"
            >
              Back to Menu
            </button>
          </div>
        </div>
      )}

      {/* ---------- GAME OVER ---------- */}
      {screen === 'gameover' && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 backdrop-blur-sm p-4"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          <div className="bg-white/95 rounded-2xl px-5 py-4 text-center shadow-2xl w-full max-w-xs animate-[fadeIn_0.25s_ease]">
            <div className="flex items-center justify-center gap-2 mb-1.5">
              <Medal className="w-5 h-5 text-amber-400" />
              <h2 className="text-lg font-black text-slate-800">Game Over</h2>
            </div>

            <div className="flex justify-center gap-5 my-2.5">
              <div>
                <p className="text-[10px] text-slate-400 font-semibold uppercase">Score</p>
                <p className="text-2xl font-black text-sky-500">{score}</p>
              </div>
              <div className="w-px bg-slate-200" />
              <div>
                <p className="text-[10px] text-slate-400 font-semibold uppercase">Best</p>
                <p className="text-2xl font-black text-amber-500">{best}</p>
              </div>
            </div>

            {score > 0 && score >= best && (
              <p className="text-amber-500 font-bold text-xs mb-1.5 animate-pulse">New Best!</p>
            )}

            {showNameInput && !submitted && (
              <div className="mt-2.5 mb-1.5">
                <p className="text-xs text-slate-600 mb-1.5 font-medium">Submit to leaderboard:</p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && submitScore()}
                    maxLength={14}
                    placeholder="Your name"
                    autoFocus
                    className="flex-1 min-w-0 px-2.5 py-2 rounded-lg border-2 border-slate-200 focus:border-sky-400 outline-none text-sm font-medium"
                  />
                  <button
                    onClick={submitScore}
                    disabled={submitting}
                    className="bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white px-3 py-2 rounded-lg transition-colors flex items-center gap-1 text-sm font-bold"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
                {submitError && <p className="text-red-500 text-xs mt-1">{submitError}</p>}
              </div>
            )}

            {submitted && (
              <p className="text-emerald-600 font-bold text-xs mt-1.5 mb-1.5">Score submitted!</p>
            )}

            <div className="flex gap-2 mt-2.5">
              <button
                onClick={goMenu}
                className="bg-slate-200 hover:bg-slate-300 active:scale-95 text-slate-700 font-bold py-2.5 px-3.5 rounded-xl transition-all flex items-center justify-center"
                aria-label="Menu"
              >
                <Home className="w-4 h-4" />
              </button>
              <button
                onClick={restart}
                className="flex-1 bg-slate-800 hover:bg-slate-900 active:scale-95 text-white font-bold py-2.5 rounded-xl transition-all flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                Play Again
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-game home button */}
      {(screen === 'playing' || screen === 'ready') && (
        <button
          onClick={goMenu}
          className="absolute top-3 left-3 z-10 p-2 rounded-xl bg-black/30 backdrop-blur-sm hover:bg-black/40 text-white/80 hover:text-white transition-all"
          style={{ top: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
          aria-label="Back to menu"
        >
          <Home className="w-5 h-5" />
        </button>
      )}

      {/* ---------- OPTIONS MODAL ---------- */}
      {showOptions && (
        <Modal onClose={() => setShowOptions(false)} title="Options">
          <div className="space-y-5">
            {/* Difficulty */}
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-2">
                <Gauge className="w-4 h-4 text-sky-500" />
                Difficulty
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => (
                  <button
                    key={d}
                    onClick={() => updateSettings({ difficulty: d })}
                    className={`py-2.5 rounded-xl text-sm font-bold capitalize transition-all active:scale-95 ${
                      settings.difficulty === d
                        ? 'bg-sky-500 text-white shadow-md'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            {/* Time of day */}
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-2">
                <Sun className="w-4 h-4 text-amber-500" />
                Time of Day
              </label>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { v: 'day', label: 'Day', icon: Sun },
                  { v: 'night', label: 'Night', icon: Moon },
                  { v: 'cycle', label: 'Cycle', icon: Sun },
                ] as const).map(({ v, label, icon: Icon }) => (
                  <button
                    key={v}
                    onClick={() => updateSettings({ timeOfDay: v })}
                    className={`py-2.5 rounded-xl text-sm font-bold transition-all active:scale-95 flex items-center justify-center gap-1.5 ${
                      settings.timeOfDay === v
                        ? 'bg-sky-500 text-white shadow-md'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Sound */}
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-2">
                {settings.sound ? (
                  <Volume2 className="w-4 h-4 text-emerald-500" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-400" />
                )}
                Sound
              </label>
              <button
                onClick={() => updateSettings({ sound: !settings.sound })}
                className={`w-full py-2.5 rounded-xl text-sm font-bold transition-all active:scale-95 flex items-center justify-center gap-2 ${
                  settings.sound
                    ? 'bg-emerald-500 text-white shadow-md'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {settings.sound ? (
                  <>
                    <Volume2 className="w-4 h-4" /> On
                  </>
                ) : (
                  <>
                    <VolumeX className="w-4 h-4" /> Off
                  </>
                )}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ---------- LEADERBOARD MODAL ---------- */}
      {showLeaderboard && (
        <Modal onClose={() => setShowLeaderboard(false)} title="Leaderboard">
          <Leaderboard refreshKey={refreshKey} />
        </Modal>
      )}

      {/* ---------- HOW TO PLAY MODAL ---------- */}
      {showHowTo && (
        <Modal onClose={() => setShowHowTo(false)} title="How to Play">
          <div className="space-y-3 text-sm text-slate-600">
            <div className="flex gap-3 items-start">
              <span className="flex-shrink-0 w-7 h-7 rounded-lg bg-sky-100 text-sky-600 font-bold flex items-center justify-center text-xs">
                1
              </span>
              <p>
                <b>Tap</b> the screen, <b>click</b> with your mouse, or press{' '}
                <b>Space</b> to make the bird flap upward.
              </p>
            </div>
            <div className="flex gap-3 items-start">
              <span className="flex-shrink-0 w-7 h-7 rounded-lg bg-sky-100 text-sky-600 font-bold flex items-center justify-center text-xs">
                2
              </span>
              <p>
                Fly through the gaps between the green pipes. Each pipe you pass
                earns <b>1 point</b>.
              </p>
            </div>
            <div className="flex gap-3 items-start">
              <span className="flex-shrink-0 w-7 h-7 rounded-lg bg-sky-100 text-sky-600 font-bold flex items-center justify-center text-xs">
                3
              </span>
              <p>
                Don't hit the pipes, the ground, or the sky — or it's game over!
              </p>
            </div>
            <div className="flex gap-3 items-start">
              <span className="flex-shrink-0 w-7 h-7 rounded-lg bg-amber-100 text-amber-600 font-bold flex items-center justify-center text-xs">
                4
              </span>
              <p>
                In <b>Cycle</b> mode, the world shifts between day and night
                every 10 points. Try to survive both!
              </p>
            </div>
          </div>
        </Modal>
      )}

      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: scale(0.95) translateY(8px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
      `}</style>
    </div>
  );
}

/* ---------- Reusable UI ---------- */

function MenuButton({
  children,
  onClick,
  icon: Icon,
  primary,
}: {
  children: React.ReactNode;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  primary?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`group flex items-center justify-center gap-2.5 w-full font-bold text-base py-3.5 rounded-2xl transition-all active:scale-95 ${
        primary
          ? 'bg-sky-500 hover:bg-sky-400 text-white shadow-xl shadow-sky-500/30'
          : 'bg-white/15 backdrop-blur-md hover:bg-white/25 text-white border border-white/20'
      }`}
    >
      <Icon className={`w-5 h-5 ${primary ? 'fill-white' : ''} group-hover:scale-110 transition-transform`} />
      {children}
    </button>
  );
}

function Modal({
  children,
  onClose,
  title,
}: {
  children: React.ReactNode;
  onClose: () => void;
  title: string;
}) {
  return (
    <div
      className="absolute inset-0 z-20 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-[fadeIn_0.2s_ease]"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-sm sm:max-w-md md:max-w-lg p-5 animate-[fadeIn_0.25s_ease]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-black text-slate-800">{title}</h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------- Drawing helpers ---------- */

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}
function lerpColor(c1: string, c2: string, t: number) {
  const p1 = parseHex(c1);
  const p2 = parseHex(c2);
  const r = Math.round(lerp(p1[0], p2[0], t));
  const g = Math.round(lerp(p1[1], p2[1], t));
  const b = Math.round(lerp(p1[2], p2[2], t));
  return `rgb(${r},${g},${b})`;
}
function parseHex(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function drawSky(ctx: CanvasRenderingContext2D, w: number, h: number, dn: number) {
  const top = lerpColor('#38bdf8', '#0f172a', dn);
  const mid = lerpColor('#7dd3fc', '#1e1b4b', dn);
  const bot = lerpColor('#bae6fd', '#312e81', dn);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, top);
  sky.addColorStop(0.5, mid);
  sky.addColorStop(1, bot);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
}

function drawStarsFn(ctx: CanvasRenderingContext2D, stars: Star[], frame: number) {
  ctx.fillStyle = '#fff';
  for (const s of stars) {
    const twinkle = 0.5 + Math.sin(frame * 0.05 + s.tw) * 0.5;
    ctx.globalAlpha = twinkle;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawCelestial(ctx: CanvasRenderingContext2D, w: number, h: number, dn: number) {
  const cx = w * 0.8;
  const cy = h * 0.2;
  if (dn < 0.7) {
    ctx.globalAlpha = 1 - dn * 1.4;
    const sunGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 50);
    sunGrad.addColorStop(0, '#fef08a');
    sunGrad.addColorStop(0.5, '#fbbf24');
    sunGrad.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, 50, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  if (dn > 0.3) {
    ctx.globalAlpha = (dn - 0.3) / 0.7;
    const moonGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 45);
    moonGrad.addColorStop(0, '#f8fafc');
    moonGrad.addColorStop(0.6, '#cbd5e1');
    moonGrad.addColorStop(1, 'rgba(203,213,225,0)');
    ctx.fillStyle = moonGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, 45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(cx - 6, cy - 4, 5, 0, Math.PI * 2);
    ctx.arc(cx + 8, cy + 6, 3.5, 0, Math.PI * 2);
    ctx.arc(cx + 3, cy + 10, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function drawClouds(ctx: CanvasRenderingContext2D, w: number, h: number, offset: number) {
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  const positions = [
    { x: 60, y: h * 0.15, s: 1 },
    { x: w * 0.5, y: h * 0.22, s: 0.8 },
    { x: w * 0.8, y: h * 0.12, s: 1.1 },
    { x: w * 1.1, y: h * 0.2, s: 0.9 },
  ];
  for (const c of positions) {
    const span = w + 120;
    const x = (((c.x - offset) % span) + span) % span - 60;
    drawCloud(ctx, x, c.y, c.s);
  }
}

function drawCloud(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath();
  ctx.arc(x, y, 18 * s, 0, Math.PI * 2);
  ctx.arc(x + 20 * s, y - 6 * s, 22 * s, 0, Math.PI * 2);
  ctx.arc(x + 42 * s, y, 18 * s, 0, Math.PI * 2);
  ctx.arc(x + 20 * s, y + 6 * s, 16 * s, 0, Math.PI * 2);
  ctx.fill();
}

function drawPipe(
  ctx: CanvasRenderingContext2D,
  x: number,
  gapY: number,
  h: number,
  dn: number,
  pipeGap: number,
) {
  const topH = gapY;
  const botY = gapY + pipeGap;
  const botH = h - GROUND_H - botY;

  const c0 = lerpColor('#16a34a', '#166534', dn);
  const c1 = lerpColor('#22c55e', '#15803d', dn);
  const c2 = lerpColor('#4ade80', '#22c55e', dn);
  const c3 = lerpColor('#15803d', '#14532d', dn);

  const grad = ctx.createLinearGradient(x, 0, x + PIPE_W, 0);
  grad.addColorStop(0, c0);
  grad.addColorStop(0.3, c1);
  grad.addColorStop(0.5, c2);
  grad.addColorStop(0.7, c1);
  grad.addColorStop(1, c3);

  ctx.fillStyle = grad;
  ctx.fillRect(x, 0, PIPE_W, topH);
  ctx.fillRect(x, botY, PIPE_W, botH);

  ctx.fillStyle = c3;
  ctx.fillRect(x - 4, topH - 28, PIPE_W + 8, 28);
  ctx.fillRect(x - 4, botY, PIPE_W + 8, 28);
  ctx.fillStyle = grad;
  ctx.fillRect(x - 4, topH - 28, PIPE_W + 8, 24);
  ctx.fillRect(x - 4, botY + 4, PIPE_W + 8, 24);

  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.fillRect(x + 8, 0, 6, topH - 28);
  ctx.fillRect(x + 8, botY + 4, 6, botH - 4);
}

function drawGround(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  offset: number,
  dn: number,
) {
  const y = h - GROUND_H;
  ctx.fillStyle = lerpColor('#d4a373', '#57534e', dn);
  ctx.fillRect(0, y + 20, w, GROUND_H - 20);
  ctx.fillStyle = lerpColor('#65a30d', '#3f6212', dn);
  ctx.fillRect(0, y, w, 22);
  ctx.fillStyle = lerpColor('#84cc16', '#4d7c0f', dn);
  ctx.fillRect(0, y, w, 8);
  ctx.fillStyle = lerpColor('#a3e635', '#65a30d', dn);
  for (let i = -1; i < w / 40 + 2; i++) {
    const sx = i * 40 - offset;
    ctx.beginPath();
    ctx.moveTo(sx, y);
    ctx.lineTo(sx + 20, y);
    ctx.lineTo(sx + 10, y + 10);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(120,80,40,0.25)';
  for (let i = 0; i < 12; i++) {
    const dx = (i * 53 - offset * 0.5) % w;
    ctx.beginPath();
    ctx.arc(dx, y + 40 + (i % 3) * 12, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBird(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  const grad = ctx.createRadialGradient(-4, -4, 2, 0, 0, BIRD_R + 4);
  grad.addColorStop(0, '#fde047');
  grad.addColorStop(1, '#f59e0b');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, BIRD_R, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fef9c3';
  ctx.beginPath();
  ctx.arc(2, 4, BIRD_R - 6, 0, Math.PI * 2);
  ctx.fill();

  const flap = Math.sin(Date.now() / 80) * 4;
  ctx.fillStyle = '#eab308';
  ctx.beginPath();
  ctx.ellipse(-3, 2 + flap, 9, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ca8a04';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(7, -5, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(8.5, -5, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(9.5, -6, 1, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.moveTo(13, -1);
  ctx.lineTo(22, 1);
  ctx.lineTo(13, 5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#c2410c';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();
}

'use client';

import React, { useEffect, useState } from 'react';
import { NovumIcon } from '@/components/ui/novum-logo';
import {
  Activity,
  ShieldCheck,
  HeartPulse,
  Sparkles,
  Lock,
  CheckCircle2,
  Stethoscope,
  Radio,
} from 'lucide-react';

interface ClinicalLoaderProps {
  title?: string;
  subtitle?: string;
  minimal?: boolean;
}

const CLINICAL_STAGES = [
  {
    text: 'Establishing 256-bit encrypted medical tunnel...',
    category: 'SECURITY',
    icon: ShieldCheck,
    color: 'text-blue-500',
  },
  {
    text: 'Initializing deterministic emergency triage engine...',
    category: 'SAFETY PROTOCOL',
    icon: Activity,
    color: 'text-amber-500',
  },
  {
    text: 'Calibrating AI clinical copilot & neural weights...',
    category: 'AI ACCELERATOR',
    icon: Sparkles,
    color: 'text-indigo-500',
  },
  {
    text: 'Synchronizing real-time facility acuity queues...',
    category: 'CLINICAL TELEMETRY',
    icon: HeartPulse,
    color: 'text-emerald-500',
  },
  {
    text: 'Perimeter verified. Launching clinical workspace...',
    category: 'READY',
    icon: CheckCircle2,
    color: 'text-cyan-500',
  },
];

const TRIAGE_TIERS = [
  { code: 'P1', label: 'RED', time: '0m', bg: 'bg-red-500/20 text-red-600 dark:text-red-400 border-red-500/30' },
  { code: 'P2', label: 'ORANGE', time: '10m', bg: 'bg-orange-500/20 text-orange-600 dark:text-orange-400 border-orange-500/30' },
  { code: 'P3', label: 'YELLOW', time: '60m', bg: 'bg-yellow-500/20 text-yellow-600 dark:text-yellow-400 border-yellow-500/30' },
  { code: 'P4', label: 'GREEN', time: '120m', bg: 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' },
  { code: 'P5', label: 'BLUE', time: '240m', bg: 'bg-blue-500/20 text-blue-600 dark:text-blue-400 border-blue-500/30' },
];

export function ClinicalLoader({
  title = 'Novum Triage System',
  subtitle = 'Connecting to secure clinical environment...',
  minimal = false,
}: ClinicalLoaderProps) {
  const [stageIndex, setStageIndex] = useState(0);
  const [progress, setProgress] = useState(18);
  const [heartRate, setHeartRate] = useState(74);

  // Cycling stages
  useEffect(() => {
    const stageTimer = setInterval(() => {
      setStageIndex((prev) => (prev + 1) % CLINICAL_STAGES.length);
    }, 1800);

    const progressTimer = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 96) return 96;
        return prev + Math.floor(Math.random() * 8) + 4;
      });
    }, 400);

    const hrTimer = setInterval(() => {
      setHeartRate(72 + Math.floor(Math.random() * 5));
    }, 2000);

    return () => {
      clearInterval(stageTimer);
      clearInterval(progressTimer);
      clearInterval(hrTimer);
    };
  }, []);

  const currentStage = CLINICAL_STAGES[stageIndex];
  const StageIcon = currentStage.icon;

  return (
    <div className="relative min-h-screen bg-background flex flex-col items-center justify-center p-4 sm:p-6 overflow-hidden mesh">
      {/* Background ambient lighting */}
      <div className="absolute inset-0 pointer-events-none grid-texture opacity-60" />
      <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 left-1/2 -translate-x-1/2 w-[32rem] h-96 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="relative w-full max-w-lg space-y-6 text-center z-10">
        {/* Holographic Logo & Orbital Ring */}
        <div className="relative inline-flex items-center justify-center mx-auto my-1">
          {/* Outermost rotating orbit with 5 acuity beacons */}
          <div className="absolute size-28 rounded-full border border-primary/20 border-dashed animate-[spin_16s_linear_infinite]" />
          
          {/* Concentric radar wave */}
          <div className="absolute size-24 rounded-full bg-primary/15 animate-radar" />
          <div className="absolute size-20 rounded-full bg-primary/20 animate-radar [animation-delay:0.8s]" />

          {/* Central emblem */}
          <div className="relative size-16 rounded-2xl bg-card border border-primary/30 shadow-lg shadow-primary/20 flex items-center justify-center backdrop-blur-md">
            <NovumIcon size={40} className="rounded-xl drop-shadow-md" />
            <span className="absolute -top-1 -right-1 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500 border border-white dark:border-slate-900" />
            </span>
          </div>
        </div>

        {/* Title & Clinical Protocol Badge */}
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-card/80 border border-primary/20 text-[11px] font-semibold text-primary shadow-xs backdrop-blur-md">
            <Radio className="size-3 text-emerald-500 animate-pulse" />
            <span className="tracking-wide">CLINICAL OPERATIONAL GATEWAY</span>
            <span className="text-muted-foreground/60">•</span>
            <span className="text-muted-foreground font-mono">v3.8-PRO</span>
          </div>
          
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
            {title}
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground max-w-sm mx-auto">
            {subtitle}
          </p>
        </div>

        {/* Medical Card: Oscilloscope ECG Monitor & Real-Time Telemetry */}
        <div className="rounded-2xl border border-card-border/80 bg-card/90 backdrop-blur-xl shadow-xl shadow-primary/5 p-5 sm:p-6 space-y-5 text-left relative overflow-hidden">
          {/* Subtle top laser scanning line */}
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-primary/80 to-transparent animate-laser" />

          {/* Bedside Monitor Header */}
          <div className="flex items-center justify-between border-b border-border/60 pb-3 text-xs">
            <div className="flex items-center gap-2 font-mono font-medium text-foreground">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <span>LEAD II MONITOR</span>
              <span className="text-muted-foreground text-[10px] bg-muted px-1.5 py-0.5 rounded">25 mm/s</span>
            </div>

            <div className="flex items-center gap-3 font-mono text-[11px]">
              <div className="flex items-center gap-1 text-red-500 font-bold">
                <HeartPulse className="size-3.5 animate-heartbeat text-red-500" />
                <span>{heartRate} <span className="text-[9px] font-normal text-muted-foreground">BPM</span></span>
              </div>
              <div className="hidden xs:flex items-center gap-1 text-cyan-600 dark:text-cyan-400">
                <span>SpO2 <strong className="font-bold">99%</strong></span>
              </div>
              <div className="text-muted-foreground">
                <span>120/80</span>
              </div>
            </div>
          </div>

          {/* ECG Cardiac Waveform Display */}
          <div className="relative rounded-xl bg-slate-950 border border-slate-800/80 p-3 overflow-hidden shadow-inner">
            {/* Monitor grid texture */}
            <div
              className="absolute inset-0 opacity-20 pointer-events-none"
              style={{
                backgroundImage: `
                  linear-gradient(to right, #10b981 1px, transparent 1px),
                  linear-gradient(to bottom, #10b981 1px, transparent 1px)
                `,
                backgroundSize: '16px 16px',
              }}
            />

            {/* Glowing continuous ECG waveform */}
            <svg
              viewBox="0 0 400 60"
              className="w-full h-14 sm:h-16 stroke-emerald-400 fill-none overflow-visible"
              preserveAspectRatio="none"
            >
              <defs>
                <filter id="ecgGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="2" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <linearGradient id="ecgGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.3" />
                  <stop offset="60%" stopColor="#10b981" stopOpacity="1" />
                  <stop offset="100%" stopColor="#34d399" stopOpacity="1" />
                </linearGradient>
              </defs>

              {/* Ghost waveform background */}
              <path
                d="M 0,32 L 35,32 C 38,29 42,26 46,26 C 50,26 54,29 57,32 L 72,32 L 77,36 L 85,8 L 93,48 L 98,32 L 112,32 C 118,24 128,21 136,21 C 144,21 153,24 160,32 L 200,32 L 235,32 C 238,29 242,26 246,26 C 250,26 254,29 257,32 L 272,32 L 277,36 L 285,8 L 293,48 L 298,32 L 312,32 C 318,24 328,21 336,21 C 344,21 353,24 360,32 L 400,32"
                strokeWidth="1.2"
                stroke="rgba(16, 185, 129, 0.2)"
              />

              {/* Animated active tracing line */}
              <path
                d="M 0,32 L 35,32 C 38,29 42,26 46,26 C 50,26 54,29 57,32 L 72,32 L 77,36 L 85,8 L 93,48 L 98,32 L 112,32 C 118,24 128,21 136,21 C 144,21 153,24 160,32 L 200,32 L 235,32 C 238,29 242,26 246,26 C 250,26 254,29 257,32 L 272,32 L 277,36 L 285,8 L 293,48 L 298,32 L 312,32 C 318,24 328,21 336,21 C 344,21 353,24 360,32 L 400,32"
                strokeWidth="2.5"
                stroke="url(#ecgGradient)"
                strokeLinecap="round"
                strokeLinejoin="round"
                filter="url(#ecgGlow)"
                className="animate-ecg"
              />
            </svg>

            {/* Sweep light highlight */}
            <div className="absolute top-0 bottom-0 w-24 bg-gradient-to-r from-transparent via-emerald-400/10 to-transparent pointer-events-none animate-laser" />

            {/* Monitor telemetry footer */}
            <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-emerald-400/80">
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                SINUS RHYTHM • NORMAL ACUITY
              </span>
              <span>FILTER: 0.05-40Hz</span>
            </div>
          </div>

          {/* Dynamic Clinical Telemetry Stage */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-1.5 text-foreground font-medium">
                <StageIcon className={`size-4 ${currentStage.color} animate-pulse`} />
                <span className="transition-all duration-300 font-semibold">
                  {currentStage.text}
                </span>
              </div>
              <span className="font-mono text-xs font-bold text-primary tabular-nums">
                {progress}%
              </span>
            </div>

            {/* Shimmering Progress Bar */}
            <div className="h-2 w-full rounded-full bg-muted overflow-hidden relative">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-600 via-indigo-500 to-emerald-400 transition-all duration-300 ease-out shadow-sm"
                style={{ width: `${progress}%` }}
              />
              <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/25 to-transparent animate-laser pointer-events-none" />
            </div>
          </div>

          {/* Manchester 5-Level Triage Acuity Array */}
          <div className="pt-1">
            <div className="flex items-center justify-between text-[10px] text-muted-foreground font-semibold mb-1.5 uppercase tracking-wider">
              <span>Triage Acuity Engine</span>
              <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <span className="size-1 rounded-full bg-emerald-500" />
                ONLINE (5 CHANNELS)
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {TRIAGE_TIERS.map((tier) => (
                <div
                  key={tier.code}
                  className={`rounded-lg border px-1.5 py-1 text-center transition-all duration-300 ${tier.bg}`}
                >
                  <div className="font-mono font-bold text-[10px]">{tier.code}</div>
                  <div className="text-[9px] font-medium opacity-80">{tier.time}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Security Compliance Footer */}
          <div className="border-t border-border/60 pt-3 flex items-center justify-between text-[10px] text-muted-foreground">
            <div className="flex items-center gap-1.5">
              <Lock className="size-3 text-primary" />
              <span>TLS 1.3 • AES-256 GCM</span>
            </div>
            <div className="flex items-center gap-1">
              <Stethoscope className="size-3 text-muted-foreground" />
              <span>Clinical Decision Support Advisory</span>
            </div>
          </div>
        </div>

        {/* Bottom subtle message */}
        <p className="text-[11px] text-muted-foreground/75 font-medium">
          Protected health information handled under strict HIPAA & ABDM cryptographic guidelines.
        </p>
      </div>
    </div>
  );
}

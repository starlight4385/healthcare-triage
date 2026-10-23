'use client';

import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CircleDashed,
  CornerDownLeft,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { NovumIcon } from '@/components/ui/novum-logo';

export const INTAKE_FIELDS = [
  { id: 'chief_complaint', label: 'Chief Complaint' },
  { id: 'symptom_onset', label: 'Onset' },
  { id: 'symptom_duration', label: 'Duration' },
  { id: 'severity', label: 'Severity' },
  { id: 'prior_conditions', label: 'Prior Conditions' },
  { id: 'current_medications', label: 'Medications' },
  { id: 'allergies', label: 'Allergies' },
] as const;

export type IntakeFieldId = (typeof INTAKE_FIELDS)[number]['id'];

export interface ChatMessage {
  id: string;
  role: 'agent' | 'patient';
  text: string;
  audioBase64?: string | null;
  mimeType?: string;
  timestamp: string;
}

export interface VoiceIntakeAssistantProps {
  language: string;
  patientName?: string;
  onSyncData?: (data: {
    chiefComplaint: string;
    narrative: string;
    collected: Record<IntakeFieldId, string>;
  }) => void;
  extractedFromDocs?: Record<string, string>;
  initialNarrative?: string;
}

const GREETINGS_BY_LANG: Record<string, string> = {
  hi: 'नमस्ते! मैं नोवम वॉइस असिस्टेंट हूँ। आज आपको क्या समस्या या तकलीफ़ है, कृपया मुझे बताइए।',
  or: 'ନମସ୍କାର, ମୁଁ ଆପଣଙ୍କର ନୋଭମ୍ ସ୍ୱାସ୍ଥ୍ୟ ସହାୟକ। ଆଜି ଆପଣଙ୍କୁ କେଉଁ ସମସ୍ୟା ବା ଲକ୍ଷଣ ଅସୁବିଧାରେ ପକାଉଛି?',
  bn: 'নমস্কার, আমি আপনার নভাম স্বাস্থ্য সহকারী। আজ আপনার কি সমস্যা বা লক্ষণ হচ্ছে?',
  te: 'నమస్కారం, నేను మీ నోవమ్ హెల్త్‌కేర్ సహాయకుడిని। ఈ రోజు మీకు ఏ సమస్య లేదా లక్షణాలు ఉన్నాయి?',
  ta: 'வணக்கம், நான் உங்கள் நோவம் சுகாதார உதவியாளர்। இன்று உங்களுக்கு என்ன பிரச்சனை அல்லது அறிகுறிகள் உள்ளன?',
  en: 'Hello, I am your Novum healthcare intake assistant. What main problem or symptoms brought you in today?',
};

export function VoiceIntakeAssistant({
  language,
  patientName,
  onSyncData,
  extractedFromDocs,
  initialNarrative,
}: VoiceIntakeAssistantProps) {
  // Instant 0ms greeting display so user never waits for first voice prompt
  const initialGreetingText = GREETINGS_BY_LANG[language] || GREETINGS_BY_LANG.en;
  const [messages, setMessages] = React.useState<ChatMessage[]>([
    {
      id: 'agent-greeting-initial',
      role: 'agent',
      text: initialGreetingText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [collected, setCollected] = React.useState<Record<IntakeFieldId, string>>({
    chief_complaint: '',
    symptom_onset: '',
    symptom_duration: '',
    severity: '',
    prior_conditions: '',
    current_medications: '',
    allergies: '',
  });

  const [inputText, setInputText] = React.useState('');
  const [isRecording, setIsRecording] = React.useState(false);
  const [recordingSeconds, setRecordingSeconds] = React.useState(0);
  const [statusText, setStatusText] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [autoPlayAudio, setAutoPlayAudio] = React.useState(true);
  const [currentlyPlayingMsgId, setCurrentlyPlayingMsgId] = React.useState<string | null>(null);
  const [hasStarted, setHasStarted] = React.useState(false);

  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const audioChunksRef = React.useRef<Blob[]>([]);
  const recordingTimerRef = React.useRef<NodeJS.Timeout | null>(null);
  const activeAudioPlayerRef = React.useRef<HTMLAudioElement | null>(null);
  const chatEndRef = React.useRef<HTMLDivElement | null>(null);

  // Auto-scroll chat to latest message
  React.useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, statusText]);

  // Clean up recording timer and audio on unmount
  React.useEffect(() => {
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      if (activeAudioPlayerRef.current) {
        activeAudioPlayerRef.current.pause();
        activeAudioPlayerRef.current = null;
      }
    };
  }, []);

  // Seed with extracted documents if provided
  React.useEffect(() => {
    if (extractedFromDocs && Object.keys(extractedFromDocs).length > 0) {
      setCollected((prev) => {
        const next = { ...prev };
        for (const field of INTAKE_FIELDS) {
          if (!next[field.id] && extractedFromDocs[field.id]) {
            next[field.id] = extractedFromDocs[field.id];
          }
        }
        return next;
      });
    }
  }, [extractedFromDocs]);

  // Synchronize collected data back to parent wizard
  React.useEffect(() => {
    if (!onSyncData) return;

    const answeredEntries = Object.entries(collected).filter(([, v]) => Boolean(v?.trim()));
    if (answeredEntries.length === 0 && !initialNarrative) return;

    const chief = collected.chief_complaint || '';
    const structuredSummary = [
      chief ? `Chief Complaint: ${chief}` : '',
      collected.symptom_onset ? `Onset: ${collected.symptom_onset}` : '',
      collected.symptom_duration ? `Duration: ${collected.symptom_duration}` : '',
      collected.severity ? `Severity: ${collected.severity}` : '',
      collected.prior_conditions ? `Prior Conditions: ${collected.prior_conditions}` : '',
      collected.current_medications ? `Current Medications: ${collected.current_medications}` : '',
      collected.allergies ? `Allergies: ${collected.allergies}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const conversationTranscript = messages
      .map((m) => `${m.role === 'agent' ? 'Assistant' : 'Patient'}: ${m.text}`)
      .join('\n');

    const fullNarrative = [
      structuredSummary,
      conversationTranscript ? `\n--- Intake Voice Transcript ---\n${conversationTranscript}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    onSyncData({
      chiefComplaint: chief,
      narrative: fullNarrative || initialNarrative || '',
      collected,
    });
  }, [collected, messages, onSyncData, initialNarrative]);

  // Play audio helper
  const playAudio = React.useCallback(
    (audioBase64: string, msgId: string, mimeType = 'audio/wav') => {
      if (!audioBase64) return;

      if (activeAudioPlayerRef.current) {
        activeAudioPlayerRef.current.pause();
        activeAudioPlayerRef.current = null;
      }

      try {
        const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
        activeAudioPlayerRef.current = audio;
        setCurrentlyPlayingMsgId(msgId);

        audio.onended = () => {
          setCurrentlyPlayingMsgId(null);
          activeAudioPlayerRef.current = null;
        };

        audio.onerror = () => {
          setCurrentlyPlayingMsgId(null);
          activeAudioPlayerRef.current = null;
        };

        audio.play().catch(() => {
          setCurrentlyPlayingMsgId(null);
        });
      } catch (err) {
        console.error('Audio playback failed:', err);
      }
    },
    [],
  );

  const speakWithBrowserFallback = React.useCallback((text: string, lang = 'hi') => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang =
        lang === 'hi'
          ? 'hi-IN'
          : lang === 'bn'
          ? 'bn-IN'
          : lang === 'te'
          ? 'te-IN'
          : lang === 'ta'
          ? 'ta-IN'
          : 'en-US';
      utterance.rate = 1.0;
      window.speechSynthesis.speak(utterance);
    } catch (err) {
      console.warn('Browser TTS fallback:', err);
    }
  }, []);

  const stopAudio = React.useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (activeAudioPlayerRef.current) {
      activeAudioPlayerRef.current.pause();
      activeAudioPlayerRef.current = null;
    }
    setCurrentlyPlayingMsgId(null);
  }, []);

  // Start the conversational voice session
  const startSession = React.useCallback(async () => {
    setHasStarted(true);

    try {
      const res = await fetch('/api/ai/voice-intake-turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'start',
          language,
          collected,
          patientName,
          extractedFromDocs,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message || 'Failed to start voice assistant');
      }

      const data = json.data;
      const initialId = 'agent-greeting-initial';

      setMessages((prev) =>
        prev.map((m) =>
          m.id === initialId
            ? {
                ...m,
                text: data.agentText || m.text,
                audioBase64: data.audioBase64,
                mimeType: data.mimeType,
              }
            : m,
        ),
      );

      if (data.collected) {
        setCollected(data.collected);
      }

      if (autoPlayAudio && data.audioBase64) {
        playAudio(data.audioBase64, initialId, data.mimeType);
      }
    } catch (err: unknown) {
      console.warn('Voice assistant background audio load:', err);
    }
  }, [language, collected, patientName, extractedFromDocs, autoPlayAudio, playAudio]);

  // Execute one conversational turn
  const executeTurn = React.useCallback(
    async (text?: string, audioBlob?: Blob) => {
      if (!text && !audioBlob) return;

      setIsLoading(true);
      setStatusText(audioBlob ? 'Listening & processing symptoms…' : 'Analyzing response…');

      const userText = text || '';
      let pendingPatientId: string | null = null;

      if (userText) {
        pendingPatientId = `patient-${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          {
            id: pendingPatientId!,
            role: 'patient',
            text: userText,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
      }

      try {
        const formData = new FormData();
        formData.append('action', 'turn');
        formData.append('language', language);
        formData.append('collected', JSON.stringify(collected));
        formData.append(
          'history',
          JSON.stringify(
            messages.map((m) => ({
              role: m.role === 'agent' ? 'assistant' : 'user',
              content: m.text,
            })),
          ),
        );

        if (userText) {
          formData.append('text', userText);
        }

        if (audioBlob) {
          formData.append('audio', audioBlob, 'patient-voice.webm');
        }

        const res = await fetch('/api/ai/voice-intake-turn', {
          method: 'POST',
          body: formData,
        });

        const json = await res.json();
        if (!res.ok || !json.ok) {
          throw new Error(json.error?.message || 'Error communicating with assistant');
        }

        const data = json.data;

        // If audio was transcribed, update or add the patient message
        if (data.patientText && !userText) {
          setMessages((prev) => [
            ...prev,
            {
              id: `patient-${Date.now()}`,
              role: 'patient',
              text: data.patientText,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
        }

        if (data.collected) {
          setCollected(data.collected);
        }

        const agentMsgId = `agent-${Date.now()}`;
        const newAgentMsg: ChatMessage = {
          id: agentMsgId,
          role: 'agent',
          text: data.agentText,
          audioBase64: data.audioBase64,
          mimeType: data.mimeType,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };

        setMessages((prev) => [...prev, newAgentMsg]);

        if (autoPlayAudio) {
          if (data.audioBase64) {
            playAudio(data.audioBase64, agentMsgId, data.mimeType);
          } else if (data.agentText) {
            speakWithBrowserFallback(data.agentText, language);
          }
        }
      } catch (err: unknown) {
        console.error(err);
        setStatusText(
          err instanceof Error
            ? `Turn failed: ${err.message}`
            : 'Turn failed. Please try speaking again.',
        );
      } finally {
        setIsLoading(false);
        setStatusText(null);
      }
    },
    [language, collected, messages, autoPlayAudio, playAudio, speakWithBrowserFallback],
  );

  // Auto-start on mount if not yet started
  React.useEffect(() => {
    if (!hasStarted) {
      void startSession();
    }
  }, [hasStarted, startSession]);

  // Audio Recording (Hold-to-speak & click-to-speak)
  const startRecording = async () => {
    if (isRecording || isLoading) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        audioChunksRef.current = [];
        mediaRecorderRef.current = null;
        setIsRecording(false);
        setRecordingSeconds(0);
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }

        if (blob.size > 1000) {
          void executeTurn(undefined, blob);
        }
      };

      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);

      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      console.error('Microphone access denied:', err);
      setStatusText('Microphone permission is required to speak.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleSendText = () => {
    const trimmed = inputText.trim();
    if (!trimmed || isLoading) return;
    setInputText('');
    void executeTurn(trimmed);
  };

  const collectedCount = INTAKE_FIELDS.filter((f) => Boolean(collected[f.id]?.trim())).length;
  const isComplete = collectedCount === INTAKE_FIELDS.length;

  return (
    <div className="space-y-4 rounded-2xl border border-primary/20 bg-card p-4 shadow-sm md:p-6">
      {/* ------------------------------------------------ Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary shadow-xs">
            <NovumIcon className="size-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                AI Voice Intake Assistant
              </h3>
              <Badge variant="outline" className="border-primary/30 bg-primary/5 text-primary text-[11px] gap-1">
                <Sparkles className="size-3" />
                Gemini Aoede
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Speak or type your symptoms. The assistant extracts clinical details in real time.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setAutoPlayAudio((prev) => {
                if (prev) stopAudio();
                return !prev;
              });
            }}
            title={autoPlayAudio ? 'Mute AI voice' : 'Enable AI voice'}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            {autoPlayAudio ? (
              <>
                <Volume2 className="size-4 text-primary" />
                <span className="hidden sm:inline">Voice On</span>
              </>
            ) : (
              <>
                <VolumeX className="size-4" />
                <span className="hidden sm:inline">Muted</span>
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void startSession()}
            disabled={isLoading || isRecording}
            className="text-xs gap-1.5"
          >
            <RotateCcw className="size-3.5" />
            Restart
          </Button>
        </div>
      </div>

      {/* --------------------------------------- Missing & Collected Field Badges */}
      <div className="space-y-2 rounded-xl bg-muted/40 p-3">
        <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="font-semibold text-foreground">Clinical Intake Fields</span>
            <span>({collectedCount} of {INTAKE_FIELDS.length} collected)</span>
          </span>
          {isComplete ? (
            <span className="flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="size-3.5" />
              All fields collected
            </span>
          ) : (
            <span className="text-[11px] text-amber-600 dark:text-amber-400">
              {INTAKE_FIELDS.length - collectedCount} pending
            </span>
          )}
        </div>

        {/* Progress bar */}
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-border/60">
          <div
            className="h-full bg-emerald-500 transition-all duration-500 ease-out"
            style={{ width: `${(collectedCount / INTAKE_FIELDS.length) * 100}%` }}
          />
        </div>

        {/* Pills row */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {INTAKE_FIELDS.map((field) => {
            const val = collected[field.id];
            const isFilled = Boolean(val && val.trim().length > 0);

            return (
              <span
                key={field.id}
                title={isFilled ? `${field.label}: ${val}` : `${field.label}: Missing`}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors',
                  isFilled
                    ? 'bg-emerald-100/90 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-100/80 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300/90',
                )}
              >
                {isFilled ? (
                  <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <CircleDashed className="size-3 text-amber-500 dark:text-amber-400" />
                )}
                {field.label}
              </span>
            );
          })}
        </div>
      </div>

      {/* ------------------------------------------------ Chat History Box */}
      <div className="flex min-h-[220px] max-h-[360px] flex-col gap-3 overflow-y-auto rounded-xl border border-border/60 bg-background/50 p-3.5">
        {messages.map((msg) => {
          const isAgent = msg.role === 'agent';
          const isPlayingThis = currentlyPlayingMsgId === msg.id;

          return (
            <div
              key={msg.id}
              className={cn(
                'flex flex-col gap-1 max-w-[88%]',
                isAgent ? 'self-start' : 'self-end items-end',
              )}
            >
              <div
                className={cn(
                  'rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-2xs',
                  isAgent
                    ? 'bg-primary/10 text-foreground rounded-tl-xs border border-primary/20'
                    : 'bg-primary text-primary-foreground rounded-tr-xs',
                )}
              >
                <p className="whitespace-pre-wrap">{msg.text}</p>

                {isAgent ? (
                  <div className="mt-2 flex items-center gap-2 border-t border-primary/20 pt-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 gap-1 px-2 text-[11px] font-medium text-primary hover:bg-primary/20"
                      onClick={() => {
                        if (isPlayingThis) {
                          stopAudio();
                        } else if (msg.audioBase64) {
                          playAudio(msg.audioBase64, msg.id, msg.mimeType);
                        } else {
                          speakWithBrowserFallback(msg.text, language);
                        }
                      }}
                    >
                      {isPlayingThis ? (
                        <>
                          <Pause className="size-3" />
                          <span>Pause Voice</span>
                        </>
                      ) : (
                        <>
                          <Play className="size-3" />
                          <span>{msg.audioBase64 ? 'Replay Gemini Voice' : 'Play Voice'}</span>
                        </>
                      )}
                    </Button>

                    {isPlayingThis ? (
                      <span className="flex items-center gap-1 text-[11px] text-primary">
                        <span className="size-1.5 animate-ping rounded-full bg-primary" />
                        Speaking…
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <span className="text-[10px] text-muted-foreground px-1">{msg.timestamp}</span>
            </div>
          );
        })}

        {isLoading ? (
          <div className="self-start rounded-2xl rounded-tl-xs border border-primary/20 bg-primary/10 px-4 py-2.5 text-xs text-muted-foreground flex items-center gap-2">
            <Loader2 className="size-3.5 animate-spin text-primary" />
            <span>{statusText || 'Gemini Assistant is listening and thinking…'}</span>
          </div>
        ) : null}

        <div ref={chatEndRef} />
      </div>

      {/* ------------------------------------------------ Interaction Controls */}
      <div className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {/* Dual Hold-to-Speak / Click-to-Speak Mic Button */}
          <Button
            type="button"
            size="lg"
            variant={isRecording ? 'destructive' : 'default'}
            className={cn(
              'relative h-11 flex-1 gap-2 text-sm font-semibold transition-all select-none',
              isRecording
                ? 'bg-rose-600 text-white hover:bg-rose-700 animate-pulse'
                : 'bg-primary text-primary-foreground hover:bg-primary/90',
            )}
            onMouseDown={startRecording}
            onMouseUp={stopRecording}
            onTouchStart={(e) => {
              e.preventDefault();
              void startRecording();
            }}
            onTouchEnd={(e) => {
              e.preventDefault();
              stopRecording();
            }}
            disabled={isLoading}
          >
            {isRecording ? (
              <>
                <Square className="size-4 animate-bounce" />
                <span>Recording ({recordingSeconds}s)… Release to send</span>
              </>
            ) : (
              <>
                <Mic className="size-4" />
                <span>Hold to speak (or click to talk)</span>
              </>
            )}
          </Button>

          {/* Toggle Click-to-Record for non-touch / click users */}
          {isRecording ? (
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-11 sm:w-auto"
              onClick={stopRecording}
            >
              Stop &amp; Send
            </Button>
          ) : null}
        </div>

        {/* Text Input Row */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSendText();
                }
              }}
              placeholder="Or type your reply here…"
              disabled={isLoading || isRecording}
              className="w-full rounded-xl border border-input bg-background px-3.5 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary disabled:opacity-50"
            />
          </div>
          <Button
            type="button"
            size="sm"
            onClick={handleSendText}
            disabled={!inputText.trim() || isLoading || isRecording}
            className="h-9 px-3.5 gap-1.5"
          >
            <Send className="size-3.5" />
            <span className="hidden sm:inline">Send</span>
          </Button>
        </div>

        {statusText ? (
          <p className="text-center text-xs text-muted-foreground animate-pulse">{statusText}</p>
        ) : null}
      </div>
    </div>
  );
}

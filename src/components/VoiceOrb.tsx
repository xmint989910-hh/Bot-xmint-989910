import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { triggerHaptic } from '../utils/theme';

interface VoiceOrbProps {
  disabled?: boolean;
  isTranscribing?: boolean;
  onAudioCaptured: (blob: Blob, mimeType: string) => void;
  onError: (message: string) => void;
  onRecordingChange?: (recording: boolean, level: number, seconds: number) => void;
}

export const VoiceOrb: React.FC<VoiceOrbProps> = ({
  disabled = false,
  isTranscribing = false,
  onAudioCaptured,
  onError,
  onRecordingChange,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [level, setLevel] = useState(0);
  const [seconds, setSeconds] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const secondsRef = useRef(0);

  const cleanupAudio = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanupAudio();
    };
  }, []);

  const stopRecording = () => {
    triggerHaptic('light');
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
    setLevel(0);
    onRecordingChange?.(false, 0, 0);
  };

  const startRecording = async () => {
    if (disabled || isTranscribing) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onError('Browser ini tidak mendukung perekaman mikrofon.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const preferredType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';

      const recorder = preferredType
        ? new MediaRecorder(stream, { mimeType: preferredType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        cleanupAudio();
        setSeconds(0);
        secondsRef.current = 0;
        if (blob.size > 0) {
          onAudioCaptured(blob, mime);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      triggerHaptic('medium');
      setIsRecording(true);
      setSeconds(0);
      secondsRef.current = 0;

      timerRef.current = window.setInterval(() => {
        secondsRef.current += 1;
        setSeconds(secondsRef.current);
      }, 1000);

      // Web Audio live analyser for fluid orb scaling
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          let lastEmit = 0;

          const sample = (now: number) => {
            if (!audioCtxRef.current) return;
            if (now - lastEmit >= 45) {
              lastEmit = now;
              analyser.getByteTimeDomainData(data);
              let sum = 0;
              for (let i = 0; i < data.length; i++) {
                const v = (data[i] - 128) / 128;
                sum += v * v;
              }
              const rms = Math.sqrt(sum / data.length);
              const normalized = Math.min(1, rms * 4.2);
              setLevel(normalized);
              onRecordingChange?.(true, normalized, secondsRef.current);
            }
            rafRef.current = requestAnimationFrame(sample);
          };
          rafRef.current = requestAnimationFrame(sample);
        } catch {
          onRecordingChange?.(true, 0.25, 0);
        }
      } else {
        onRecordingChange?.(true, 0.25, 0);
      }
    } catch {
      cleanupAudio();
      onError('Izin mikrofon ditolak atau tidak tersedia.');
    }
  };

  const haloScale = isRecording ? 1 + level * 0.45 : 1;

  return (
    <button
      type="button"
      onClick={isRecording ? stopRecording : startRecording}
      disabled={disabled || isTranscribing}
      aria-label={isRecording ? `Hentikan rekaman suara (${seconds} detik)` : 'Rekam pesan suara'}
      title={isRecording ? `Hentikan rekaman (${seconds} dtk)` : 'Rekam pesan suara (Whisper)'}
      className={`tap-spring relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-45 ${
        isRecording
          ? 'bg-rose-500 text-white shadow-lg shadow-rose-500/30'
          : 'text-[var(--ink-muted)] hover:bg-[var(--glass-inset)] hover:text-[var(--ink)]'
      }`}
    >
      {isRecording && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full bg-rose-500/30 transition-transform duration-75"
            style={{ transform: `scale(${haloScale})` }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-1.5 rounded-full border border-rose-400/50 transition-transform duration-100"
            style={{ transform: `scale(${1 + level * 0.65})`, opacity: 0.35 + level * 0.5 }}
          />
        </>
      )}
      <span className="relative z-10 flex items-center justify-center">
        {isRecording ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-4.5 w-4.5" />}
      </span>
    </button>
  );
};

"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { recordingToWav, MAX_RECORDING_SECONDS } from "@/lib/recording-audio";
import { transcribeRecording } from "@/services/marketplace-api";
import { useLocale } from "@/context/locale-context";

export type VoiceLanguage = "en" | "ur" | "sd" | "ps";
type Phase = "idle" | "requesting" | "recording" | "processing" | "ready" | "transcribing" | "review";

export function VoiceSearchDialog({ onClose, onUseTranscript, contextQuery = "" }: {
  onClose: () => void;
  onUseTranscript: (text: string, language: VoiceLanguage, recording: File | null) => void;
  contextQuery?: string;
}) {
  const { locale, t } = useLocale();
  const [phase, setPhase] = useState<Phase>("idle");
  const [language, setLanguage] = useState<VoiceLanguage>(locale === "ps" && process.env.NEXT_PUBLIC_EXPERIMENTAL_PASHTO !== "1" ? "en" : locale);
  const [seconds, setSeconds] = useState(0);
  const [transcriptionSeconds, setTranscriptionSeconds] = useState(0);
  const [error, setError] = useState("");
  const [recording, setRecording] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [transcript, setTranscript] = useState("");
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const mounted = useRef(true);
  const attempt = useRef(0);
  const firstControl = useRef<HTMLSelectElement>(null);
  const startRef = useRef<() => void>(() => {});
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    mounted.current = true;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    firstControl.current?.focus();
    const dismiss = (event: KeyboardEvent) => { if (event.key === "Escape") closeRef.current(); };
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("keydown", dismiss);
      document.body.style.overflow = previousOverflow;
      mounted.current = false;
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach(track => track.stop());
      previousFocus?.focus();
    };
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => startRef.current(), 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!recording) { setPreview(""); return; }
    const url = URL.createObjectURL(recording);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [recording]);
  useEffect(() => {
    if (phase !== "recording") return;
    const started = Date.now();
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      setSeconds(Math.min(elapsed, MAX_RECORDING_SECONDS));
      if (elapsed >= MAX_RECORDING_SECONDS && recorder.current?.state === "recording") recorder.current.stop();
    }, 200);
    return () => clearInterval(timer);
  }, [phase]);
  useEffect(() => {
    if (phase !== "transcribing") return;
    const started = Date.now();
    const timer = window.setInterval(() => setTranscriptionSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Live recording is unavailable in this browser. Use HTTPS or localhost, or type your search.");
      return;
    }
    const epoch = ++attempt.current;
    setError(""); setSeconds(0); setTranscriptionSeconds(0); setTranscript(""); setRecording(null); setPhase("requesting");
    try {
      const activeStream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      if (!mounted.current || epoch !== attempt.current) { activeStream.getTracks().forEach(track => track.stop()); return; }
      stream.current = activeStream;
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find(type => MediaRecorder.isTypeSupported(type));
      const activeRecorder = new MediaRecorder(activeStream, mimeType ? { mimeType } : undefined);
      recorder.current = activeRecorder;
      const chunks: Blob[] = [];
      activeRecorder.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data);
      };
      activeRecorder.onerror = () => {
        attempt.current++;
        activeStream.getTracks().forEach(track => track.stop());
        if (mounted.current) { setPhase("idle"); setError("Recording failed. Check your microphone and try again."); }
      };
      activeRecorder.onstop = async () => {
        activeStream.getTracks().forEach(track => track.stop());
        if (!mounted.current || epoch !== attempt.current) return;
        setPhase("processing");
        try {
          const wav = await recordingToWav(new Blob(chunks, { type: activeRecorder.mimeType }));
          if (mounted.current && epoch === attempt.current) {
            setRecording(wav); setTranscriptionSeconds(0); setPhase("transcribing");
            try {
              const result = await transcribeRecording(wav, language);
              if (mounted.current && epoch === attempt.current) { setTranscript(result.text); setError(""); setPhase("review"); }
            } catch (reason) {
              if (mounted.current && epoch === attempt.current) { setError(reason instanceof Error ? reason.message : "Transcription is unavailable. Retry or type your search."); setPhase("ready"); }
            }
          }
        } catch (reason) {
          if (mounted.current && epoch === attempt.current) { setError(reason instanceof Error ? reason.message : "This recording could not be read. Please try again."); setPhase("idle"); }
        }
      };
      activeRecorder.start(); setPhase("recording");
    } catch (reason) {
      stream.current?.getTracks().forEach(track => track.stop());
      if (!mounted.current || epoch !== attempt.current) return;
      const name = reason instanceof Error ? reason.name : "";
      setError(name === "NotAllowedError" ? "Microphone permission was denied. Allow microphone access in your browser, or type your search."
        : name === "NotFoundError" ? "No microphone was found. Connect one and try again, or type your search."
          : "The microphone could not start. Close other apps using it and try again.");
      setPhase("idle");
    }
  }
  startRef.current = () => { void start(); };
  async function transcribe() {
    if (!recording || phase === "transcribing") return;
    const epoch = attempt.current;
    setPhase("transcribing"); setTranscriptionSeconds(0); setError("");
    try {
      const result = await transcribeRecording(recording, language);
      if (mounted.current && epoch === attempt.current) { setTranscript(result.text); setPhase("review"); }
    } catch (reason) {
      if (mounted.current && epoch === attempt.current) {
        setPhase("ready"); setError(reason instanceof Error ? reason.message : "Transcription is unavailable. Retry or type your search.");
      }
    }
  }
  const locked = phase === "recording" || phase === "processing" || phase === "requesting" || phase === "transcribing";
  const combinedLength = [contextQuery.trim(), transcript.trim()].filter(Boolean).join(" ").length;
  return createPortal(<div className="backdrop" onMouseDown={onClose}>
    <section className="modal voice-recording" role="dialog" aria-modal="true" aria-labelledby="voice-dialog-title"
      onMouseDown={event => event.stopPropagation()} onKeyDown={event => {
        if (event.key === "Escape") { event.stopPropagation(); onClose(); }
        if (event.key === "Tab") {
          const controls = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled),select:not(:disabled),textarea,audio[controls]")];
          const first = controls[0], last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
      <button className="x" type="button" onClick={onClose} aria-label={t("closeVoice")}>×</button>
      <p className="eyebrow">{t("voiceSearch")}</p><h2 id="voice-dialog-title">{t("speakSearch")}</h2>
      <p>{t("voiceIntro")}</p>
      <label className="voice-language">{t("spokenLanguage")}<select aria-label={t("spokenLanguage")} ref={firstControl} value={language} disabled={phase === "requesting" || phase === "processing" || phase === "transcribing"} onChange={event => {
        if (phase === "recording") {
          attempt.current++; recorder.current?.stop(); stream.current?.getTracks().forEach(track => track.stop());
          setPhase("idle"); setError("Language changed. Start recording again.");
        } else if (recording) setPhase("ready");
        setLanguage(event.target.value as VoiceLanguage); setTranscript("");
      }}><option value="ur">Urdu</option><option value="sd">Sindhi</option><option value="en">English</option><option value="ps" disabled={process.env.NEXT_PUBLIC_EXPERIMENTAL_PASHTO !== "1"}>Pashto — experimental</option></select></label>
      {language === "ps" && <p>Experimental Pashto transcription may take longer and has not been validated for production. Your recording is transcribed after you stop.</p>}
      <p role="status" aria-live="polite">{phase === "recording" ? `${t("recording")}: ${seconds}s / ${MAX_RECORDING_SECONDS}s`
        : phase === "requesting" ? t("waitingMicrophone") : phase === "processing" ? t("preparing")
          : phase === "transcribing" ? (transcriptionSeconds ? t("transcribingTime", { seconds: transcriptionSeconds }) : t("transcribing")) : recording ? t("recordingReady") : t("microphoneOff")}</p>
      {phase === "transcribing" && <div className="voice-processing-indicator" role="progressbar" aria-label={t("transcribing")} />}
      {preview && <audio controls src={preview} aria-label="Recording preview" />}
      <div className="voice-actions">
        {phase === "recording" ? <button className="primary" type="button" onClick={() => recorder.current?.stop()}>{t("stopRecording")}</button>
          : <button className="primary" type="button" disabled={locked} onClick={() => void start()}>{recording ? t("recordAgain") : t("startRecording")}</button>}
        {recording && <button type="button" disabled={locked} onClick={() => void transcribe()}>{t("transcribeRecording")}</button>}
      </div>
      <label className="voice-transcript">{t("reviewTranscript")}<textarea aria-label={t("reviewTranscript")} dir="auto" value={transcript} readOnly={locked} maxLength={200} rows={3} placeholder={t("transcriptPlaceholder")} onChange={event => setTranscript(event.target.value)} /></label>
      {combinedLength > 200 && <p role="alert" className="error-state">Your typed text and transcript exceed 200 characters. Shorten the transcript before continuing.</p>}
      {(phase === "review" || error) && <button className="primary wide" type="button" disabled={!transcript.trim() || combinedLength > 200 || locked} onClick={() => onUseTranscript(transcript.trim(), language, recording)}>{t("useTranscript")}</button>}
      {error && <p className="error-state" role="alert">{error}</p>}
      <button className="voice-cancel" type="button" onClick={onClose}>{t("cancelVoice")}</button>
      <small>{t("voicePrivacy")}</small>
    </section>
  </div>, document.body);
}

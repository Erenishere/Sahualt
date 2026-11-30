const SAMPLE_RATE = 16_000;
export const MAX_RECORDING_SECONDS = 30;

/** Match the speech service's mono PCM16 WAV contract across browser recording formats. */
export async function recordingToWav(blob: Blob): Promise<File> {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    if (decoded.duration < 0.25) throw new Error("Record at least a short phrase before stopping.");
    const frames = Math.min(Math.round(decoded.duration * SAMPLE_RATE), MAX_RECORDING_SECONDS * SAMPLE_RATE);
    const renderer = new OfflineAudioContext(1, frames, SAMPLE_RATE);
    const source = renderer.createBufferSource();
    source.buffer = decoded;
    source.connect(renderer.destination);
    source.start();
    const mono = (await renderer.startRendering()).getChannelData(0);
    if (!mono.some(value => Math.abs(value) > 0.001)) throw new Error("No audio was detected. Check your microphone and try again.");
    const buffer = new ArrayBuffer(44 + mono.length * 2);
    const view = new DataView(buffer);
    const text = (offset: number, value: string) => {
      for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
    };
    text(0, "RIFF"); view.setUint32(4, buffer.byteLength - 8, true); text(8, "WAVE");
    text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, SAMPLE_RATE, true);
    view.setUint32(28, SAMPLE_RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    text(36, "data"); view.setUint32(40, mono.length * 2, true);
    for (let i = 0; i < mono.length; i++) {
      const sample = Math.max(-1, Math.min(1, mono[i]));
      view.setInt16(44 + i * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
    }
    return new File([buffer], "voice-recording.wav", { type: "audio/wav" });
  } finally {
    await context.close();
  }
}

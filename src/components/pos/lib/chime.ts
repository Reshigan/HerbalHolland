// A short two-note chime for a new online order (WebAudio: no sound file to cache). Silent when the browser has no
// audio or hasn't been touched yet; the toast and the lock-screen count still show.
let ctx: AudioContext | null = null;

export function chime() {
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
    const t = ctx.currentTime;
    [880, 1175].forEach((hz, i) => {
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.25, t + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.18 + 0.3);
      osc.connect(gain).connect(ctx!.destination);
      osc.start(t + i * 0.18);
      osc.stop(t + i * 0.18 + 0.3);
    });
  } catch {
    /* no audio on this device */
  }
}

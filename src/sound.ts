let ctx: AudioContext | undefined;
export function tap(enabled: boolean) {
  if (!enabled) return;
  try {
    ctx ??= new AudioContext();
    void ctx
      .resume()
      .then(() => {
        if (!ctx) return;
        for (const [i, frequency] of [739.99, 1108.73].entries()) {
          const tone = ctx.createOscillator(),
            gain = ctx.createGain();
          const start = ctx.currentTime + i * 0.03;
          tone.type = "sine";
          tone.frequency.value = frequency;
          gain.gain.setValueAtTime(0.033 / (i + 1), start);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
          tone.connect(gain);
          gain.connect(ctx.destination);
          tone.start(start);
          tone.stop(start + 0.19);
        }
      })
      .catch(() => {});
  } catch {
    /* Audio availability is optional. */
  }
}

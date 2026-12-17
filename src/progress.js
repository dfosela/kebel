// While an AI answers (10-30 s), a silent terminal looks hung. In a terminal this keeps
// one line alive with the seconds spent; without one (an AI runs kb) there is nothing
// to redraw, so it writes the label once.
const ERASE_LINE = '\r\x1b[K';

export function createProgress({
  write,
  isInteractive,
  intervalMs = 1000,
  clock = Date.now,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}) {
  return async (label, task) => {
    if (!isInteractive) {
      write(`${label}...\n`);
      return task();
    }
    const started = clock();
    const seconds = () => Math.floor((clock() - started) / 1000);
    const draw = (status) => write(`${ERASE_LINE}${label}… ${status}`);
    draw(`${seconds()} s`);
    const timer = setIntervalFn(() => draw(`${seconds()} s`), intervalMs);
    try {
      const result = await task();
      clearIntervalFn(timer);
      draw(`listo (${seconds()} s)\n`);
      return result;
    } catch (error) {
      clearIntervalFn(timer);
      draw(`falló (${seconds()} s)\n`);
      throw error;
    }
  };
}

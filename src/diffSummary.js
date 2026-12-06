import { runProvider } from './providerArgs.js';
import { buildSummaryPrompt } from './summaryPrompt.js';

export async function summarizeDiff({ runCapture, cwd = process.cwd(), provider, diff }) {
  const answer = await runProvider({ runCapture, provider, prompt: buildSummaryPrompt(diff), cwd });
  return answer.trim();
}

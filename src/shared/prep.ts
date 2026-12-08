import type { InterviewPrep } from './schemas';
/** Plain-text form of an interview preparation (for the Copy buttons). */
export function prepText(p: InterviewPrep): string {
  return `What to pay attention to\n${p.attentionPoints.map((x) => `- ${x}`).join('\n')}\n\nHow to prepare\n${p.preparationTips.map((x) => `- ${x}`).join('\n')}\n\nKeywords\n${p.keywords.join(', ')}`;
}

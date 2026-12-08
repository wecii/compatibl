import type { JobStatus } from '../shared/messages';
import type { Settings } from '../shared/settings';

export type AutoImproveSkip = { reason: string; /** show the reason to the user (a config problem or a surprising skip) instead of staying quiet */ notify: boolean };

/**
 * Why auto "Improve CV" does NOT run for this status (null = it runs). It applies only to a freshly computed result with a real
 * score at or below the threshold, never to jobs flagged not compatible. Skips caused by a missing prerequisite are `notify`
 * so they never fail silently.
 */
export function autoImproveSkip(settings: Pick<Settings, 'autoImproveCv' | 'autoImproveCvMaxScore' | 'acknowledgedPrivacy'>, status: JobStatus, baseCv: string): AutoImproveSkip | null {
  if (!settings.autoImproveCv) return { reason: 'Auto Improve CV is off.', notify: false };
  if (status.state !== 'done' || status.cached) return { reason: 'Not a fresh analysis result.', notify: false };
  const score = status.result.overallScore;
  if (score != null && score > settings.autoImproveCvMaxScore) return { reason: `Score ${score} is above the auto-improve threshold (${settings.autoImproveCvMaxScore}).`, notify: false };
  if (!settings.acknowledgedPrivacy) return { reason: 'Auto Improve CV skipped: acknowledge the privacy notice in the extension settings first (your CV is passed to your AI CLI).', notify: true };
  if (!baseCv.trim()) return { reason: 'Auto Improve CV skipped: add your base CV in the extension settings (Documents) first.', notify: true };
  if (status.flags.notCompatible) return { reason: 'Auto Improve CV skipped: this job is flagged as not compatible.', notify: true };
  if (score == null) return { reason: 'Auto Improve CV skipped: the job has no score (not enough information to rate it).', notify: true };
  return null;
}

export function shouldAutoImprove(settings: Pick<Settings, 'autoImproveCv' | 'autoImproveCvMaxScore' | 'acknowledgedPrivacy'>, status: JobStatus, baseCv: string): boolean {
  return autoImproveSkip(settings, status, baseCv) === null;
}

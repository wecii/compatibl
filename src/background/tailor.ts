import type { TailorDoc, TailorOutcome } from '../shared/messages';
import type { InterviewPrep, JobMatchResult, TailorContext } from '../shared/schemas';
import { activeModel } from '../shared/settings';
import { HostError, type NativeClient } from './native';
import * as store from './store';
import { saveRecruiterMessage } from './recruiter-messages';
import { saveInterviewPrep } from './interview-prep';

/** What the (deterministic + AI) analysis already established, reduced to what the document prompts need. */
export function tailorContext(result: JobMatchResult): TailorContext {
  const cut = (s: string) => s.slice(0, 400);
  return {
    matched: result.outcomes.filter((o) => o.status === 'match').map((o) => ({ requirement: cut(o.text), evidence: cut(o.evidence ?? '') })),
    partial: result.outcomes.filter((o) => o.status === 'partial').map((o) => ({ requirement: cut(o.text), evidence: cut(o.evidence ?? '') })),
    gaps: result.missingRequirements.map(cut),
    unknown: result.insufficientInfo.map(cut),
    improvements: (result.improvements ?? []).map(cut),
    strengths: result.strengths.map(cut),
  };
}

/** Draft the recruiter outreach message for a job the user has applied to. The text is only returned, never sent anywhere. */
export async function recruiterMessage(native: NativeClient, key: string, note?: string): Promise<string> {
  const [settings, prof, docs] = await Promise.all([store.getSettings(), store.getProfile(), store.getDocs()]);
  if (!settings.acknowledgedPrivacy) throw new HostError('BAD_REQUEST', 'Acknowledge the privacy notice in the extension settings first: your CV is passed to your AI CLI.');
  if (!prof) throw new HostError('BAD_REQUEST', 'Create your profile in the extension settings first.');
  if (!docs.baseCv.trim()) throw new HostError('BAD_REQUEST', 'Add your base CV in the extension settings (Documents) first.');
  const x = await store.getLatestResolved(key, settings, prof);
  if (!x) throw new HostError('BAD_REQUEST', 'Analyze this job first.');
  const r = await native.request<'recruiterMessage'>({ type: 'recruiterMessage', note: note?.trim() || undefined, provider: settings.provider, model: activeModel(settings), job: x.job, profile: prof.profile, context: tailorContext(x.result), docs }, 120_000);
  const text = r.result.message.trim();
  await saveRecruiterMessage(key, text, prof.version);
  return text;
}

/** Interview preparation (things to watch, preparation tips, keywords) for a job the user has applied to. Saved locally and returned. */
export async function interviewPrep(native: NativeClient, key: string): Promise<InterviewPrep> {
  const [settings, prof, docs] = await Promise.all([store.getSettings(), store.getProfile(), store.getDocs()]);
  if (!settings.acknowledgedPrivacy) throw new HostError('BAD_REQUEST', 'Acknowledge the privacy notice in the extension settings first: your CV is passed to your AI CLI.');
  if (!prof) throw new HostError('BAD_REQUEST', 'Create your profile in the extension settings first.');
  if (!docs.baseCv.trim()) throw new HostError('BAD_REQUEST', 'Add your base CV in the extension settings (Documents) first.');
  const x = await store.getLatestResolved(key, settings, prof);
  if (!x) throw new HostError('BAD_REQUEST', 'Analyze this job first.');
  const r = await native.request<'interviewPrep'>({ type: 'interviewPrep', provider: settings.provider, model: activeModel(settings), job: x.job, profile: prof.profile, context: tailorContext(x.result), docs }, 120_000);
  await saveInterviewPrep(key, r.result, prof.version);
  return r.result;
}

/** Generate a job-specific CV / cover letter for an already analyzed job; the host writes the files. */
export async function tailorDocument(native: NativeClient, key: string, doc: TailorDoc): Promise<TailorOutcome> {
  const [settings, prof, docs] = await Promise.all([store.getSettings(), store.getProfile(), store.getDocs()]);
  if (!settings.acknowledgedPrivacy) throw new HostError('BAD_REQUEST', 'Acknowledge the privacy notice in the extension settings first: your CV is passed to your AI CLI.');
  if (!prof) throw new HostError('BAD_REQUEST', 'Create your profile in the extension settings first.');
  if (!docs.baseCv.trim()) throw new HostError('BAD_REQUEST', 'Add your base CV in the extension settings (Documents) first.');
  if (doc === 'coverLetter' && !docs.coverLetterTemplate.trim()) throw new HostError('BAD_REQUEST', 'Add your cover letter template in the extension settings (Documents) first.');
  const x = await store.getLatestResolved(key, settings, prof) ;
  if (!x) throw new HostError('BAD_REQUEST', 'Analyze this job first.');
  const base = { provider: settings.provider, model: activeModel(settings), job: x.job, profile: prof.profile, context: tailorContext(x.result), docs };
  const TIMEOUT = 300_000;
  if (doc === 'cv') {
    const r = await native.request<'tailorCv'>({ type: 'tailorCv', ...base }, TIMEOUT);
    return { doc, dir: r.saved.dir, files: r.saved.files, pages: r.saved.pages, pdfError: r.saved.pdfError, changes: r.result.changes, highlights: [], notClaimed: r.result.notClaimed };
  }
  const r = await native.request<'tailorCoverLetter'>({ type: 'tailorCoverLetter', ...base }, TIMEOUT);
  return { doc, dir: r.saved.dir, files: r.saved.files, pages: r.saved.pages, pdfError: r.saved.pdfError, changes: [], highlights: r.result.highlights.map((h) => h.point), notClaimed: r.result.notClaimed };
}

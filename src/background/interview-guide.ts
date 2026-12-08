import { activeModel } from '../shared/settings';
import { HostError, type NativeClient } from './native';
import * as store from './store';
import { tailorContext } from './tailor';
import { getGuideRecords, setGuideRecord as setRecord, type GuideRecord } from './guide-records';
import { STAGE_LABEL, type AppStage } from '../shared/stages';

const running = new Set<string>();

/** Builds the interview preparation PDF (host writes it to <output>/Get-Ready/) and records the outcome; never throws. */
export async function generateInterviewGuide(native: NativeClient, key: string, stage: AppStage = 'invited', interviewer?: string): Promise<GuideRecord> {
  const prof = await store.getProfile(); const profileId = prof?.version ?? 'default'; const runKey = `${profileId}::${key}`;
  if (running.has(runKey)) return (await getGuideRecords(profileId))[key] ?? { state: 'running', at: new Date().toISOString() };
  running.add(runKey);
  await setRecord(key, { state: 'running', at: new Date().toISOString() }, profileId);
  void chrome.action.setBadgeText({ text: '…' });
  let rec: GuideRecord;
  try {
    const [settings, docs] = await Promise.all([store.getSettings(), store.getDocs()]);
    if (!settings.acknowledgedPrivacy) throw new HostError('BAD_REQUEST', 'Acknowledge the privacy notice in the extension settings first: your CV is passed to your AI CLI.');
    if (!prof) throw new HostError('BAD_REQUEST', 'Create your profile in the extension settings first.');
    if (!docs.baseCv.trim()) throw new HostError('BAD_REQUEST', 'Add your base CV in the extension settings (Documents) first.');
    const x = await store.getLatestResolved(key, settings, prof);
    if (!x) throw new HostError('BAD_REQUEST', 'Analyze this job first.');
    const r = await native.request<'interviewGuide'>({ type: 'interviewGuide', provider: settings.provider, model: activeModel(settings), job: x.job, profile: prof.profile, context: tailorContext(x.result), docs, stage: STAGE_LABEL[stage], interviewer: interviewer?.trim().slice(0, 100) || 'Recruiter' }, 400_000);
    rec = r.saved.pdfError || !r.saved.files[0]
      ? { state: 'error', at: new Date().toISOString(), message: r.saved.pdfError ?? 'No PDF was written.' }
      : { state: 'done', at: new Date().toISOString(), file: r.saved.files[0] };
  } catch (e) {
    rec = { state: 'error', at: new Date().toISOString(), message: (e as Error).message ?? String(e) };
    console.warn(`[interview-guide] ${key}: ${rec.message}`);
  } finally { running.delete(runKey); }
  await setRecord(key, rec, profileId);
  void chrome.action.setBadgeText({ text: rec.state === 'done' ? '✓' : '!' });
  return rec;
}

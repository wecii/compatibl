import type { UserProfile } from '../shared/schemas';
import { ChipInput, NumberField, TextField } from './components';

const WORK_MODELS = ['remote', 'hybrid', 'onsite'] as const;

function WorkModelPicker({ legend, value, onChange }: { legend: string; value: string[]; onChange: (v: ('remote' | 'hybrid' | 'onsite')[]) => void }) {
  return (
    <fieldset style={{ border: 'none', padding: 0, margin: '10px 0' }}>
      <legend style={{ fontWeight: 600 }}>{legend}</legend>
      {WORK_MODELS.map((m) => (
        <label className="inline" key={m}>
          <input type="checkbox" checked={value.includes(m)} onChange={(e) => onChange(WORK_MODELS.filter((x) => (x === m ? e.target.checked : value.includes(x))))} /> {m}
        </label>
      ))}
    </fieldset>
  );
}

export function ProfileForm({ profile, onChange }: { profile: UserProfile; onChange: (p: UserProfile) => void }) {
  const set = <K extends keyof UserProfile>(k: K, v: UserProfile[K]) => onChange({ ...profile, [k]: v });
  const hc = profile.hardConstraints;
  const setHc = (patch: Partial<typeof hc>) => set('hardConstraints', { ...hc, ...patch });
  return (
    <div>
      <div className="grid">
        <TextField label="Current role" value={profile.currentRole} onChange={(v) => set('currentRole', v)} />
        <NumberField label="Years of experience" value={profile.yearsExperience} min={0} step={0.5} onChange={(v) => set('yearsExperience', v)} />
        <TextField label="Seniority" value={profile.seniority} onChange={(v) => set('seniority', v)} />
      </div>
      <TextField label="Professional summary" multiline value={profile.summary} onChange={(v) => set('summary', v)} />
      <ChipInput label="Technical skills" values={profile.skills} onChange={(v) => set('skills', v)} />
      <ChipInput label="Frameworks" values={profile.frameworks} onChange={(v) => set('frameworks', v)} />
      <ChipInput label="Cloud platforms" values={profile.cloudPlatforms} onChange={(v) => set('cloudPlatforms', v)} />
      <ChipInput label="Architecture experience" values={profile.architectureExperience} onChange={(v) => set('architectureExperience', v)} />
      <ChipInput label="Industries" values={profile.industries} onChange={(v) => set('industries', v)} />

      <h3>Languages</h3>
      {profile.languages.map((l, i) => (
        <div className="row" key={i}>
          <input type="text" className="grow" aria-label={`Language ${i + 1}`} value={l.language} placeholder="Language" onChange={(e) => set('languages', profile.languages.map((x, j) => (j === i ? { ...x, language: e.target.value } : x)))} />
          <input type="text" className="grow" aria-label={`Level ${i + 1}`} value={l.level} placeholder="Level (B2, C1, fluent, native)" onChange={(e) => set('languages', profile.languages.map((x, j) => (j === i ? { ...x, level: e.target.value } : x)))} />
          <button type="button" aria-label={`Remove language ${i + 1}`} onClick={() => set('languages', profile.languages.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <button type="button" onClick={() => set('languages', [...profile.languages, { language: '', level: '' }])}>Add language</button>

      <h3>Preferences</h3>
      <ChipInput label="Preferred roles" values={profile.preferredRoles} onChange={(v) => set('preferredRoles', v)} />
      <ChipInput label="Preferred locations" values={profile.preferredLocations} onChange={(v) => set('preferredLocations', v)} />
      <WorkModelPicker legend="Preferred work models" value={profile.preferredWorkModels} onChange={(v) => set('preferredWorkModels', v)} />
      <div className="grid">
        <NumberField label="Salary expectation" value={profile.salaryExpectation.amount} min={0} onChange={(v) => set('salaryExpectation', { ...profile.salaryExpectation, amount: v })} />
        <TextField label="Currency" value={profile.salaryExpectation.currency ?? ''} onChange={(v) => set('salaryExpectation', { ...profile.salaryExpectation, currency: v || null })} />
        <TextField label="Period (year, month, hour)" value={profile.salaryExpectation.period ?? ''} onChange={(v) => set('salaryExpectation', { ...profile.salaryExpectation, period: v || null })} />
      </div>

      <h3>Hard constraints</h3>
      <p className="mut">Jobs violating these are flagged and their score is capped, regardless of other matches.</p>
      <WorkModelPicker legend="Allowed work models (none checked = any)" value={hc.allowedWorkModels} onChange={(v) => setHc({ allowedWorkModels: v })} />
      <ChipInput label="Allowed countries (empty = any)" values={hc.allowedCountries} onChange={(v) => setHc({ allowedCountries: v })} />
      <div className="grid">
        <NumberField label="Minimum salary" value={hc.minSalary} min={0} onChange={(v) => setHc({ minSalary: v })} />
        <TextField label="Salary currency" value={hc.salaryCurrency ?? ''} onChange={(v) => setHc({ salaryCurrency: v || null })} />
      </div>
      <ChipInput label="Excluded keywords" values={hc.excludedKeywords} onChange={(v) => setHc({ excludedKeywords: v })} />
      <ChipInput label="Excluded companies" values={hc.excludedCompanies} onChange={(v) => setHc({ excludedCompanies: v })} />
    </div>
  );
}

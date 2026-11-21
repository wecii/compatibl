// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyField, fillPlaceholders, ApplicantSchema } from '../../src/shared/forms';
import { detectApplicationForm } from '../../src/content/forms/detect';
import { fillField, undoFill } from '../../src/content/forms/fill';

const load = (p: string) => { document.open(); document.write(readFileSync(join(__dirname, '../fixtures/forms', p), 'utf8')); document.close(); };
const keys = (f: NonNullable<ReturnType<typeof detectApplicationForm>>) => f.standard.map((x) => x.key);

describe('classifyField', () => {
  it.each([
    ['First Name *', 'firstName'], ['Vorname', 'firstName'], ['Last name', 'lastName'], ['Nachname', 'lastName'], ['Name', 'fullName'], ['Full name', 'fullName'], ['Ad Soyad', 'fullName'],
    ['E-Mail-Adresse', 'email'], ['Mobile phone number', 'phone'], ['Telefonnummer', 'phone'], ['LinkedIn Profile', 'linkedin'], ['GitHub URL', 'github'], ['Portfolio / website', 'website'],
    ['What is your notice period?', 'noticePeriod'], ['Salary expectations', 'salaryExpectation'], ['Do you have the right to work in Germany?', 'workAuthorization'], ['Where are you currently based?', 'location'], ['Current city', 'location'],
  ])('%s → %s', (label, key) => expect(classifyField(label)).toBe(key));
  it('never maps sensitive or long free-text questions', () => {
    for (const l of ['Gender', 'What is your ethnicity?', 'Do you have a disability?', 'Date of birth', 'Veteran status', 'Cinsiyet', 'Why are you interested in working at Zattoo and what would you do in your first 90 days with our email platform?']) expect(classifyField(l)).toBeNull();
    expect(classifyField('Anything', { autocomplete: 'email' })).toBe('email');
    expect(classifyField('Company name')).toBeNull();
  });
  it('placeholders are filled from the job (unknown values get a neutral wording)', () => {
    expect(fillPlaceholders('Why {{company}} for {{ role }}?', { company: 'Acme', role: 'SRE' })).toBe('Why Acme for SRE?');
    expect(fillPlaceholders('Why {{company}}?', { company: null, role: null })).toBe('Why your company?');
    expect(ApplicantSchema.parse({}).email).toBe('');
  });
});

describe('detectApplicationForm', () => {
  it('Greenhouse-style form: details + open questions; skips sensitive, search, prefilled fields', () => {
    load('greenhouse.html');
    const f = detectApplicationForm(document, 'https://job-boards.greenhouse.io/embed/job_app?for=zattoo&token=1')!;
    expect(f).not.toBeNull();
    expect(keys(f)).toEqual(['firstName', 'lastName', 'email', 'phone', 'linkedin']);
    expect(f.questions.map((q) => q.label)).toEqual(['Why are you interested in working at Zattoo?', expect.stringContaining('complex backend system')]);
    expect(f.questions[0].maxLength).toBe(600);
    const all = f.fields.map((x) => x.el.id);
    for (const skipped of ['g', 'd', 's', 'done', 'resume']) expect(all).not.toContain(skipped);
  });
  it('Ashby-style form: label inside field wrapper, notice period / location mapped', () => {
    load('ashby.html');
    const f = detectApplicationForm(document, 'https://jobs.ashbyhq.com/acme/1/application')!;
    expect(keys(f)).toEqual(['fullName', 'email', 'location', 'noticePeriod']);
    expect(f.questions.map((q) => q.label)).toEqual(["Tell us why you're interested in Acme"]);
  });
  it('dropdown (combobox) questions get no free-text field: Greenhouse Yes/No selects are skipped', () => {
    load('greenhouse.html');
    const sel = document.createElement('div');
    sel.innerHTML = '<label for="rw">Do you currently have the right to work in the EU?*</label><input id="rw" type="text" role="combobox" aria-haspopup="true" aria-autocomplete="list">';
    document.querySelector('form')!.prepend(sel);
    const f = detectApplicationForm(document, 'https://job-boards.greenhouse.io/embed/job_app?for=z')!;
    expect(f.fields.map((x) => x.el.id)).not.toContain('rw');
  });
  it('ignores newsletter, plain contact and login forms', () => {
    for (const p of ['newsletter.html', 'contact.html', 'login.html']) { load(p); expect(detectApplicationForm(document, 'https://x.example/')).toBeNull(); }
  });
});

describe('fill / undo', () => {
  it('fills through the native setter with events, keeps user edits on undo, never overwrites typed text', () => {
    load('greenhouse.html');
    const el = document.getElementById('first_name') as HTMLInputElement; let events = 0; el.addEventListener('input', () => events++); el.addEventListener('change', () => events++);
    const rec = fillField(el, 'Ada')!;
    expect(el.value).toBe('Ada'); expect(events).toBe(2); expect(el.style.outline).toContain('solid');
    expect(fillField(el, 'Other')).toBeNull(); // already has a value
    undoFill(rec); expect(el.value).toBe(''); expect(el.style.outline).toBe('');
    const r2 = fillField(el, 'Ada')!; el.value = 'Ada Lovelace'; undoFill(r2); expect(el.value).toBe('Ada Lovelace'); // user edit survives
  });
});

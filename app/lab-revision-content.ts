import type { LabLanguage } from './lab-syntax';

export type RevisionCase = { label: string; input: string; expected: string; visibility: 'sample' | 'private' };
export type LabRevisionContent = { title: string; instructions: string; language: LabLanguage; starterCode: string; cases: RevisionCase[] };
const encoder = new TextEncoder();
function text(value: unknown): value is string {
  if (typeof value !== 'string' || value.includes('\u0000')) return false;
  // JSONB rejects unpaired UTF-16 surrogates; reject them before issuing SQL.
  for (let i=0;i<value.length;i++) {
    const code=value.charCodeAt(i);
    if (code>=0xd800 && code<=0xdbff) {
      const next=value.charCodeAt(++i);
      if (!(next>=0xdc00 && next<=0xdfff)) return false;
    } else if (code>=0xdc00 && code<=0xdfff) return false;
  }
  return true;
}
function label(value: unknown, max: number): value is string { return text(value) && value.trim().length>=1 && value.trim().length<=max; }
export function normalizeLabRevision(value: unknown): LabRevisionContent | null {
  if (!value || typeof value!=='object' || Array.isArray(value)) return null;
  const content=value as Record<string,unknown>;
  if (Object.keys(content).length!==5 || !label(content.title,120) || !label(content.instructions,2000)
    || !text(content.language) || !['text','javascript','python','sql'].includes(content.language)
    || !text(content.starterCode) || encoder.encode(content.starterCode).length>65536 || !Array.isArray(content.cases) || content.cases.length>20) return null;
  const cases: RevisionCase[]=[];
  let bytes=0;
  for (const raw of content.cases) {
    if (!raw || typeof raw!=='object' || Array.isArray(raw)) return null;
    const item=raw as Record<string,unknown>;
    if (Object.keys(item).length!==4 || !label(item.label,120) || !text(item.input) || !text(item.expected)
      || (item.visibility!=='sample' && item.visibility!=='private')) return null;
    const input=encoder.encode(item.input).length, expected=encoder.encode(item.expected).length;
    bytes+=input+expected;
    if (input>4096 || expected>4096 || bytes>32768) return null;
    cases.push({label:item.label.trim(),input:item.input,expected:item.expected,visibility:item.visibility});
  }
  return {title:content.title.trim(),instructions:content.instructions.trim(),language:content.language as LabLanguage,starterCode:content.starterCode,cases};
}

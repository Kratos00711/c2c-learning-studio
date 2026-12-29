import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeLabRevision } from './lab-revision-content.ts';
const content={title:'Title',instructions:'Instructions',language:'python',starterCode:'',cases:[]};
test('lab revision limits count UTF-8 bytes including multibyte starter and case text',()=>{
  assert.ok(normalizeLabRevision({...content,starterCode:'é'.repeat(32768)}));
  assert.equal(normalizeLabRevision({...content,starterCode:'é'.repeat(32769)}),null);
  const item={label:'Case',input:'🙂'.repeat(1024),expected:'',visibility:'sample'};
  assert.ok(normalizeLabRevision({...content,cases:[item]}));
  assert.equal(normalizeLabRevision({...content,cases:[{...item,input:item.input+'🙂'}]}),null);
});
test('lab revision aggregate case limit is enforced across private and sample cases',()=>{
  const item={label:'Case',input:'a'.repeat(4096),expected:'b'.repeat(4096),visibility:'private'};
  const cases=Array.from({length:4},()=>({...item}));
  assert.ok(normalizeLabRevision({...content,cases}));
  assert.equal(normalizeLabRevision({...content,cases:[...cases,{...item,input:'x',expected:''}]}),null);
});
test('normalizing a lab draft preserves source/output whitespace without mutating pending payloads',()=>{
  const raw={...content,title:' Title ',instructions:' Instructions ',starterCode:'\n  print("hello")\n',cases:[{label:' Case ',input:' \n',expected:'\n  result ',visibility:'private'}]};
  const before=JSON.stringify(raw), normalized=normalizeLabRevision(raw)!;
  assert.equal(normalized.title,'Title');assert.equal(normalized.cases[0].label,'Case');
  assert.equal(normalized.starterCode,raw.starterCode);assert.equal(normalized.cases[0].expected,raw.cases[0].expected);
  assert.equal(JSON.stringify(raw),before);
});
test('malformed lab draft shapes, invalid unicode and unsupported case fields are rejected',()=>{
  for (const value of [null,[],{...content,extra:true},{...content,language:'shell'},{...content,starterCode:'\ud800'},
    {...content,starterCode:'\u0000'},{...content,cases:Array(21).fill({label:'C',input:'',expected:'',visibility:'sample'})},
    {...content,cases:[{label:'C',input:'',expected:'',visibility:'private',position:1}]}]) assert.equal(normalizeLabRevision(value),null);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeLabRevision } from './lab-revision-content.ts';
const content={title:'Title',instructions:'Instructions',language:'python',starterCode:'',cases:[],rubric:[]};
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
test('rubric criteria normalize labels and descriptions and require exact 100-point totals',()=>{
  const rubric=[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',label:' Correctness ',description:' Handles the required case. ',maxPoints:60},
    {id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',label:' Clarity ',description:'Readable source.',maxPoints:40}];
  const normalized=normalizeLabRevision({...content,rubric});
  assert.equal(normalized?.rubric[0].label,'Correctness');assert.equal(normalized?.rubric[0].description,'Handles the required case.');
  assert.equal(normalizeLabRevision({...content,rubric:[...rubric,{...rubric[1],id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',maxPoints:1}]}),null);
  assert.equal(normalizeLabRevision({...content,rubric:[rubric[0],{...rubric[1],id:rubric[0].id}]}),null);
  assert.equal(normalizeLabRevision({...content,rubric:[{...rubric[0],maxPoints:0},{...rubric[1],maxPoints:100}]}),null);
  assert.equal(normalizeLabRevision({...content,rubric:[{...rubric[0],description:'x'.repeat(501)},{...rubric[1]}]}),null);
});

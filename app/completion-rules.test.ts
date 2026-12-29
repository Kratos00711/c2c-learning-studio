import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeCompletionRules } from './completion-rules.ts';
const a = 'AB000000-0000-4000-8000-000000000001', b = 'ab000000-0000-4000-8000-000000000002';
test('completion rules normalize immutable IDs and ordering without mutating input', () => {
 const value={quizzes:[{assessmentId:b,minimumScore:90},{assessmentId:a,minimumScore:100}],labs:[]};
 const copy=JSON.stringify(value); const result=normalizeCompletionRules(value)!;
 assert.equal(result.quizzes[0].assessmentId,a.toLowerCase()); assert.equal(JSON.stringify(value),copy);
});
test('completion rules require positive integral percentages, known keys and at least one assessment', () => {
 for(const value of [null,[],{}, {quizzes:[],labs:[]},{quizzes:[{assessmentId:a,minimumScore:0}],labs:[]},
 {quizzes:[{assessmentId:a,minimumScore:101}],labs:[]},{quizzes:[{assessmentId:a,minimumScore:50.5}],labs:[]},
 {quizzes:[{assessmentId:a,minimumScore:'50'}],labs:[]},{quizzes:[{assessmentId:'invalid',minimumScore:50}],labs:[]},
 {quizzes:[{assessmentId:a,minimumScore:50,extra:true}],labs:[]},{quizzes:[],labs:[],extra:true}]) assert.equal(normalizeCompletionRules(value),null);
});
test('duplicate edition IDs are rejected case-insensitively and total size is bounded', () => {
 assert.equal(normalizeCompletionRules({quizzes:[{assessmentId:a,minimumScore:50},{assessmentId:a.toLowerCase(),minimumScore:80}],labs:[]}),null);
 const labs=Array.from({length:100},(_,i)=>({assessmentId:`ab000000-0000-4000-8000-${String(i).padStart(12,'0')}`,minimumScore:60}));
 assert.equal(normalizeCompletionRules({quizzes:[],labs})?.labs.length,100);
 assert.equal(normalizeCompletionRules({quizzes:[{assessmentId:a,minimumScore:100}],labs}),null);
});

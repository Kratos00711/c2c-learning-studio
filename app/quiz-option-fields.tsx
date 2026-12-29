'use client';

import type { Dispatch, SetStateAction } from 'react';

export function QuizOptionFields({ count, setCount, correct, setCorrect, busy }: {
  count: number; setCount: Dispatch<SetStateAction<number>>; correct: string; setCorrect: Dispatch<SetStateAction<string>>; busy: boolean;
}) {
  return <fieldset className="grid gap-3">
    <legend className="font-semibold">Answer options</legend>
    {Array.from({ length: count }, (_, index) => <label key={index}>Option {String.fromCharCode(65 + index)}
      <input name="option" required maxLength={120} />
    </label>)}
    <div className="flex flex-wrap gap-2">
      <button type="button" className="secondary" disabled={busy || count >= 4} onClick={() => setCount(value => Math.min(4, value + 1))}>Add option</button>
      <button type="button" className="secondary" disabled={busy || count <= 2} onClick={() => {
        if (correct !== '' && Number(correct) >= count - 1) setCorrect('');
        setCount(value => Math.max(2, value - 1));
      }}>Remove last option</button>
    </div>
    <label>Correct option<select name="correct" required value={correct} onChange={event => setCorrect(event.target.value)}>
      <option value="" disabled>Choose the correct option</option>
      {Array.from({ length: count }, (_, index) => <option key={index} value={index}>{String.fromCharCode(65 + index)}</option>)}
    </select></label>
  </fieldset>;
}

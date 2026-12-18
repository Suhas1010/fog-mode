import { evaluate } from '../backend/engine.mjs';
import fixture from '../data/winter-demo.json';

export const evaluationMode = import.meta.env.MODE === 'sam' ? 'Local AWS SAM' : import.meta.env.VITE_API_URL ? 'AWS API' : 'Browser replay';

export async function evaluateJourney(input, signal) {
  const baseUrl = import.meta.env.MODE === 'sam' ? '/sam-api' : import.meta.env.VITE_API_URL;
  if (!baseUrl) return evaluate(fixture, input);
  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/evaluate`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(input), signal});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The connection could not be evaluated.');
  return result;
}

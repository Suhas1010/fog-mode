import { evaluate } from '../backend/engine';
import fixture from '../data/winter-demo.json';
import { accessToken } from './auth';

export const evaluationMode = import.meta.env.MODE === 'sam' ? 'Local AWS SAM' : import.meta.env.VITE_API_URL ? 'AWS API' : 'Browser replay';

export async function evaluateJourney(input, signal) {
  const baseUrl = import.meta.env.MODE === 'sam' ? '/sam-api' : import.meta.env.VITE_API_URL;
  if (!baseUrl) return evaluate(fixture, input);
  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/evaluate`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(input), signal});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The connection could not be evaluated.');
  return result;
}

export async function guardianRequest(path:string, method='GET', body?:unknown) {
  const base=import.meta.env.MODE==='sam'?'/sam-api':import.meta.env.VITE_API_URL;
  if(!base) throw new Error('The live backend is not configured.');
  const token=await accessToken();
  const headers:Record<string,string>={'Content-Type':'application/json'};
  if(token) headers.Authorization=`Bearer ${token}`;
  const response=await fetch(`${base.replace(/\/$/,'')}${path}`,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const result=await response.json();
  if(!response.ok) throw new Error(result.error??'Travel Guardian could not complete the request.');
  return result;
}

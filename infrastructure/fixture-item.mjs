import {readFile} from 'node:fs/promises';

const fixture = JSON.parse(await readFile(new URL('../data/winter-demo.json', import.meta.url)));

function attribute(value) {
  if (typeof value === 'string') return {S:value};
  if (typeof value === 'number') return {N:String(value)};
  if (typeof value === 'boolean') return {BOOL:value};
  if (value === null) return {NULL:true};
  if (Array.isArray(value)) return {L:value.map(attribute)};
  return {M:Object.fromEntries(Object.entries(value).map(([key,item])=>[key,attribute(item)]))};
}

console.log(JSON.stringify(attribute(fixture).M, null, 2));

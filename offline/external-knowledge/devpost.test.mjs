import assert from 'node:assert/strict';
import { indexProjects, matchProjects } from './devpost.mjs';
const a = { reviewed: true, title: 'Flood mapping', summary: 'Flood sensors and mapping', gallery: 'Synthetic fixture', url: 'https://devpost.com/software/synthetic-flood', localEligibility: 'unknown' };
const b = { ...a, title: 'Food distribution', summary: 'Food waste distribution', url: 'https://devpost.com/software/synthetic-food' };
assert.equal(indexProjects([a, {...a,url:a.url+'/?x=1#demo'},b]).length,2);
assert.equal(indexProjects([{...a,reviewed:false},{...a,url:'https://evil.example/software/a'},{...a,summary:''}]).length,0);
assert.equal(matchProjects('flood mapping',[a,b])[0].url,a.url);
assert.equal(matchProjects('quantum computing',[a,b]).length,0);
assert.equal(matchProjects('how can I help Charleston',[a,b]).length,0);
assert.equal(matchProjects('flood mapping',null).length,0);
assert.equal(matchProjects('flood mapping',[a])[0].status,'historical submission');
assert.equal(matchProjects('flood mapping',[a])[0].localEligibility,'unknown');
assert.equal(matchProjects('flood mapping',[a],0).length,0);
console.log('Synthetic Devpost fixture assertions passed');

const submission = {...a,url:'https://innovation-engine.devpost.com/submissions/123-synthetic-project'};
assert.equal(indexProjects([submission])[0].url,submission.url);
assert.equal(indexProjects([{...submission,url:'https://unknown.devpost.com/submissions/123-synthetic-project'}]).length,0);
assert.equal(indexProjects([{...submission,url:'https://innovation-engine.devpost.com/admin/123'}]).length,0);

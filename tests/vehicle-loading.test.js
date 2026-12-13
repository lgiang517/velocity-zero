import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CARS} from '../src/physics.js';
import {loadCarModels,raceCarConfig} from '../src/car.js';
import {loadModelFile} from '../src/imported-car.js';

const [db12,gtc,f812]=CARS;
const serviceError=()=>Object.assign(new Error('Service Unavailable'),{response:{status:503}});

test('a stalled rival download cannot block the default driver or force an 812 download',async()=>{
 const requests=[];
 const result=await loadCarModels(db12,async car=>{
  requests.push(car);
  if(car===gtc)await new Promise(()=>{});
 });
 assert.equal(result,db12);
 assert.deepEqual(requests,[db12,gtc]);
});

test('versioned model retries once without the query on a transient 503',async()=>{
 const url='models/ferrari-gtc4lusso.glb?v=fb574b02e7ce';
 const paths=[];
 const asset=await loadModelFile(url,async path=>{
  paths.push(path);
  if(path===url)throw serviceError();
  return 'recovered';
 });
 assert.equal(asset,'recovered');
 assert.deepEqual(paths,[url,'models/ferrari-gtc4lusso.glb']);
});

test('persistent errors stop after the single retry and missing files do not retry',async()=>{
 let count=0;
 await assert.rejects(loadModelFile('car.glb?v=1',async()=>{count++;throw serviceError();}),/Unavailable/);
 assert.equal(count,2);
 await assert.rejects(loadModelFile('car.glb?v=1',async()=>{count++;throw Object.assign(new Error('missing'),{response:{status:404}});}),/missing/);
 assert.equal(count,3);
});

test('a saved car can fail without blocking the race or duplicating its request',async t=>{
 t.mock.method(console,'warn',()=>{});
 for(const [preferred,available] of [[gtc,db12],[db12,gtc],[db12,f812],[f812,gtc]]){
  const requests=[];
  const selected=await loadCarModels(preferred,async car=>{
   requests.push(car);
   if(car!==available)throw serviceError();
  });
  assert.equal(selected,available);
  assert.equal(new Set(requests).size,requests.length);
 }
 await assert.rejects(loadCarModels(db12,async()=>{throw serviceError();}),/No vehicle models/);
});

test('rivals, traffic and patrol use an available configuration, including after recovery',()=>{
 const ready=new Set([db12.id]);
 const has=id=>ready.has(id);
 assert.equal(raceCarConfig(gtc,db12,has),db12);
 ready.add(gtc.id);
 assert.equal(raceCarConfig(gtc,db12,has),gtc);
 ready.delete(db12.id);
 assert.equal(raceCarConfig(db12,gtc,has),gtc);
});

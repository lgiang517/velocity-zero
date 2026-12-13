import test from 'node:test';
import assert from 'node:assert/strict';
import {CornerChallenge} from '../src/corner-challenge.js';

const bend=(startS,endS,peakCurvature=.005)=>({startS,endS,peakCurvature});
const course=[bend(10,30),bend(40,60),bend(70,90)];
const tick=(game,s,input)=>game.step({s,speed:30,d:0,...input});
function drive(game,from,to,input={}){
  const events=[];
  for(let s=from;s<to;){
    s=Math.min(to,s+(input.speed??30)/120);
    const event=tick(game,s,input);
    if(event)events.push(event);
  }
  return events;
}

test('only the exit pays, with capped nitro and a continuing streak across laps',()=>{
  const game=new CornerChallenge(course,100);
  assert.deepEqual(drive(game,0,29.75),[]);
  assert.equal(game.attempts,0);
  assert.deepEqual(tick(game,30),{streak:1,bonus:6});
  assert.deepEqual(drive(game,30,200),[
    {streak:2,bonus:8},{streak:3,bonus:10},{streak:4,bonus:12},
    {streak:5,bonus:12},{streak:6,bonus:12}
  ]);
  assert.equal(game.clean,6);
  assert.equal(game.attempts,6);
  assert.equal(game.bestStreak,6);
  game.reset(0);
  assert.deepEqual([game.clean,game.attempts,game.streak,game.bestStreak],[0,0,0,0]);
});

test('start and finish inside bends exclude partial attempts, even on later laps',()=>{
  const game=new CornerChallenge(course,100);
  game.reset(119);
  assert.deepEqual(drive(game,119,185,{finishS:182}),[{streak:1,bonus:6}]);
  assert.equal(game.attempts,1);
  game.reset(40);
  assert.deepEqual(drive(game,40,60,{finishS:60}),[{streak:1,bonus:6}]);
  assert.deepEqual(drive(new CornerChallenge([],100),0,100),[]);
});

for(const [name,input] of Object.entries({
  'new collision':{collisions:1},'fresh impact':{impact:.4},
  'left shoulder':{d:8.2},'right shoulder':{d:-8.2},'crawl':{speed:3},'reverse gear':{speed:-1}
}))test(name+' breaks the streak and the next clean bend starts a new one',()=>{
  const game=new CornerChallenge(course,100);
  drive(game,0,59.75);
  assert.equal(tick(game,60,input),null);
  assert.equal(game.streak,0);
  assert.deepEqual(drive(game,60,90),[{streak:1,bonus:6}]);
  assert.deepEqual([game.clean,game.attempts,game.bestStreak],[2,3,1]);
});

test('a reset, stop or rollback spoils the attempt, even when re-entering from before the bend',()=>{
  for(const action of [game=>game.invalidate(),game=>tick(game,20),game=>tick(game,9)]){
    const game=new CornerChallenge(course,100);
    drive(game,0,20);
    action(game);
    assert.deepEqual(drive(game,game.s,30),[]);
    assert.equal(game.attempts,1);
    assert.equal(game.clean,0);
  }
});

test('reversing through an exit and jumping over or into a bend cannot farm rewards',()=>{
  const game=new CornerChallenge(course,100);
  drive(game,0,30);
  tick(game,8);
  assert.deepEqual(drive(game,8,30),[]);
  assert.equal(tick(game,65),null);
  assert.equal(tick(game,71),null);
  assert.deepEqual(drive(game,71,100),[]);
  assert.equal(game.clean,1);
  assert.deepEqual(drive(game,100,130),[{streak:1,bonus:6}]);
});

test('minor impulses, decaying impact and pre-existing collisions do not spoil a wide-road turn',()=>{
  const game=new CornerChallenge(course,100);
  drive(game,0,9.75,{collisions:1,impact:.4});
  tick(game,10,{collisions:1,impact:.38});
  assert.deepEqual(drive(game,10,30,{collisions:1,impact:.02,d:-12,asphaltHalfWidth:14}),[{streak:1,bonus:6}]);
});

test('tighter bends permit a lower average pace, but require real forward progress',()=>{
  const game=new CornerChallenge([bend(10,30),bend(40,60,.025)],100);
  assert.deepEqual(drive(game,0,60,{speed:15}),[{streak:1,bonus:6}]);
  assert.equal(game.attempts,2);
  game.reset(0);
  for(let s=.0625;s<=60;s+=.0625)assert.equal(tick(game,s),null);
  assert.equal(game.clean,0);
});

test('a shared exit and entrance within the same tick neither skips nor double-counts a turn',()=>{
  const game=new CornerChallenge([bend(10,30.1),bend(30.1,50)],100);
  assert.deepEqual(drive(game,0,50),[{streak:1,bonus:6},{streak:2,bonus:8}]);
});

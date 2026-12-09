import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY,dailyQuest,QUEST_CATALOG} from '../src/journeys.js';
import {creditQuest,questStats} from '../src/quests.js';
import {initialState,run} from '../src/engine.js';
const now=Date.UTC(2026,0,1),a={id:'a'},mod={id:'m',moderator:true};
test('100 unique themes and seven exact category counts; UTC deterministic rollover',()=>{
 assert.equal(QUEST_CATALOG.length,100);assert.equal(new Set(QUEST_CATALOG.map(x=>x.title)).size,100);
 const counts={};for(const q of QUEST_CATALOG)counts[q.category]=(counts[q.category]||0)+1;
 assert.deepEqual(counts,{'Nature':15,'Everyday Life':20,'City & Architecture':15,'Creativity':20,'Colors':10,'Culture':10,'Feelings':10});
 const q=Array.from({length:100},(_,i)=>dailyQuest(now+i*DAY));
 assert.equal(new Set(q.map(x=>x.title)).size,100);assert.equal(dailyQuest(now+100*DAY).title,q[0].title);
 assert.equal(dailyQuest(now+DAY-1).id,q[0].id);assert.notEqual(dailyQuest(now+DAY).id,q[0].id);
});
test('out-of-order completions merge intervals, count once and reset streak only after missed day',()=>{
 const u={};for(const i of [0,2,2,1])creditQuest(u,dailyQuest(now+i*DAY),now+2*DAY);
 assert.deepEqual(questStats(u,now+2*DAY),{completed:3,currentStreak:3,bestStreak:3,completedToday:true,achievements:[]});
 assert.equal(questStats(u,now+3*DAY).currentStreak,3);assert.equal(questStats(u,now+4*DAY).currentStreak,0);
 for(let i=3;i<100;i++)creditQuest(u,dailyQuest(now+i*DAY),now+99*DAY);
 assert.deepEqual(questStats(u,now+99*DAY).achievements,[7,30,50,100]);assert.equal(u.questDays.length,1);
});
test('accepted quest counts; duplicates, ordinary photos and pending or rejected uploads do not add credit',()=>{
 const s=initialState();for(const u of [a,mod])run(s,u,'initializeUser',{country:'SE',accepted:true},now);
 const upload=(i,at,decision,quest=true)=>{const id=run(s,a,'reserveUpload',{requestId:i.toString(16).padStart(32,'0'),...(quest?{questId:dailyQuest(at).id}:{})},at).id;run(s,a,'finishUpload',{driftId:id,success:true,decision},at);return id;};
 upload(1,now,'active');upload(2,now+30000,'active');
 upload(3,now+DAY,'active',false);
 const p=upload(4,now+DAY+30000,'pending');const rejected=upload(5,now+DAY+60000,'pending');
 run(s,mod,'reviewUpload',{driftId:rejected,approve:false},now+DAY+60000);
 assert.equal(run(s,a,'dailyChallenge',{},now+DAY).stats.completed,1);
 run(s,mod,'reviewUpload',{driftId:p,approve:true},now+2*DAY);
 assert.equal(run(s,a,'dailyChallenge',{},now+2*DAY).stats.completed,2);
 assert.equal(run(s,a,'dailyChallenge',{},now+2*DAY).stats.completedToday,false);
 run(s,a,'deleteMyDrift',{driftId:p},now+2*DAY);
 assert.equal(run(s,a,'dailyChallenge',{},now+2*DAY).stats.completed,2);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY,dailyQuest,journeyProgress,isStranded,pauseJourney,activeSpan,continent,oceanCrossing} from '../src/journeys.js';
const start=Date.UTC(2026,0,1);
const base=(extra={})=>({id:'ripple',status:'active',creatorCountry:'HR',createdAt:start,activatedAt:start,activeRunSince:start,activeAccumulatedMs:0,lastActivityAt:start,lastCountry:'HR',countries:['HR'],visitedCountries:[],views:0,reactions:0,forwards:0,achievements:[],discoveryKeys:[],stranded:false,...extra});
const ids=p=>p.patch.achievements.map(b=>b.id);
function apply(d,action,country,at){
 const p=journeyProgress(d,{action,country,at});
 return {...d,...p.patch,views:d.views+(action==='viewed'?1:0),forwards:d.forwards+(action==='forwarded'?1:0),reactions:d.reactions+(action==='reacted'?1:0)};
}
test('UTC challenge rotation is deterministic and expires at midnight',()=>{
 const first=dailyQuest(start);assert.equal(first.id,'2026-01-01');assert.equal(first.expiresAt,start+DAY);
 assert.deepEqual(dailyQuest(start+DAY-1),first);assert.notEqual(dailyQuest(start+DAY).title,first.title);
 assert.equal(dailyQuest(start+7*DAY).title,first.title);
});
test('origin is not an earned recipient stamp; foreign border is distinct',()=>{
 const a=journeyProgress(base(),{action:'viewed',country:'HR',at:start+1});assert(!ids(a).includes('border_crossing'));assert.deepEqual(a.patch.visitedCountries,['HR']);
 const b=journeyProgress(base(),{action:'viewed',country:'SE',at:start+1});assert(ids(b).includes('border_crossing'));assert.deepEqual(b.patch.countries,['HR','SE']);
 const d=apply(base(),'viewed','SE',start+1);const c=journeyProgress(d,{action:'viewed',country:'SE',at:start+2});assert.equal(c.notices.length,0);assert.deepEqual(c.patch.countries,['HR','SE']);
});
test('country thresholds, quest and one-time achievements',()=>{
 const countries=['HR','SE','DE','FI','NO','DK','GB','IS','FR','ES','PT','IT','PL','CZ','AT','CH','BE','NL','IE','EE'];
 let d=base({quest:{id:'2026-01-01'}});for(const country of countries.slice(1))d=apply(d,'viewed',country,start+100);
 const unlocked=d.achievements.map(b=>b.id);for(const b of ['border_crossing','explorer','world_traveler','global_ripple','daily_quest'])assert(unlocked.includes(b));
 assert.equal(d.countries.length,20);assert.equal(d.visitedCountries.length,19);
 assert.equal(d.achievements.length,new Set(unlocked).size);
 assert(!ids(journeyProgress(base(),{action:'viewed',country:'SE',at:start+1})).includes('daily_quest'));
});
test('view, reaction and forward thresholds are not off by one',()=>{
 assert(ids(journeyProgress(base(),{action:'forwarded',at:start+1})).includes('first_wave'));
 assert(!ids(journeyProgress(base({views:998}),{action:'viewed',country:'SE',at:start+1})).includes('ripple_legend'));
 assert(ids(journeyProgress(base({views:999}),{action:'viewed',country:'SE',at:start+1})).includes('ripple_legend'));
 assert(ids(journeyProgress(base({reactions:99}),{action:'reacted',at:start+1})).includes('viral_spark'));
 assert(journeyProgress(base({forwards:24}),{action:'forwarded',at:start+1}).notices.some(n=>n.kind==='forwards25'));
});
test('new continent and conservative ocean discovery are one time',()=>{
 assert.equal(continent('IS'),'Europe');assert.equal(continent('JP'),'Asia');assert(oceanCrossing('HR','US'));assert(!oceanCrossing('HR','SE'));
 const p=journeyProgress(base(),{action:'viewed',country:'US',at:start+1});
 assert(p.notices.some(n=>n.kind==='continent'&&n.continent==='North America'));assert(p.notices.some(n=>n.kind==='ocean'));
 const d=apply(base(),'viewed','US',start+1);assert(!journeyProgress(d,{action:'viewed',country:'HR',at:start+2}).notices.some(n=>n.kind==='ocean'));
});
test('stranded threshold at exactly seven days and no inactive-age inflation',()=>{
 const d=base();assert(!isStranded(d,start+7*DAY-1));assert(isStranded(d,start+7*DAY));assert(!isStranded({...d,status:'hidden'},start+7*DAY));
 const paused={...d,...pauseJourney(d,start+40*DAY),stranded:true};
 assert.equal(activeSpan(paused,start+40*DAY),7*DAY);
 const r=journeyProgress(paused,{action:'viewed',country:'SE',at:start+40*DAY});
 assert(!ids(r).includes('endless_ripple'));assert.equal(r.patch.stranded,false);assert.equal(r.patch.activeRunSince,start+40*DAY);
 assert.equal(r.patch.nextAgeAt,start+47*DAY);
});
test('two weeks and thirty cumulative circulating days, with recent activity',()=>{
 const d=base({lastActivityAt:start+13*DAY});
 const a=journeyProgress(d,{at:start+14*DAY});assert(a.notices.some(n=>n.kind==='twoWeeks'));assert(!ids(a).includes('endless_ripple'));
 const b=journeyProgress(base({lastActivityAt:start+29*DAY}),{at:start+30*DAY});assert(ids(b).includes('endless_ripple'));
 assert(!ids(journeyProgress(base(),{at:start+30*DAY})).includes('endless_ripple'));
});

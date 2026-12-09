import {DAY} from './journeys.js';
export const QUEST_MILESTONES=[7,30,50,100];
// Compact disjoint intervals of UTC days, independent of photo retention.
// A day is credited once when a quest photo first becomes active, including delayed approval.
export function creditQuest(user,quest,at=Date.now()){
 if(!user||typeof quest?.id!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(quest.id))return;
 const day=Math.floor(Date.parse(quest.id+'T00:00:00Z')/DAY);
 if(!Number.isSafeInteger(day)||day<0||day>Math.floor(at/DAY)||new Date(day*DAY).toISOString().slice(0,10)!==quest.id)return;
 const old=user.questDays||[];
 if(old.some(([a,b])=>day>=a&&day<=b))return;
 const sorted=[...old,[day,day]].sort((a,b)=>a[0]-b[0]),merged=[];
 for(const [a,b] of sorted){const last=merged.at(-1);if(last&&a<=last[1]+1)last[1]=Math.max(last[1],b);else merged.push([a,b]);}
 const before=questStats(user,at).achievements.length;
 user.questDays=merged;
 if(questStats(user,at).achievements.length>before)user.questMilestoneAt=at;
}
export function questStats(user,at=Date.now()){
 const ranges=user?.questDays||[],today=Math.floor(at/DAY),last=ranges.at(-1);
 const completed=ranges.reduce((n,[a,b])=>n+b-a+1,0);
 const bestStreak=ranges.reduce((n,[a,b])=>Math.max(n,b-a+1),0);
 const currentStreak=last&&(last[1]===today||last[1]===today-1)?last[1]-last[0]+1:0;
 return {completed,currentStreak,bestStreak,completedToday:!!last&&last[1]===today,achievements:QUEST_MILESTONES.filter(n=>completed>=n)};
}

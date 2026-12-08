// Journey mechanics are private, deterministic and server-owned. No user scoring.
export const DAY=86400000;
export const QUESTS=['Something Blue','Sunset','Coffee','Nature','Your Desk','Window View','Street Sign'];
export function dailyQuest(at=Date.now()){
 const day=Math.floor(at/DAY);
 return {id:new Date(day*DAY).toISOString().slice(0,10),title:QUESTS[((day%QUESTS.length)+QUESTS.length)%QUESTS.length],expiresAt:(day+1)*DAY};
}
export const BADGES=[
 ['first_wave','🌊','First Wave','First forward'],
 ['border_crossing','🌍','Border Crossing','First foreign country'],
 ['explorer','✈️','Explorer','5 countries visited'],
 ['world_traveler','🌎','World Traveler','10 countries visited'],
 ['global_ripple','🧭','Global Ripple','20 countries visited'],
 ['viral_spark','🔥','Viral Spark','100 reactions'],
 ['ripple_legend','👑','Ripple Legend','1000 views'],
 ['endless_ripple','♾️','Endless Ripple','30 days active'],
 ['daily_quest','📷','Quest Explorer','Daily quest reached 3 recipient countries']
];
const geography={
 Europe:'AL AD AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA',
 Asia:'AE AF AM AZ BD BH BN BT CN GE HK ID IL IN IO IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE',
 Africa:'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW',
 'North America':'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MX NI PA PM PR SV SX TC TT US VC VG VI',
 'South America':'AR BO BR CL CO EC FK GF GY PE PY SR UY VE',
 Oceania:'AS AU CC CK CX FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS',
 Antarctica:'AQ BV GS HM TF'
};
const continents=new Map(Object.entries(geography).flatMap(([name,codes])=>codes.split(' ').map(code=>[code,name])));
export const continent=code=>continents.get(code)||null;
export function oceanCrossing(a,b){
 // Conservative country-level inference, not an actual route or GPS observation.
 const atlantic=new Set(['Europe','Africa']), america=new Set(['North America','South America']);
 const x=continent(a),y=continent(b);
 return !!x&&!!y&&((america.has(x)&&atlantic.has(y))||(america.has(y)&&atlantic.has(x))||
 ((x==='Oceania'&&america.has(y))||(y==='Oceania'&&america.has(x))));
}
export const millis=value=>typeof value==='number'?value:value?.toMillis?.()||0;
export const lastActivity=d=>millis(d.lastActivityAt)||millis(d.createdAt);
export const isStranded=(d,at=Date.now())=>d.status==='active'&&at-lastActivity(d)>=7*DAY;
export const activeSince=d=>millis(d.activatedAt)||millis(d.createdAt);
export const visited=d=>[...new Set(d.visitedCountries||((d.countries||[]).filter(c=>c!==d.creatorCountry)))];
export function journeyProgress(d,{action='clock',country=null,at=Date.now()}={}){
 const previous=visited(d), origin=d.creatorCountry;
 const recipients=[...new Set([...previous,...(action==='viewed'&&country?[country]:[])])];
 const all=[...new Set([origin,...(d.countries||[]),...recipients].filter(Boolean))];
 const views=(d.views||0)+(action==='viewed'?1:0), forwards=(d.forwards||0)+(action==='forwarded'?1:0), reactions=(d.reactions||0)+(action==='reacted'?1:0);
 const oldBadges=new Map((d.achievements||[]).map(b=>[b.id,b])), notices=[];
 const discovered=new Set(d.discoveryKeys||[]);
 const notify=(key,kind,extra={})=>{if(!discovered.has(key)){discovered.add(key);notices.push({key,kind,at,...extra});}};
 const activity=['viewed','forwarded','reacted'].includes(action);
 const recent=activity||!isStranded(d,at);
 const elapsed=activeSpan(d,at);
 const age=d.status==='active'&&recent?elapsed:0;
 const conditions=[forwards>=1,recipients.some(c=>c!==origin),all.length>=5,all.length>=10,all.length>=20,reactions>=100,views>=1000,age>=30*DAY,!!d.quest&&recipients.length>=3];
 BADGES.forEach(([id],i)=>{if(conditions[i]&&!oldBadges.has(id)){oldBadges.set(id,{id,unlockedAt:at});notify('badge:'+id,'badge',{badgeId:id});}});
 if(action==='viewed'&&country&&!previous.includes(country)){
  notify('country:'+country,'country',{country});
  const oldContinents=new Set([origin,...previous].map(continent).filter(Boolean)), newContinent=continent(country);
  if(newContinent&&!oldContinents.has(newContinent))notify('continent:'+newContinent,'continent',{continent:newContinent,country});
 }
 if(action==='viewed'&&country&&oceanCrossing(d.lastCountry||origin,country))notify('ocean','ocean',{country});
 if(forwards>=25)notify('forwards25','forwards25');
 if(age>=14*DAY)notify('twoWeeks','twoWeeks');
 const patch={countries:all,visitedCountries:recipients,achievements:[...oldBadges.values()],discoveryKeys:[...discovered]};
 if(activity){Object.assign(patch,{lastActivityAt:at,stranded:false,...(action==='viewed'?{lastCountry:country}:{})});if(d.stranded||isStranded(d,at)||d.activeRunSince===null)Object.assign(patch,{activeAccumulatedMs:elapsed,activeRunSince:at});}
 const start=activeSince(d);
 if(d.status==='active'&&start>0&&recent){
  patch.nextAgeAt=age<14*DAY?at+(14*DAY-age):age<30*DAY?at+(30*DAY-age):null;
 }else patch.nextAgeAt=null;
 return {patch,notices};
}
export function passport(d){
 return {origin:d.creatorCountry,lastActivityAt:lastActivity(d),lastCountry:d.lastCountry||d.creatorCountry,visitedCountries:visited(d),
 achievements:d.achievements||[],stranded:d.status==='active'&&(!!d.stranded||isStranded(d)),quest:d.quest||null,activatedAt:activeSince(d)};
}
export function activeSpan(d,at=Date.now()){
 const start=activeSince(d), accumulated=d.activeAccumulatedMs||0;
 if(!start||['pending','processing','blocked'].includes(d.status))return 0;
 const running=d.activeRunSince===undefined?start:d.activeRunSince;
 if(running==null)return accumulated;
 const end=d.status==='active'?Math.min(at,lastActivity(d)+7*DAY):Math.min(at,lastActivity(d));
 return accumulated+Math.max(0,end-running);
}
export function pauseJourney(d,at=Date.now()){return {activeAccumulatedMs:activeSpan(d,at),activeRunSince:null,nextAgeAt:null};}
export function resumeJourneyClock(d,at=Date.now()){
 const age=activeSpan(d,at);
 return {activeAccumulatedMs:age,activeRunSince:at,nextAgeAt:age<14*DAY?at+14*DAY-age:age<30*DAY?at+30*DAY-age:null};
}

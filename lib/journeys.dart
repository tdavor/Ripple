import 'dart:async';
import 'dart:typed_data';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'api.dart';
import 'world.dart';
import 'screens.dart' show go, toast, space, eyebrow, title, SendScreen, IncomingScreen, panel, muted, photo;
import 'main.dart' show red;

const badgeCatalog = <List<String>>[
 ['first_wave','🌊','First Wave','First forward'],
 ['border_crossing','🌍','Border Crossing','First foreign country'],
 ['explorer','✈️','Explorer','5 countries visited'],
 ['world_traveler','🌎','World Traveler','10 countries visited'],
 ['global_ripple','🧭','Global Ripple','20 countries visited'],
 ['viral_spark','🔥','Viral Spark','100 reactions'],
 ['ripple_legend','👑','Ripple Legend','1000 views'],
 ['endless_ripple','♾️','Endless Ripple','30 days active'],
 ['daily_quest','📷','Quest Explorer','Daily quest · 3 recipient countries'],
];
String flag(String code) {
 final c=code.toUpperCase();
 if(!RegExp(r'^[A-Z]{2}$').hasMatch(c))return '🌐';
 return String.fromCharCodes(c.codeUnits.map((n)=>n+127397));
}
int countOf(dynamic v)=>v is num?v.toInt():0;
List<String> codes(dynamic v)=>v is List?v.whereType<String>().toList():<String>[];
String dateLabel(dynamic value){
 final n=countOf(value);if(n<=0)return '—';
 final d=DateTime.fromMillisecondsSinceEpoch(n).toLocal();
 String pad(int v)=>v.toString().padLeft(2,'0');
 return '${d.year}-${pad(d.month)}-${pad(d.day)} · ${pad(d.hour)}:${pad(d.minute)}';
}
String durationLabel(dynamic value){
 final ms=countOf(value);
 final d=Duration(milliseconds:math.max(0,ms));
 return d.inDays>0?'${d.inDays} days':d.inHours>0?'${d.inHours} hours':'${d.inMinutes} min';
}
Widget journeyMetric(String label,dynamic value)=>Container(padding:const EdgeInsets.all(14),decoration:BoxDecoration(color:panel,borderRadius:BorderRadius.circular(16)),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[Text('$value',style:const TextStyle(color:red,fontSize:26,fontWeight:FontWeight.w800)),space(4),Text(label,style:const TextStyle(color:muted))]));
Widget metrics(List<List<dynamic>> values)=>GridView.count(shrinkWrap:true,physics:const NeverScrollableScrollPhysics(),crossAxisCount:2,childAspectRatio:1.55,mainAxisSpacing:8,crossAxisSpacing:8,children:values.map((v)=>journeyMetric(v[0] as String,v[1])).toList());

class CountryStamp extends StatelessWidget{
 final String code;final World world;final bool origin;const CountryStamp({super.key,required this.code,required this.world,this.origin=false});
 @override Widget build(BuildContext context)=>Transform.rotate(angle:((code.codeUnits.fold<int>(0,(a,b)=>a+b)%7)-3)*.035,child:Container(width:108,height:92,padding:const EdgeInsets.all(6),decoration:BoxDecoration(border:Border.all(color:origin?red:Colors.white38,width:1.6),borderRadius:BorderRadius.circular(12),color:panel),child:Column(mainAxisAlignment:MainAxisAlignment.center,children:[Text(flag(code),style:const TextStyle(fontSize:26)),Text(world.name(code),maxLines:2,overflow:TextOverflow.ellipsis,textAlign:TextAlign.center,style:const TextStyle(fontSize:11,fontWeight:FontWeight.bold)),Text(origin?'ORIGIN':'VISITED',style:TextStyle(fontSize:8,letterSpacing:1.1,color:origin?red:muted))])));
}

// Home hub: all features remain private to the anonymous device account.
class HomeJourneyPanel extends StatefulWidget {
 final Session session;final World world;const HomeJourneyPanel({super.key,required this.session,required this.world});
 @override State<HomeJourneyPanel> createState()=>_HomeJourneyPanelState();
}
class _HomeJourneyPanelState extends State<HomeJourneyPanel> with WidgetsBindingObserver{
 Map<String,dynamic>? quest;Map<String,dynamic>? questStats;int unread=0;bool busy=false;String? error;
 Timer? rollover, refreshTimer;
 RippleApi get api=>widget.session.api;
 @override void initState(){super.initState();WidgetsBinding.instance.addObserver(this);refresh();
 refreshTimer=Timer.periodic(const Duration(minutes:2),(_){if(mounted&&ModalRoute.of(context)?.isCurrent==true)refresh();});
 }
 @override void didChangeAppLifecycleState(AppLifecycleState state){if(state==AppLifecycleState.resumed){refresh();}}
 @override void dispose(){WidgetsBinding.instance.removeObserver(this);rollover?.cancel();refreshTimer?.cancel();super.dispose();}
 Future<void> refresh()async{
 if(busy||!mounted)return;setState((){busy=true;error=null;});
 try{final q=await api.call('dailyChallenge');if(!mounted)return;setState((){quest=object(q['quest']);questStats=q['stats'] is Map?object(q['stats']):null;unread=countOf(q['unread']);});rollover?.cancel();final ms=countOf(quest!['expiresAt'])-countOf(q['serverNow']);rollover=Timer(Duration(milliseconds:math.max(1000,ms+1000)),refresh);}
 catch(e){if(mounted)setState(()=>error=errorText(e));}
 finally{if(mounted)setState(()=>busy=false);}
 }
 Future<void> openDiscoveries()async{await Navigator.push(context,MaterialPageRoute(builder:(_)=>DiscoveriesScreen(api:api,world:widget.world)));if(mounted)refresh();}
 @override Widget build(BuildContext context)=>Column(crossAxisAlignment:CrossAxisAlignment.stretch,children:[
 space(12),eyebrow('A WORLD TO DISCOVER'),space(10),
 Card(color:panel,child:Padding(padding:const EdgeInsets.all(16),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
 const Text('📷  DAILY QUEST',style:TextStyle(color:red,fontWeight:FontWeight.bold,letterSpacing:1)),
 space(8),Text(quest?['title'] as String? ?? (busy?'Finding today’s challenge…':'Today’s challenge'),style:const TextStyle(fontSize:23,fontWeight:FontWeight.bold)),
 if(quest?['category'] is String)Text(quest!['category'] as String,style:const TextStyle(color:red,fontSize:12)),
 const Text('Complete one daily challenge. Reach three recipient countries for Quest Explorer.',style:TextStyle(color:muted)),
 if(questStats!=null)...[space(10),Text(questStats!['completedToday']==true?'✓ Completed today':'🔥 ${countOf(questStats!['currentStreak'])} day streak',style:const TextStyle(color:red,fontWeight:FontWeight.bold)),Text('${countOf(questStats!['completed'])} quests completed',style:const TextStyle(color:muted)),TextButton.icon(onPressed:()=>go(context,QuestProgressScreen(api:api)),icon:const Icon(Icons.emoji_events_outlined),label:const Text('Quest progress'))],
 if(quest!=null)...[space(10),Text('Changes daily at 00:00 UTC',style:const TextStyle(color:muted,fontSize:11)),space(10),OutlinedButton(onPressed:()async{await Navigator.push(context,MaterialPageRoute(builder:(_)=>SendScreen(api:api,world:widget.world,country:widget.session.country!,quest:quest)));if(mounted)refresh();},child:Text(questStats?['completedToday']==true?'Take another quest photo':'Take the challenge'))]else if(error!=null)TextButton(onPressed:refresh,child:const Text('Try again'))
 ]))),
 ListTile(leading:const Icon(Icons.auto_awesome,color:red),title:const Text('Discoveries'),subtitle:const Text('Surprises along your journeys'),trailing:unread>0?Chip(label:Text('$unread new')):const Icon(Icons.chevron_right),onTap:openDiscoveries),
 ListTile(leading:const Icon(Icons.public,color:red),title:const Text('Country Collection'),subtitle:const Text('Collect passport stamps'),trailing:const Icon(Icons.chevron_right),onTap:()=>go(context,PrivateStatsScreen(api:api,world:widget.world,collectionOnly:true))),
 ListTile(leading:const Icon(Icons.waves,color:red),title:const Text('Rescue Ripple'),subtitle:const Text('Help a stranded moment travel again'),trailing:const Icon(Icons.chevron_right),onTap:()=>go(context,RescueScreen(api:api,world:widget.world))),
 ListTile(leading:const Icon(Icons.insights,color:red),title:const Text('Personal statistics'),subtitle:const Text('Only visible to you'),trailing:const Icon(Icons.chevron_right),onTap:()=>go(context,PrivateStatsScreen(api:api,world:widget.world))),
 ]);
}

class PassportScreen extends StatefulWidget{
 final RippleApi api;final World world;final String id;const PassportScreen({super.key,required this.api,required this.world,required this.id});
 @override State<PassportScreen> createState()=>_PassportScreenState();
}
class _PassportScreenState extends State<PassportScreen> with SingleTickerProviderStateMixin{
 Map<String,dynamic>? drift;Uint8List? bytes;List<Map<String,dynamic>> story=[];String? next,error;bool busy=true,replaying=false;
 late final AnimationController replay;
 @override void initState(){super.initState();replay=AnimationController(vsync:this,value:1,duration:const Duration(seconds:4));load();}
 @override void dispose(){replay.dispose();super.dispose();}
 Future<void> load({bool more=false})async{
 if(more&&next==null)return;
 setState((){busy=true;error=null;});
 try{final r=await widget.api.call('rippleTimeline',{'driftId':widget.id,if(more)'after':next});if(!mounted)return;
 setState((){drift=object(r['drift']);story=[if(more)...story,...objects(r['events'])];next=r['next'] as String?;if(!more)bytes=null;});
 if(!more&&['active','pending','hidden'].contains(drift?['status'])){try{final b=await widget.api.image(widget.id);if(mounted)setState(()=>bytes=b);}catch(_){}}
 }
 catch(e){if(mounted)setState(()=>error=errorText(e));}
 finally{if(mounted)setState(()=>busy=false);}
 }
 List<String> get route{
 final d=drift;if(d==null)return [];
 return [d['origin'] as String,...story.where((e)=>e['action']=='viewed').map((e)=>e['country']).whereType<String>()];
 }
 Future<void> play()async{
 if(busy||replaying)return;
 setState(()=>replaying=true);
 try{while(next!=null&&mounted){final prev=next;await load(more:true);if(error!=null||next==prev)throw StateError('Unable to load complete journey');}
 if(!mounted)return;replay.duration=Duration(milliseconds:math.min(25000,math.max(1800,route.length*550)));await replay.forward(from:0).orCancel;}
 catch(_){if(mounted&&error!=null)toast(context,'Could not load the complete journey. Try again.');}
 finally{if(mounted)setState(()=>replaying=false);}
 }
 Future<void> delete()async{final ok=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:const Text('Delete this Ripple?'),content:const Text('It will stop circulating immediately.'),actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),TextButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Delete'))]));if(ok!=true||!mounted)return;setState(()=>busy=true);try{await widget.api.call('deleteMyDrift',{'driftId':widget.id});if(mounted)Navigator.pop(context);}catch(e){if(mounted)toast(context,errorText(e));}finally{if(mounted)setState(()=>busy=false);}}
 Widget badgeTile(List<String> b,Map<String,dynamic>? earned){
 final child=Container(padding:const EdgeInsets.all(12),decoration:BoxDecoration(color:panel,border:Border.all(color:earned!=null?red:Colors.white12),borderRadius:BorderRadius.circular(14)),child:Row(children:[Text(earned!=null?b[1]:'🔒',style:const TextStyle(fontSize:29)),const SizedBox(width:12),Expanded(child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[Text(b[2],style:const TextStyle(fontWeight:FontWeight.bold)),Text(b[3],style:const TextStyle(color:muted,fontSize:12)),if(earned!=null)Text(dateLabel(earned['unlockedAt']),style:const TextStyle(color:red,fontSize:10))])),if(earned!=null)const Icon(Icons.verified,color:red,size:19)]));
 return earned==null?child:TweenAnimationBuilder<double>(key:ValueKey('${b[0]}-${earned['unlockedAt']}'),tween:Tween(begin:.88,end:1),duration:const Duration(milliseconds:550),curve:Curves.easeOutBack,builder:(context,v,w)=>Transform.scale(scale:v,child:w),child:child);
 }
 String eventLabel(Map<String,dynamic> e){
 final name=widget.world.name(e['country'] as String?);
 switch(e['action']){case 'created':return 'Created in $name';case 'viewed':return 'Viewed in $name';case 'forwarded':return 'Forwarded in $name';case 'reacted':return '${e['emoji']??''} Reacted to in $name';case 'rescued':return 'Rescued in $name';default:return 'Journey continued in $name';}
 }
 @override Widget build(BuildContext context){
 final d=drift;if(d==null)return Scaffold(appBar:AppBar(title:const Text('Ripple Passport')),body:Center(child:busy?const CircularProgressIndicator():Column(mainAxisSize:MainAxisSize.min,children:[Text(error??'Unavailable'),TextButton(onPressed:()=>load(),child:const Text('Retry'))])));
 final origin=d['origin'] as String,visited=codes(d['countries']);final badges={for(final b in objects(d['achievements']??[])) b['id']:b};
 final chain=route;
 return Scaffold(appBar:AppBar(title:const Text('Ripple Passport'),actions:[IconButton(onPressed:busy||replaying?null:()=>load(),icon:const Icon(Icons.refresh))]),body:SafeArea(child:ListView(padding:const EdgeInsets.all(20),children:[
 eyebrow('A MOMENT WITHOUT BORDERS · ${d['status']}'),space(),title(context,'Your Ripple Passport'),space(10),
 if(bytes!=null)...[SizedBox(height:160,child:photo(bytes!,d['emoji'] as String? ?? '')),space(12)],
 Text('${flag(origin)}  Origin: ${widget.world.name(origin)}',style:const TextStyle(fontSize:18,fontWeight:FontWeight.w700)),space(6),
 Text('Created: ${dateLabel(d['createdAt'])}\nLast activity: ${dateLabel(d['lastActivityAt'])}',style:const TextStyle(color:muted)),space(12),
 if(d['stranded']==true)const Card(child:ListTile(leading:Icon(Icons.waves,color:red),title:Text('Stranded'),subtitle:Text('Waiting for someone to continue its journey.'))),
 if(d['quest']!=null)Text('📷  Daily quest · ${object(d['quest'])['title']}',style:const TextStyle(color:red)),
 space(8),metrics([['Views',d['views']],['Forwards',d['forwards']],['Reactions',d['reactions']],['Countries visited',visited.length]]),space(22),
 eyebrow('PASSPORT STAMPS'),space(12),Wrap(spacing:8,runSpacing:10,children:[CountryStamp(code:origin,world:widget.world,origin:true),...visited.where((c)=>c!=origin).map((c)=>CountryStamp(code:c,world:widget.world))]),space(24),
 eyebrow('JOURNEY MAP'),space(12),
 AnimatedBuilder(animation:replay,builder:(context,child){final p=replay.value;final stop=chain.isEmpty?0:math.min(chain.length-1,(p*math.max(0,chain.length-1)).floor());return Column(crossAxisAlignment:CrossAxisAlignment.start,children:[WorldMap(world:widget.world,chain:chain,progress:p),space(6),Text(chain.isEmpty?'': '${flag(chain[stop])} ${widget.world.name(chain[stop])}',style:const TextStyle(color:muted))]);}),
 space(8),const Text('Illustrative country-level route, not GPS tracking.',style:TextStyle(color:muted,fontSize:12)),
 if(next!=null)const Text('More stops available; replay loads the entire timeline.',style:TextStyle(color:muted,fontSize:12)),
 space(8),OutlinedButton.icon(onPressed:busy||replaying||chain.length<2&&next==null?null:play,icon:const Icon(Icons.play_arrow),label:Text(replaying?'Replaying…':'Replay journey')),space(26),
 eyebrow('RIPPLE ACHIEVEMENTS'),space(10),...badgeCatalog.map((b)=>Padding(padding:const EdgeInsets.only(bottom:8),child:badgeTile(b,badges[b[0]]))),space(22),
 eyebrow('JOURNEY STORY'),space(12),...story.map((e)=>ListTile(contentPadding:EdgeInsets.zero,leading:Text(flag(e['country'] as String? ?? ''),style:const TextStyle(fontSize:24)),title:Text(eventLabel(e)),subtitle:Text(dateLabel(e['timestamp'])))),
 if(error!=null)Text(error!,style:const TextStyle(color:muted)),if(next!=null)TextButton(onPressed:busy||replaying?null:()=>load(more:true),child:const Text('Load more events')),
 if(busy)const Center(child:Padding(padding:EdgeInsets.all(12),child:CircularProgressIndicator())),
 space(18),if(d['status']!='deleted')OutlinedButton(onPressed:busy||replaying?null:delete,child:const Text('Delete Ripple'))
 ])));
 }
}

class PrivateStatsScreen extends StatefulWidget{
 final RippleApi api;final World world;final bool collectionOnly;const PrivateStatsScreen({super.key,required this.api,required this.world,this.collectionOnly=false});
 @override State<PrivateStatsScreen> createState()=>_PrivateStatsScreenState();
}
class _PrivateStatsScreenState extends State<PrivateStatsScreen>{
 bool busy=true;String? error;List<Map<String,dynamic>> items=[];Set<String> countries={};int received=0,rescued=0;
 @override void initState(){super.initState();load();}
 Future<void> load()async{setState((){busy=true;error=null;});try{final all=<Map<String,dynamic>>[],countrySet=<String>{};String? cursor;int receivedCount=0,rescueCount=0;do{final r=await widget.api.call('journeyStats',{if(cursor!=null)'after':cursor});if(!mounted)return;
 if(cursor==null){receivedCount=countOf(r['received']);rescueCount=countOf(r['rescued']);countrySet.addAll(codes(r['countries']));}
 final page=objects(r['items']);all.addAll(page);for(final d in page){countrySet.addAll(codes(d['visitedCountries']));}final n=r['next'] as String?;if(n!=null&&n==cursor)throw StateError('Invalid cursor');cursor=n;
 }while(cursor!=null);if(mounted)setState((){items=all;countries=countrySet;received=receivedCount;rescued=rescueCount;});}catch(e){if(mounted)setState(()=>error=errorText(e));}finally{if(mounted)setState(()=>busy=false);}}
 Map<String,dynamic>? best(int Function(Map<String,dynamic>) score){final eligible=items.where((d)=>!['deleted','blocked','pending'].contains(d['status']));Map<String,dynamic>? result;for(final d in eligible){if(result==null||score(d)>score(result))result=d;}return result;}
 Widget highlight(String label,Map<String,dynamic>? item,String Function(Map<String,dynamic>) format)=>Card(color:panel,child:ListTile(leading:const Icon(Icons.route,color:red),title:Text(label),subtitle:Text(item==null?'No journey yet':format(item)),trailing:item==null?null:const Icon(Icons.chevron_right),onTap:item==null?null:()=>go(context,PassportScreen(api:widget.api,world:widget.world,id:item['id'] as String))));
 @override Widget build(BuildContext context){
 final sorted=countries.toList()..sort((a,b)=>widget.world.name(a).compareTo(widget.world.name(b)));final milestones=[5,10,25,50,100];final upcoming=milestones.where((n)=>n>countries.length);
 return Scaffold(appBar:AppBar(title:Text(widget.collectionOnly?'Country Collection':'Personal statistics'),actions:[IconButton(onPressed:busy?null:load,icon:const Icon(Icons.refresh))]),body:busy?const Center(child:CircularProgressIndicator()):error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[Text(error!),TextButton(onPressed:load,child:const Text('Retry'))])):ListView(padding:const EdgeInsets.all(20),children:[
 eyebrow('PRIVATE · JUST FOR YOU'),space(),title(context,widget.collectionOnly?'Places your moments have reached.':'A world of little journeys.'),space(18),
 if(!widget.collectionOnly)...[metrics([['Ripples created',items.length],['Ripples received',received],['Countries reached',countries.length],['Rescued Ripples',rescued]]),space(16),highlight('Most traveled Ripple',best((d)=>codes(d['countries']).length),(d)=>'${codes(d['countries']).length} countries visited'),highlight('Most reacted Ripple',best((d)=>countOf(d['reactions'])),(d)=>'${d['reactions']} reactions'),highlight('Longest active Ripple',best((d)=>countOf(d['activeMs'])),(d)=>durationLabel(d['activeMs'])),space(18)],
 Text('${countries.length} countries reached',style:const TextStyle(fontSize:27,fontWeight:FontWeight.bold,color:red)),space(8),
 if(upcoming.isNotEmpty)...[LinearProgressIndicator(value:countries.length/upcoming.first),space(8),Text('Next collection milestone: ${upcoming.first} countries',style:const TextStyle(color:muted))]else const Text('All collection milestones reached.'),
 space(12),Wrap(spacing:6,runSpacing:6,children:milestones.map((n)=>Chip(avatar:Icon(countries.length>=n?Icons.verified:Icons.lock_outline,color:countries.length>=n?red:muted,size:18),label:Text('$n countries'))).toList()),
 space(22),if(sorted.isEmpty)const Text('Send a moment to begin your collection. A stamp is earned when someone in that country receives your photo.',style:TextStyle(color:muted)),
 Wrap(spacing:8,runSpacing:12,children:sorted.map((c)=>CountryStamp(code:c,world:widget.world)).toList())
 ]));
 }
}

class RescueScreen extends StatefulWidget{
 final RippleApi api;final World world;const RescueScreen({super.key,required this.api,required this.world});
 @override State<RescueScreen> createState()=>_RescueScreenState();
}
class _RescueScreenState extends State<RescueScreen>{
 final skip=<String>[];Map<String,dynamic>? item;bool busy=true,hasIncoming=false;String? error;
 @override void initState(){super.initState();load();}
 Future<void> load()async{setState((){busy=true;error=null;item=null;hasIncoming=false;});try{final r=await widget.api.call('findRescue',{'skip':skip});if(mounted)setState((){item=r['rescue']==null?null:object(r['rescue']);hasIncoming=r['hasIncoming']==true;});}catch(e){if(mounted)setState(()=>error=errorText(e));}finally{if(mounted)setState(()=>busy=false);}}
 Future<void> resumeJourney()async{if(item==null)return;setState(()=>busy=true);try{await widget.api.call('rescueRipple',{'driftId':item!['id']});HapticFeedback.mediumImpact();if(mounted){toast(context,'A moment is moving again.');await Navigator.pushReplacement(context,MaterialPageRoute(builder:(_)=>IncomingScreen(api:widget.api,world:widget.world)));}}catch(e){if(mounted){toast(context,errorText(e));await load();}}finally{if(mounted)setState(()=>busy=false);}}
 @override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Rescue Ripple')),body:SafeArea(child:busy?const Center(child:CircularProgressIndicator()):ListView(padding:const EdgeInsets.all(24),children:[
 eyebrow('SECOND CHANCES'),space(24),title(context,'Every moment deserves a journey.'),space(24),
 if(item!=null)...[TweenAnimationBuilder<double>(tween:Tween(begin:.4,end:1),duration:const Duration(milliseconds:700),builder:(context,v,child)=>Opacity(opacity:v,child:child),child:Card(color:panel,child:Padding(padding:const EdgeInsets.all(24),child:Column(children:[Text(flag(item!['country'] as String),style:const TextStyle(fontSize:70)),space(16),Text('This Ripple has been stranded in ${widget.world.name(item!['country'] as String)} for ${item!['days']} days.',textAlign:TextAlign.center,style:const TextStyle(fontSize:23,fontWeight:FontWeight.bold)),space(12),const Text('Will you continue its journey?',textAlign:TextAlign.center,style:TextStyle(color:muted))])))),space(20),FilledButton(onPressed:resumeJourney,child:const Text('Continue Journey')),space(10),OutlinedButton(onPressed:skip.length>=100?null:(){skip.add(item!['id'] as String);load();},child:const Text('Skip'))]
 else...[Text(error??(hasIncoming?'Finish your current incoming Ripple before rescuing another.':'No stranded Ripples are available right now.'),style:const TextStyle(color:muted,fontSize:17)),space(20),if(hasIncoming)FilledButton(onPressed:()=>Navigator.pushReplacement(context,MaterialPageRoute(builder:(_)=>IncomingScreen(api:widget.api,world:widget.world))),child:const Text('Open Incoming Ripple'))else OutlinedButton(onPressed:(){skip.clear();load();},child:const Text('Check again'))]
 ])));
}

class DiscoveriesScreen extends StatefulWidget{
 final RippleApi api;final World world;const DiscoveriesScreen({super.key,required this.api,required this.world});
 @override State<DiscoveriesScreen> createState()=>_DiscoveriesScreenState();
}
class _DiscoveriesScreenState extends State<DiscoveriesScreen>{
 List<Map<String,dynamic>> items=[];String? next,error;bool busy=true;
 @override void initState(){super.initState();load();}
 Future<void> load({bool more=false})async{setState((){busy=true;error=null;});try{final r=await widget.api.call('discoveries',{if(more)'after':next});if(mounted)setState((){items=[if(more)...items,...objects(r['items'])];next=r['next'] as String?;});}catch(e){if(mounted)setState(()=>error=errorText(e));}finally{if(mounted)setState(()=>busy=false);}}
 Future<void> read(List<String> ids)async{try{for(var i=0;i<ids.length;i+=40){await widget.api.call('readDiscoveries',{'ids':ids.skip(i).take(40).toList()});}if(mounted)setState((){for(final d in items){if(ids.contains(d['id']))d['read']=true;}});}catch(e){if(mounted)toast(context,errorText(e));}}
 String message(Map<String,dynamic> n){
 switch(n['kind']){
 case 'badge':final b=badgeCatalog.where((b)=>b[0]==n['badgeId']);return b.isEmpty?'A new achievement!':'${b.first[1]}  ${b.first[2]} unlocked!';
 case 'country':return '${flag(n['country'] as String)}  Someone in ${widget.world.name(n['country'] as String)} saw your Ripple.';
 case 'continent':return '🌍  Your Ripple reached a new continent: ${n['continent']}.';
 case 'ocean':return '🌊  Your Ripple crossed an ocean (estimated country-level route).';
 case 'forwards25':return '✨  Your Ripple was forwarded 25 times.';
 case 'twoWeeks':return '🕰️  Your Ripple is still active after 2 weeks.';
 default:return 'A new journey milestone!';
 }}
 @override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Discoveries'),actions:[IconButton(onPressed:busy?null:()=>load(),icon:const Icon(Icons.refresh))]),body:ListView(padding:const EdgeInsets.all(20),children:[
 eyebrow('UNEXPECTED LITTLE MOMENTS'),space(),title(context,'Look how far they went.'),space(12),
 const Text('Choose discovery alerts in Settings → Notifications. Your in-app discoveries remain available even if push is off.'),
 if(items.any((d)=>d['read']!=true))TextButton(onPressed:()=>read(items.where((d)=>d['read']!=true).map((d)=>d['id'] as String).toList()),child:const Text('Mark visible discoveries as read')),
 if(error!=null)Text(error!),if(busy&&items.isEmpty)const Center(child:CircularProgressIndicator()),if(!busy&&items.isEmpty)const Text('Your next discovery is waiting somewhere in the world.',style:TextStyle(color:muted)),
 ...items.map((d)=>TweenAnimationBuilder<double>(key:ValueKey(d['id']),tween:Tween(begin:d['read']==true?1:.92,end:1),duration:const Duration(milliseconds:500),curve:Curves.easeOutBack,builder:(context,v,child)=>Transform.scale(scale:v,child:child),child:Card(color:panel,child:InkWell(borderRadius:BorderRadius.circular(12),onTap:()async{await read([d['id'] as String]);if(mounted)go(context,PassportScreen(api:widget.api,world:widget.world,id:d['driftId'] as String));},child:Padding(padding:const EdgeInsets.all(16),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[if(d['read']!=true)const Text('NEW DISCOVERY',style:TextStyle(color:red,fontSize:10,letterSpacing:1.5)),...objects(d['notices']).map((n)=>Padding(padding:const EdgeInsets.symmetric(vertical:6),child:Text(message(n),style:const TextStyle(fontSize:16,fontWeight:FontWeight.w600)))),Text(dateLabel(d['createdAt']),style:const TextStyle(color:muted,fontSize:11)),const Align(alignment:Alignment.centerRight,child:Icon(Icons.chevron_right,color:red))])))))),
 if(next!=null)TextButton(onPressed:busy?null:()=>load(more:true),child:const Text('Load more'))
 ]));
}

// Personal quest milestones are separate from the per-photo Passport badges.
const questMilestones=<List<dynamic>>[
 [7,'🌱','Quest Starter'],[30,'🔥','Quest Regular'],[50,'⭐','Quest Master'],[100,'🏆','Quest Legend'],
];
class QuestProgressScreen extends StatefulWidget{
 final RippleApi api;const QuestProgressScreen({super.key,required this.api});
 @override State<QuestProgressScreen> createState()=>_QuestProgressScreenState();
}
class _QuestProgressScreenState extends State<QuestProgressScreen>{
 Map<String,dynamic>? stats;bool busy=true;String? error;
 @override void initState(){super.initState();load();}
 Future<void> load()async{
  if(mounted)setState((){busy=true;error=null;});
  try{final r=await widget.api.call('dailyChallenge');if(!mounted)return;
   if(r['stats'] is! Map)throw StateError('Quest progress is not available yet.');
   setState(()=>stats=object(r['stats']));
  }catch(e){if(mounted)setState(()=>error=errorText(e));}
  finally{if(mounted)setState(()=>busy=false);}
 }
 @override Widget build(BuildContext context){
  final s=stats;final done=countOf(s?['completed']);final earned=(s?['achievements'] is List?(s!['achievements'] as List).map(countOf).toSet():<int>{});
  final pending=questMilestones.where((m)=>!earned.contains(m[0])).toList();final next=pending.isEmpty?null:pending.first;
  return Scaffold(appBar:AppBar(title:const Text('Daily Quest Progress'),actions:[IconButton(onPressed:busy?null:load,icon:const Icon(Icons.refresh))]),body:busy?const Center(child:CircularProgressIndicator()):error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[Text(error!),TextButton(onPressed:load,child:const Text('Retry'))])):ListView(padding:const EdgeInsets.all(20),children:[
   eyebrow('PRIVATE · YOUR DAILY MOMENTS'),space(),title(context,'Your quest journey'),space(12),
   metrics([['Completed quests',done],['Current streak',countOf(s?['currentStreak'])],['Best streak',countOf(s?['bestStreak'])],['Milestones',earned.length]]),
   space(16),Text(s?['completedToday']==true?'Today’s quest completed!':'Today’s quest is still open.',style:const TextStyle(color:red,fontWeight:FontWeight.bold)),
   space(8),const Text('One completion per UTC day. A quest counts when its photo is accepted for circulation. Your progress is personal and stays with your account.',style:TextStyle(color:muted)),
   space(20),if(next!=null)...[LinearProgressIndicator(value:(done/(next[0] as int)).clamp(0.0,1.0).toDouble()),space(8),Text('Next milestone: ${next[0]} completed quests',style:const TextStyle(color:muted))],
   space(18),eyebrow('QUEST ACHIEVEMENTS'),space(10),
   ...questMilestones.map((m)=>Card(color:panel,child:ListTile(leading:Text(earned.contains(m[0])?m[1] as String:'🔒',style:const TextStyle(fontSize:26)),title:Text(m[2] as String),subtitle:Text('${m[0]} completed quests'),trailing:Icon(earned.contains(m[0])?Icons.verified:Icons.lock_outline,color:earned.contains(m[0])?red:muted)))),
  ]));
 }
}

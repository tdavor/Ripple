import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'api.dart';
import 'app_info.dart';

class AdminScreen extends StatefulWidget {
 final RippleApi api; final String? userId; final Widget Function() queue;
 final Widget Function(Map<String,dynamic>) review;
 const AdminScreen({super.key,required this.api,required this.userId,required this.queue,required this.review});
 @override State<AdminScreen> createState()=>_AdminScreenState();
}
class _AdminScreenState extends State<AdminScreen>{
 late Future<Map<String,dynamic>> data;
 @override void initState(){super.initState();data=widget.api.call('adminDashboard');}
 void refresh(){setState(()=>data=widget.api.call('adminDashboard'));}
 Future<void> open(Widget child)async{await Navigator.push(context,MaterialPageRoute(builder:(_)=>child));if(mounted)refresh();}
 @override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Admin panel'),actions:[IconButton(onPressed:refresh,icon:const Icon(Icons.refresh))]),body:FutureBuilder(future:data,builder:(c,s){
 if(s.hasError)return Center(child:Text(errorText(s.error!)));
 if(!s.hasData)return const Center(child:CircularProgressIndicator());
 final d=s.data!;
 return ListView(padding:const EdgeInsets.all(16),children:[
  Wrap(spacing:8,runSpacing:8,children: const {'Users':'users','Suspended':'suspended','Photo records':'photos','Active':'active','Pending':'pending','Hidden':'hidden','Rejected':'blocked','Reactions':'reactions','Reports':'reports','Open reports':'openReports','Local blocks':'localBlocks','Confirmed violations':'violations'}.entries.map((e)=>SizedBox(width:145,child:Card(child:Padding(padding:const EdgeInsets.all(12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[Text(e.key),Text('${d[e.value]}',style:Theme.of(context).textTheme.headlineSmall)]))))).toList()),
  const SizedBox(height:12),
  ListTile(leading:const Icon(Icons.fact_check),title:const Text('Moderation queue'),onTap:()=>open(widget.queue())),
  ListTile(leading:const Icon(Icons.people),title:const Text('Users & violations'),onTap:()=>open(AdminList(api:widget.api,users:true,userId:widget.userId,review:widget.review))),
  ListTile(leading:const Icon(Icons.photo_library),title:const Text('All photos & AI results'),onTap:()=>open(AdminList(api:widget.api,users:false,userId:widget.userId,review:widget.review))),
  ListTile(leading:const Icon(Icons.tune),title:const Text('AI filter settings'),subtitle:Text('Review ${d['policy']['review']}% · Block ${d['policy']['block']}%'),onTap:()=>open(PolicyScreen(api:widget.api,policy:object(d['policy'])))),
  ListTile(leading:const Icon(Icons.storage),title:const Text('Resource usage'),onTap:()=>open(ResourceScreen(api:widget.api,dashboard:d))),
  const Divider(),const Text('Recent admin actions'),
  ...objects(d['audit']).take(20).map((a)=>ListTile(title:Text('${a['action']}'),subtitle:Text('${a['target']??''} · ${a['detail']}\n${DateTime.fromMillisecondsSinceEpoch(a['at']).toLocal()}'))),
 ]);
 }));
}
class PolicyScreen extends StatefulWidget{
 final RippleApi api;final Map<String,dynamic> policy;
 const PolicyScreen({super.key,required this.api,required this.policy});
 @override State<PolicyScreen> createState()=>_PolicyScreenState();
}
class _PolicyScreenState extends State<PolicyScreen>{
 late double review,block;bool busy=false;
 @override void initState(){super.initState();review=(widget.policy['review'] as num).toDouble();block=(widget.policy['block'] as num).toDouble();}
 Future<void> save()async{setState(()=>busy=true);try{await widget.api.call('adminSetPolicy',{'review':review.round(),'block':block.round()});if(mounted)Navigator.pop(context);}catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(errorText(e))));}finally{if(mounted)setState(()=>busy=false);}}
 @override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('AI filter settings')),body:ListView(padding:const EdgeInsets.all(20),children:[
 const Text('Lower thresholds are stricter. AI always runs on the phone. Changes apply to new uploads; existing pending images still need review. Scores are not calibrated probabilities.'),
 const SizedBox(height:20),Text('Review threshold: ${review.round()}%'),Slider(value:review,min:10,max:70,divisions:60,label:'${review.round()}%',onChanged:busy?null:(v)=>setState(()=>review=v.clamp(10.0,block-10).toDouble())),
 Text('Block threshold: ${block.round()}%'),Slider(value:block,min:50,max:95,divisions:45,label:'${block.round()}%',onChanged:busy?null:(v)=>setState(()=>block=v.clamp(review+10>50?review+10:50.0,95.0).toDouble())),
 Text('Below ${review.round()}%: circulate\n${review.round()}–below ${block.round()}%: manual review\n${block.round()}% and above: block locally'),
 TextButton(onPressed:busy?null:()=>setState((){review=40;block=80;}),child:const Text('Reset defaults')),
 FilledButton(onPressed:busy?null:save,child:const Text('Save global settings')),
 ]));
}
class AdminList extends StatefulWidget{
 final RippleApi api;final bool users;final String? userId;final Widget Function(Map<String,dynamic>) review;
 const AdminList({super.key,required this.api,required this.users,required this.userId,required this.review});
 @override State<AdminList> createState()=>_AdminListState();
}
class _AdminListState extends State<AdminList>{
 late Future<Map<String,dynamic>> data;bool busy=false;String filter='';
 @override void initState(){super.initState();reload();}
 void reload(){data=widget.api.call(widget.users?'adminUsers':'adminPhotos');}
 Future<void> toggle(Map<String,dynamic> u)async{
 final suspend=u['suspended']!=true;String reason='';
 final result=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:Text(suspend?'Suspend account?':'Restore account?'),content:TextField(maxLength:160,onChanged:(v)=>reason=v,decoration:const InputDecoration(labelText:'Reason (required)')),actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Confirm'))]));
 if(result!=true||!mounted)return;
 if(reason.trim().length<3){ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Enter a reason.')));return;}
 setState(()=>busy=true);try{await widget.api.call('adminSetSuspension',{'userId':u['id'],'suspend':suspend,'reason':reason});if(mounted)setState(reload);}catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(errorText(e))));}finally{if(mounted)setState(()=>busy=false);}
 }
 @override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:Text(widget.users?'Users & violations':'Photo moderation history'),actions:[IconButton(onPressed:busy?null:()=>setState(reload),icon:const Icon(Icons.refresh))]),body:FutureBuilder(future:data,builder:(c,s){
 if(s.hasError)return Center(child:Text(errorText(s.error!)));if(!s.hasData)return const Center(child:CircularProgressIndicator());
 final items=objects(s.data!['items']).where((x)=>x.toString().toLowerCase().contains(filter.toLowerCase()));
 return ListView(padding:const EdgeInsets.all(12),children:[
 TextField(onChanged:(v)=>setState(()=>filter=v),decoration:const InputDecoration(prefixIcon:Icon(Icons.search),hintText:'Filter by ID, status or reason')),
 ...items.map((u)=>Card(child:widget.users?ExpansionTile(title:Text(u['id']),subtitle:Text('${u['country']} · ${u['suspended']==true?'Suspended':'Active'} · ${u['violations']} confirmed'),children:[
 ListTile(title:Text('Photos: ${u['photos']} · Trust: ${u['trustScore']}'),subtitle:Text('Unverified local blocks: ${u['localBlocks']}\nLast block: ${u['lastLocalBlock']??'none'}\nSuspension: ${u['suspensionReason']??'none'}')),
 ...objects(u['history']).map((h)=>ListTile(title:Text('${h['reason']}'),subtitle:Text('${h['id']}'))),
 TextButton(onPressed:()=>Clipboard.setData(ClipboardData(text:u['id'])),child:const Text('Copy ID')),
 if(u['id']!=widget.userId)OutlinedButton(onPressed:busy?null:()=>toggle(u),child:Text(u['suspended']==true?'Unblock user':'Block user')),
 ]):ListTile(title:Text('${u['status']} · ${u['id']}'),subtitle:Text('User: ${u['creatorId']}\nAI: ${u['moderation']?['confidence']??'unknown'}% · ${u['moderation']?['reason']??'No reason recorded'}\n${u['violationReason']??''} · Reports: ${u['openReports']}'),onTap:u['canView']==true?()async{await Navigator.push(context,MaterialPageRoute(builder:(_)=>widget.review(u)));if(mounted)setState(reload);}:null))),
 ]);
 }));
}
class ResourceScreen extends StatefulWidget{
 final RippleApi api;final Map<String,dynamic> dashboard;
 const ResourceScreen({super.key,required this.api,required this.dashboard});
 @override State<ResourceScreen> createState()=>_ResourceScreenState();
}
class _ResourceScreenState extends State<ResourceScreen>{
 late Future<Map<String,dynamic>> usage;
 @override void initState(){super.initState();usage=widget.api.call('adminResources');}
 @override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Resource usage'),actions:[IconButton(onPressed:()=>setState(()=>usage=widget.api.call('adminResources')),icon:const Icon(Icons.refresh))]),body:FutureBuilder(future:usage,builder:(c,s){
 final d=widget.dashboard;final r=s.data;
 return ListView(padding:const EdgeInsets.all(20),children:[
 Text('Registered beta users: ${d['users']} / ${d['userLimit']}'),
 Text('Photo records: ${d['photos']} / ${d['photoLimit']}'),
 Text('Daily uploads per user: ${d['dailyUploadLimit']??3} (UTC)'),
 Text('Metadata: ${((r?['metadataBytes']??d['metadataBytes'])/1024).toStringAsFixed(1)} KiB / ${((r?['metadataLimit']??d['metadataLimit'])/1024).toStringAsFixed(0)} KiB'),
 LinearProgressIndicator(value:((r?['metadataBytes']??d['metadataBytes'])/(r?['metadataLimit']??d['metadataLimit'])).clamp(0.0,1.0).toDouble()),
 Text('Files awaiting cleanup: ${d['garbage']}'),
 const SizedBox(height:20),
 if(s.connectionState!=ConnectionState.done)const LinearProgressIndicator(),
 if(s.hasError)Text(errorText(s.error!)),
 if(r!=null)...[Text('Stored files: ${r['storageFiles']??'unavailable'}'),Text(r['storageBytes']==null?'Storage size unavailable':'${r['storageComplete']==true?'Stored file bytes':'Partial file bytes'}: ${(r['storageBytes']/1048576).toStringAsFixed(2)} MiB')],
 const Text('These are Ripple resource measurements, not monthly Appwrite billing or project-wide usage. For function executions, bandwidth, plan quotas and CPU/RAM, open Appwrite Console. AI inference is entirely on-device.'),
 ListTile(title:const Text('Open Appwrite Console'),trailing:const Icon(Icons.open_in_new),onTap:()=>openExternal(context,'https://cloud.appwrite.io/console')),
 ]);
 }));
}

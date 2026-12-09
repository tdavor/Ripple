import 'package:flutter/material.dart';
import 'api.dart';
class NotificationSettings extends StatefulWidget{
 final Session session;const NotificationSettings({super.key,required this.session});
 @override State<NotificationSettings> createState()=>_NotificationSettingsState();
}
class _NotificationSettingsState extends State<NotificationSettings>{
 bool saving=false;
 Future<void> change(String kind,bool enabled)async{
  if(saving)return;setState(()=>saving=true);
  try{await widget.session.setNotificationPreference(kind,enabled);}
  catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(errorText(e))));}
  finally{if(mounted)setState(()=>saving=false);}
 }
 @override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Notifications')),body:ListenableBuilder(listenable:widget.session,builder:(context,_){
  final s=widget.session;
  Widget toggle(String kind,String label,String detail,IconData icon)=>SwitchListTile(secondary:Icon(icon),title:Text(label),subtitle:Text(detail),value:s.notificationPrefs[kind]==true,onChanged:saving||s.pushConnecting?null:(v)=>change(kind,v));
  return ListView(padding:const EdgeInsets.all(20),children:[
   const Text('Your moments, your notifications.',style:TextStyle(fontSize:26,fontWeight:FontWeight.bold)),
   const SizedBox(height:12),const Text('All alerts are optional and off by default. Choose what you want to hear about. Android may ask permission the first time you enable an alert.'),
   const SizedBox(height:18),
   toggle('incoming','New Ripple','An unseen Ripple is available. At most once per UTC day.',Icons.inbox_outlined),
   toggle('country','New country','One of your moments reached another recipient country.',Icons.public),
   toggle('achievement','Achievements','A new passport badge or Daily Quest milestone.',Icons.emoji_events_outlined),
   toggle('quest','Daily Quest reminder','A reminder after 17:00 UTC if today’s quest is not completed.',Icons.camera_alt_outlined),
   const Divider(),if(s.pushConnecting||saving)const LinearProgressIndicator(),
   if(s.pushError!=null)...[Text(s.pushError!),TextButton(onPressed:s.pushConnecting||saving?null:()=>s.syncPush(),child:const Text('Retry push connection'))],
   const Text('Alerts are checked hourly. Availability can change before you open a photo. Android battery settings and connectivity may delay delivery. No photos or personal details are shown in notification previews. You can also disable notifications in Android system settings.'),
  ]);
 }));
}

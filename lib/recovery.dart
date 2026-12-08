import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'api.dart';

class RecoveryScreen extends StatefulWidget {
 final RippleApi api;
 const RecoveryScreen({super.key,required this.api});
 @override State<RecoveryScreen> createState()=>_RecoveryScreenState();
}
class _RecoveryScreenState extends State<RecoveryScreen>{
 bool loading=true,busy=false,enabled=false;
 String? keyText,error;
 @override void initState(){super.initState();load();}
 Future<void> load()async{
  try{final r=await widget.api.call('recoveryStatus');if(mounted)setState(()=>enabled=r['enabled']==true);}
  catch(e){if(mounted)setState(()=>error=errorText(e));}
  finally{if(mounted)setState(()=>loading=false);}
 }
 Future<void> rotate()async{
  if(enabled){
   final ok=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:const Text('Replace recovery key?'),content:const Text('Your previous recovery key will stop working. Save the new one outside this app.'),actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Replace'))]));
   if(ok!=true||!mounted)return;
  }
  setState((){busy=true;error=null;keyText=null;});
  try{final r=await widget.api.call('rotateRecoveryKey');if(mounted)setState((){enabled=true;keyText=r['key'] as String;});}
  catch(e){if(mounted)setState(()=>error=errorText(e));}
  finally{if(mounted)setState(()=>busy=false);}
 }
 Future<void> disable()async{
  final ok=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:const Text('Disable recovery?'),content:const Text('Without a recovery key you may lose access after uninstalling Ripple.'),actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Disable'))]));
  if(ok!=true||!mounted)return;
  setState(()=>busy=true);
  try{await widget.api.call('disableRecoveryKey');if(mounted)setState((){enabled=false;keyText=null;error=null;});}
  catch(e){if(mounted)setState(()=>error=errorText(e));}
  finally{if(mounted)setState(()=>busy=false);}
 }
 @override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Recovery key')),body:ListView(padding:const EdgeInsets.all(24),children:[
  const Text('Keep your journeys',style:TextStyle(fontSize:26,fontWeight:FontWeight.bold)),
  const SizedBox(height:12),
  const Text('Save a recovery key in a password manager or another safe place outside Ripple. It lets you sign in to the same account after reinstalling or changing phones. Anyone who has it can access your account, including moderator privileges. Never share it.'),
  const SizedBox(height:20),
  if(loading)const Center(child:CircularProgressIndicator())else...[
   Text(enabled?'Recovery is enabled.':'Recovery is not enabled.'),
   if(keyText!=null)...[
    const SizedBox(height:12),SelectableText(keyText!,style:const TextStyle(fontFamily:'monospace',fontSize:18)),
    const Text('This key is shown only once. Store it safely before leaving.'),
    TextButton.icon(onPressed:()async{await Clipboard.setData(ClipboardData(text:keyText!));if(context.mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Key copied. Paste into your password manager and clear your clipboard.')));},icon:const Icon(Icons.copy),label:const Text('Copy recovery key')),
   ],
   const SizedBox(height:16),
   FilledButton(onPressed:busy?null:rotate,child:Text(busy?'Working…':enabled?'Generate replacement key':'Generate recovery key')),
   if(enabled)TextButton(onPressed:busy?null:disable,child:const Text('Disable recovery')),
  ],
  if(error!=null)Text(error!,style:const TextStyle(color:Colors.redAccent)),
 ]));
}

class RestoreScreen extends StatefulWidget{
 final Session session;
 const RestoreScreen({super.key,required this.session});
 @override State<RestoreScreen> createState()=>_RestoreScreenState();
}
class _RestoreScreenState extends State<RestoreScreen>{
 final keyController=TextEditingController();bool busy=false;String? error;
 @override void dispose(){keyController.clear();keyController.dispose();super.dispose();}
 Future<void> restore()async{
  final key=keyController.text.trim().toLowerCase().replaceAll(RegExp(r'[\s-]'),'');
  if(!RegExp(r'^[a-f0-9]{64}$').hasMatch(key)){setState(()=>error='Enter your full recovery key.');return;}
  setState((){busy=true;error=null;});
  try{
   await widget.session.restore(key);
   if(mounted){keyController.clear();Navigator.of(context).popUntil((r)=>r.isFirst);}
  }catch(e){if(mounted)setState(()=>error=errorText(e));}
  finally{if(mounted)setState(()=>busy=false);}
 }
 @override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('Restore my Ripple')),body:ListView(padding:const EdgeInsets.all(24),children:[
  const Text('Restore your account',style:TextStyle(fontSize:26,fontWeight:FontWeight.bold)),const SizedBox(height:12),
  const Text('Enter the recovery key you saved before reinstalling Ripple.'),const SizedBox(height:24),
  TextField(controller:keyController,obscureText:true,autocorrect:false,enableSuggestions:false,enabled:!busy,decoration:const InputDecoration(labelText:'Recovery key',border:OutlineInputBorder())),const SizedBox(height:16),
  FilledButton(onPressed:busy?null:restore,child:Text(busy?'Restoring…':'Restore account')),
  if(error!=null)Text(error!,style:const TextStyle(color:Colors.redAccent)),
 ]));
}

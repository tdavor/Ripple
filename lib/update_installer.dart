import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

const _offsets={'armeabi-v7a':1000,'arm64-v8a':2000,'x86_64':4000};
Map<String,dynamic>? selectUpdateAsset(Map<String,dynamic> assets,Map<String,dynamic> device,int currentBuild){
 final abis=(device['abis'] is List?(device['abis'] as List).whereType<String>().toList():<String>[]);
 final installed=device['versionCode'];
 // Flutter split APKs may add an ABI-specific versionCode offset. Keep the
 // installed split family even if Android reports another ABI first.
 if(installed is int){
  final offset=installed-currentBuild;
  for(final entry in _offsets.entries){
   if(offset==entry.value){
    final a=assets['Ripple-${entry.key}.apk'];
    return abis.contains(entry.key)&&a is Map?Map<String,dynamic>.from(a):null;
   }
  }
  if(offset!=0)return null;
 }
 for(final abi in abis){
  if(!_offsets.containsKey(abi))continue;
  final a=assets['Ripple-$abi.apk'];if(a is Map)return Map<String,dynamic>.from(a);
 }
 return null;
}
class RippleUpdate{
 static const _channel=MethodChannel('se.kutija.ripple/update');
 static Future<Map<String,dynamic>> device()async=>Map<String,dynamic>.from(await _channel.invokeMapMethod<String,dynamic>('device')??{});
 static Future<void> download(Map<String,dynamic> args)=>_channel.invokeMethod<void>('download',args);
 static Future<Map<String,dynamic>> progress()async=>Map<String,dynamic>.from(await _channel.invokeMapMethod<String,dynamic>('progress')??{});
 static Future<void> cancel()=>_channel.invokeMethod<void>('cancel');
 static Future<String> install(Map<String,dynamic> args)async=>await _channel.invokeMethod<String>('install',args)??'unavailable';
 static Future<bool> canInstall()async=>await _channel.invokeMethod<bool>('canInstall')??false;
}

class UpdateInstallDialog extends StatefulWidget{
 final Map<String,dynamic> args;final bool downloadImmediately;
 const UpdateInstallDialog({super.key,required this.args,this.downloadImmediately=false});
 @override State<UpdateInstallDialog> createState()=>_UpdateInstallDialogState();
}
class _UpdateInstallDialogState extends State<UpdateInstallDialog> with WidgetsBindingObserver{
 bool busy=false,ready=false,permissionPending=false,cancelling=false;
 int received=0;String? error;Timer? timer;
 int get total=>widget.args['size'] as int;
 double get fraction=>(received/total).clamp(0.0,1.0).toDouble();
 String mb(int n)=>(n/1000000).toStringAsFixed(1);
 @override void initState(){
  super.initState();WidgetsBinding.instance.addObserver(this);
  if(widget.downloadImmediately)WidgetsBinding.instance.addPostFrameCallback((_){if(mounted)start();});
 }
 @override void dispose(){WidgetsBinding.instance.removeObserver(this);timer?.cancel();super.dispose();}
 @override void didChangeAppLifecycleState(AppLifecycleState state){
  if(state==AppLifecycleState.resumed&&permissionPending&&!busy)unawaited(resumePermission());
 }
 Future<void> resumePermission()async{
  try{if(await RippleUpdate.canInstall()&&mounted&&permissionPending){setState(()=>permissionPending=false);await install();}}catch(_){}
 }
 Future<void> poll()async{
  try{final p=await RippleUpdate.progress();if(mounted&&busy&&!ready)setState(()=>received=p['received'] is int?p['received'] as int:0);}catch(_){}
 }
 String message(Object e)=>e is PlatformException?e.message??'Update failed. Please try again.':'Update failed. Please try again.';
 Future<void> start()async{
  if(busy)return;setState((){busy=true;ready=false;received=0;error=null;permissionPending=false;cancelling=false;});
  timer?.cancel();timer=Timer.periodic(const Duration(milliseconds:300),(_)=>poll());
  try{await RippleUpdate.download(widget.args);if(!mounted)return;setState((){ready=true;received=total;});}
  catch(e){if(mounted)setState(()=>error=message(e));}
  finally{timer?.cancel();if(mounted)setState((){busy=false;cancelling=false;});}
  if(mounted&&ready)await install();
 }
 Future<void> cancel()async{if(!busy||ready||cancelling)return;setState(()=>cancelling=true);try{await RippleUpdate.cancel();}catch(_){}}
 Future<void> install()async{
  if(!ready||busy)return;setState((){busy=true;error=null;});
  try{
   final result=await RippleUpdate.install(widget.args);
   if(!mounted)return;
   if(result=='permission'){setState(()=>permissionPending=true);}
   else if(result=='launched'){setState(()=>permissionPending=false);Navigator.of(context).pop();}
   else{setState(()=>error='Android installer is unavailable. Try again.');}
  }catch(e){if(mounted)setState(()=>error=message(e));}
  finally{if(mounted)setState(()=>busy=false);}
 }
 @override Widget build(BuildContext context)=>PopScope(canPop:!busy,child:AlertDialog(
  title:Text(ready?'Install update':'Update available'),
  content:Column(mainAxisSize:MainAxisSize.min,crossAxisAlignment:CrossAxisAlignment.start,children:[
   Text('Ripple ${widget.args['version']} (build ${widget.args['build']}) · ${mb(total)} MB'),
   const SizedBox(height:12),
   if(busy&&!ready)...[
    LinearProgressIndicator(value:fraction),const SizedBox(height:8),
    Text(cancelling?'Cancelling…':'Downloading… ${(fraction*100).floor()}% · ${mb(received)} / ${mb(total)} MB'),
   ]else if(ready)Text(permissionPending?'Allow Ripple to install apps in Android settings. Return here to continue.':'Download verified. Confirm the Android installation to update without losing your account.')
   else const Text('Download and install directly in Ripple. No browser or GitHub account required.'),
   if(busy&&ready)const LinearProgressIndicator(),
   if(error!=null)...[const SizedBox(height:10),Text(error!,style:TextStyle(color:Theme.of(context).colorScheme.error))],
  ]),
  actions:[
   if(busy&&!ready)TextButton(onPressed:cancelling?null:cancel,child:const Text('Cancel'))
   else TextButton(onPressed:busy?null:()=>Navigator.pop(context),child:const Text('Later')),
   if(!busy)FilledButton(onPressed:ready?install:start,child:Text(ready?'Install':error!=null?'Retry download':'Download & install')),
  ],
 ));
}

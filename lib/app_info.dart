import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import 'api.dart';

const appVersion='1.3.3';
const appBuild=int.fromEnvironment('RIPPLE_BUILD_NUMBER',defaultValue:6);
const donationUrl='https://buymeacoffee.com/wjkrddbhyx';
const repositoryUrl='https://github.com/tdavor/Ripple';

Future<void> openExternal(BuildContext context,String url) async {
  try {
    if(await launchUrl(Uri.parse(url),mode:LaunchMode.externalApplication))return;
  }catch(_){}
  if(context.mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Could not open link.')));
}

bool newerRelease(List<dynamic> v){
  if(v.length!=4||v.any((x)=>x is! int||x<0))return false;
  final local=[1,3,3,appBuild];
  for(var i=0;i<4;i++){if(v[i]!=local[i])return v[i]>local[i];}
  return false;
}

class UpdateChecker {
  static bool _busy=false;
  static Future<void> check(BuildContext context,RippleApi api,{bool manual=false})async{
    if(_busy)return;
    _busy=true;
    try{
      if(manual&&context.mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Checking for updates…')));
      final data=await api.call('checkUpdate').timeout(const Duration(seconds:15));
      if(!context.mounted)return;
      if(data['available']!=true)throw const RippleFailure('Release feed unavailable');
      final r=data['release'];
      if(r is Map&&r['version'] is List&&newerRelease(r['version'] as List)){
        final tag=r['tag'];
        if(tag is! String||!RegExp(r'^v\d+\.\d+\.\d+-appwrite-beta\.\d+$').hasMatch(tag))throw const RippleFailure('Invalid release');
        final url='$repositoryUrl/releases/tag/$tag';
        final open=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(
          title:const Text('Update available'),
          content:Text('A newer Ripple beta is available: $tag.\n\nOpen GitHub to download the matching APK. For the private beta, sign in with an authorized GitHub account. Install over the existing app to preserve your session.'),
          actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Later')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Open GitHub'))]));
        if(open==true&&context.mounted)await openExternal(context,url);
      }else if(manual){
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('No newer beta available.')));
      }
    }catch(_){
      if(manual&&context.mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Release feed unavailable. Try again later.')));
    }finally{_busy=false;}
  }
}

class AboutScreen extends StatelessWidget{
 const AboutScreen({super.key});
 @override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('About Ripple')),body:ListView(padding:const EdgeInsets.all(24),children:[
  const Icon(Icons.public,size:64,color:Color(0xffff414b)),
  const SizedBox(height:20),
  const Text('Ripple',style:TextStyle(fontSize:32,fontWeight:FontWeight.bold),textAlign:TextAlign.center),
  const Text('Send a moment. Watch the ripple.',textAlign:TextAlign.center),
  const SizedBox(height:24),
  const Text('Share a small moment from your day and follow its journey across the world. Discover countries, collect passport stamps and see your photographs travel. No followers, public profiles or popularity rankings.'),
  const SizedBox(height:20),
  const Text('Developed by Kutija',style:TextStyle(fontWeight:FontWeight.bold)),
  const Text('Version $appVersion (build $appBuild)'),
  const SizedBox(height:12),
  const Text('Photo safety: Image Safety Classifier XS (Owen Elliott, MIT; SwiftFormer base, Apache 2.0). License notices included in the APK.'),
  ListTile(title:const Text('AI model and licenses'),onTap:()=>openExternal(context,'https://huggingface.co/OwenElliott/image-safety-classifier-xs')),
  const Text('Ripple is free to use. Donations are voluntary and do not unlock special privileges.'),
  ListTile(leading:const Icon(Icons.code),title:const Text('GitHub'),onTap:()=>openExternal(context,repositoryUrl)),
 ]));
}

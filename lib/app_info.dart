import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'update_installer.dart';
import 'package:url_launcher/url_launcher.dart';
import 'api.dart';

const appVersion='1.5.8';
const appBuild=int.fromEnvironment('RIPPLE_BUILD_NUMBER',defaultValue:6);
const donationUrl='https://buymeacoffee.com/wjkrddbhyx';
const repositoryUrl='https://github.com/tdavor/Ripple';
const publicReleaseApi='https://api.github.com/repos/tdavor/Ripple/releases?per_page=30';

Future<void> openExternal(BuildContext context,String url) async {
  try {
    if(await launchUrl(Uri.parse(url),mode:LaunchMode.externalApplication))return;
  }catch(_){}
  if(context.mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Could not open link.')));
}

bool newerRelease(List<dynamic> v){
  if(v.length!=4||v.any((x)=>x is! int||x<0))return false;
  final local=[...appVersion.split('.').map(int.parse),appBuild];
  for(var i=0;i<4;i++){if(v[i]!=local[i])return v[i]>local[i];}
  return false;
}

final releaseTagPattern=RegExp(r'^v(\d+)\.(\d+)\.(\d+)-appwrite-beta\.(\d+)$');
const requiredApks={'Ripple-arm64-v8a.apk','Ripple-armeabi-v7a.apk','Ripple-x86_64.apk','Ripple-universal.apk'};

Map<String,dynamic>? selectPublicRelease(List<dynamic> releases){
 Map<String,dynamic>? best;
 List<int>? bestVersion;
 for(final item in releases){
  if(item is! Map||item['draft']!=false||item['tag_name'] is! String||item['assets'] is! List)continue;
  final tag=item['tag_name'] as String;
  final match=releaseTagPattern.firstMatch(tag);
  if(match==null)continue;
  final version=List<int>.generate(4,(i)=>int.tryParse(match.group(i+1)!)??-1);
  if(version.any((x)=>x<0))continue;
  final uploaded=<String,Map<String,dynamic>>{};
  for(final a in item['assets']){
   if(a is Map&&a['name'] is String&&a['state']=='uploaded'&&a['size'] is num&&a['size']>0){
    final name=a['name'] as String;
    if(requiredApks.contains(name)&&a['size'] is int&&a['size']<=150*1024*1024&&a['digest'] is String&&RegExp(r'^sha256:[a-f0-9]{64}
   }
  }
  if(!requiredApks.every(uploaded.containsKey))continue;
  bool newer=bestVersion==null;
  if(bestVersion!=null){for(var i=0;i<4;i++){if(version[i]!=bestVersion[i]){newer=version[i]>bestVersion[i];break;}}}
  if(newer){bestVersion=version;best={'version':version,'tag':tag,'assets':uploaded};}
 }
 return best;
}
Future<Map<String,dynamic>> fetchPublicRelease()async{
 final client=HttpClient()..connectionTimeout=const Duration(seconds:6);
 try{
  final request=await client.getUrl(Uri.parse(publicReleaseApi)).timeout(const Duration(seconds:8));
  request.followRedirects=false;
  request.headers.set('Accept','application/vnd.github+json');
  request.headers.set('User-Agent','Ripple-Android');
  final response=await request.close().timeout(const Duration(seconds:8));
  if(response.statusCode!=200)throw const RippleFailure('Public release feed unavailable');
  final bytes=await response.fold<List<int>>(<int>[],(out,chunk){
   if(out.length+chunk.length>2*1024*1024)throw const RippleFailure('Release feed too large');
   return out..addAll(chunk);
  }).timeout(const Duration(seconds:8));
  final decoded=jsonDecode(utf8.decode(bytes));
  if(decoded is! List)throw const RippleFailure('Invalid release feed');
  return {'available':true,'release':selectPublicRelease(decoded)};
 }finally{client.close(force:true);}
}

class UpdateChecker {
  static bool _busy=false;
  static Future<void> check(BuildContext context,RippleApi api,{bool manual=false})async{
    if(_busy)return;
    _busy=true;
    try{
      if(manual&&context.mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Checking for updates…')));
      final data=await fetchPublicRelease().timeout(const Duration(seconds:20));
      if(!context.mounted)return;
      if(data['available']!=true)throw const RippleFailure('Release feed unavailable');
      final r=data['release'];
      if(r is Map&&r['version'] is List&&newerRelease(r['version'] as List)){
        final tag=r['tag'];
        if(tag is! String||!RegExp(r'^v\d+\.\d+\.\d+-appwrite-beta\.\d+$').hasMatch(tag))throw const RippleFailure('Invalid release');
        final version=r['version'] as List;
        final device=await RippleUpdate.device();
        if(!context.mounted)return;
        final asset=selectUpdateAsset(object(r['assets']),device,appBuild);
        if(asset==null)throw const RippleFailure('No compatible update package found.');
        final args={'tag':tag,'name':asset['name'],'size':asset['size'],'digest':asset['digest'],'build':version[3],'version':version.take(3).join('.')};
        await showDialog<void>(context:context,barrierDismissible:false,builder:(_)=>UpdateInstallDialog(args:args,downloadImmediately:manual));
      }else if(manual){
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('No newer beta available.')));
      }
    }catch(e){
      if(manual&&context.mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e is RippleFailure?e.message:'Update unavailable. Try again later.')));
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
  ListTile(leading:const Icon(Icons.code),title:const Text('GitHub releases'),onTap:()=>openExternal(context,'$repositoryUrl/releases')),
 ]));
}
).hasMatch(a['digest'] as String)){
     uploaded[name]={'name':name,'size':a['size'],'digest':a['digest']};
    }
   }
  }
  if(!uploaded.containsAll(requiredApks))continue;
  bool newer=bestVersion==null;
  if(bestVersion!=null){for(var i=0;i<4;i++){if(version[i]!=bestVersion[i]){newer=version[i]>bestVersion[i];break;}}}
  if(newer){bestVersion=version;best={'version':version,'tag':tag};}
 }
 return best;
}
Future<Map<String,dynamic>> fetchPublicRelease()async{
 final client=HttpClient()..connectionTimeout=const Duration(seconds:6);
 try{
  final request=await client.getUrl(Uri.parse(publicReleaseApi)).timeout(const Duration(seconds:8));
  request.followRedirects=false;
  request.headers.set('Accept','application/vnd.github+json');
  request.headers.set('User-Agent','Ripple-Android');
  final response=await request.close().timeout(const Duration(seconds:8));
  if(response.statusCode!=200)throw const RippleFailure('Public release feed unavailable');
  final bytes=await response.fold<List<int>>(<int>[],(out,chunk){
   if(out.length+chunk.length>2*1024*1024)throw const RippleFailure('Release feed too large');
   return out..addAll(chunk);
  }).timeout(const Duration(seconds:8));
  final decoded=jsonDecode(utf8.decode(bytes));
  if(decoded is! List)throw const RippleFailure('Invalid release feed');
  return {'available':true,'release':selectPublicRelease(decoded)};
 }finally{client.close(force:true);}
}

class UpdateChecker {
  static bool _busy=false;
  static Future<void> check(BuildContext context,RippleApi api,{bool manual=false})async{
    if(_busy)return;
    _busy=true;
    try{
      if(manual&&context.mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Checking for updates…')));
      final data=await fetchPublicRelease().timeout(const Duration(seconds:20));
      if(!context.mounted)return;
      if(data['available']!=true)throw const RippleFailure('Release feed unavailable');
      final r=data['release'];
      if(r is Map&&r['version'] is List&&newerRelease(r['version'] as List)){
        final tag=r['tag'];
        if(tag is! String||!RegExp(r'^v\d+\.\d+\.\d+-appwrite-beta\.\d+$').hasMatch(tag))throw const RippleFailure('Invalid release');
        final url='$repositoryUrl/releases/tag/$tag';
        final open=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(
          title:const Text('Update available'),
          content:Text('A newer Ripple beta is available: $tag.\n\nOpen GitHub to download the matching APK. No GitHub account is required. Install over the existing app to preserve your session.'),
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
  ListTile(leading:const Icon(Icons.code),title:const Text('GitHub releases'),onTap:()=>openExternal(context,'$repositoryUrl/releases')),
 ]));
}

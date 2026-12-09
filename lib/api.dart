import 'dart:convert';
import 'dart:async';
import 'photo_moderation.dart';
import 'dart:math';
import 'dart:typed_data';
import 'package:appwrite/appwrite.dart';
import 'package:flutter/foundation.dart';
Map<String,dynamic> object(dynamic value)=>Map<String,dynamic>.from(value as Map);
List<Map<String,dynamic>> objects(dynamic value)=>(value as List).map(object).toList();
const reactions=['❤️','🔥','😮','😂'];
const overlays=['❤️','🔥','😮','😂','🌍','✨','🌅','🌿','☕','🐾','🌊','❄️','🎈','✈️','😊'];
const reportReasons=['Sexual Content','Violence','Spam','Harassment','Other'];
String requestId()=>List.generate(32,(_)=>Random.secure().nextInt(16).toRadixString(16)).join();
class RippleFailure implements Exception{final String message;const RippleFailure(this.message);}
String errorText(Object e)=>e is RippleFailure?e.message:e is AppwriteException?(e.message??'Appwrite request failed.'):'Connection unavailable. Try again.';
class RippleApi {
 static const endpoint=String.fromEnvironment('APPWRITE_ENDPOINT',defaultValue:'https://fra.cloud.appwrite.io/v1');
 static const project=String.fromEnvironment('APPWRITE_PROJECT_ID',defaultValue:'6b185d1c003b46f1fb17');
 static const functionId=String.fromEnvironment('APPWRITE_FUNCTION_ID',defaultValue:'ripple-api');
 static bool get configured=>project.isNotEmpty&&RegExp(r'^https://[a-z0-9-]+\.cloud\.appwrite\.io/v1$').hasMatch(endpoint);
 static final client=Client().setEndpoint(endpoint).setProject(project);
 final account=Account(client);
 final functions=Functions(client);
 Future<void> connect()async{try{await account.get();}on AppwriteException catch(e){if(e.code!=401)rethrow;await account.createAnonymousSession();}}
 Future<Map<String,dynamic>> call(String name,[Map<String,dynamic> args=const {}])async{
  final r=await functions.createExecution(functionId:functionId,body:jsonEncode({'action':name,'args':args}),headers:const {'content-type':'application/json'},xasync:false);
  if(r.responseBody.isEmpty)throw RippleFailure('Backend execution failed (HTTP ${r.responseStatusCode}). Check Appwrite execution logs.');
  final b=object(jsonDecode(r.responseBody));
  if(b['error']!=null)throw RippleFailure(b['error'].toString());
  return object(b['result']);
 }
 Future<Uint8List> image(String id)async=>base64Decode((await call('imageBytes',{'driftId':id}))['image'] as String);
 Future<Map<String,dynamic>> send(Uint8List bytes,String emoji,String key,{String? questId})async{
  final policy=await call('aiPolicy');
  final threshold=(policy['block'] as num)/100;
  final score=await PhotoModeration.score(bytes);
  if(score==null)throw const RippleFailure('Photo safety check unavailable. Please try again.');
  if(score>=threshold){
   try{await call('recordLocalBlock',{'score':score});}catch(_){}
   throw const RippleFailure('This photo may contain prohibited sexual or graphic content. Please choose another photo.');
  }
  return call('sendDrift',{'image':base64Encode(bytes),'emoji':emoji,'requestId':key,'localSafetyScore':score,if(questId!=null)'questId':questId});
 }
 Future<void> restore(String key)async{
  await connect();
  final r=await call('restoreAccount',{'key':key});
  final tokenId=r['tokenId'],secret=r['secret'];
  if(tokenId is! String||secret is! String)throw const RippleFailure('Recovery unavailable.');
  await account.deleteSession(sessionId:'current');
  await account.createSession(tokenId:tokenId,secret:secret);
 }
 Future<void> log(String event)async{}
}
const notificationKinds=['incoming','country','achievement','quest'];
Map<String,bool> parseNotificationPrefs(dynamic value)=>{for(final kind in notificationKinds)kind:value is Map&&value[kind]==true};
class Session extends ChangeNotifier {
 final api=RippleApi();bool loading=true,registered=false,moderator=false;String? country,error,userId;
 Map<String,bool> notificationPrefs=parseNotificationPrefs(null);
 String? pushError;bool pushConnecting=false;
 Push? _push;PushSubscription? _subscription;String? _pushUser;
 Future<void> _pushQueue=Future.value();bool _disposed=false;
 bool get notificationsEnabled=>notificationPrefs.values.any((v)=>v);
 void _notify(){if(!_disposed)notifyListeners();}
 void _stopPush(){_subscription=null;_push?.close();_push=null;_pushUser=null;}
 Future<void> syncPush(){
  _pushQueue=_pushQueue.then((_)async{
   if(_disposed)return;
   if(!registered||!notificationsEnabled||userId==null){_stopPush();pushError=null;_notify();return;}
   if(_subscription!=null&&_pushUser==userId&&pushError==null)return;
   _stopPush();pushConnecting=true;pushError=null;_notify();
   final id=userId;final push=Push(RippleApi.client);_push=push;_pushUser=id;
   push.onError((_){if(!_disposed&&identical(_push,push)){pushError='Push connection unavailable. Retry from Settings.';_notify();}});
   try{final sub=await push.subscribe(null,(_){},background:true,notifyInForeground:true,retry:true).timeout(const Duration(seconds:20));
    if(_disposed||!registered||!notificationsEnabled||userId!=id||!identical(_push,push)){sub.unsubscribe();push.close();return;}
    _subscription=sub;pushError=null;
   }catch(_){if(identical(_push,push)){_stopPush();pushError='Push connection unavailable. Retry from Settings.';}}
   finally{pushConnecting=false;_notify();}
  });return _pushQueue;
 }
 Future<void> setNotificationPreference(String kind,bool enabled)async{
  final r=await api.call('setNotificationPreference',{'kind':kind,'enabled':enabled});
  notificationPrefs=parseNotificationPrefs(r['notificationPrefs']);_notify();await syncPush();
 }
 @override void dispose(){_disposed=true;super.dispose();}
 Future<void> start()async{loading=true;error=null;notifyListeners();try{await api.connect();final r=await api.call('session');registered=r['registered']==true;country=r['country'] as String?;moderator=r['moderator']==true;userId=r['userId'] as String?;notificationPrefs=parseNotificationPrefs(r['notificationPrefs']);unawaited(syncPush());}catch(e){error=errorText(e);}finally{loading=false;notifyListeners();}}
 Future<void> refreshRole()async{final r=await api.call('session');moderator=r['moderator']==true;userId=r['userId'] as String?;notificationPrefs=parseNotificationPrefs(r['notificationPrefs']);notifyListeners();unawaited(syncPush());}
 Future<void> restore(String key)async{
  _stopPush();notificationPrefs=parseNotificationPrefs(null);
  await api.restore(key);
  await start();
 }
 Future<void> register(String code)async{await api.call('initializeUser',{'country':code,'accepted':true});registered=true;country=code;notificationPrefs=parseNotificationPrefs(null);notifyListeners();}
 Future<void> delete()async{await api.call('deleteAccount');registered=false;notificationPrefs=parseNotificationPrefs(null);_stopPush();try{await api.account.deleteSession(sessionId:'current');}catch(_){}registered=false;moderator=false;country=null;error='Account deleted. Restart Ripple to create a new account.';notifyListeners();}
}

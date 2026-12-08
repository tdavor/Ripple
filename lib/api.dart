import 'development.dart';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_analytics/firebase_analytics.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:firebase_messaging/firebase_messaging.dart';

Map<String, dynamic> object(dynamic value) => Map<String, dynamic>.from(value as Map);
List<Map<String, dynamic>> objects(dynamic value) => (value as List).map(object).toList();
const reactions = ['❤️', '🔥', '😮', '😂'];
const overlays = ['❤️','🔥','😮','😂','🌍','✨','🌅','🌿','☕','🐾','🌊','❄️','🎈','✈️','😊'];
const reportReasons = ['Sexual Content','Violence','Spam','Harassment','Other'];
String requestId() => List.generate(32, (_) => Random.secure().nextInt(16).toRadixString(16)).join();
String errorText(Object e) => e is RemoteFailure ? e.message : e is FirebaseFunctionsException ? (e.message ?? 'Something went wrong.') : 'Could not complete the request. Check your connection and try again.';
class RemoteFailure implements Exception {
  final String message;
  const RemoteFailure(this.message);
}
class RippleApi {
  FirebaseFunctions get functions => FirebaseFunctions.instanceFor(region: 'europe-west1');
  Future<void> enroll() async {await remoteCall('/v1/enroll',const {});}
  Future<Map<String,dynamic>> call(String name, [Map<String,dynamic> args = const {}]) async {
    if(!remoteTesting)return object((await functions.httpsCallable(name,options: HttpsCallableOptions(timeout: const Duration(seconds: 130))).call(args)).data);
    return remoteCall('/v1/call/$name',args);
  }
  Future<Map<String,dynamic>> remoteCall(String path,Map<String,dynamic> args) async {
    final client=HttpClient()..connectionTimeout=const Duration(seconds:15);
    try{
      final request=await client.postUrl(remoteEndpoint!.resolve(path));
      request.followRedirects=false;
      request.headers.contentType=ContentType.json;
      request.headers.set(HttpHeaders.authorizationHeader,'Bearer ${remoteTesterCode!}');
      request.write(jsonEncode(args));
      final response=await request.close().timeout(const Duration(seconds:110));
      final text=await utf8.decoder.bind(response).join().timeout(const Duration(seconds:30));
      final body=object(jsonDecode(text));
      if(response.statusCode!=200)throw RemoteFailure(body['error'] is String?body['error'] as String:'Remote test request failed.');
      return object(body['result']);
    }on RemoteFailure{rethrow;}catch(_){throw const RemoteFailure('Remote server unavailable. Check the HTTPS address and whether the PC is running.');}
    finally{client.close(force:true);}
  }
  Future<Uint8List> image(String id) async => base64Decode((await call('imageBytes',{'driftId':id}))['image'] as String);
  Future<Map<String,dynamic>> send(Uint8List bytes,String emoji,String key,{String? questId}) => call('sendDrift',{'image':base64Encode(bytes),'emoji':emoji,'requestId':key,if(questId!=null)'questId':questId});
  Future<void> log(String event) async {if(localDevelopment)return;try {await FirebaseAnalytics.instance.logEvent(name:event);} catch (_) {}}
}
class Session extends ChangeNotifier {
  final api = RippleApi();
  bool loading=true, registered=false, moderator=false;
  String? country, error;
  Future<void> start() async {
    loading=true;error=null;notifyListeners();
    try {
      if(!remoteTesting&&FirebaseAuth.instance.currentUser==null) await FirebaseAuth.instance.signInAnonymously();
      if(remoteTesting)await api.enroll();
      final result=await api.call('session');registered=result['registered']==true;country=result['country'] as String?;
      moderator=!remoteTesting&&(await FirebaseAuth.instance.currentUser!.getIdTokenResult(true)).claims?['moderator']==true;
    } catch(e){error=errorText(e);} finally {loading=false;notifyListeners();}
  }
  Future<void> register(String code) async {await api.call('initializeUser',{'country':code,'accepted':true});registered=true;country=code;notifyListeners();}
  Future<void> delete() async {await api.call('deleteAccount');if(!localDevelopment)try{final prefs=await SharedPreferences.getInstance();await prefs.remove('ripple_push');await FirebaseMessaging.instance.setAutoInitEnabled(false);await FirebaseMessaging.instance.deleteToken();}catch(_){}if(!remoteTesting){await FirebaseAuth.instance.signOut();}else{final prefs=await SharedPreferences.getInstance();await prefs.remove('ripple_remote_device_'+remoteEndpoint!.host);remoteTesterCode=null;error='Test account deleted. Close and reopen Ripple to connect again.';}registered=false;country=null;moderator=false;notifyListeners();}
}

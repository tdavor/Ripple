import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:firebase_analytics/firebase_analytics.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'api.dart';
import 'development.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'world.dart';
import 'screens.dart';

const red=Color(0xffff414b);
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(statusBarColor:Colors.transparent,statusBarIconBrightness:Brightness.light,systemNavigationBarColor:Colors.black));
  final world=await World.load();
  if(localDevelopment){
    final prefs=await SharedPreferences.getInstance();
    runApp(MaterialApp(theme:rippleTheme(),debugShowCheckedModeBanner:false,home:LocalConnection(initialHost:prefs.getString('ripple_local_host')??localHost,connect:(host,code)async{await prefs.setString('ripple_local_host',host);await startRipple(world,host,code);} )));
  }else{await startRipple(world,'','');}
}
Future<void> startRipple(World world,String host,String code) async {
  try {
    if(localDevelopment){
      if(!kDebugMode) throw StateError('Local development requires a debug APK.');
      remoteEndpoint=remoteAddress(host);remoteTesterCode=remoteEndpoint==null?null:code;
      if(!remoteTesting){
      await Firebase.initializeApp(options:const FirebaseOptions(apiKey:'AIzaSy000000000000000000000000000000000',appId:'1:123456789012:android:0123456789abcdef',messagingSenderId:'123456789012',projectId:'demo-ripple',storageBucket:'demo-ripple.appspot.com'));
      await FirebaseAuth.instance.useAuthEmulator(host,9099,automaticHostMapping:false);
      FirebaseFunctions.instanceFor(region:'europe-west1').useFunctionsEmulator(host,5001,automaticHostMapping:false);
      }
    }else{
      await Firebase.initializeApp();
      await FirebaseAppCheck.instance.activate(androidProvider:kDebugMode?AndroidProvider.debug:AndroidProvider.playIntegrity);
      final prefs=await SharedPreferences.getInstance();
      await FirebaseAnalytics.instance.setAnalyticsCollectionEnabled(prefs.getBool('analytics')??false);
    }
    runApp(RippleApp(world:world,host:host));
  } catch(e){runApp(MaterialApp(theme:rippleTheme(),home:const Scaffold(body:Center(child:Padding(padding:EdgeInsets.all(32),child:Text('Ripple\n\nBackend initialization failed. See the local development setup guide.',textAlign:TextAlign.center))))));}
}
ThemeData rippleTheme()=>ThemeData(useMaterial3:true,brightness:Brightness.dark,scaffoldBackgroundColor:Colors.black,colorScheme:ColorScheme.fromSeed(seedColor:red,brightness:Brightness.dark).copyWith(primary:red,onPrimary:Colors.black,surface:const Color(0xff141419)),appBarTheme:const AppBarTheme(backgroundColor:Colors.black,foregroundColor:Colors.white,scrolledUnderElevation:0),filledButtonTheme:FilledButtonThemeData(style:FilledButton.styleFrom(minimumSize:const Size.fromHeight(58),shape:RoundedRectangleBorder(borderRadius:BorderRadius.circular(18)),textStyle:const TextStyle(fontWeight:FontWeight.w800,fontSize:16))),outlinedButtonTheme:OutlinedButtonThemeData(style:OutlinedButton.styleFrom(minimumSize:const Size.fromHeight(54),shape:RoundedRectangleBorder(borderRadius:BorderRadius.circular(18)),foregroundColor:Colors.white,side:const BorderSide(color:Color(0xff36363b)))),textTheme:const TextTheme(displaySmall:TextStyle(fontSize:42,fontWeight:FontWeight.w800,letterSpacing:-2,height:1.04),headlineMedium:TextStyle(fontSize:29,fontWeight:FontWeight.w800,letterSpacing:-.8),bodyLarge:TextStyle(fontSize:16,height:1.5),bodyMedium:TextStyle(fontSize:14,height:1.4)));
class RippleApp extends StatefulWidget {
  final World world;final String host;const RippleApp({super.key,required this.world,this.host=''});
  @override State<RippleApp> createState()=>_RippleAppState();
}
class _RippleAppState extends State<RippleApp>{
  final session=Session();
  @override void initState(){super.initState();session.start();}
  @override void dispose(){session.dispose();super.dispose();}
  @override Widget build(BuildContext context)=>MaterialApp(title:localDevelopment?'Ripple LOCAL':'Ripple',debugShowCheckedModeBanner:false,theme:rippleTheme(),home:ListenableBuilder(listenable:session,builder:(context,_)=>session.loading?const Scaffold(body:Center(child:CircularProgressIndicator())):session.error!=null?Scaffold(body:SafeArea(child:Padding(padding:const EdgeInsets.all(28),child:Column(mainAxisAlignment:MainAxisAlignment.center,children:[Text(localDevelopment?'Local server unavailable · ${widget.host}':'Connection unavailable'),const SizedBox(height:12),Text(session.error!),const SizedBox(height:24),FilledButton(onPressed:session.start,child:const Text('Retry'))])))):session.registered?HomeScreen(session:session,world:widget.world):Onboarding(session:session,world:widget.world)));
}

class LocalConnection extends StatefulWidget {
  final String initialHost;
  final Future<void> Function(String,String) connect;
  const LocalConnection({super.key,required this.initialHost,required this.connect});
  @override State<LocalConnection> createState()=>_LocalConnectionState();
}
class _LocalConnectionState extends State<LocalConnection>{
  late final TextEditingController host=TextEditingController(text:widget.initialHost);
  final code=TextEditingController();
  bool get isRemote=>remoteAddress(host.text.trim())!=null;
  bool busy=false;
  String? error;
  @override void dispose(){host.dispose();code.dispose();super.dispose();}
  Future<void> submit()async{
    final value=host.text.trim();
    if(!isPrivateHost(value)&&remoteAddress(value)==null){setState(()=>error='Enter a private IPv4 address or HTTPS tester URL.');return;}
    if(isRemote&&!validTesterCode(code.text.trim())){setState(()=>error='Enter your private 64-character tester code.');return;}
    setState((){busy=true;error=null;});
    try{await widget.connect(value,code.text.trim());}catch(e){if(mounted)setState(()=>error='Could not initialize the local backend.');}finally{if(mounted)setState(()=>busy=false);}
  }
  @override Widget build(BuildContext context)=>Scaffold(body:SafeArea(child:ListView(padding:const EdgeInsets.all(28),children:[
    const SizedBox(height:48),
    const Icon(Icons.wifi,size:72,color:red),
    const SizedBox(height:24),
    Text('Ripple LOCAL',style:Theme.of(context).textTheme.headlineMedium),
    const SizedBox(height:12),
    const Text('Connect over trusted Wi-Fi, or enter the private HTTPS testing address and invitation code. No production Firebase services are used.'),
    const SizedBox(height:24),
    TextField(controller:host,enabled:!busy,keyboardType:TextInputType.url,autocorrect:false,onChanged:(_)=>setState(()=>error=null),decoration:InputDecoration(labelText:'PC IPv4 or HTTPS address',hintText:'192.168.1.100 or https://…',errorText:error,border:const OutlineInputBorder()),onSubmitted:(_){if(!busy)submit();}),
    if(isRemote)...[const SizedBox(height:16),TextField(controller:code,enabled:!busy,obscureText:true,autocorrect:false,enableSuggestions:false,decoration:const InputDecoration(labelText:'Private tester code',border:OutlineInputBorder())),const SizedBox(height:8),const Text('Use your own code. It is not stored on this phone; keep it private.')],
    const SizedBox(height:20),
    FilledButton(onPressed:busy?null:submit,child:Text(busy?'Connecting…':'Connect')),
    const SizedBox(height:12),
    const Text('Run the local server first. To change the address, fully close and reopen Ripple.')
  ])));
}

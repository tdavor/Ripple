import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'api.dart';
import 'world.dart';
import 'screens.dart';
import 'app_info.dart';

const red=Color(0xffff414b);
Future<void> main() async {
 WidgetsFlutterBinding.ensureInitialized();
 SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(statusBarColor:Colors.transparent,statusBarIconBrightness:Brightness.light,systemNavigationBarColor:Colors.black));
 final world=await World.load();
 if(!RippleApi.configured){
   runApp(MaterialApp(theme:rippleTheme(),home:const Scaffold(body:Center(child:Padding(padding:EdgeInsets.all(24),child:Text('Appwrite project not configured. Build with the project ID and endpoint.'))))));
   return;
 }
 runApp(RippleApp(world:world));
}
ThemeData rippleTheme()=>ThemeData(useMaterial3:true,brightness:Brightness.dark,scaffoldBackgroundColor:Colors.black,colorScheme:ColorScheme.fromSeed(seedColor:red,brightness:Brightness.dark).copyWith(primary:red,onPrimary:Colors.black,surface:const Color(0xff141419)),appBarTheme:const AppBarTheme(backgroundColor:Colors.black,foregroundColor:Colors.white,scrolledUnderElevation:0),filledButtonTheme:FilledButtonThemeData(style:FilledButton.styleFrom(minimumSize:const Size.fromHeight(58),shape:RoundedRectangleBorder(borderRadius:BorderRadius.circular(18)),textStyle:const TextStyle(fontWeight:FontWeight.w800,fontSize:16))),outlinedButtonTheme:OutlinedButtonThemeData(style:OutlinedButton.styleFrom(minimumSize:const Size.fromHeight(54),shape:RoundedRectangleBorder(borderRadius:BorderRadius.circular(18)),foregroundColor:Colors.white,side:const BorderSide(color:Color(0xff36363b)))),textTheme:const TextTheme(displaySmall:TextStyle(fontSize:42,fontWeight:FontWeight.w800,letterSpacing:-2,height:1.04),headlineMedium:TextStyle(fontSize:29,fontWeight:FontWeight.w800,letterSpacing:-.8),bodyLarge:TextStyle(fontSize:16,height:1.5),bodyMedium:TextStyle(fontSize:14,height:1.4)));
class RippleApp extends StatefulWidget {
  final World world;final String host;const RippleApp({super.key,required this.world,this.host=''});
  @override State<RippleApp> createState()=>_RippleAppState();
}
class _RippleAppState extends State<RippleApp>{
  final session=Session();
  final navKey=GlobalKey<NavigatorState>();
  @override void initState(){super.initState();start();}
  Future<void> start()async{await session.start();if(!mounted||session.error!=null)return;WidgetsBinding.instance.addPostFrameCallback((_){final context=navKey.currentContext;if(mounted&&context!=null)UpdateChecker.check(context,session.api);});}
  @override void dispose(){session.dispose();super.dispose();}
  @override Widget build(BuildContext context)=>MaterialApp(navigatorKey:navKey,title:'Ripple',debugShowCheckedModeBanner:false,theme:rippleTheme(),home:ListenableBuilder(listenable:session,builder:(context,_)=>session.loading?const Scaffold(body:Center(child:CircularProgressIndicator())):session.error!=null?Scaffold(body:SafeArea(child:Padding(padding:const EdgeInsets.all(28),child:Column(mainAxisAlignment:MainAxisAlignment.center,children:[const Text('Connection unavailable'),const SizedBox(height:12),Text(session.error!),const SizedBox(height:24),FilledButton(onPressed:start,child:const Text('Retry'))])))):session.registered?HomeScreen(session:session,world:widget.world):Onboarding(session:session,world:widget.world)));
}


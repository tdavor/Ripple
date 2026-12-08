import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'dart:math' as math;
class World {
  final Map<String,dynamic> countries;
  final List<List<Offset>> polygons;
  World(this.countries,this.polygons);
  static Future<World> load() async {
    final data=jsonDecode(await rootBundle.loadString('assets/world.json')) as Map<String,dynamic>;
    return World(Map<String,dynamic>.from(data['countries']), (data['polygons'] as List).map((p)=>(p as List).map((v)=>Offset((v[0] as num).toDouble(),(v[1] as num).toDouble())).toList()).toList());
  }
  String name(String? code) => countries[code]?['name'] as String? ?? 'Unknown';
  Offset? point(String code){final v=countries[code];if(v==null||v['lat']==null||v['lon']==null)return null;return Offset((v['lon'] as num).toDouble(),(v['lat'] as num).toDouble());}
}
class WorldMap extends StatelessWidget {
  final World world;final List<String> chain;final double progress;final bool flight;
  const WorldMap({super.key,required this.world,required this.chain,this.progress=1,this.flight=false});
  @override Widget build(BuildContext context)=>AspectRatio(aspectRatio:1.75,child:ClipRRect(borderRadius:BorderRadius.circular(20),child:CustomPaint(painter:MapPainter(world,chain,progress,flight),child:const SizedBox.expand())));
}
class MapPainter extends CustomPainter {
  final World world; final List<String> chain; final double progress; final bool flight;
  MapPainter(this.world,this.chain,this.progress,this.flight);
  static const red=Color(0xffff414b);
  @override void paint(Canvas canvas,Size s){
    canvas.drawRect(Offset.zero&s,Paint()..color=const Color(0xff141419));
    final scale=math.min(s.width/360,s.height/165); final center=Offset(s.width/2,s.height/2);
    Offset project(Offset p)=>center+Offset(p.dx*scale,-p.dy*scale);
    final grid=Paint()..color=const Color(0xff24242b)..strokeWidth=.5;
    for(int x=-180;x<=180;x+=30)canvas.drawLine(project(Offset(x.toDouble(),-80)),project(Offset(x.toDouble(),80)),grid);
    for(int y=-60;y<=60;y+=30)canvas.drawLine(project(Offset(-180,y.toDouble())),project(Offset(180,y.toDouble())),grid);
    final land=Paint()..color=const Color(0xff37373f);final border=Paint()..color=const Color(0xff505059)..style=PaintingStyle.stroke..strokeWidth=.4;
    for(final poly in world.polygons){if(poly.isEmpty)continue;final start=project(poly.first);final path=Path()..moveTo(start.dx,start.dy);for(final p in poly.skip(1)){final v=project(p);path.lineTo(v.dx,v.dy);}path.close();canvas.drawPath(path,land);canvas.drawPath(path,border);}
    final points=chain.map(world.point).whereType<Offset>().toList();
    final stroke=Paint()..color=red..style=PaintingStyle.stroke..strokeWidth=1.8;
    final phase=progress.clamp(0.0,1.0).toDouble()*math.max(0,points.length-1);
    for(int i=1;i<points.length;i++){
      final fraction=(phase-(i-1)).clamp(0.0,1.0).toDouble();if(fraction<=0)break;
      final a=project(points[i-1]);final raw=points[i];final prev=points[i-1];double dx=raw.dx-prev.dx;if(dx>180)dx-=360;if(dx< -180)dx+=360;final b=project(Offset(prev.dx+dx,raw.dy));
      final mid=Offset((a.dx+b.dx)/2,math.min(a.dy,b.dy)-math.min(30,(a-b).distance*.16));
      final path=Path()..moveTo(a.dx,a.dy)..quadraticBezierTo(mid.dx,mid.dy,b.dx,b.dy);
      final visible=Path();for(final metric in path.computeMetrics()){visible.addPath(metric.extractPath(0,metric.length*fraction),Offset.zero);}
      canvas.drawPath(visible,stroke);if((b.dx<0||b.dx>s.width)){canvas.save();canvas.translate(b.dx<0?360*scale:-360*scale,0);canvas.drawPath(visible,stroke);canvas.restore();}
    }
    for(var i=0;i<points.length;i++){if(i>phase+.00001)break;final v=project(points[i]);canvas.drawCircle(v,5,Paint()..color=red.withAlpha(55));canvas.drawCircle(v,i==0?4:2.8,Paint()..color=i==0?Colors.white:red);}
    if(flight){final a=points.isEmpty?center:project(points.first);final b=Offset(s.width*.88,s.height*.22);final t=progress.clamp(0,1).toDouble();final pos=Offset.lerp(a,b,t)!+Offset(0,-math.sin(t*math.pi)*s.height*.25);canvas.drawLine(a,pos,Paint()..color=red.withAlpha(100)..strokeWidth=1);canvas.save();canvas.translate(pos.dx,pos.dy);canvas.rotate(-.25);canvas.drawRRect(RRect.fromRectAndRadius(const Rect.fromLTWH(-13,-10,26,20),const Radius.circular(3)),Paint()..color=Colors.white);canvas.drawRect(const Rect.fromLTWH(-10,-7,20,13),Paint()..color=red);canvas.restore();}
  }
  @override bool shouldRepaint(covariant MapPainter old)=>old.progress!=progress||old.chain!=chain||old.flight!=flight;
}

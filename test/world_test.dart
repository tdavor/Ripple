import 'package:flutter_test/flutter_test.dart';
import 'package:ripple/world.dart';
import 'package:ripple/api.dart';
void main(){
 TestWidgetsFlutterBinding.ensureInitialized();
 test('country data and geography',()async{final world=await World.load();expect(world.name('SE'),'Sweden');expect(world.name('HR'),'Croatia');expect(world.point('DE'),isNotNull);expect(world.polygons,isNotEmpty);});
 test('request ids and reaction set',(){expect(requestId(),matches(RegExp(r'^[a-f0-9]{32}$')));expect(requestId(),isNot(requestId()));expect(reactions.length,4);});
}

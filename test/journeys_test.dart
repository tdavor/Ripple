import 'package:flutter_test/flutter_test.dart';
import 'package:ripple/journeys.dart';
void main(){
 test('passport flags use regional indicator code points',(){expect(flag('HR'),'🇭🇷');expect(flag('se'),'🇸🇪');expect(flag('bad'),'🌐');});
 test('duration labels are bounded and readable',(){expect(durationLabel(-1),'0 min');expect(durationLabel(2*86400000),'2 days');expect(durationLabel(7200000),'2 hours');});
 test('achievement IDs unique and complete',(){expect(badgeCatalog.length,9);expect(badgeCatalog.map((b)=>b[0]).toSet().length,9);});
}

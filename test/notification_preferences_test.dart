import 'package:flutter_test/flutter_test.dart';
import 'package:ripple/api.dart';
void main(){
 test('notification preferences are opt-in and parse only known true flags',(){
  expect(parseNotificationPrefs(null).values.every((v)=>!v),true);
  expect(parseNotificationPrefs({'incoming':true,'country':false,'quest':'true','unknown':true}),{'incoming':true,'country':false,'achievement':false,'quest':false});
 });
}

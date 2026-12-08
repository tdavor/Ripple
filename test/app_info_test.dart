import 'package:flutter_test/flutter_test.dart';
import 'package:ripple/app_info.dart';
void main(){
 test('numeric version ordering',(){
  expect(newerRelease([1,2,99,999]),false);
  expect(newerRelease([1,3,2,appBuild]),false);
  expect(newerRelease([1,3,2,appBuild+1]),true);
  expect(newerRelease([1,3,3,1]),true);
  expect(newerRelease([1,3,2,'invalid']),false);
 });
}

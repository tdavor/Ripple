import 'package:flutter_test/flutter_test.dart';
import 'package:ripple/app_info.dart';
void main(){
 test('numeric version ordering',(){
  final v=appVersion.split('.').map(int.parse).toList();
  expect(newerRelease([v[0],v[1],v[2],appBuild]),false);
  expect(newerRelease([v[0],v[1],v[2],appBuild+1]),true);
  expect(newerRelease([v[0],v[1],v[2]+1,1]),true);
  expect(newerRelease([v[0],v[1]+1,0,1]),true);
  expect(newerRelease([v[0],v[1],v[2]-1,999999]),false);
  expect(newerRelease([v[0],v[1],v[2],'invalid']),false);
  expect(newerRelease([v[0],v[1],v[2]]),false);
 });
}

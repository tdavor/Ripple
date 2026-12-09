import 'package:flutter_test/flutter_test.dart';
import 'package:ripple/app_info.dart';
void main(){
 test('public release feed requires every official uploaded APK and ignores drafts',(){
  Map<String,dynamic> item(String tag,{bool draft=false,bool complete=true})=>{'tag_name':tag,'draft':draft,'assets':requiredApks.take(complete?4:1).map((name)=>{'name':name,'state':'uploaded','size':10}).toList()};
  final chosen=selectPublicRelease([item('v1.5.2-appwrite-beta.9'),item('v1.5.2-appwrite-beta.10'),item('v9.0.0-appwrite-beta.1',draft:true),item('v8.0.0-appwrite-beta.1',complete:false),item('invalid')]);
  expect(chosen?['tag'],'v1.5.2-appwrite-beta.10');
  expect(selectPublicRelease([item('v1.5.2-appwrite-beta.1',complete:false)]),isNull);
  expect(repositoryUrl,'https://github.com/tdavor/Ripple');
  expect(publicReleaseApi,'https://api.github.com/repos/tdavor/Ripple/releases?per_page=30');
 });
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

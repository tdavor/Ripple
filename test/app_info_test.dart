import 'package:flutter_test/flutter_test.dart';
import 'package:ripple/app_info.dart';
import 'package:ripple/update_installer.dart';
void main(){
 test('public release feed requires every official uploaded APK and ignores drafts',(){
  Map<String,dynamic> item(String tag,{bool draft=false,bool complete=true})=>{'tag_name':tag,'draft':draft,'assets':requiredApks.take(complete?4:1).map((name)=>{'name':name,'state':'uploaded','size':10,'digest':'sha256:'+List.filled(64,'a').join()}).toList()};
  final chosen=selectPublicRelease([item('v1.5.2-appwrite-beta.9'),item('v1.5.2-appwrite-beta.10'),item('v9.0.0-appwrite-beta.1',draft:true),item('v8.0.0-appwrite-beta.1',complete:false),item('invalid')]);
  expect(chosen?['tag'],'v1.5.2-appwrite-beta.10');
  expect(selectPublicRelease([item('v1.5.2-appwrite-beta.1',complete:false)]),isNull);
  expect(repositoryUrl,'https://github.com/tdavor/Ripple');
  expect(publicReleaseApi,'https://api.github.com/repos/tdavor/Ripple/releases?per_page=30');
 });
 test('release without a verified digest is ignored',(){
  final item={'tag_name':'v1.5.8-appwrite-beta.99','draft':false,'assets':requiredApks.map((name)=>{'name':name,'state':'uploaded','size':10}).toList()};
  expect(selectPublicRelease([item]),isNull);
 });
 test('update asset keeps installed ABI versionCode family and rejects unknown offsets',(){
  final assets={for(final n in requiredApks)n:{'name':n}};
  expect(selectUpdateAsset(assets,{'abis':['arm64-v8a','armeabi-v7a'],'versionCode':1062},62)?['name'],'Ripple-armeabi-v7a.apk');
  expect(selectUpdateAsset(assets,{'abis':['arm64-v8a','armeabi-v7a'],'versionCode':2062},62)?['name'],'Ripple-arm64-v8a.apk');
  expect(selectUpdateAsset(assets,{'abis':['x86_64'],'versionCode':62},62)?['name'],'Ripple-x86_64.apk');
  expect(selectUpdateAsset(assets,{'abis':['arm64-v8a'],'versionCode':3062},62),isNull);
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

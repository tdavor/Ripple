// Explicit local-only default. Never point demo builds at a live project.
const localDevelopment = bool.fromEnvironment('RIPPLE_LOCAL', defaultValue: true);
const localHost = String.fromEnvironment('RIPPLE_HOST', defaultValue: '');
bool isPrivateHost(String value) {
  final parts=value.split('.');
  if(parts.length!=4||parts.any((p)=>!RegExp(r'^\d{1,3}$').hasMatch(p)))return false;
  final a=parts.map(int.parse).toList();
  if(a.any((v)=>v>255))return false;
  return a[0]==10||(a[0]==172&&a[1]>=16&&a[1]<=31)||(a[0]==192&&a[1]==168)||value=='127.0.0.1';
}

Uri? remoteAddress(String value){
  final uri=Uri.tryParse(value);
  if(uri==null||uri.scheme!='https'||!RegExp(r'^[a-z0-9-]+\.trycloudflare\.com$').hasMatch(uri.host)||uri.hasPort||uri.userInfo.isNotEmpty||uri.hasQuery||uri.hasFragment||(uri.path.isNotEmpty&&uri.path!='/'))return null;
  return Uri(scheme:'https',host:uri.host);
}
bool validTesterCode(String value)=>RegExp(r'^[a-f0-9]{64}$').hasMatch(value);
Uri? remoteEndpoint;
String? remoteTesterCode;
bool get remoteTesting=>localDevelopment&&remoteEndpoint!=null;

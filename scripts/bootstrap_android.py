#!/usr/bin/env python3
"""Generate platform scaffold using locally installed Flutter; preserve app source."""
import pathlib, subprocess, shutil, tempfile, sys
root=pathlib.Path(__file__).resolve().parents[1]
flutter=shutil.which('flutter')
if not flutter: sys.exit('Flutter SDK not found. Install Flutter and put flutter on PATH.')
# Generate platform files separately to avoid overwriting application sources.
if not (root/'android').exists():
    with tempfile.TemporaryDirectory() as temp:
        project=pathlib.Path(temp)/'ripple'
        subprocess.run([flutter,'create','--no-pub','--platforms=android','--org','se.kutija','--project-name','ripple',str(project)],check=True)
        shutil.copytree(project/'android',root/'android')
        if (project/'.metadata').exists(): shutil.copy2(project/'.metadata',root/'.metadata')
manifest=root/'android/app/src/main/AndroidManifest.xml'
s=manifest.read_text().replace('android:label="ripple"','android:label="Ripple"')
if 'android.permission.INTERNET' not in s: s=s.replace('<application','<uses-permission android:name="android.permission.INTERNET" />\n    <application',1)
if 'android.permission.POST_NOTIFICATIONS' not in s: s=s.replace('<application','<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n    <application',1)
# Camera is delegated to the installed camera app via image_picker (no direct camera permission).
if 'firebase_analytics_collection_enabled' not in s:s=s.replace('</application>','    <meta-data android:name="firebase_analytics_collection_enabled" android:value="false" />\n    </application>')
if 'firebase_messaging_auto_init_enabled' not in s:s=s.replace('</application>','    <meta-data android:name="firebase_messaging_auto_init_enabled" android:value="false" />\n    </application>')
if 'android:allowBackup' not in s:s=s.replace('<application','<application android:allowBackup="false"',1)
manifest.write_text(s)
# HTTP is allowed ONLY in debug builds for the local emulator via USB reverse.
debug_manifest=root/'android/app/src/debug/AndroidManifest.xml'
debug_manifest.parent.mkdir(parents=True,exist_ok=True)
debug_manifest.write_text('<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-permission android:name="android.permission.INTERNET"/><application android:usesCleartextTraffic="true"/></manifest>')
# Android 23 is required by the Firebase SDK family used here.
for gradle in [root/'android/app/build.gradle.kts',root/'android/app/build.gradle']:
    if gradle.exists():
        s=gradle.read_text().replace('minSdk = flutter.minSdkVersion','minSdk = 23').replace('minSdkVersion flutter.minSdkVersion','minSdkVersion 23')
        gradle.write_text(s)
# Generate a vector launcher icon, replacing the Flutter stock icon.
res=root/'android/app/src/main/res';drawable=res/'drawable';drawable.mkdir(exist_ok=True)
(drawable/'ripple_icon.xml').write_text('''<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108"><path android:fillColor="#09090B" android:pathData="M0,0h108v108h-108z"/><path android:fillColor="#00000000" android:strokeColor="#FF414B" android:strokeWidth="3" android:pathData="M54,14a40,40 0,1 0,0,80a40,40 0,1 0,0,-80Z"/><path android:fillColor="#00000000" android:strokeColor="#FF414B" android:strokeWidth="4" android:pathData="M54,27a27,27 0,1 0,0,54a27,27 0,1 0,0,-54Z"/><path android:fillColor="#FF414B" android:pathData="M54,44a10,10 0,1 0,0,20a10,10 0,1 0,0,-20Z"/></vector>''')
s=manifest.read_text().replace('@mipmap/ic_launcher','@drawable/ripple_icon');manifest.write_text(s)
print('Android scaffold ready. Run flutter pub get, then flutterfire configure.')

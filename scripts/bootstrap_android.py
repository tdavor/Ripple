#!/usr/bin/env python3
"""Generate platform scaffold using locally installed Flutter; preserve app source."""
import pathlib, subprocess, shutil, tempfile, sys, re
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
if 'android.permission.REQUEST_INSTALL_PACKAGES' not in s: s=s.replace('<application','<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n    <application',1)
# Camera is delegated to the installed camera app via image_picker (no direct camera permission).
if 'android:allowBackup' not in s:s=s.replace('<application','<application android:allowBackup="false"',1)
manifest.write_text(s)
# Android 23 and Java API desugaring required by Appwrite dependencies.
for gradle in [root/'android/app/build.gradle.kts',root/'android/app/build.gradle']:
    if gradle.exists():
        s=gradle.read_text().replace('minSdk = flutter.minSdkVersion','minSdk = 23').replace('minSdkVersion flutter.minSdkVersion','minSdkVersion 23')
        # Flutter generates Kotlin DSL today; retain support for older Groovy scaffolds.
        kotlin = gradle.suffix == '.kts'
        if 'coreLibraryDesugaringEnabled' not in s and 'isCoreLibraryDesugaringEnabled' not in s:
            setting = 'isCoreLibraryDesugaringEnabled = true' if kotlin else 'coreLibraryDesugaringEnabled true'
            s, count = re.subn(r'compileOptions\s*\{', lambda m: m.group(0) + '\n        ' + setting, s, count=1)
            if count != 1: sys.exit('Could not locate Android compileOptions block.')
        if 'com.android.tools:desugar_jdk_libs:' not in s:
            dep = 'coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")' if kotlin else "coreLibraryDesugaring 'com.android.tools:desugar_jdk_libs:2.1.4'"
            if re.search(r'^dependencies\s*\{', s, re.M):
                s = re.sub(r'^dependencies\s*\{', lambda m: m.group(0) + '\n    ' + dep, s, count=1, flags=re.M)
            else:
                s += '\n\ndependencies {\n    ' + dep + '\n}\n'
        # Compressed native libraries reduce download size. Android extracts them
        # on install; installed disk use can increase. Model bytes stay unchanged.
        if 'useLegacyPackaging' not in s:
            setting = '\n    packaging { jniLibs { useLegacyPackaging = true } }' if kotlin else '\n    packagingOptions { jniLibs { useLegacyPackaging true } }'
            s, count = re.subn(r'\bandroid\s*\{', lambda m: m.group(0) + setting, s, count=1)
            if count != 1: sys.exit('Could not locate Android packaging block.')
        # Explicit R8 and resource shrinking for the optimized beta.
        if 'isMinifyEnabled' not in s and not re.search(r'\bminifyEnabled\b', s):
            shrink = '\n            isMinifyEnabled = true\n            isShrinkResources = true' if kotlin else '\n            minifyEnabled true\n            shrinkResources true'
            s, count = re.subn(r'\brelease\s*\{', lambda m: m.group(0) + shrink, s, count=1)
            if count != 1: sys.exit('Could not locate Android release build type.')
        if 'com.microsoft.onnxruntime:onnxruntime-android:' not in s:
            dep = 'implementation("com.microsoft.onnxruntime:onnxruntime-android:1.23.2")' if kotlin else "implementation 'com.microsoft.onnxruntime:onnxruntime-android:1.23.2'"
            if re.search(r'^dependencies\s*\{', s, re.M):
                s = re.sub(r'^dependencies\s*\{', lambda m: m.group(0) + '\n    ' + dep, s, count=1, flags=re.M)
            else:
                s += '\n\ndependencies {\n    ' + dep + '\n}\n'
        if 'ripple-image-safety.pro' not in s:
            rule = '\n            proguardFiles("ripple-image-safety.pro")' if kotlin else "\n            proguardFiles 'ripple-image-safety.pro'"
            s, count = re.subn(r'\brelease\s*\{', lambda m: m.group(0) + rule, s, count=1)
            if count != 1: sys.exit('Could not locate release build type for ONNX keep rules.')
        (gradle.parent/'ripple-image-safety.pro').write_text('-keep class ai.onnxruntime.** { *; }\n')
        gradle.write_text(s)
# Integrate the native Android channel and bundle the verified model for offline inference.
native = root/'android/app/src/main/kotlin/se/kutija/ripple'
native.mkdir(parents=True, exist_ok=True)
(native/'NudityPolicy.kt').unlink(missing_ok=True)
for source in (root/'android_native').glob('*.kt'):
    shutil.copy2(source, native/source.name)
subprocess.run([sys.executable, str(root/'scripts/prepare_image_safety.py')], check=True)
# Generate a vector launcher icon, replacing the Flutter stock icon.
res=root/'android/app/src/main/res';drawable=res/'drawable';drawable.mkdir(exist_ok=True)
(drawable/'ripple_icon.xml').write_text('''<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108"><path android:fillColor="#09090B" android:pathData="M0,0h108v108h-108z"/><path android:fillColor="#00000000" android:strokeColor="#FF414B" android:strokeWidth="3" android:pathData="M54,14a40,40 0,1 0,0,80a40,40 0,1 0,0,-80Z"/><path android:fillColor="#00000000" android:strokeColor="#FF414B" android:strokeWidth="4" android:pathData="M54,27a27,27 0,1 0,0,54a27,27 0,1 0,0,-54Z"/><path android:fillColor="#FF414B" android:pathData="M54,44a10,10 0,1 0,0,20a10,10 0,1 0,0,-20Z"/></vector>''')
(drawable/'ripple_notification.xml').write_text('''<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24"><path android:fillColor="#FFFFFF" android:pathData="M12,9a3,3 0,1 0,0,6a3,3 0,1 0,0,-6Z"/><path android:fillColor="#00000000" android:strokeColor="#FFFFFF" android:strokeWidth="1.7" android:pathData="M12,4a8,8 0,1 0,0,16a8,8 0,1 0,0,-16Z"/></vector>''')
s=manifest.read_text().replace('@mipmap/ic_launcher','@drawable/ripple_icon')
if 'io.appwrite.flutter.push.notification_icon' not in s:s=s.replace('</application>','<meta-data android:name="io.appwrite.flutter.push.notification_icon" android:resource="@drawable/ripple_notification" />\n    </application>')
if 'se.kutija.ripple.RippleUpdateFileProvider' not in s:
    s=s.replace('</application>','<provider android:name="se.kutija.ripple.RippleUpdateFileProvider" android:authorities="${applicationId}.ripple_updates" android:exported="false" android:grantUriPermissions="true"><meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/ripple_update_paths" /></provider>\n    </application>')
xml=res/'xml';xml.mkdir(exist_ok=True)
(xml/'ripple_update_paths.xml').write_text('<paths xmlns:android="http://schemas.android.com/apk/res/android"><cache-path name="updates" path="ripple_updates/" /></paths>')
manifest.write_text(s)
print('Android scaffold ready. Run flutter pub get, then configure Appwrite project defines.')

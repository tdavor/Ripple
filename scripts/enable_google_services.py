#!/usr/bin/env python3
"""Add Google Services Gradle plugin if FlutterFire CLI is not used (CI)."""
from pathlib import Path
root=Path(__file__).resolve().parents[1]
settings=root/'android/settings.gradle.kts';app=root/'android/app/build.gradle.kts'
if not settings.exists() or not app.exists(): raise SystemExit('Expected modern Flutter Kotlin Gradle scaffold.')
s=settings.read_text()
if 'com.google.gms.google-services' not in s:settings.write_text(s.replace('plugins {','plugins {\n    id("com.google.gms.google-services") version "4.4.4" apply false',1))
s=app.read_text()
if 'com.google.gms.google-services' not in s:app.write_text(s.replace('plugins {','plugins {\n    id("com.google.gms.google-services")',1))

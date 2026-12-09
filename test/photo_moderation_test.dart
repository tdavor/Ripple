import 'dart:typed_data';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ripple/photo_moderation.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test('threshold and invalid scores', () {
    expect(PhotoModeration.classify(0.79), PhotoSafety.clear);
    expect(PhotoModeration.classify(0.80), PhotoSafety.blocked);
    expect(PhotoModeration.classify(double.nan), PhotoSafety.unavailable);
    expect(PhotoModeration.classify(1.1), PhotoSafety.unavailable);
  });
  test('native scan response and failure are handled', () async {
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(PhotoModeration.channel, (call) async {
      expect(call.method, 'scan');
      expect(call.arguments, isA<Uint8List>());
      return 0.95;
    });
    try {
      expect(await PhotoModeration.score(Uint8List(3)), 0.95);
      expect(await PhotoModeration.scan(Uint8List(3)), PhotoSafety.blocked);
      messenger.setMockMethodCallHandler(PhotoModeration.channel, (_) async => 0.15);
      expect(await PhotoModeration.score(Uint8List(3)), 0.15);
      messenger.setMockMethodCallHandler(PhotoModeration.channel, (_) async => double.nan);
      expect(await PhotoModeration.score(Uint8List(3)), isNull);
      messenger.setMockMethodCallHandler(PhotoModeration.channel, (_) async {
        throw PlatformException(code: 'SCAN_FAILED');
      });
      expect(await PhotoModeration.score(Uint8List(3)), isNull);
      expect(await PhotoModeration.scan(Uint8List(3)), PhotoSafety.unavailable);
    } finally {
      messenger.setMockMethodCallHandler(PhotoModeration.channel, null);
    }
  });
}

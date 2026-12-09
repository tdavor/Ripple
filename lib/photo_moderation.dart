import 'dart:typed_data';
import 'package:flutter/services.dart';

enum PhotoSafety { clear, blocked, unavailable }

class PhotoModeration {
  static const channel = MethodChannel('se.kutija.ripple/image_safety');
  // Combined NSFW + NSFL score, not a calibrated probability.
  // Private beta: classification is entirely on-device; reported scores are not attestation.
  static PhotoSafety classify(double score) {
    if (!score.isFinite || score < 0 || score > 1) return PhotoSafety.unavailable;
    return score >= 0.80 ? PhotoSafety.blocked : PhotoSafety.clear;
  }
  static Future<double?> score(Uint8List jpeg) async {
    try {
      final score = await channel.invokeMethod<double>('scan', jpeg)
          .timeout(const Duration(seconds: 30));
      return score != null && score.isFinite && score >= 0 && score <= 1 ? score : null;
    } catch (_) {
      return null;
    }
  }
  static Future<PhotoSafety> scan(Uint8List jpeg) async {
    final value = await score(jpeg);
    return value == null ? PhotoSafety.unavailable : classify(value);
  }
}

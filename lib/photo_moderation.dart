import 'dart:typed_data';
import 'package:flutter/services.dart';

enum PhotoSafety { clear, blocked, unavailable }

class PhotoModeration {
  static const channel = MethodChannel('se.kutija.ripple/image_safety');
  // Combined NSFW + NSFL score, not a calibrated probability.
  // Trial threshold; all accepted images still require backend review.
  static PhotoSafety classify(double score) {
    if (!score.isFinite || score < 0 || score > 1) return PhotoSafety.unavailable;
    return score >= 0.80 ? PhotoSafety.blocked : PhotoSafety.clear;
  }
  static Future<PhotoSafety> scan(Uint8List jpeg) async {
    try {
      final score = await channel.invokeMethod<double>('scan', jpeg)
          .timeout(const Duration(seconds: 30));
      return score == null ? PhotoSafety.unavailable : classify(score);
    } catch (_) {
      return PhotoSafety.unavailable;
    }
  }
}

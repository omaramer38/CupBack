import 'dart:math' as math;

import 'package:flutter/services.dart';

class GeoPoint {
  final double latitude;
  final double longitude;

  const GeoPoint({required this.latitude, required this.longitude});
}

class NearbyCafeLocation {
  final String cafeId;
  final String name;
  final String? nameEn;
  final double latitude;
  final double longitude;
  final int? radiusMeters;

  const NearbyCafeLocation({
    required this.cafeId,
    required this.name,
    this.nameEn,
    required this.latitude,
    required this.longitude,
    this.radiusMeters,
  });

  String localizedName(bool isArabic) {
    if (!isArabic && nameEn != null && nameEn!.trim().isNotEmpty) {
      return nameEn!.trim();
    }
    return name;
  }

  factory NearbyCafeLocation.fromJson(Map<String, dynamic> json) {
    final latitude = (json['latitude'] as num?)?.toDouble();
    final longitude = (json['longitude'] as num?)?.toDouble();
    if (latitude == null ||
        longitude == null ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180) {
      throw const FormatException('Invalid cafe coordinates.');
    }
    return NearbyCafeLocation(
      cafeId: json['cafeId']?.toString() ?? '',
      name: json['nameAr']?.toString() ?? json['name']?.toString() ?? '',
      nameEn: json['nameEn']?.toString(),
      latitude: latitude,
      longitude: longitude,
      radiusMeters:
          (json['effectiveRadiusMeters'] ?? json['nearbyRadiusMeters']) is num
          ? ((json['effectiveRadiusMeters'] ?? json['nearbyRadiusMeters'])
                    as num)
                .toInt()
          : null,
    );
  }
}

class NearbyCafeMatch {
  final NearbyCafeLocation cafe;
  final double distanceMeters;

  const NearbyCafeMatch({required this.cafe, required this.distanceMeters});
}

class NearbyDiscoveryService {
  static const double earthRadiusMeters = 6371000;

  static double distanceMeters(GeoPoint origin, GeoPoint destination) {
    final originLatitude = _radians(origin.latitude);
    final destinationLatitude = _radians(destination.latitude);
    final latitudeDelta = destinationLatitude - originLatitude;
    final longitudeDelta = _radians(destination.longitude - origin.longitude);
    final haversine =
        math.pow(math.sin(latitudeDelta / 2), 2) +
        math.cos(originLatitude) *
            math.cos(destinationLatitude) *
            math.pow(math.sin(longitudeDelta / 2), 2);
    return earthRadiusMeters * 2 * math.asin(math.sqrt(haversine.clamp(0, 1)));
  }

  static NearbyCafeMatch? nearestWithinRadius(
    GeoPoint origin,
    Iterable<NearbyCafeLocation> cafes, {
    int defaultRadiusMeters = 200,
  }) {
    NearbyCafeMatch? nearest;
    for (final cafe in cafes) {
      if (cafe.cafeId.isEmpty) continue;
      final distance = distanceMeters(
        origin,
        GeoPoint(latitude: cafe.latitude, longitude: cafe.longitude),
      );
      if (distance > (cafe.radiusMeters ?? defaultRadiusMeters)) continue;
      if (nearest == null || distance < nearest.distanceMeters) {
        nearest = NearbyCafeMatch(cafe: cafe, distanceMeters: distance);
      }
    }
    return nearest;
  }

  static double _radians(double degrees) => degrees * math.pi / 180;
}

class ForegroundLocationService {
  static const MethodChannel _channel = MethodChannel(
    'com.cupback/foreground_location',
  );

  Future<GeoPoint?> requestWhenInUsePosition() async {
    try {
      final value = await _channel.invokeMapMethod<String, dynamic>(
        'requestWhenInUsePosition',
      );
      final latitude = (value?['latitude'] as num?)?.toDouble();
      final longitude = (value?['longitude'] as num?)?.toDouble();
      if (latitude == null || longitude == null) return null;
      if (latitude < -90 ||
          latitude > 90 ||
          longitude < -180 ||
          longitude > 180)
        return null;
      return GeoPoint(latitude: latitude, longitude: longitude);
    } on PlatformException catch (error) {
      if (error.code == 'location_timeout') {
        throw const NearbyLocationTimeoutException();
      }
      return null;
    } on MissingPluginException {
      return null;
    }
  }
}

class NearbyLocationTimeoutException implements Exception {
  const NearbyLocationTimeoutException();

  @override
  String toString() =>
      'انتهت مهلة تحديد الموقع. حاول مرة أخرى أو تابع التصفح اليدوي.';
}

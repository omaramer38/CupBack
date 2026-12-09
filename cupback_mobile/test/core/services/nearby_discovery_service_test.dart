import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/services.dart';
import 'package:cupback_mobile/core/services/nearby_discovery_service.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  group('NearbyDiscoveryService', () {
    const origin = GeoPoint(latitude: 30.0444, longitude: 31.2357);

    test('selects the nearest cafe inside its configured radius', () {
      final result = NearbyDiscoveryService.nearestWithinRadius(origin, const [
        NearbyCafeLocation(
          cafeId: 'far',
          name: 'Far',
          latitude: 30.10,
          longitude: 31.30,
          radiusMeters: 500,
        ),
        NearbyCafeLocation(
          cafeId: 'near',
          name: 'Near',
          latitude: 30.0450,
          longitude: 31.2360,
          radiusMeters: 200,
        ),
      ]);
      expect(result?.cafe.cafeId, 'near');
      expect(result!.distanceMeters, lessThan(100));
    });

    test(
      'returns no offer candidate when every cafe is outside its radius',
      () {
        final result = NearbyDiscoveryService.nearestWithinRadius(
          origin,
          const [
            NearbyCafeLocation(
              cafeId: 'far',
              name: 'Far',
              latitude: 31,
              longitude: 32,
              radiusMeters: 100,
            ),
          ],
        );
        expect(result, isNull);
      },
    );

    test('uses the configured default radius when a cafe has no override', () {
      const cafe = NearbyCafeLocation(
        cafeId: 'one',
        name: 'One',
        latitude: 30.045,
        longitude: 31.236,
      );
      expect(cafe.radiusMeters, isNull);
      expect(
        NearbyDiscoveryService.distanceMeters(
          origin,
          GeoPoint(latitude: cafe.latitude, longitude: cafe.longitude),
        ),
        lessThan(200),
      );
    });
  });

  group('ForegroundLocationService', () {
    const channel = MethodChannel('com.cupback/foreground_location');

    tearDown(() => channel.setMockMethodCallHandler(null));

    test(
      'returns a clear timeout exception from the native location channel',
      () async {
        channel.setMockMethodCallHandler((call) async {
          throw PlatformException(
            code: 'location_timeout',
            message: 'Timed out while requesting a foreground location fix.',
          );
        });
        await expectLater(
          ForegroundLocationService().requestWhenInUsePosition(),
          throwsA(isA<NearbyLocationTimeoutException>()),
        );
      },
    );

    test('returns null when the user declines foreground location', () async {
      channel.setMockMethodCallHandler((call) async => null);
      expect(
        await ForegroundLocationService().requestWhenInUsePosition(),
        isNull,
      );
    });
  });
}

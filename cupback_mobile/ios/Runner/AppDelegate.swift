import Flutter
import CoreLocation
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate, CLLocationManagerDelegate {
  private let locationManager = CLLocationManager()
  private var pendingLocationResult: FlutterResult?
  private var locationTimeout: DispatchWorkItem?

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    let channel = FlutterMethodChannel(
      name: "com.cupback/foreground_location",
      binaryMessenger: engineBridge.engine.binaryMessenger
    )
    channel.setMethodCallHandler { [weak self] call, result in
      guard call.method == "requestWhenInUsePosition" else {
        result(FlutterMethodNotImplemented)
        return
      }
      self?.requestForegroundLocation(result: result)
    }
  }

  private func requestForegroundLocation(result: @escaping FlutterResult) {
    guard pendingLocationResult == nil else {
      result(FlutterError(code: "location_busy", message: "A foreground location request is already active.", details: nil))
      return
    }
    pendingLocationResult = result
    locationManager.delegate = self
    locationManager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
    switch locationManager.authorizationStatus {
    case .authorizedWhenInUse, .authorizedAlways:
      locationManager.requestLocation()
    case .notDetermined:
      locationManager.requestWhenInUseAuthorization()
    case .denied, .restricted:
      finishLocation(nil)
    @unknown default:
      finishLocation(nil)
    }
    let timeout = DispatchWorkItem { [weak self] in self?.finishLocation(nil) }
    locationTimeout = timeout
    DispatchQueue.main.asyncAfter(deadline: .now() + 15, execute: timeout)
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    guard pendingLocationResult != nil else { return }
    switch manager.authorizationStatus {
    case .authorizedWhenInUse, .authorizedAlways:
      manager.requestLocation()
    case .denied, .restricted:
      finishLocation(nil)
    case .notDetermined:
      break
    @unknown default:
      finishLocation(nil)
    }
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard let location = locations.last else {
      finishLocation(nil)
      return
    }
    finishLocation(["latitude": location.coordinate.latitude, "longitude": location.coordinate.longitude])
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    finishLocation(nil)
  }

  private func finishLocation(_ value: Any?) {
    guard let result = pendingLocationResult else { return }
    pendingLocationResult = nil
    locationTimeout?.cancel()
    locationTimeout = nil
    result(value)
  }
}

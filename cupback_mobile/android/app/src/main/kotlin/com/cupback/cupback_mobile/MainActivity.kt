package com.cupback.cupback_mobile

import android.Manifest
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.Executor

class MainActivity : FlutterActivity() {
    private val channelName = "com.cupback/foreground_location"
    private val permissionRequestCode = 4701
    private var pendingLocationResult: MethodChannel.Result? = null
    private var singleUpdateListener: LocationListener? = null
    private var locationCancellationSignal: CancellationSignal? = null
    private val locationTimeoutHandler = Handler(Looper.getMainLooper())
    private var locationTimeout: Runnable? = null
    private val mainExecutor = Executor { command -> runOnUiThread(command) }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, channelName)
            .setMethodCallHandler { call, result ->
                if (call.method != "requestWhenInUsePosition") {
                    result.notImplemented()
                    return@setMethodCallHandler
                }
                requestForegroundPosition(result)
            }
    }

    private fun requestForegroundPosition(result: MethodChannel.Result) {
        if (pendingLocationResult != null) {
            result.error("location_busy", "A foreground location request is already active.", null)
            return
        }
        pendingLocationResult = result
        val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            locateOnce()
        } else {
            ActivityCompat.requestPermissions(
                this,
                arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION),
                permissionRequestCode,
            )
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != permissionRequestCode) return
        if (grantResults.any { it == PackageManager.PERMISSION_GRANTED }) locateOnce() else finishLocation(null)
    }

    @Suppress("DEPRECATION")
    private fun locateOnce() {
        val manager = getSystemService(LOCATION_SERVICE) as LocationManager
        val provider = when {
            manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
            manager.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
            else -> null
        }
        if (provider == null) {
            finishLocation(null)
            return
        }
        locationTimeout = Runnable {
            finishLocation(null, timedOut = true)
        }
        locationTimeoutHandler.postDelayed(locationTimeout!!, 15_000)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val cancellationSignal = CancellationSignal()
                locationCancellationSignal = cancellationSignal
                manager.getCurrentLocation(provider, cancellationSignal, mainExecutor) { location ->
                    finishLocation(location)
                }
            } else {
                val listener = LocationListener { location -> finishLocation(location) }
                singleUpdateListener = listener
                manager.requestSingleUpdate(provider, listener, Looper.getMainLooper())
            }
        } catch (_: SecurityException) {
            finishLocation(null)
        } catch (_: IllegalArgumentException) {
            finishLocation(null)
        }
    }

    private fun finishLocation(location: Location?, timedOut: Boolean = false) {
        val result = pendingLocationResult ?: return
        pendingLocationResult = null
        locationTimeout?.let(locationTimeoutHandler::removeCallbacks)
        locationTimeout = null
        locationCancellationSignal?.cancel()
        locationCancellationSignal = null
        singleUpdateListener?.let { listener ->
            (getSystemService(LOCATION_SERVICE) as LocationManager).removeUpdates(listener)
        }
        singleUpdateListener = null
        if (timedOut) {
            result.error("location_timeout", "Timed out while requesting a foreground location fix.", null)
        } else if (location == null) {
            result.success(null)
        } else {
            result.success(mapOf("latitude" to location.latitude, "longitude" to location.longitude))
        }
    }
}

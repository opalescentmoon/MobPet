package com.mobpet.mobile

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.mobpet.mobile.overlay.PetOverlayService
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private var overlayChannel: MethodChannel? = null
    private var askedForNotifications = false

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val channel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "mobpet/pet_overlay")
        overlayChannel = channel
        channel.setMethodCallHandler { call, result ->
            when (call.method) {
                "hasPermission" -> result.success(PetOverlayService.canDrawOverlays(this))
                "openPermissionSettings" -> {
                    openOverlaySettings()
                    result.success(null)
                }
                "isRunning" -> result.success(PetOverlayService.isRunning)
                "start" -> {
                    if (!PetOverlayService.canDrawOverlays(this)) {
                        result.error("PERMISSION_REQUIRED", "Display over other apps is not allowed.", null)
                    } else {
                        // [{asset, part, clipTop?, clipBottom?}, ...] back to front, from ChibiLook.layers.
                        val sprite = call.argument<List<Map<String, Any?>>>("sprite").orEmpty()
                        fun clip(layer: Map<String, Any?>, key: String) = (layer[key] as? Number)?.toFloat() ?: Float.NaN
                        val intent = Intent(this, PetOverlayService::class.java)
                            .setAction(PetOverlayService.ACTION_START)
                            .putExtra(PetOverlayService.EXTRA_NAME, call.argument<String>("name"))
                            .putStringArrayListExtra(PetOverlayService.EXTRA_SPRITE_ASSETS, ArrayList(sprite.map { it["asset"] as? String ?: "" }))
                            .putStringArrayListExtra(PetOverlayService.EXTRA_SPRITE_PARTS, ArrayList(sprite.map { it["part"] as? String ?: "" }))
                            .putExtra(PetOverlayService.EXTRA_SPRITE_CLIP_TOPS, sprite.map { clip(it, "clipTop") }.toFloatArray())
                            .putExtra(PetOverlayService.EXTRA_SPRITE_CLIP_BOTTOMS, sprite.map { clip(it, "clipBottom") }.toFloatArray())
                        try {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(intent) else startService(intent)
                            // "active" arrives later through onStateChanged.
                            result.success(null)
                            askForNotificationsOnce()
                        } catch (e: Exception) {
                            result.error("START_FAILED", e.javaClass.simpleName, null)
                        }
                    }
                }
                "stop" -> {
                    stopService(Intent(this, PetOverlayService::class.java))
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }
        PetOverlayService.listener = { state, message ->
            overlayChannel?.invokeMethod("onStateChanged", mapOf("state" to state, "message" to message))
        }
    }

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        PetOverlayService.listener = null
        overlayChannel?.setMethodCallHandler(null)
        overlayChannel = null
        super.cleanUpFlutterEngine(flutterEngine)
    }

    /**
     * Android 13+ hides a foreground service's notification (and its Hide action) until
     * the app may post notifications. Ask once per launch; the companion shows either way
     * and can always be hidden with its own ×.
     */
    private fun askForNotificationsOnce() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || askedForNotifications) return
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
        askedForNotifications = true
        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIFICATION_REQUEST)
    }

    private fun openOverlaySettings() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val specific = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
        try {
            startActivity(specific)
        } catch (e: Exception) {
            // Some devices only offer the general list.
            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION))
        }
    }

    private companion object {
        const val NOTIFICATION_REQUEST = 4202
    }
}

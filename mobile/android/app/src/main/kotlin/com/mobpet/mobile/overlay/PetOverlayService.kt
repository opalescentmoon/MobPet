package com.mobpet.mobile.overlay

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.util.DisplayMetrics
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.WindowManager
import com.mobpet.mobile.MainActivity
import com.mobpet.mobile.R
import kotlin.math.hypot
import kotlin.random.Random

/**
 * Keeps the companion floating above other apps (a "mobile shimeji").
 *
 * A foreground service owns a small overlay window ([PetOverlayView]) added
 * through the WindowManager with TYPE_APPLICATION_OVERLAY, which needs the
 * "Display over other apps" permission (SYSTEM_ALERT_WINDOW). The ongoing
 * notification is required for a foreground service and offers "Hide".
 *
 * The window is FLAG_NOT_FOCUSABLE and only as large as the pet, so taps and
 * typing everywhere else go to the app underneath.
 *
 * State is reported to Flutter through [listener]; "active" is sent only
 * after the window was actually added.
 */
class PetOverlayService : Service() {

    companion object {
        const val ACTION_START = "com.mobpet.mobile.overlay.START"
        const val EXTRA_NAME = "name"

        private const val CHANNEL_ID = "pet_overlay"
        private const val NOTIFICATION_ID = 4201
        private const val ACTION_HIDE = "com.mobpet.mobile.overlay.HIDE"

        /** True only while the overlay window is on screen. */
        @Volatile
        var isRunning = false
            private set

        /** (state, message): "active", "inactive" or "failed". Called on the main thread. */
        var listener: ((String, String?) -> Unit)? = null

        fun canDrawOverlays(context: Context): Boolean =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)
    }

    private lateinit var windowManager: WindowManager
    private var view: PetOverlayView? = null
    private var params: WindowManager.LayoutParams? = null
    private var name = "Mochi"
    private val handler = Handler(Looper.getMainLooper())
    private var dragging = false
    private var wanderTarget: Pair<Int, Int>? = null
    private var wanderPaused = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_HIDE) {
            stopSelf()
            return START_NOT_STICKY
        }
        name = intent?.getStringExtra(EXTRA_NAME)?.takeIf { it.isNotBlank() } ?: name

        // A service started with startForegroundService must call
        // startForeground promptly, even if it is about to give up.
        try {
            startInForeground()
        } catch (e: Exception) {
            fail("Android did not allow the companion to start (${e.javaClass.simpleName}).")
            return START_NOT_STICKY
        }

        if (!canDrawOverlays(this)) {
            fail("Permission to display over other apps is missing.")
            return START_NOT_STICKY
        }

        if (view == null) {
            try {
                addOverlay()
            } catch (e: Exception) {
                fail("The companion window could not be shown (${e.javaClass.simpleName}).")
                return START_NOT_STICKY
            }
        } else {
            // Already showing: no second window, just refresh the name.
            view?.contentDescription = name
        }
        isRunning = true
        listener?.invoke("active", null)
        // Not restarted by the system after being killed: the user chose to
        // show it, and it should not reappear on its own.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        view?.let { runCatching { windowManager.removeView(it) } }
        view = null
        val wasRunning = isRunning
        isRunning = false
        if (wasRunning) listener?.invoke("inactive", null)
        super.onDestroy()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // Rotation or a new screen size: keep the pet on screen.
        wanderTarget = null
        clampAndApply()
    }

    // --- Foreground notification ----------------------------------------------

    private fun startInForeground() {
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun buildNotification(): Notification {
        val immutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        val open = PendingIntent.getActivity(this, 0, openAppIntent(), immutable or PendingIntent.FLAG_UPDATE_CURRENT)
        val hide = PendingIntent.getService(
            this, 1,
            Intent(this, PetOverlayService::class.java).setAction(ACTION_HIDE),
            immutable or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                manager.createNotificationChannel(
                    NotificationChannel(CHANNEL_ID, "Companion on screen", NotificationManager.IMPORTANCE_LOW).apply {
                        description = "Shown while your companion is floating over other apps."
                        setShowBadge(false)
                    },
                )
            }
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setSmallIcon(R.drawable.ic_stat_pet)
            .setContentTitle("$name is on your screen")
            .setContentText("Tap to open MobPet. Hide to put $name away.")
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, "Hide", hide).build())
            .build()
    }

    private fun openAppIntent() = Intent(this, MainActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)

    // --- Overlay window -------------------------------------------------------

    @SuppressLint("ClickableViewAccessibility")
    private fun addOverlay() {
        val pet = PetOverlayView(this).apply { contentDescription = name }
        @Suppress("DEPRECATION")
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            WindowManager.LayoutParams.TYPE_PHONE
        }
        val (screenW, screenH) = screenSize()
        val lp = WindowManager.LayoutParams(
            pet.widthPx, pet.heightPx, type,
            // Never takes focus or input outside its own small rectangle.
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = screenW - pet.widthPx - pet.dp(16)
            y = (screenH * 0.6).toInt()
        }
        windowManager.addView(pet, lp)
        view = pet
        params = lp
        pet.setOnTouchListener(DragListener())
        scheduleWander(1500)
    }

    /** Drag to move; a tap on the pet opens MobPet; a tap on its × hides it. */
    private inner class DragListener : android.view.View.OnTouchListener {
        private val slop = ViewConfiguration.get(this@PetOverlayService).scaledTouchSlop
        private var downRawX = 0f
        private var downRawY = 0f
        private var startX = 0
        private var startY = 0

        override fun onTouch(v: android.view.View, event: MotionEvent): Boolean {
            val lp = params ?: return false
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    dragging = false
                    downRawX = event.rawX
                    downRawY = event.rawY
                    startX = lp.x
                    startY = lp.y
                    handler.removeCallbacks(wanderStep)
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downRawX
                    val dy = event.rawY - downRawY
                    if (!dragging && hypot(dx, dy) > slop) dragging = true
                    if (dragging) {
                        lp.x = startX + dx.toInt()
                        lp.y = startY + dy.toInt()
                        clampAndApply()
                    }
                }
                MotionEvent.ACTION_UP -> {
                    if (!dragging) {
                        val pet = view
                        if (pet != null && pet.isOnClose(event.x, event.y)) {
                            stopSelf()
                            return true
                        }
                        v.performClick()
                        startActivity(openAppIntent())
                    }
                    dragging = false
                    wanderTarget = null
                    scheduleWander(2500)
                }
                MotionEvent.ACTION_CANCEL -> {
                    dragging = false
                    scheduleWander(2500)
                }
            }
            return true
        }
    }

    // --- Placeholder movement ---------------------------------------------------
    // Walks to a random spot, rests, repeats. A stand-in for real walking
    // animations once a chibi sprite exists.

    private val wanderStep = object : Runnable {
        override fun run() {
            val lp = params ?: return
            val pet = view ?: return
            if (dragging) return
            val target = wanderTarget ?: pickTarget().also { wanderTarget = it }
            val dx = target.first - lp.x
            val dy = target.second - lp.y
            val distance = hypot(dx.toFloat(), dy.toFloat())
            val step = pet.dp(4).toFloat() // ~120 dp/s
            if (distance <= step) {
                lp.x = target.first
                lp.y = target.second
                clampAndApply()
                wanderTarget = null
                scheduleWander(Random.nextLong(2000, 6000)) // rest
                return
            }
            lp.x += (dx / distance * step).toInt().let { if (it == 0 && dx != 0) dx.coerceIn(-1, 1) else it }
            lp.y += (dy / distance * step).toInt().let { if (it == 0 && dy != 0) dy.coerceIn(-1, 1) else it }
            clampAndApply()
            handler.postDelayed(this, FRAME_MS)
        }
    }

    /**
     * ~30 moves a second: smooth enough for a placeholder, and half the window
     * updates (each one is a call into the system) of 60 fps. Idle while resting.
     */
    private val FRAME_MS = 33L

    private fun scheduleWander(delayMs: Long) {
        handler.removeCallbacks(wanderStep)
        handler.postDelayed(wanderStep, delayMs)
    }

    /** Somewhere nearby on screen, mostly sideways like a walk. */
    private fun pickTarget(): Pair<Int, Int> {
        val lp = params!!
        val pet = view!!
        val (maxX, maxY) = maxPosition(pet)
        val range = pet.dp(140)
        val x = (lp.x + Random.nextInt(-range, range + 1)).coerceIn(0, maxX)
        val y = (lp.y + Random.nextInt(-range / 3, range / 3 + 1)).coerceIn(0, maxY)
        return x to y
    }

    private fun clampAndApply() {
        val lp = params ?: return
        val pet = view ?: return
        val (maxX, maxY) = maxPosition(pet)
        lp.x = lp.x.coerceIn(0, maxX)
        lp.y = lp.y.coerceIn(0, maxY)
        runCatching { windowManager.updateViewLayout(pet, lp) }
    }

    private fun maxPosition(pet: PetOverlayView): Pair<Int, Int> {
        val (w, h) = screenSize()
        return (w - pet.widthPx).coerceAtLeast(0) to (h - pet.heightPx).coerceAtLeast(0)
    }

    private fun screenSize(): Pair<Int, Int> {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = windowManager.currentWindowMetrics.bounds
            return bounds.width() to bounds.height()
        }
        val metrics = DisplayMetrics()
        @Suppress("DEPRECATION")
        windowManager.defaultDisplay.getRealMetrics(metrics)
        return metrics.widthPixels to metrics.heightPixels
    }

    private fun fail(message: String) {
        isRunning = false
        listener?.invoke("failed", message)
        stopSelf()
    }
}

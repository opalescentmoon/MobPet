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
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.random.Random

/**
 * Keeps the companion floating above other apps (a "mobile shimeji").
 *
 * A foreground service owns a small overlay window ([PetOverlayView], the
 * animated chibi from [ChibiSprite]) added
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

        /**
         * The chibi's layers, back to front, side by side: asset paths, parts,
         * and the rows each is clipped to (NaN: no limit).
         */
        const val EXTRA_SPRITE_ASSETS = "sprite_assets"
        const val EXTRA_SPRITE_PARTS = "sprite_parts"
        const val EXTRA_SPRITE_CLIP_TOPS = "sprite_clip_tops"
        const val EXTRA_SPRITE_CLIP_BOTTOMS = "sprite_clip_bottoms"

        /** How long the × stays after a single tap before the pet roams again. */
        private const val CLOSE_SHOWN_MS = 3000L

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
    private var spriteSpec: List<ChibiSprite.Spec>? = null

    /** Bumped for every sprite load, so a slow, outdated load is ignored. */
    private var spriteGeneration = 0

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
        val spec = intent?.let(::readSpriteSpec)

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
        // A new look (or the first): load it. Same look: keep the current one.
        if (!spec.isNullOrEmpty() && spec != spriteSpec) loadSprite(spec)
        else if (spriteSpec == null) view?.spriteFailed = true
        isRunning = true
        listener?.invoke("active", null)
        // Not restarted by the system after being killed: the user chose to
        // show it, and it should not reappear on its own.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        spriteGeneration++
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

    private fun readSpriteSpec(intent: Intent): List<ChibiSprite.Spec> {
        val assets = intent.getStringArrayListExtra(EXTRA_SPRITE_ASSETS) ?: return emptyList()
        val parts = intent.getStringArrayListExtra(EXTRA_SPRITE_PARTS) ?: return emptyList()
        val tops = intent.getFloatArrayExtra(EXTRA_SPRITE_CLIP_TOPS)
        val bottoms = intent.getFloatArrayExtra(EXTRA_SPRITE_CLIP_BOTTOMS)
        if (parts.size != assets.size) return emptyList()
        return assets.indices.map { i ->
            ChibiSprite.Spec(assets[i], parts[i], tops?.getOrNull(i) ?: Float.NaN, bottoms?.getOrNull(i) ?: Float.NaN)
        }
    }

    /** Decodes the layers off the main thread, then hands them to the view. */
    private fun loadSprite(spec: List<ChibiSprite.Spec>) {
        spriteSpec = spec
        val generation = ++spriteGeneration
        val appContext = applicationContext
        Thread({
            val sprite = ChibiSprite.load(appContext, spec)
            handler.post {
                if (generation != spriteGeneration) return@post
                val pet = view ?: return@post
                if (sprite != null) pet.sprite = sprite else pet.spriteFailed = pet.sprite == null
            }
        }, "chibi-sprite").start()
    }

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
            // Hardware accelerated: the sprite redraws ~30 times a second.
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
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

    /**
     * Drag to move (the pet stands still, facing the way it is dragged).
     * One tap: it stops and shows its × for a few seconds, then roams again;
     * a tap on the × hides it. Two quick taps: open MobPet.
     */
    private inner class DragListener : android.view.View.OnTouchListener {
        private val slop = ViewConfiguration.get(this@PetOverlayService).scaledTouchSlop
        private val doubleTapMs = ViewConfiguration.getDoubleTapTimeout().toLong()
        private var downRawX = 0f
        private var downRawY = 0f
        private var lastRawX = 0f
        private var startX = 0
        private var startY = 0

        /** A first tap is waiting to see whether a second one follows. */
        private var tapPending = false

        override fun onTouch(v: android.view.View, event: MotionEvent): Boolean {
            val lp = params ?: return false
            val pet = view ?: return false
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    dragging = false
                    downRawX = event.rawX
                    downRawY = event.rawY
                    lastRawX = event.rawX
                    startX = lp.x
                    startY = lp.y
                    // Touched: stops walking right away.
                    handler.removeCallbacks(wanderStep)
                    if (pet.motion == ChibiSprite.Motion.WALK) pet.motion = ChibiSprite.Motion.IDLE
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downRawX
                    val dy = event.rawY - downRawY
                    if (!dragging && hypot(dx, dy) > slop) {
                        dragging = true
                        // Picked up: stands still until let go; no × while carried.
                        cancelTap()
                        pet.showClose = false
                        pet.motion = ChibiSprite.Motion.STILL
                    }
                    if (dragging) {
                        // Face the way it is being carried (ignoring tiny jitters).
                        val step = event.rawX - lastRawX
                        if (abs(step) >= pet.dp(2f)) {
                            pet.facingRight = step > 0
                            lastRawX = event.rawX
                        }
                        lp.x = startX + dx.toInt()
                        lp.y = startY + dy.toInt()
                        clampAndApply()
                    }
                }
                MotionEvent.ACTION_UP -> {
                    if (dragging) {
                        dragging = false
                        wanderTarget = null
                        pet.motion = ChibiSprite.Motion.IDLE
                        scheduleWander(2500)
                    } else if (pet.isOnClose(event.x, event.y)) {
                        stopSelf()
                    } else if (tapPending) {
                        // Second tap in time: open the app.
                        cancelTap()
                        pet.showClose = false
                        v.performClick()
                        startActivity(openAppIntent())
                        pet.motion = ChibiSprite.Motion.IDLE
                        scheduleWander(2500)
                    } else {
                        tapPending = true
                        handler.postDelayed(singleTap, doubleTapMs)
                    }
                }
                MotionEvent.ACTION_CANCEL -> {
                    dragging = false
                    pet.motion = ChibiSprite.Motion.IDLE
                    if (!tapPending && !pet.showClose) scheduleWander(2500)
                }
            }
            return true
        }

        /** No second tap came: stand idle with the × showing, then roam again. */
        private val singleTap = Runnable {
            tapPending = false
            val pet = view ?: return@Runnable
            pet.motion = ChibiSprite.Motion.IDLE
            pet.showClose = true
            handler.removeCallbacks(closeTimeout)
            handler.postDelayed(closeTimeout, CLOSE_SHOWN_MS)
        }

        private fun cancelTap() {
            tapPending = false
            handler.removeCallbacks(singleTap)
            handler.removeCallbacks(closeTimeout)
        }
    }

    /** The × has been showing long enough: hide it and wander again. */
    private val closeTimeout = Runnable {
        view?.showClose = false
        wanderTarget = null
        scheduleWander(400)
    }

    // --- Wandering ----------------------------------------------------------------
    // Walks to a nearby spot (walking pose, facing the way it goes), rests
    // there (idle pose) for a few seconds, repeats.

    private val wanderStep = object : Runnable {
        override fun run() {
            val lp = params ?: return
            val pet = view ?: return
            if (dragging) return
            val target = wanderTarget ?: pickTarget().also { wanderTarget = it }
            val dx = target.first - lp.x
            val dy = target.second - lp.y
            val distance = hypot(dx.toFloat(), dy.toFloat())
            // ~24 dp/s: what the steps cover (2 × leg length × sin(swing) per
            // step, two steps per 1.2 s stride), so the feet don't slide.
            val step = pet.dp(0.8f)
            if (distance <= step) {
                lp.x = target.first
                lp.y = target.second
                clampAndApply()
                wanderTarget = null
                pet.motion = ChibiSprite.Motion.IDLE
                scheduleWander(Random.nextLong(2000, 6000)) // rest
                return
            }
            pet.motion = ChibiSprite.Motion.WALK
            // Turn only for a real sideways move, not for a mostly vertical one.
            if (abs(dx) > step) pet.facingRight = dx > 0
            lp.x += (dx / distance * step).toInt().let { if (it == 0 && dx != 0) dx.coerceIn(-1, 1) else it }
            lp.y += (dy / distance * step).toInt().let { if (it == 0 && dy != 0) dy.coerceIn(-1, 1) else it }
            clampAndApply()
            handler.postDelayed(this, FRAME_MS)
        }
    }

    /**
     * ~30 moves a second: smooth enough at walking pace, and half the window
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

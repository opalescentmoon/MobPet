package com.mobpet.mobile.overlay

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.SystemClock
import android.view.View
import kotlin.math.hypot

/**
 * The companion's overlay window: the animated chibi ([ChibiSprite]), and a
 * small × to hide it that only shows when asked for ([showClose]).
 *
 * The service sets [motion] (idle while resting, walking while it moves the
 * window, still while dragged) and [facingRight]. The sprite loads in the
 * background; until then nothing is drawn but the ×. If it cannot load, a
 * plain rose oval stands in so the companion is still visible.
 */
class PetOverlayView(context: Context) : View(context) {

    private val density = context.resources.displayMetrics.density
    fun dp(value: Int): Int = (value * density).toInt()
    fun dp(value: Float): Float = value * density

    /** The character's height on screen; the width follows its proportions. */
    private val figureHeight = dp(140)
    private val figureWidth = (figureHeight * ChibiSprite.Rig.VIEW_WIDTH / ChibiSprite.Rig.VIEW_HEIGHT).toInt()
    private val closeRadius = dp(11).toFloat()

    val widthPx = figureWidth + closeRadius.toInt()
    val heightPx = figureHeight

    private val closeCx = widthPx - closeRadius
    private val closeCy = closeRadius

    var sprite: ChibiSprite? = null
        set(value) {
            field = value
            invalidate()
        }

    /** Loading failed: draw the stand-in oval. */
    var spriteFailed = false
        set(value) {
            field = value
            invalidate()
        }

    /** The × in the corner: hidden unless the pet was tapped once. */
    var showClose = false
        set(value) {
            if (field == value) return
            field = value
            invalidate()
        }

    var motion = ChibiSprite.Motion.IDLE
        set(value) {
            if (field == value) return
            field = value
            invalidate()
        }

    var facingRight = false
        set(value) {
            if (field == value) return
            field = value
            invalidate()
        }

    private val startedAt = SystemClock.uptimeMillis()
    private val nextFrame = Runnable { invalidate() }

    private val fallback = RectF(figureWidth * 0.15f, figureHeight * 0.3f, figureWidth * 0.85f, figureHeight * 0.95f)
    private val fallbackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#D17E7E") }
    private val closeFill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#FFD8E4") }
    private val closeMark = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#D17E7E")
        strokeWidth = dp(2).toFloat()
        strokeCap = Paint.Cap.ROUND
    }

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val current = sprite
        if (current != null) {
            val t = (SystemClock.uptimeMillis() - startedAt) / 1000.0
            val pose = when (motion) {
                ChibiSprite.Motion.IDLE -> ChibiSprite.Pose.idle(t)
                ChibiSprite.Motion.WALK -> ChibiSprite.Pose.walk(t)
                ChibiSprite.Motion.STILL -> ChibiSprite.Pose.STILL
            }
            current.draw(canvas, figureWidth.toFloat(), figureHeight.toFloat(), pose, facingRight)
        } else if (spriteFailed) {
            canvas.drawOval(fallback, fallbackPaint)
        }

        if (showClose) {
            canvas.drawCircle(closeCx, closeCy, closeRadius, closeFill)
            val arm = closeRadius * 0.4f
            canvas.drawLine(closeCx - arm, closeCy - arm, closeCx + arm, closeCy + arm, closeMark)
            canvas.drawLine(closeCx - arm, closeCy + arm, closeCx + arm, closeCy - arm, closeMark)
        }

        // Next frame (~30 a second) while it moves; nothing while still.
        // One pending frame at most, however often something else redraws.
        removeCallbacks(nextFrame)
        if (current != null && motion != ChibiSprite.Motion.STILL && isAttachedToWindow) {
            postDelayed(nextFrame, FRAME_MS)
        }
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(nextFrame)
        super.onDetachedFromWindow()
    }

    /** True for a touch on the × while it shows (with a little extra room for fingers). */
    fun isOnClose(x: Float, y: Float): Boolean =
        showClose && hypot(x - closeCx, y - closeCy) <= closeRadius * 1.6f

    override fun performClick(): Boolean {
        super.performClick()
        return true
    }

    private companion object {
        const val FRAME_MS = 33L
    }
}

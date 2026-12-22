package com.mobpet.mobile.overlay

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.view.View
import kotlin.math.hypot

/**
 * Temporary stand-in for the chibi sprite: a soft rose oval (the same shape
 * as the landing page placeholder) with a small × to hide it.
 *
 * Replace [onDraw] with the character's sprite / animation frames once the
 * artwork exists; the service only relies on [widthPx], [heightPx] and
 * [isOnClose].
 */
class PetOverlayView(context: Context) : View(context) {

    private val density = context.resources.displayMetrics.density
    fun dp(value: Int): Int = (value * density).toInt()

    private val bodyWidth = dp(60)
    private val bodyHeight = dp(78)
    private val closeRadius = dp(11).toFloat()
    private val inset = dp(4)

    val widthPx = bodyWidth + inset + closeRadius.toInt()
    val heightPx = bodyHeight + inset + closeRadius.toInt()

    private val body = RectF(
        0f, (inset + closeRadius), bodyWidth.toFloat(), (inset + closeRadius + bodyHeight),
    )
    private val closeCx = bodyWidth.toFloat() - closeRadius / 2 + inset
    private val closeCy = closeRadius + inset / 2f

    private val bodyPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#D17E7E") }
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
        canvas.drawOval(body, bodyPaint)
        canvas.drawCircle(closeCx, closeCy, closeRadius, closeFill)
        val arm = closeRadius * 0.4f
        canvas.drawLine(closeCx - arm, closeCy - arm, closeCx + arm, closeCy + arm, closeMark)
        canvas.drawLine(closeCx - arm, closeCy + arm, closeCx + arm, closeCy - arm, closeMark)
    }

    /** True for a touch on the × (with a little extra room for fingers). */
    fun isOnClose(x: Float, y: Float): Boolean = hypot(x - closeCx, y - closeCy) <= closeRadius * 1.6f

    override fun performClick(): Boolean {
        super.performClick()
        return true
    }
}

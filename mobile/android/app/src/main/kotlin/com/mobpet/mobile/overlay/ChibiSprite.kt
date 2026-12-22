package com.mobpet.mobile.overlay

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import kotlin.math.PI
import kotlin.math.max
import kotlin.math.sin

/**
 * The chibi companion for the overlay window, drawn from the same layered
 * artwork as the app (Flutter's assets/characters/, 512×512 layers on one
 * shared canvas).
 *
 * The layers and their order come from Flutter (ChibiLook.layers in
 * lib/models/chibi.dart). [Rig] and [Pose] repeat ChibiRig and ChibiPose
 * from that file: keep the two in step.
 */
class ChibiSprite private constructor(private val layers: List<Layer>) {

    /** Same names as ChibiPart in Dart. */
    enum class Part { head, eyes, torso, armLeft, armRight, legLeft, legRight, halo }

    /**
     * One layer, cropped to its drawing (to save memory) at [left], [top].
     * Only the canvas rows between [clipTop] and [clipBottom] are drawn.
     */
    private class Layer(
        val part: Part,
        val bitmap: Bitmap,
        val left: Float,
        val top: Float,
        val clipTop: Float,
        val clipBottom: Float,
    )

    /** One layer as Flutter describes it (ChibiLayer); NaN clips mean no limit. */
    data class Spec(val asset: String, val part: String, val clipTop: Float, val clipBottom: Float)

    enum class Motion { IDLE, WALK, STILL }

    object Rig {
        // Wide enough for the widest hairstyle (4) as it sways.
        const val VIEW_LEFT = 110f
        const val VIEW_TOP = 45f
        const val VIEW_WIDTH = 296f
        const val VIEW_HEIGHT = 410f
        const val SHOULDER_LEFT_X = 266f
        const val SHOULDER_LEFT_Y = 292f
        const val SHOULDER_RIGHT_X = 238f
        const val SHOULDER_RIGHT_Y = 292f
        const val CROTCH_X = 251f
        const val CROTCH_Y = 348f
        const val EYE_LINE = 216f
        const val FEET_X = 252f
        const val FEET_Y = 445f
    }

    /** Angles in radians clockwise; distances in canvas pixels, down positive. */
    class Pose(
        val legLeft: Float = 0f,
        val legRight: Float = 0f,
        val armLeft: Float = 0f,
        val armRight: Float = 0f,
        val bodyY: Float = 0f,
        val headY: Float = 0f,
        val haloY: Float = 0f,
        val sway: Float = 0f,
        val eyeOpen: Float = 1f,
    ) {
        companion object {
            private const val BREATH = 3.2
            private const val SWAY = 4.4
            private const val HALO = 2.6
            private const val BLINK = 4.2
            private const val BLINK_LENGTH = 0.18
            private const val STRIDE = 1.2
            private const val LEG_SWING = 0.22f

            val STILL = Pose()

            fun idle(t: Double): Pose {
                val breath = sin(2 * PI * t / BREATH).toFloat()
                return Pose(
                    bodyY = breath * 1.4f,
                    headY = breath * 2.6f,
                    armLeft = -0.06f * breath,
                    armRight = 0.06f * breath,
                    haloY = sin(2 * PI * t / HALO).toFloat() * 4f,
                    sway = sin(2 * PI * t / SWAY).toFloat() * 0.035f,
                    eyeOpen = blink(t),
                )
            }

            fun walk(t: Double): Pose {
                val s = sin(2 * PI * t / STRIDE).toFloat()
                val rise = -(1 - s * s) * 2.5f
                return Pose(
                    legLeft = LEG_SWING * s,
                    legRight = -LEG_SWING * s,
                    armLeft = -0.2f * s,
                    armRight = 0.2f * s,
                    bodyY = rise,
                    headY = rise,
                    haloY = sin(2 * PI * t / HALO).toFloat() * 2f,
                )
            }

            private fun blink(t: Double): Float {
                val into = t % BLINK - (BLINK - BLINK_LENGTH)
                if (into <= 0) return 1f
                return max(0.1f, 1f - sin(PI * into / BLINK_LENGTH).toFloat())
            }
        }
    }

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)

    /**
     * Draws the character to fill [width] × [height] (the view area, in the
     * [Rig] proportions), mirrored when [facingRight].
     */
    fun draw(canvas: Canvas, width: Float, height: Float, pose: Pose, facingRight: Boolean) {
        val scale = minOf(width / Rig.VIEW_WIDTH, height / Rig.VIEW_HEIGHT)
        canvas.save()
        canvas.translate((width - Rig.VIEW_WIDTH * scale) / 2, (height - Rig.VIEW_HEIGHT * scale) / 2)
        canvas.scale(scale, scale)
        canvas.translate(-Rig.VIEW_LEFT, -Rig.VIEW_TOP)
        if (facingRight) canvas.scale(-1f, 1f, Rig.VIEW_LEFT + Rig.VIEW_WIDTH / 2, 0f)
        rotateAbout(canvas, pose.sway, Rig.FEET_X, Rig.FEET_Y)
        for (layer in layers) {
            canvas.save()
            when (layer.part) {
                Part.legLeft -> rotateAbout(canvas, pose.legLeft, Rig.CROTCH_X, Rig.CROTCH_Y)
                Part.legRight -> rotateAbout(canvas, pose.legRight, Rig.CROTCH_X, Rig.CROTCH_Y)
                Part.torso -> canvas.translate(0f, pose.bodyY)
                Part.armLeft -> {
                    canvas.translate(0f, pose.bodyY)
                    rotateAbout(canvas, pose.armLeft, Rig.SHOULDER_LEFT_X, Rig.SHOULDER_LEFT_Y)
                }
                Part.armRight -> {
                    canvas.translate(0f, pose.bodyY)
                    rotateAbout(canvas, pose.armRight, Rig.SHOULDER_RIGHT_X, Rig.SHOULDER_RIGHT_Y)
                }
                Part.head -> canvas.translate(0f, pose.headY)
                Part.eyes -> {
                    canvas.translate(0f, pose.headY)
                    canvas.scale(1f, pose.eyeOpen, 0f, Rig.EYE_LINE)
                }
                Part.halo -> canvas.translate(0f, pose.headY + pose.haloY)
            }
            if (!layer.clipTop.isNaN() || !layer.clipBottom.isNaN()) {
                canvas.clipRect(
                    0f,
                    if (layer.clipTop.isNaN()) 0f else layer.clipTop,
                    CANVAS,
                    if (layer.clipBottom.isNaN()) CANVAS else layer.clipBottom,
                )
            }
            canvas.drawBitmap(layer.bitmap, layer.left, layer.top, paint)
            canvas.restore()
        }
        canvas.restore()
    }

    private fun rotateAbout(canvas: Canvas, radians: Float, x: Float, y: Float) {
        if (radians != 0f) canvas.rotate(Math.toDegrees(radians.toDouble()).toFloat(), x, y)
    }

    fun recycle() = layers.forEach { it.bitmap.recycle() }

    companion object {
        private const val CANVAS = 512f

        /**
         * Loads the layers (back to front) from the app's bundled Flutter
         * assets. Null if any is missing. Decodes images: call it off the
         * main thread.
         */
        fun load(context: Context, specs: List<Spec>): ChibiSprite? {
            if (specs.isEmpty()) return null
            val loaded = ArrayList<Layer>(specs.size)
            try {
                for (spec in specs) {
                    val part = Part.valueOf(spec.part)
                    val full = context.assets.open("flutter_assets/${spec.asset}").use {
                        BitmapFactory.decodeStream(it)
                    } ?: throw IllegalStateException("Unreadable ${spec.asset}")
                    loaded += crop(part, full, spec) ?: continue
                }
            } catch (e: Exception) {
                loaded.forEach { it.bitmap.recycle() }
                return null
            }
            return ChibiSprite(loaded)
        }

        /** Pixels apart the edge search samples; the crop is padded by as much. */
        private const val STEP = 4

        /**
         * Keeps only the drawn part of a 512×512 layer (most of each is empty).
         * Samples every [STEP]th pixel of every [STEP]th row, then pads by [STEP]
         * so soft edges are kept: a sixteenth of the work of checking every pixel.
         * A drawing small enough to slip between the samples (the mouth is a
         * few pixels tall) gets the full check. Null if the layer is empty.
         */
        private fun crop(part: Part, full: Bitmap, spec: Spec): Layer? {
            val box = drawnBox(full, STEP) ?: drawnBox(full, 1)
            if (box == null) {
                full.recycle()
                return null
            }
            val pad = STEP
            val minX = (box[0] - pad).coerceAtLeast(0)
            val minY = (box[1] - pad).coerceAtLeast(0)
            val maxX = (box[2] + pad).coerceAtMost(full.width - 1)
            val maxY = (box[3] + pad).coerceAtMost(full.height - 1)
            val cropped = Bitmap.createBitmap(full, minX, minY, maxX - minX + 1, maxY - minY + 1)
            if (cropped !== full) full.recycle()
            return Layer(part, cropped, minX.toFloat(), minY.toFloat(), spec.clipTop, spec.clipBottom)
        }

        /** [minX, minY, maxX, maxY] of the visible pixels found every [step] pixels. */
        private fun drawnBox(bitmap: Bitmap, step: Int): IntArray? {
            val w = bitmap.width
            val h = bitmap.height
            val row = IntArray(w)
            var minX = w
            var minY = h
            var maxX = -1
            var maxY = -1
            var y = 0
            while (y < h) {
                bitmap.getPixels(row, 0, w, 0, y, w, 1)
                var x = 0
                while (x < w) {
                    if (row[x] ushr 24 != 0) {
                        if (x < minX) minX = x
                        if (x > maxX) maxX = x
                        if (y < minY) minY = y
                        if (y > maxY) maxY = y
                    }
                    x += step
                }
                y += step
            }
            return if (maxX < 0) null else intArrayOf(minX, minY, maxX, maxY)
        }
    }
}

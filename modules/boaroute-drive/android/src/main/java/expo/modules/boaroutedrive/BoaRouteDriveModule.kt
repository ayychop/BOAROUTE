package expo.modules.boaroutedrive

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream

private const val WAZE = "com.waze"

/** Pause between taking audio focus and the first sound, so other apps finish lowering their volume. */
private const val DUCK_LEAD_MS = 150L

/** How often to check whether another app is still speaking, and the longest we ever wait for it. */
private const val QUIET_POLL_MS = 150L
private const val MAX_QUIET_WAIT_MS = 4000

/**
 * Driving helpers for BOAROUTE:
 * - Voice notes (speed camera / police) played as navigation guidance with a
 *   transient "may duck" audio focus request, so Waze and Spotify dip under
 *   the note and come straight back. Playback works while another app is in
 *   front because the hazard foreground service keeps the process alive.
 * - Instant hand-off to Waze and the Screen Saver shortcuts (Spotify, email).
 */
class BoaRouteDriveModule : Module() {
  private var player: MediaPlayer? = null
  private var pending: Promise? = null
  private var focusRequest: AudioFocusRequest? = null
  private val mainHandler = Handler(Looper.getMainLooper())
  // Its own handler: release() clears mainHandler, which must never strand a waiting caller.
  private val quietHandler = Handler(Looper.getMainLooper())

  // The files of the note being played, in order (the chime, then the voice note).
  private var queued: List<String> = emptyList()
  private var queuedIndex = 0
  private var queuedLevel = 1f

  // Separate focus request for spoken (text-to-speech) alerts: duck only, no player of our own.
  private var duckRequest: AudioFocusRequest? = null
  private val duckListener = AudioManager.OnAudioFocusChangeListener { }

  private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
    // A phone call or another nav prompt takes over: drop this note rather than talk over it.
    if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) finish(false)
  }

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val audioManager: AudioManager
    get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  override fun definition() = ModuleDefinition {
    Name("BoaRouteDrive")

    Function("isAppInstalled") { packageName: String -> isInstalled(packageName) }

    Function("launchApp") { packageName: String ->
      val intent = context.packageManager.getLaunchIntentForPackage(packageName) ?: return@Function false
      start(intent)
    }

    Function("launchEmail") {
      val inbox = Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_EMAIL)
      start(inbox) || start(Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:")))
    }

    // Opens Waze straight into navigation. Without Waze, its Play Store page.
    Function("launchWaze") { lat: Double, lng: Double ->
      val link = Uri.parse("https://waze.com/ul?ll=$lat,$lng&navigate=yes&zoom=17")
      if (isInstalled(WAZE)) {
        start(Intent(Intent.ACTION_VIEW, link).setPackage(WAZE)) || start(Intent(Intent.ACTION_VIEW, link))
      } else {
        start(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$WAZE"))) || start(Intent(Intent.ACTION_VIEW, link))
      }
    }

    // Every app that has a launcher icon (what the home screen lists), for the Screensaver Apps
    // picker. Seen through the MAIN/LAUNCHER <queries> entry in the manifest, so no broad
    // QUERY_ALL_PACKAGES permission is needed. Runs off the main thread.
    AsyncFunction("getInstalledApps") {
      launchableApps()
    }

    // One app's icon as a base64 PNG (no "data:" prefix), or null when it cannot be read.
    AsyncFunction("getAppIcon") { packageName: String, sizePx: Int ->
      appIconBase64(packageName, sizePx.coerceIn(24, 256))
    }

    // Resolves true when the note finished, false when it was replaced or interrupted.
    AsyncFunction("playVoiceNote") { uri: String, volume: Double, promise: Promise ->
      playSequence(listOf(uri), volume, promise)
    }.runOnQueue(Queues.MAIN)

    // Plays several files back to back inside ONE audio focus session (the chime, then the
    // voice note), so Waze and Spotify stay ducked throughout instead of springing back
    // to full volume between the two. Resolves true when the last one finished.
    AsyncFunction("playVoiceSequence") { uris: List<String>, volume: Double, promise: Promise ->
      playSequence(uris, volume, promise)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("stopVoiceNote") { finish(false) }.runOnQueue(Queues.MAIN)

    // Waits (up to maxMs) until no other app is speaking a navigation prompt, so a camera
    // alert never talks over Waze mid-sentence. Resolves true when it is quiet, false when
    // the wait ran out (the caller then plays anyway: a camera warning is never swallowed).
    AsyncFunction("waitForQuiet") { maxMs: Int, promise: Promise ->
      val deadline = SystemClock.elapsedRealtime() + maxMs.coerceIn(0, MAX_QUIET_WAIT_MS)
      fun poll() {
        when {
          !otherGuidanceSpeaking() -> promise.resolve(true)
          SystemClock.elapsedRealtime() >= deadline -> promise.resolve(false)
          else -> quietHandler.postDelayed({ poll() }, QUIET_POLL_MS)
        }
      }
      poll()
    }.runOnQueue(Queues.MAIN)

    // Lowers every other app (Waze, Maps, Spotify) while a spoken alert plays; restoreOthers hands it back.
    AsyncFunction("duckOthers") {
      releaseDuck()
      requestDuck()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("restoreOthers") { releaseDuck() }.runOnQueue(Queues.MAIN)

    OnDestroy {
      finish(false)
      releaseDuck()
    }
  }

  private fun navigationAttributes(): AudioAttributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
    .build()

  /**
   * True while another app has a navigation-guidance player running (Waze or Maps
   * speaking a turn). Android lets any app see the attributes of active players, not
   * whose they are. Our own note does not count.
   */
  private fun otherGuidanceSpeaking(): Boolean {
    if (player != null) return false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      return try {
        audioManager.activePlaybackConfigurations.any {
          it.audioAttributes.usage == AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE
        }
      } catch (_: Exception) {
        false
      }
    }
    return false
  }

  private fun playSequence(uris: List<String>, volume: Double, promise: Promise) {
    finish(false)
    if (uris.isEmpty()) {
      promise.resolve(false)
      return
    }
    val attrs = navigationAttributes()
    // A phone call refuses focus and must not be talked over. Anything else: a hazard
    // warning matters more than another app's volume, so it plays even if focus is refused.
    if (!requestFocus(attrs) && inCall()) {
      promise.resolve(false)
      return
    }
    queued = uris
    queuedIndex = 0
    queuedLevel = volume.coerceIn(0.0, 1.0).toFloat()
    pending = promise
    playCurrent(attrs)
  }

  /** Starts the file at queuedIndex. The first one waits a beat so other apps have already dipped. */
  private fun playCurrent(attrs: AudioAttributes) {
    val mp = MediaPlayer()
    player = mp
    try {
      mp.setAudioAttributes(attrs)
      setSource(mp, queued[queuedIndex])
      mp.setVolume(queuedLevel, queuedLevel)
      val lead = if (queuedIndex == 0) DUCK_LEAD_MS else 0L
      mp.setOnPreparedListener { prepared ->
        mainHandler.postDelayed({
          if (player === prepared) prepared.start()
        }, lead)
      }
      mp.setOnCompletionListener { done ->
        if (player !== done) return@setOnCompletionListener
        if (queuedIndex + 1 < queued.size) {
          queuedIndex++
          releasePlayer()
          playCurrent(attrs)
        } else {
          finish(true)
        }
      }
      mp.setOnErrorListener { p, what, extra ->
        if (player === p) fail("E_VOICE_NOTE", "Playback failed ($what/$extra)")
        true
      }
      mp.prepareAsync()
    } catch (e: Exception) {
      fail("E_VOICE_NOTE", e.message ?: "Could not play the voice note")
    }
  }

  private fun inCall(): Boolean {
    val mode = audioManager.mode
    return mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION
  }

  /**
   * Metro assets in a release build are raw resources addressed as file:///android_res/raw/name.ext,
   * which MediaPlayer cannot open as a URI. Read those through the resource; everything else directly.
   */
  private fun setSource(mp: MediaPlayer, raw: String) {
    val uri = Uri.parse(raw)
    val path = uri.path.orEmpty()
    if (uri.scheme == "file" && path.startsWith("/android_res/raw/")) {
      val name = path.removePrefix("/android_res/raw/").substringBeforeLast('.')
      val id = context.resources.getIdentifier(name, "raw", context.packageName)
      if (id != 0) {
        context.resources.openRawResourceFd(id).use { afd ->
          mp.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
        }
        return
      }
    }
    mp.setDataSource(context, uri)
  }

  private fun requestDuck(): Boolean {
    val am = audioManager
    val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(navigationAttributes())
        .setWillPauseWhenDucked(false)
        .setOnAudioFocusChangeListener(duckListener)
        .build()
      duckRequest = req
      am.requestAudioFocus(req)
    } else {
      @Suppress("DEPRECATION")
      am.requestAudioFocus(duckListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
    }
    return granted == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
  }

  private fun releaseDuck() {
    val am = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      duckRequest?.let { am.abandonAudioFocusRequest(it) }
      duckRequest = null
    } else {
      @Suppress("DEPRECATION")
      am.abandonAudioFocus(duckListener)
    }
  }

  private fun isInstalled(packageName: String): Boolean = try {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      context.packageManager.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0))
    } else {
      @Suppress("DEPRECATION")
      context.packageManager.getPackageInfo(packageName, 0)
    }
    true
  } catch (_: PackageManager.NameNotFoundException) {
    false
  }

  /** Launchable apps, A to Z by name, without BOAROUTE itself. */
  private fun launchableApps(): List<Map<String, String>> {
    val pm = context.packageManager
    val query = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    val found = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.queryIntentActivities(query, PackageManager.ResolveInfoFlags.of(0))
    } else {
      @Suppress("DEPRECATION")
      pm.queryIntentActivities(query, 0)
    }
    val own = context.packageName
    return found
      .mapNotNull { info ->
        val pkg = info.activityInfo?.packageName ?: return@mapNotNull null
        if (pkg == own) return@mapNotNull null
        val label = info.loadLabel(pm).toString().trim().ifEmpty { pkg }
        mapOf("packageName" to pkg, "label" to label)
      }
      .distinctBy { it["packageName"] }
      .sortedBy { it["label"]!!.lowercase() }
  }

  /** The launcher icon drawn at sizePx (adaptive icons included) as a base64 PNG. */
  private fun appIconBase64(packageName: String, sizePx: Int): String? = try {
    val drawable = context.packageManager.getApplicationIcon(packageName)
    val bitmap = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
    drawable.setBounds(0, 0, sizePx, sizePx)
    drawable.draw(Canvas(bitmap))
    val out = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
    bitmap.recycle()
    Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
  } catch (_: Exception) {
    null
  }

  private fun start(intent: Intent): Boolean {
    val activity = appContext.currentActivity
    return try {
      if (activity != null) {
        activity.startActivity(intent)
      } else {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
      true
    } catch (_: ActivityNotFoundException) {
      false
    } catch (_: SecurityException) {
      false
    }
  }

  private fun requestFocus(attrs: AudioAttributes): Boolean {
    val am = audioManager
    val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(attrs)
        .setWillPauseWhenDucked(false)
        .setOnAudioFocusChangeListener(focusListener)
        .build()
      focusRequest = req
      am.requestAudioFocus(req)
    } else {
      @Suppress("DEPRECATION")
      am.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
    }
    return granted == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
  }

  private fun abandonFocus() {
    val am = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focusRequest?.let { am.abandonAudioFocusRequest(it) }
      focusRequest = null
    } else {
      @Suppress("DEPRECATION")
      am.abandonAudioFocus(focusListener)
    }
  }

  /** Stops and frees the current file only; audio focus stays held for the next one in the sequence. */
  private fun releasePlayer() {
    mainHandler.removeCallbacksAndMessages(null)
    player?.let {
      it.setOnCompletionListener(null)
      it.setOnErrorListener(null)
      it.setOnPreparedListener(null)
      try {
        it.stop()
      } catch (_: IllegalStateException) {
        // Not started yet.
      }
      it.release()
    }
    player = null
  }

  private fun release() {
    releasePlayer()
    queued = emptyList()
    abandonFocus()
  }

  private fun finish(completed: Boolean) {
    val p = pending
    pending = null
    release()
    p?.resolve(completed)
  }

  private fun fail(code: String, message: String) {
    val p = pending
    pending = null
    release()
    p?.reject(code, message, null)
  }
}

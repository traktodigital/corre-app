package br.com.trakto.corre.speech

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.Locale
import java.util.UUID

class SpeakerModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  private val main = Handler(Looper.getMainLooper())
  private var engine: TextToSpeech? = null
  private var ready = false
  private var destroyed = false
  private var generation = 0
  private val waiting = mutableListOf<(TextToSpeech?) -> Unit>()
  private val pending = mutableMapOf<String, Promise>()
  private var focus: Any? = null
  private val focusListener = AudioManager.OnAudioFocusChangeListener { }

  private val listener = object : UtteranceProgressListener() {
    override fun onStart(utteranceId: String?) = Unit

    override fun onDone(utteranceId: String?) {
      main.post { finish(utteranceId, RESULT_DONE) }
    }

    override fun onStop(utteranceId: String?, interrupted: Boolean) {
      main.post { finish(utteranceId, RESULT_STOPPED) }
    }

    @Deprecated("Deprecated in Java")
    override fun onError(utteranceId: String?) {
      main.post { fail(utteranceId) }
    }

    override fun onError(utteranceId: String?, errorCode: Int) {
      main.post { fail(utteranceId) }
    }
  }

  override fun getName() = NAME

  @ReactMethod
  fun isAvailable(promise: Promise) {
    main.post { withEngine { tts -> promise.resolve(tts != null) } }
  }

  @ReactMethod
  fun speak(text: String, promise: Promise) {
    main.post {
      val clean = text.trim()
      if (clean.isEmpty()) {
        promise.reject(ERROR_INVALID, "Texto vazio.")
        return@post
      }
      withEngine { tts ->
        if (tts == null) {
          promise.reject(ERROR_UNAVAILABLE, "Leitura em voz indisponível neste aparelho.")
        } else {
          say(tts, clean, promise)
        }
      }
    }
  }

  @ReactMethod
  fun stop(promise: Promise) {
    main.post {
      flush()
      try {
        engine?.stop()
      } catch (e: Exception) {
        Log.w(TAG, "Falha ao parar a fala", e)
      }
      abandonFocus()
      promise.resolve(null)
    }
  }

  override fun invalidate() {
    main.post {
      destroyed = true
      generation++
      flush()
      abandonFocus()
      val tts = engine
      engine = null
      ready = false
      if (tts != null) shutdown(tts)
      val callbacks = waiting.toList()
      waiting.clear()
      callbacks.forEach { it(null) }
    }
    super.invalidate()
  }

  private fun say(tts: TextToSpeech, text: String, promise: Promise) {
    flush()
    val id = UUID.randomUUID().toString()
    pending[id] = promise
    requestFocus()
    val result = try {
      tts.speak(text.take(TextToSpeech.getMaxSpeechInputLength()), TextToSpeech.QUEUE_FLUSH, Bundle(), id)
    } catch (e: Exception) {
      Log.w(TAG, "Falha ao iniciar a fala", e)
      TextToSpeech.ERROR
    }
    if (result != TextToSpeech.SUCCESS && pending.remove(id) != null) {
      if (pending.isEmpty()) abandonFocus()
      promise.reject(ERROR_SPEAK, "Não deu para falar o texto.")
    }
  }

  private fun withEngine(callback: (TextToSpeech?) -> Unit) {
    if (destroyed) {
      callback(null)
      return
    }
    val current = engine
    if (ready && current != null) {
      callback(current)
      return
    }
    waiting.add(callback)
    if (current != null) return
    val gen = ++generation
    val created = try {
      TextToSpeech(context.applicationContext) { status -> main.post { onInit(gen, status) } }
    } catch (e: Exception) {
      Log.w(TAG, "TextToSpeech indisponível", e)
      null
    }
    if (created == null) {
      generation++
      release(null)
      return
    }
    engine = created
    main.postDelayed({ onInit(gen, TextToSpeech.ERROR) }, INIT_TIMEOUT_MS)
  }

  private fun onInit(gen: Int, status: Int) {
    val tts = engine
    if (gen != generation || ready || tts == null) return
    if (status == TextToSpeech.SUCCESS && configure(tts)) {
      ready = true
      release(tts)
    } else {
      generation++
      engine = null
      shutdown(tts)
      release(null)
    }
  }

  private fun release(tts: TextToSpeech?) {
    val callbacks = waiting.toList()
    waiting.clear()
    callbacks.forEach { it(tts) }
  }

  private fun configure(tts: TextToSpeech): Boolean =
    try {
      val language = tts.setLanguage(BRAZIL)
      val usable = language != TextToSpeech.LANG_MISSING_DATA && language != TextToSpeech.LANG_NOT_SUPPORTED
      if (usable) {
        tts.setOnUtteranceProgressListener(listener)
        tts.setAudioAttributes(ATTRIBUTES)
      }
      usable
    } catch (e: Exception) {
      Log.w(TAG, "Voz em português indisponível", e)
      false
    }

  private fun finish(id: String?, result: String) {
    val promise = pending.remove(id ?: return) ?: return
    if (pending.isEmpty()) abandonFocus()
    promise.resolve(result)
  }

  private fun fail(id: String?) {
    val promise = pending.remove(id ?: return) ?: return
    if (pending.isEmpty()) abandonFocus()
    promise.reject(ERROR_SPEAK, "A leitura em voz falhou.")
  }

  private fun flush() {
    val interrupted = pending.values.toList()
    pending.clear()
    interrupted.forEach { it.resolve(RESULT_STOPPED) }
  }

  private fun requestFocus() {
    if (focus != null) return
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    try {
      if (Build.VERSION.SDK_INT >= 26) {
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
          .setAudioAttributes(ATTRIBUTES)
          .setOnAudioFocusChangeListener(focusListener)
          .build()
        audio.requestAudioFocus(request)
        focus = request
      } else {
        @Suppress("DEPRECATION")
        audio.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        focus = focusListener
      }
    } catch (e: Exception) {
      Log.w(TAG, "Sem foco de áudio", e)
    }
  }

  private fun abandonFocus() {
    val current = focus ?: return
    focus = null
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    try {
      if (Build.VERSION.SDK_INT >= 26 && current is AudioFocusRequest) {
        audio.abandonAudioFocusRequest(current)
      } else {
        @Suppress("DEPRECATION")
        audio.abandonAudioFocus(focusListener)
      }
    } catch (e: Exception) {
      Log.w(TAG, "Falha ao devolver o foco de áudio", e)
    }
  }

  private fun shutdown(tts: TextToSpeech) {
    try {
      tts.stop()
      tts.shutdown()
    } catch (e: Exception) {
      Log.w(TAG, "Falha ao liberar o TextToSpeech", e)
    }
  }

  companion object {
    const val NAME = "Speaker"
    const val RESULT_DONE = "done"
    const val RESULT_STOPPED = "stopped"
    const val ERROR_UNAVAILABLE = "unavailable"
    const val ERROR_SPEAK = "speak_failed"
    const val ERROR_INVALID = "invalid_text"
    private const val TAG = "CorreSpeaker"
    private const val INIT_TIMEOUT_MS = 8_000L
    private val BRAZIL: Locale = Locale.forLanguageTag("pt-BR")
    private val ATTRIBUTES: AudioAttributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()
  }
}

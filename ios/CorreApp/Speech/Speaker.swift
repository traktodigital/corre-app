import AVFoundation
import Foundation

@objc(Speaker)
final class Speaker: NSObject, AVSpeechSynthesizerDelegate {
  private static let languages = ["pt-BR", "pt-PT"]
  private static let releaseDelay: TimeInterval = 0.3

  private let synthesizer = AVSpeechSynthesizer()
  private var pending: [ObjectIdentifier: (Any?) -> Void] = [:]
  private var sessionActive = false

  @objc static func requiresMainQueueSetup() -> Bool { true }
  @objc let methodQueue = DispatchQueue.main

  override init() {
    super.init()
    synthesizer.delegate = self
  }

  deinit {
    synthesizer.delegate = nil
    synthesizer.stopSpeaking(at: .immediate)
    pending.removeAll()
    if sessionActive {
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
  }

  @objc(isAvailable:rejecter:)
  func isAvailable(_ resolve: @escaping (Any?) -> Void,
                   rejecter reject: @escaping (String?, String?, Error?) -> Void) {
    resolve(Self.voice() != nil)
  }

  @objc(speak:resolver:rejecter:)
  func speak(_ text: String,
             resolver resolve: @escaping (Any?) -> Void,
             rejecter reject: @escaping (String?, String?, Error?) -> Void) {
    let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !clean.isEmpty else {
      reject("invalid_text", "Texto vazio.", nil)
      return
    }
    guard let voice = Self.voice() else {
      reject("unavailable", "Leitura em voz indisponível neste aparelho.", nil)
      return
    }
    flush()
    if synthesizer.isSpeaking || synthesizer.isPaused {
      synthesizer.stopSpeaking(at: .immediate)
    }
    activateSession()
    let utterance = AVSpeechUtterance(string: clean)
    utterance.voice = voice
    pending[ObjectIdentifier(utterance)] = resolve
    synthesizer.speak(utterance)
  }

  @objc(stop:rejecter:)
  func stop(_ resolve: @escaping (Any?) -> Void,
            rejecter reject: @escaping (String?, String?, Error?) -> Void) {
    flush()
    if synthesizer.isSpeaking || synthesizer.isPaused {
      synthesizer.stopSpeaking(at: .immediate)
    } else {
      scheduleRelease()
    }
    resolve(nil)
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    finish(utterance, "done")
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
    finish(utterance, "stopped")
  }

  private func finish(_ utterance: AVSpeechUtterance, _ result: String) {
    let resolve = pending.removeValue(forKey: ObjectIdentifier(utterance))
    if pending.isEmpty {
      scheduleRelease()
    }
    resolve?(result)
  }

  private func flush() {
    let interrupted = Array(pending.values)
    pending.removeAll()
    interrupted.forEach { $0("stopped") }
  }

  private func activateSession() {
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playback, mode: .voicePrompt,
                              options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers])
      try session.setActive(true)
      sessionActive = true
    } catch {
      NSLog("Speaker: sessão de áudio indisponível: %@", error.localizedDescription)
    }
  }

  private func scheduleRelease() {
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.releaseDelay) { [weak self] in
      guard let self = self, self.sessionActive, self.pending.isEmpty, !self.synthesizer.isSpeaking else { return }
      do {
        try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        self.sessionActive = false
      } catch {
        NSLog("Speaker: falha ao liberar a sessão de áudio: %@", error.localizedDescription)
      }
    }
  }

  private static func voice() -> AVSpeechSynthesisVoice? {
    for language in languages {
      if let voice = AVSpeechSynthesisVoice(language: language) {
        return voice
      }
    }
    return nil
  }
}

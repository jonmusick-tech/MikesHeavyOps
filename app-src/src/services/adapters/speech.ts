import type { SpeechAdapter } from './types'

/** Minimal Web Speech typings. The API ships prefixed in Chrome and Safari and is absent from Firefox. */
interface RecognitionAlternative {
  transcript: string
  confidence: number
}
interface RecognitionResult {
  isFinal: boolean
  0: RecognitionAlternative
}
interface RecognitionEvent {
  resultIndex: number
  results: { length: number; [index: number]: RecognitionResult }
}
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: RecognitionEvent) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}
type RecognitionCtor = new () => Recognition

function ctor(): RecognitionCtor | null {
  const scope = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked. Allow it in the browser, or type the note below.',
  'service-not-allowed': 'This browser does not allow speech recognition here. Type the note below.',
  'audio-capture': 'No microphone was found. Type the note below.',
  network: 'Speech recognition needs a connection. Type the note and it will be saved offline.',
}

export const webSpeechAdapter: SpeechAdapter = {
  id: 'web-speech',
  label: 'Browser speech (Web Speech API)',
  mode: 'live-client',
  note: 'Free in Chrome, Edge, and Safari. Audio goes to the browser vendor. Accuracy drops above about 85 dBA.',
  isSupported: () => ctor() !== null,
  start(lang, handlers) {
    const Ctor = ctor()
    if (!Ctor) {
      handlers.onError('Speech recognition is not available in this browser. Type the note below.')
      handlers.onEnd()
      return { stop: () => undefined }
    }
    let active = true
    let failed = false
    const engine = new Ctor()
    engine.lang = lang === 'es' ? 'es-MX' : 'en-US'
    engine.continuous = true
    engine.interimResults = true
    engine.onresult = (event) => {
      let interim = ''
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i]
        if (result.isFinal) handlers.onFinal(result[0].transcript, result[0].confidence || 0.75)
        else interim += result[0].transcript
      }
      handlers.onInterim(interim)
    }
    engine.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return
      failed = true
      handlers.onError(ERRORS[event.error] ?? `Speech recognition stopped: ${event.error}`)
    }
    // Engines hang up after a pause. Reopen until the person says they are done, so long notes survive.
    engine.onend = () => {
      if (active && !failed) {
        try {
          engine.start()
          return
        } catch {
          // Restart refused: fall through and close the session.
        }
      }
      handlers.onEnd()
    }
    engine.start()
    return {
      stop: () => {
        active = false
        engine.stop()
      },
    }
  },
}

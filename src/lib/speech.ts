/**
 * Voice input through the browser's Web Speech API. Chrome, Edge and Safari have it;
 * Firefox does not, so `supported` is false there and the caller hides the button.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

// Typed locally: the DOM typings don't include the recognition interface everywhere.
type RecognitionResult = ArrayLike<{ transcript: string }>
type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
  start: () => void
  stop: () => void
}
type RecognitionConstructor = new () => Recognition

function recognitionConstructor(): RecognitionConstructor | null {
  const scope = window as Window & {
    SpeechRecognition?: RecognitionConstructor
    webkitSpeechRecognition?: RecognitionConstructor
  }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

/**
 * Listens for one utterance. `onTranscript` gets everything said so far in this
 * session, with interim results included, so the caller can show it as it comes in.
 */
export function useSpeechInput(onTranscript: (text: string) => void) {
  const supported = useMemo(() => recognitionConstructor() !== null, [])
  const [listening, setListening] = useState(false)
  const active = useRef<Recognition | null>(null)
  const callback = useRef(onTranscript)

  useEffect(() => {
    callback.current = onTranscript
  }, [onTranscript])

  // Stop a running session if the composer unmounts.
  useEffect(() => () => active.current?.stop(), [])

  const start = useCallback(() => {
    const Recognition = recognitionConstructor()
    if (!Recognition || active.current) return

    const recognition = new Recognition()
    recognition.lang = navigator.language
    recognition.continuous = false
    recognition.interimResults = true
    recognition.onresult = (event) => {
      let transcript = ''
      for (let index = 0; index < event.results.length; index++) {
        transcript += event.results[index][0].transcript
      }
      callback.current(transcript.trim())
    }
    recognition.onend = () => {
      active.current = null
      setListening(false)
    }
    recognition.onerror = () => {
      active.current = null
      setListening(false)
    }

    active.current = recognition
    recognition.start()
    setListening(true)
  }, [])

  const stop = useCallback(() => active.current?.stop(), [])

  return { supported, listening, start, stop }
}

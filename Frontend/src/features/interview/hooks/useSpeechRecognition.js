import { useCallback, useRef, useState } from "react";

export const reconcileSpeechResults = (previousSegments, results, resultIndex = 0) => {
  const segments = previousSegments.slice(0, results.length);
  const startIndex = Number.isInteger(resultIndex) ? Math.max(0, resultIndex) : 0;

  for (let index = startIndex; index < results.length; index += 1) {
    const result = results[index];
    const text = result?.[0]?.transcript?.trim() || "";
    segments[index] = text
      ? { text, isFinal: result.isFinal === true }
      : null;
  }

  return segments;
};

const useSpeechRecognition = (setTranscript) => {
  const recognitionRef = useRef(null);
  const silenceTimerRef = useRef(null);
  const speechSegmentsRef = useRef([]);
  const lastTranscriptRef = useRef("");
  const [listening, setListening] = useState(false);
  const [recognitionError, setRecognitionError] = useState("");

  const SpeechRecognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;
  const supported = Boolean(SpeechRecognition);

  const startListening = useCallback((initialTranscript = "") => {
    if (!supported) {
      setRecognitionError("Speech recognition is not supported in this browser.");
      return false;
    }

    if (recognitionRef.current) {
      clearTimeout(silenceTimerRef.current);
      recognitionRef.current.onend = null;
      recognitionRef.current.onerror = null;
      recognitionRef.current.stop();
    }

    const recognition = new SpeechRecognition();
    const baseTranscript = initialTranscript.trim();
    speechSegmentsRef.current = [];
    lastTranscriptRef.current = baseTranscript;
    setRecognitionError("");
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setListening(true);
    recognition.onresult = (event) => {
      speechSegmentsRef.current = reconcileSpeechResults(
        speechSegmentsRef.current,
        event.results,
        event.resultIndex,
      );
      const recognizedText = speechSegmentsRef.current
        .filter(Boolean)
        .map((segment) => segment.text)
        .join(" ")
        .trim();
      const transcript = [baseTranscript, recognizedText].filter(Boolean).join(" ");

      if (typeof setTranscript === "function" && transcript !== lastTranscriptRef.current) {
        lastTranscriptRef.current = transcript;
        setTranscript(transcript);
      }
      if (recognizedText.trim()) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = setTimeout(() => {
          if (recognitionRef.current === recognition) recognition.stop();
        }, 4000);
      }
    };
    recognition.onerror = (event) => {
      if (event.error !== "no-speech" && event.error !== "aborted") {
        setRecognitionError(`Speech recognition failed: ${event.error}.`);
      }
      setListening(false);
    };
    recognition.onend = () => {
      clearTimeout(silenceTimerRef.current);
      setListening(false);
      if (recognitionRef.current === recognition) recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      return true;
    } catch (error) {
      recognitionRef.current = null;
      setRecognitionError(error.message || "Unable to start speech recognition.");
      return false;
    }
  }, [SpeechRecognition, setTranscript, supported]);

  const stopListening = useCallback(() => {
    clearTimeout(silenceTimerRef.current);
    if (recognitionRef.current) recognitionRef.current.stop();
    setListening(false);
  }, []);

  return {
    listening,
    supported,
    recognitionError,
    startListening,
    stopListening,
  };
};

export default useSpeechRecognition;

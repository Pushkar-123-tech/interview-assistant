import { useCallback } from "react";

const useSpeechSynthesis = () => {
  const speak = useCallback((text, onComplete) => {
    if (!("speechSynthesis" in window)) {
      console.error("Speech synthesis is not supported.");
      onComplete?.();
      return;
    }

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);

    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.lang = "en-US";
    utterance.onend = onComplete;
    utterance.onerror = onComplete;

    window.speechSynthesis.speak(utterance);
  }, []);

  const stop = useCallback(() => {
    window.speechSynthesis?.cancel();
  }, []);

  return {
    speak,
    stop,
  };
};

export default useSpeechSynthesis;
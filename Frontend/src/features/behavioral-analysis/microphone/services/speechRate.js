export function countWords(transcript = "") {
  const normalized = transcript.trim();

  if (!normalized) return 0;

  return normalized.split(/\s+/u).length;
}

export function calculateSpeechRate(
  transcript,
  durationSeconds
) {
  const words = countWords(transcript);

  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return {
      wordCount: words,
      wordsPerMinute: null,
      label: "Duration unavailable",
    };
  }

  const wordsPerMinute = Math.round(
    (words / durationSeconds) * 60
  );

  const label = wordsPerMinute < 100
    ? "Slower pace"
    : wordsPerMinute <= 160
      ? "Moderate pace"
      : "Faster pace";

  return {
    wordCount: words,
    wordsPerMinute,
    label,
  };
}
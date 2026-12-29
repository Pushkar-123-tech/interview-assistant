export const PHONE_CONFIDENCE_THRESHOLD = 0.55;

const PHONE_LABELS = new Set([
  "cell phone",
  "cellphone",
  "cellular phone",
  "cellular telephone",
  "mobile phone",
  "phone",
  "smartphone",
]);

const normalizeLabel = (label) =>
  String(label || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");

export const classifyPhoneDetections = (detections) => {
  const phoneScores = (Array.isArray(detections) ? detections : [])
    .flatMap((detection) => Array.isArray(detection?.categories) ? detection.categories : [])
    .filter((category) =>
      PHONE_LABELS.has(normalizeLabel(category?.categoryName || category?.displayName)))
    .map((category) => Number(category.score))
    .filter((score) => Number.isFinite(score) && score >= 0 && score <= 1);
  const confidence = phoneScores.length ? Math.max(...phoneScores) : 0;

  return {
    detected: confidence >= PHONE_CONFIDENCE_THRESHOLD,
    confidence,
  };
};

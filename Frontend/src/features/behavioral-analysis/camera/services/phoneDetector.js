import { FilesetResolver, ObjectDetector } from "@mediapipe/tasks-vision";

const MODEL_PATH = "/models/mediapipe/efficientdet_lite0.tflite";
const WASM_PATH = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.0/wasm";
const PHONE_CONFIDENCE_THRESHOLD = 0.15;
const DETECTOR_SCORE_THRESHOLD = 0.05;

let objectDetector = null;
let initializationPromise = null;
let visionTasks = null;

const createDetector = (delegate) => ObjectDetector.createFromOptions(visionTasks, {
  baseOptions: {
    modelAssetPath: MODEL_PATH,
    delegate,
  },
  runningMode: "VIDEO",
  maxResults: 10,
  scoreThreshold: DETECTOR_SCORE_THRESHOLD,
});

const detectWithCurrentDetector = (videoElement, timestamp) => {
  const detections = objectDetector.detectForVideo(videoElement, timestamp).detections || [];
  const phone = detections
    .flatMap((detection) => detection.categories || [])
    .filter((category) => {
      const label = (category.categoryName || category.displayName)
        ?.toLowerCase()
        .replace(/[-_]/g, " ")
        .trim();
      return ["cell phone", "mobile phone", "phone"].includes(label);
    })
    .sort((left, right) => right.score - left.score)[0];

  return {
    detected: Boolean(phone && phone.score >= PHONE_CONFIDENCE_THRESHOLD),
    confidence: phone?.score || 0,
  };
};

export const initializePhoneDetector = async () => {
  if (objectDetector) return objectDetector;
  if (initializationPromise) return initializationPromise;

  initializationPromise = (async () => {
    try {
      visionTasks = await FilesetResolver.forVisionTasks(WASM_PATH);

      try {
        objectDetector = await createDetector("CPU");
      } catch (cpuError) {
        try {
          objectDetector = await createDetector("GPU");
        } catch (gpuError) {
          const cpuMessage = cpuError instanceof Error ? cpuError.message : String(cpuError);
          const gpuMessage = gpuError instanceof Error ? gpuError.message : String(gpuError);
          throw new Error(
            `Phone detector failed on CPU (${cpuMessage}) and GPU (${gpuMessage}).`,
            { cause: gpuError },
          );
        }
      }
      return objectDetector;
    } catch (error) {
      objectDetector = null;
      initializationPromise = null;
      throw error;
    }
  })();

  return initializationPromise;
};

export const detectPhone = (videoElement, timestamp) => {
  if (!objectDetector) {
    throw new Error("Phone detection is not initialized.");
  }

  return detectWithCurrentDetector(videoElement, timestamp);
};

export const closePhoneDetector = () => {
  objectDetector?.close();
  objectDetector = null;
  initializationPromise = null;
  visionTasks = null;
};

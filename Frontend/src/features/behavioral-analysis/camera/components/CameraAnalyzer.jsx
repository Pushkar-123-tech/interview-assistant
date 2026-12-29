import { useEffect } from "react";
import useCameraAnalysis from "../hooks/useCameraAnalysis";
import CameraDebugPanel from "./CameraDebugPanel";

const CameraAnalyzer = ({
  videoRef,
  cameraReady,
  enabled = cameraReady,
  phoneDetectionEnabled = cameraReady,
  onMetricsChange,
}) => {
  const {
    metrics,
    isAnalyzing,
    error,
    phoneDetectionError,
  } = useCameraAnalysis({
    videoRef,
    enabled,
    phoneDetectionEnabled,
  });

  useEffect(() => {
    if (metrics.timestamp) onMetricsChange?.(metrics);
  }, [metrics, onMetricsChange]);

  return (
    <div className="w-full">
      {error && (
        <div className="mt-2 rounded-lg bg-red-50 p-3 text-xs text-red-700" role="alert">
          {error}
        </div>
      )}

      {phoneDetectionError && (
        <div className="mt-2 rounded-lg bg-orange-50 p-3 text-xs text-orange-700" role="alert">
          Phone detection is unavailable: {phoneDetectionError}
        </div>
      )}

      <CameraDebugPanel
        metrics={metrics}
        enabled={enabled}
        phoneDetectionEnabled={phoneDetectionEnabled}
      />

      <div className="mt-2 text-[10px] text-zinc-500">
        {isAnalyzing
          ? enabled
            ? "On-device camera analysis running..."
            : "On-device phone detection running..."
          : enabled || phoneDetectionEnabled
            ? "On-device camera analysis unavailable"
            : "Camera analysis stopped"}
      </div>
    </div>
  );
};

export default CameraAnalyzer;
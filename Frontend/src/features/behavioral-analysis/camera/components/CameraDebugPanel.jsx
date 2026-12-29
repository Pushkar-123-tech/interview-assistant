const Metric = ({ label, value, status }) => {
  return (
    <div className="flex items-center justify-between border-b border-zinc-200 py-2 last:border-b-0">
      <span className="text-xs text-zinc-500">
        {label}
      </span>

      <span
        className={`text-xs font-semibold ${
          status === "good"
            ? "text-green-700"
            : status === "bad"
              ? "text-red-700"
              : "text-zinc-900"
        }`}
      >
        {value}
      </span>
    </div>
  );
};

const CameraDebugPanel = ({
  metrics,
  enabled = true,
  phoneDetectionEnabled = enabled,
}) => {
  if (!enabled && phoneDetectionEnabled) {
    const detectorStatus = metrics?.phoneDetectionAvailable
      ? "READY"
      : metrics?.timestamp
        ? "UNAVAILABLE"
        : "INITIALIZING";

    return (
      <div className="mt-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-zinc-900">
            Mobile phone detection
          </h3>
          <p className="text-[11px] text-zinc-500">
            Runs on-device while your camera is on
          </p>
        </div>
        <Metric
          label="Phone detector"
          value={detectorStatus}
          status={metrics?.phoneDetectionAvailable ? "good" : "bad"}
        />
        <Metric
          label="Mobile phone detected"
          value={metrics?.phoneDetected
            ? `YES (${Math.round(metrics.phoneConfidence * 100)}%)`
            : "NO"}
          status={metrics?.phoneDetected ? "bad" : "good"}
        />
      </div>
    );
  }

  if (!metrics?.timestamp) {
    return (
      <div className="mt-3 rounded-xl border border-zinc-200 bg-white p-4">
        <div className="text-sm font-semibold text-zinc-900">
          Camera analysis
        </div>

        <div className="mt-2 text-xs text-zinc-500">
          Waiting for camera analysis...
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-zinc-900">
            Camera analysis
          </h3>

          <p className="text-[11px] text-zinc-500">
            On-device estimates from sampled frames
          </p>
        </div>

        <div className="rounded-full bg-zinc-100 px-2 py-1 text-[10px] font-semibold text-zinc-600">
          LIVE
        </div>
      </div>

      <Metric
        label="Phone detector"
        value={metrics.phoneDetectionAvailable ? "READY" : "UNAVAILABLE"}
        status={metrics.phoneDetectionAvailable ? "good" : "bad"}
      />
      <Metric
        label="Mobile phone detected"
        value={metrics.phoneDetected ? `YES (${Math.round(metrics.phoneConfidence * 100)}%)` : "NO"}
        status={metrics.phoneDetected ? "bad" : "good"}
      />
      <Metric
        label="Face detected"
        value={metrics.faceDetected ? "YES" : "NO"}
        status={metrics.faceDetected ? "good" : "bad"}
      />

      <Metric
        label="Face visibility"
        value={`${Math.round(metrics.faceVisibility ?? 0)}%`}
      />

      <Metric
        label="Camera-facing"
        value={metrics.eyeContact ? "YES" : "NO"}
        status={metrics.eyeContact ? "good" : "bad"}
      />

      <Metric
        label="Eye contact score"
        value={`${Math.round(metrics.eyeContactScore ?? 0)}%`}
      />

      <Metric
        label="Looking away"
        value={metrics.lookingAway ? "YES" : "NO"}
        status={metrics.lookingAway ? "bad" : "good"}
      />

      <Metric
        label="Head movement"
        value={(metrics.headMovement ?? 0).toFixed(2)}
      />

      <Metric
        label="Head stability"
        value={`${Math.round(
          metrics.headStabilityScore ?? 0
        )}%`}
      />

      <Metric
        label="Blink count"
        value={metrics.blinkCount ?? 0}
      />

      <Metric
        label="Blink rate"
        value={`${(metrics.blinkRate ?? 0).toFixed(1)}/min`}
      />

      <Metric
        label="Facial expressiveness"
        value={`${Math.round(
          metrics.facialExpressiveness ?? 0
        )}%`}
      />

      <Metric
        label="Behavioral indicator"
        value={`${Math.round(
          metrics.behavioralStressIndicator ?? 0
        )}%`}
      />
    </div>
  );
};

export default CameraDebugPanel;
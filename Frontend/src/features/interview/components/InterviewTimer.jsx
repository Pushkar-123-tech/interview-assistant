import { useEffect, useRef, useState } from "react";

const InterviewTimer = ({ initialSeconds = 1200, startedAt, onExpire }) => {
  const [seconds, setSeconds] = useState(() => Math.max(0, initialSeconds));
  const expiredRef = useRef(false);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    expiredRef.current = false;
    const deadline = startedAt
      ? new Date(startedAt).getTime() + initialSeconds * 1000
      : Date.now() + initialSeconds * 1000;
    const updateRemaining = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSeconds(remaining);
      if (remaining === 0 && !expiredRef.current) {
        expiredRef.current = true;
        onExpireRef.current?.();
      }
    };

    updateRemaining();
    const timer = setInterval(updateRemaining, 250);

    return () => clearInterval(timer);
  }, [initialSeconds, startedAt]);

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;

  return (
    <div className="font-mono text-lg">
      {String(minutes).padStart(2, "0")}:
      {String(remainingSeconds).padStart(2, "0")}
    </div>
  );
};

export default InterviewTimer;
import { useEffect, useState } from "react";

export default function ElapsedTime({ startedAt }: { startedAt?: number }) {
  const [mountedAt] = useState(() => performance.now());
  const start = startedAt ?? mountedAt;
  const [seconds, setSeconds] = useState(() => Math.floor((performance.now() - start) / 1000));

  useEffect(() => {
    const update = () => setSeconds(Math.floor((performance.now() - start) / 1000));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [start]);

  return <span className="num">({seconds}초 경과)</span>;
}

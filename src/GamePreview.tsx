// play a silent preview when a game card keeps focus

import { useEffect, useRef, useState } from 'react';

export function GamePreview({ src, enabled }: { src?: string; enabled: boolean }) {
  const marker = useRef<HTMLSpanElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const playable =
    !!src && (src.startsWith('sq-media:') || /\.(mp4|webm)(\?|$)/i.test(src));
  useEffect(() => {
    const button = marker.current?.closest('button');
    if (!button || !playable || !enabled) {
      setPlaying(false);
      return;
    }

    // the delay keeps quick navigation from starting a video on every card
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setPlaying(true), 850);
    };
    const stop = () => {
      if (timer) clearTimeout(timer);
      player.current?.pause();
      setPlaying(false);
    };
    button.addEventListener('focus', start);
    button.addEventListener('mouseenter', start);
    button.addEventListener('blur', stop);
    button.addEventListener('mouseleave', stop);
    if (document.activeElement === button) start();
    return () => {
      stop();
      button.removeEventListener('focus', start);
      button.removeEventListener('mouseenter', start);
      button.removeEventListener('blur', stop);
      button.removeEventListener('mouseleave', stop);
    };
  }, [enabled, playable, src]);
  return (
    <span
      ref={marker}
      className="game-preview"
      aria-hidden="true"
    >
      {playing && enabled && (
        <video
          ref={player}
          src={src}
          muted
          autoPlay
          loop
          playsInline
          preload="none"
          onError={() => setPlaying(false)}
        />
      )}
    </span>
  );
}

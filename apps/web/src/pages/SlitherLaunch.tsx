import { useEffect, useMemo, useRef } from "react";
import { ArrowLeft } from "lucide-react";
import { tokenKey } from "../services/api";
import type { Handoff } from "../services/types";

type Props = { handoff: Handoff; userId: string; onReturn: () => void };
type BridgeMessage = { type: "campus-arcade:ready" } | { type: "campus-arcade:exit" };

function getGameUrl() {
  const configured = import.meta.env.VITE_SLITHER_URL?.trim();
  if (configured) {
    const url = new URL(configured, window.location.href);
    if (["localhost", "127.0.0.1"].includes(url.hostname) && !["localhost", "127.0.0.1"].includes(window.location.hostname)) url.hostname = window.location.hostname;
    return url;
  }
  if (["localhost", "127.0.0.1"].includes(window.location.hostname)) return new URL("http://localhost:5174/");
  if (window.location.port === "5173") return new URL(`${window.location.protocol}//${window.location.hostname}:5174/`);
  return new URL("/games/slither/", window.location.origin);
}

export default function SlitherLaunch({ handoff, userId, onReturn }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const onReturnRef = useRef(onReturn);
  const handoffRef = useRef(handoff);
  const userIdRef = useRef(userId);
  useEffect(() => { onReturnRef.current = onReturn; }, [onReturn]);
  handoffRef.current = handoff;
  userIdRef.current = userId;
  const gameUrl = useMemo(() => {
    const url = getGameUrl();
    url.searchParams.set("embedded", "1");
    return url;
  }, []);

  useEffect(() => {
    let delivered = false;
    let readyPing = 0;
    const sendHandoff = () => {
      if (delivered) return;
      delivered = true;
      window.clearInterval(readyPing);
      frame.current?.contentWindow?.postMessage({
        type: "campus-arcade:launch",
        token: localStorage.getItem(tokenKey),
        userId: userIdRef.current,
        handoff: handoffRef.current,
      }, gameUrl.origin);
    };
    const onMessage = (event: MessageEvent<BridgeMessage>) => {
      if (event.origin !== gameUrl.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "campus-arcade:ready") sendHandoff();
      if (event.data?.type === "campus-arcade:exit") onReturnRef.current();
    };
    window.addEventListener("message", onMessage);
    readyPing = window.setInterval(() => {
      frame.current?.contentWindow?.postMessage({ type: "campus-arcade:hello" }, gameUrl.origin);
    }, 500);
    return () => {
      window.clearInterval(readyPing);
      window.removeEventListener("message", onMessage);
    };
  }, [gameUrl]);

  return <main style={{ position: "fixed", inset: 0, background: "#080a12", zIndex: 1000 }}>
    <button
      className="btn ghost"
      onClick={onReturn}
      style={{ position: "absolute", top: 12, left: 12, zIndex: 2, background: "#080a12dd" }}
    ><ArrowLeft size={14}/> RETURN TO LOBBY</button>
    <iframe
      ref={frame}
      title="Campus Arcade Slither match"
      src={gameUrl.toString()}
      allow="autoplay"
      style={{ width: "100%", height: "100%", border: 0, display: "block" }}
    />
  </main>;
}

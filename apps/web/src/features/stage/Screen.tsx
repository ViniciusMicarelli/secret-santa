import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import gsap from "gsap";
import { ArrowLeft, Maximize2, Minimize2 } from "lucide-react";
import { api } from "../../shared/api/client";
import { Snow } from "../../shared/ui/Snow";
import type { Member, User } from "../../shared/types";
import type { View } from "./types";
import { reducedMotion, useStageSocket } from "./useStageSocket";
import "../../styles/stage.css";

const colors = [
  "#a14e59",
  "#e4c9a1",
  "#425c3d",
  "#f0d8b4",
  "#c78280",
  "#6d2923",
];

// Pieces burst from the middle, then fall. Removed as they finish; nothing is left behind.
function confetti(layer: HTMLElement) {
  const w = layer.clientWidth;
  const h = layer.clientHeight;
  for (let i = 0; i < 140; i++) {
    const p = document.createElement("i");
    p.className = "st-piece";
    p.style.background = colors[i % colors.length];
    p.style.width = `${gsap.utils.random(6, 12)}px`;
    p.style.height = `${gsap.utils.random(10, 18)}px`;
    layer.append(p);
    const angle = gsap.utils.random(-Math.PI * 0.95, -Math.PI * 0.05);
    const power = gsap.utils.random(0.25, 0.62) * Math.min(w, h * 1.6);
    gsap
      .timeline({ onComplete: () => p.remove() })
      .set(p, { x: w / 2, y: h * 0.45, rotation: gsap.utils.random(0, 360) })
      .to(p, {
        x: `+=${Math.cos(angle) * power}`,
        y: `+=${Math.sin(angle) * power}`,
        rotation: `+=${gsap.utils.random(-300, 300)}`,
        duration: gsap.utils.random(0.55, 0.95),
        ease: "power2.out",
      })
      .to(p, {
        y: h + 40,
        x: `+=${gsap.utils.random(-120, 120)}`,
        rotation: `+=${gsap.utils.random(-540, 540)}`,
        duration: gsap.utils.random(2.2, 4.2),
        ease: "power1.in",
      });
  }
}

function useDeadline(ms: number | undefined) {
  const [left, setLeft] = useState(ms ?? 0);
  useEffect(() => {
    if (ms === undefined) return;
    const end = Date.now() + ms;
    setLeft(ms);
    const timer = setInterval(
      () => setLeft(Math.max(0, end - Date.now())),
      200,
    );
    return () => clearInterval(timer);
  }, [ms]);
  return left;
}

// Any other kind of page under the same address is an unknown address, like everywhere else in the app.
export default function Screen({
  user,
  fallback,
}: {
  user: User;
  fallback: ReactNode;
}) {
  const { view } = useParams();
  return view === "palco" ? <Stage user={user} /> : <>{fallback}</>;
}

function Stage({ user }: { user: User }) {
  const { id, host } = useParams();
  const [view, setView] = useState<View | null>(null);
  const [missing, setMissing] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState("");
  const [full, setFull] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const seen = useRef<{ clues: number; phase: string } | null>(null);
  const base = `/groups/${id}/stage/show/${host}`;

  const refresh = useCallback(
    () =>
      api(base)
        .then((next: View) => {
          setView(next);
          setMissing(false);
        })
        .catch((e) => {
          if (e.status === 404 || e.status === 403) {
            setMissing(true);
            setView(null);
          }
        }),
    [base],
  );
  useEffect(() => {
    refresh();
    api(`/groups/${id}`)
      .then((g) => setMembers(g.members))
      .catch(() => {});
  }, [refresh, id]);
  useStageSocket(id!, refresh);
  useEffect(() => {
    const change = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);

  // When the countdown ends the name is not in the page yet: ask the server again.
  const wait = view?.phase === "suspense" ? view.revealIn : undefined;
  useEffect(() => {
    if (wait === undefined) return;
    const timer = setTimeout(refresh, wait);
    return () => clearTimeout(timer);
  }, [wait, refresh]);
  const left = useDeadline(wait);

  // Motion for what just changed. The first load, and a return to a running show, are not animated.
  const clueCount = view?.clues.length ?? 0;
  const phase = view?.phase;
  useEffect(() => {
    if (!view || !root.current) return;
    const before = seen.current;
    seen.current = { clues: clueCount, phase: view.phase };
    if (reducedMotion() || !before) return;
    const ctx = gsap.context(() => {
      if (view.phase === "live" && clueCount > before.clues) {
        gsap.fromTo(
          ".st-current",
          { y: 90, scale: 0.9, rotate: -2, autoAlpha: 0 },
          {
            y: 0,
            scale: 1,
            rotate: 0,
            autoAlpha: 1,
            duration: 0.9,
            ease: "back.out(1.5)",
          },
        );
        gsap.fromTo(
          ".st-current .st-big-icon",
          { scale: 0, rotate: -40 },
          {
            scale: 1,
            rotate: 0,
            duration: 0.9,
            delay: 0.25,
            ease: "elastic.out(1, 0.5)",
          },
        );
        gsap.from(".st-current .st-clue-text", {
          y: 24,
          autoAlpha: 0,
          duration: 0.7,
          delay: 0.35,
          ease: "power3.out",
        });
        gsap.from(".st-trail li:last-child", {
          x: -30,
          autoAlpha: 0,
          duration: 0.6,
          ease: "power2.out",
        });
      }
      if (view.phase === "revealed" && before.phase !== "revealed") {
        const tl = gsap.timeline();
        tl.fromTo(
          ".st-flash",
          { autoAlpha: 0.95 },
          { autoAlpha: 0, duration: 1.1, ease: "power2.out" },
        )
          .from(".st-eyebrow", { y: 20, autoAlpha: 0, duration: 0.5 }, 0.1)
          .from(
            ".st-char",
            {
              yPercent: 130,
              rotateX: -90,
              autoAlpha: 0,
              duration: 1,
              ease: "back.out(1.8)",
              stagger: 0.06,
            },
            0.2,
          );
        if (root.current?.querySelector(".st-after"))
          tl.from(
            ".st-after",
            { y: 18, autoAlpha: 0, duration: 0.7, stagger: 0.12 },
            1,
          );
        if (layer.current) confetti(layer.current);
      }
    }, root);
    return () => ctx.revert();
  }, [clueCount, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // The drumroll: the box shakes harder as the end nears, rings pulse outwards.
  useEffect(() => {
    if (phase !== "suspense" || reducedMotion() || !root.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".st-curtain",
        { autoAlpha: 0 },
        { autoAlpha: 1, duration: 0.6 },
      );
      gsap.fromTo(
        ".st-ring",
        { scale: 0.4, autoAlpha: 0.7 },
        {
          scale: 2.4,
          autoAlpha: 0,
          duration: 1.6,
          repeat: -1,
          stagger: 0.5,
          ease: "power1.out",
        },
      );
      const shake = gsap.to(".st-gift", {
        rotation: 3,
        duration: 0.09,
        yoyo: true,
        repeat: -1,
        ease: "sine.inOut",
        transformOrigin: "50% 100%",
      });
      gsap.to(shake, {
        timeScale: 2.6,
        duration: (wait ?? 4000) / 1000,
        ease: "power2.in",
      });
      gsap.to(".st-gift", {
        scale: 1.18,
        duration: (wait ?? 4000) / 1000,
        ease: "power2.in",
      });
    }, root);
    return () => ctx.revert();
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Each number of the countdown pops in.
  const secs = Math.ceil(left / 1000);
  useEffect(() => {
    if (phase !== "suspense" || reducedMotion() || secs <= 0) return;
    gsap.fromTo(
      ".st-count",
      { scale: 1.6, autoAlpha: 0 },
      { scale: 1, autoAlpha: 1, duration: 0.45, ease: "back.out(2)" },
    );
  }, [secs, phase]);

  async function guess(pick: number) {
    setError("");
    try {
      await api(`${base}/guess`, "POST", { guess: pick });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  if (missing)
    return (
      <main className="st-screen st-empty">
        <Snow />
        <h1>Nada por aqui ainda.</h1>
        <p>O show não começou ou já foi encerrado.</p>
        <Link className="btn btn-light" to={`/grupo/${id}`}>
          Voltar ao grupo
        </Link>
      </main>
    );
  if (!view)
    return (
      <main className="st-screen st-empty">
        <Snow />
        <p>Carregando...</p>
      </main>
    );

  const current = view.clues[view.clues.length - 1];
  const trail = view.clues.slice(0, -1);
  const candidates = members.filter(
    (m) => m.id !== view.hostId && m.id !== user.id,
  );
  const won = view.target && view.myGuess === view.target.id;
  return (
    <main className={`st-screen st-${view.phase}`} ref={root}>
      <Snow />
      <header className="st-top">
        <Link className="st-back" to={`/grupo/${id}`}>
          <ArrowLeft size={18} /> Grupo
        </Link>
        <span className="st-kicker">ENTRE NÓS · AO VIVO</span>
        <button
          className="st-full"
          onClick={toggleFull}
          aria-label={full ? "Sair da tela cheia" : "Tela cheia"}
        >
          {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          <span>{full ? "Sair" : "Tela cheia"}</span>
        </button>
      </header>

      <section className="st-stage" aria-live="polite">
        {view.phase === "live" && (
          <>
            <h1 className="st-title">
              Quem <em>{view.hostName}</em> tirou?
            </h1>
            <div
              className="st-dots"
              role="img"
              aria-label={`Dica ${view.clues.length} de ${view.total}`}
            >
              {Array.from({ length: view.total }, (_, i) => (
                <i key={i} className={i < view.clues.length ? "on" : ""} />
              ))}
            </div>
            {trail.length > 0 && (
              <ol className="st-trail">
                {trail.map((c) => (
                  <li key={c.id}>
                    <span aria-hidden="true">{c.icon || "•"}</span> {c.body}
                  </li>
                ))}
              </ol>
            )}
            {current ? (
              <div className="st-current" key={current.id}>
                <span className="st-big-icon" aria-hidden="true">
                  {current.icon || "✦"}
                </span>
                <p className="st-clue-text">{current.body}</p>
              </div>
            ) : (
              <p className="st-wait">A primeira dica já vem...</p>
            )}
          </>
        )}

        {view.phase === "suspense" && (
          <div className="st-suspense">
            <div className="st-curtain" />
            <div className="st-drum" aria-hidden="true">
              <i className="st-ring" />
              <i className="st-ring" />
              <i className="st-ring" />
              <div className="st-gift">
                <b />
                <span>🎁</span>
              </div>
            </div>
            <h1 className="st-title">E a pessoa é...</h1>
            <p className="st-count" role="timer">
              {secs > 0 ? secs : "✦"}
            </p>
          </div>
        )}

        {view.phase === "revealed" && view.target && (
          <div className="st-final">
            <i className="st-flash" aria-hidden="true" />
            <p className="st-eyebrow">{view.hostName} tirou</p>
            <h1 className="st-name" aria-label={view.target.name}>
              {Array.from(view.target.name).map((ch, i) => (
                <span className="st-char-wrap" key={i} aria-hidden="true">
                  <span className="st-char">{ch === " " ? " " : ch}</span>
                </span>
              ))}
            </h1>
            {view.myGuess !== null && (
              <p className={`st-after st-verdict ${won ? "win" : ""}`}>
                {won ? "Você acertou! 🎉" : "Dessa vez não foi."}
              </p>
            )}
            {view.guesses && view.guesses.length > 0 && (
              <ul className="st-after st-results" aria-label="Palpites">
                {view.guesses.map((g, i) => (
                  <li key={i} className={g.correct ? "ok" : ""}>
                    <span>{g.correct ? "✓" : "·"}</span> {g.name}
                    <small> palpitou {g.pick}</small>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {view.phase === "live" && !view.mine && candidates.length > 0 && (
        <section className="st-guess" aria-label="Seu palpite">
          <h2>Seu palpite</h2>
          <div className="st-picks">
            {candidates.map((m) => (
              <button
                key={m.id}
                className={view.myGuess === m.id ? "on" : ""}
                aria-pressed={view.myGuess === m.id}
                onClick={() => guess(m.id)}
              >
                {m.name}
              </button>
            ))}
          </div>
          <small>
            {view.myGuess
              ? "Palpite registrado. Dá para mudar até a revelação."
              : "Quem você acha que é? Ninguém vê o seu palpite até o final."}
          </small>
          {error && <small role="alert">{error}</small>}
        </section>
      )}
      {view.mine && view.phase === "live" && (
        <p className="st-hint">
          Esta é a tela do grupo. Use os controles na página do grupo para
          avançar.
        </p>
      )}
      <div className="st-confetti" ref={layer} aria-hidden="true" />
    </main>
  );
}

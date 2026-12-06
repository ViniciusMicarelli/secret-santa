import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useParams } from "react-router-dom";
import gsap from "gsap";
import {
  ArrowLeft,
  Check,
  Maximize2,
  Meh,
  Minimize2,
  PartyPopper,
} from "lucide-react";
import { api } from "../../shared/api/client";
import type { Member, User } from "../../shared/types";
import type { View } from "./types";
import { Art, drawArt } from "./art";
import {
  armOnFirstGesture,
  buzz,
  chime,
  drumroll,
  fanfare,
  startMusic,
  stopEffects,
  stopMusic,
  useSound,
} from "./audio";
import { createFx, type Fx } from "./fx";
import { NightSky } from "./Sky";
import { SoundControl } from "./Sound";
import { reducedMotion, useStageSocket } from "./useStageSocket";
import "../../styles/stage.css";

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
  const calm = useMemo(reducedMotion, []);
  const [view, setView] = useState<View | null>(null);
  const [missing, setMissing] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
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

  if (missing)
    return (
      <main className="st-screen st-empty">
        <NightSky still={calm} />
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
        <NightSky still={calm} />
        <p>Carregando...</p>
      </main>
    );
  return (
    <Show
      view={view}
      members={members}
      user={user}
      groupId={id!}
      base={base}
      refresh={refresh}
      calm={calm}
    />
  );
}

function Show({
  view,
  members,
  user,
  groupId,
  base,
  refresh,
  calm,
}: {
  view: View;
  members: Member[];
  user: User;
  groupId: string;
  base: string;
  refresh: () => Promise<void>;
  calm: boolean;
}) {
  const sound = useSound();
  const [error, setError] = useState("");
  const [full, setFull] = useState(false);
  const [snow, setSnow] = useState(1);
  const root = useRef<HTMLDivElement>(null);
  const cam = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fx = useRef<Fx | null>(null);
  const seen = useRef<{ clues: number; phase: string } | null>(null);
  const lastPhase = useRef<string | null>(null);
  const names = useRef<string[]>([]);
  const end = useRef(0);
  const drummed = useRef(false);

  const candidates = members.filter(
    (m) => m.id !== view.hostId && m.id !== user.id,
  );
  names.current = members
    .filter((m) => m.id !== view.hostId)
    .map((m) => m.name);

  useEffect(() => {
    const change = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);
  useEffect(() => armOnFirstGesture(), []);
  useEffect(() => {
    fx.current = createFx(canvas.current!);
    return () => {
      fx.current?.destroy();
      stopMusic(0.1);
      stopEffects();
    };
  }, []);

  // When the countdown ends the name is not in the page yet: ask the server again.
  const wait = view.phase === "suspense" ? view.revealIn : undefined;
  useEffect(() => {
    if (wait === undefined) return;
    const timer = setTimeout(refresh, wait);
    return () => clearTimeout(timer);
  }, [wait, refresh]);
  const left = useDeadline(wait);
  if (wait !== undefined && end.current === 0) end.current = Date.now() + wait;
  if (view.phase !== "suspense") end.current = 0;

  // Music while the notes appear; it stops for the drumroll.
  const phase = view.phase;
  useEffect(() => {
    if (sound.ready && sound.on && phase === "live") startMusic();
    else stopMusic(phase === "live" ? 0.2 : 0.6);
  }, [sound.ready, sound.on, phase]);

  // The drumroll, once per countdown, as soon as sound is allowed.
  useEffect(() => {
    if (phase !== "suspense") {
      drummed.current = false;
      return;
    }
    if (!sound.ready || drummed.current) return;
    drummed.current = true;
    drumroll(Math.max(600, end.current - Date.now()));
  }, [phase, sound.ready]);

  // A new note: the card rises, the picture is drawn with a golden stroke.
  const clueCount = view.clues.length;
  useEffect(() => {
    if (!root.current) return;
    const before = seen.current;
    seen.current = { clues: clueCount, phase };
    if (calm || !before) return;
    const ctx = gsap.context(() => {
      if (phase === "live" && clueCount > before.clues) {
        gsap.fromTo(
          ".st-current",
          { y: 80, scale: 0.92, autoAlpha: 0 },
          {
            y: 0,
            scale: 1,
            autoAlpha: 1,
            duration: 0.9,
            ease: "back.out(1.4)",
          },
        );
        const svg = root.current?.querySelector<SVGSVGElement>(
          ".st-current .st-art",
        );
        if (svg) {
          gsap.set(svg, { autoAlpha: 0 });
          drawArt(svg, 0.25);
        }
        gsap.from(".st-current .st-clue-text", {
          y: 24,
          autoAlpha: 0,
          duration: 0.8,
          delay: 0.5,
          ease: "power3.out",
        });
        gsap.from(".st-trail li:last-child", {
          x: -30,
          autoAlpha: 0,
          duration: 0.6,
          ease: "power2.out",
        });
      }
    }, root);
    return () => ctx.revert();
  }, [clueCount, phase, calm]);

  // The countdown: the screen darkens, beams of light spin faster, names shuffle on a card that gets closer.
  useEffect(() => {
    if (phase !== "suspense" || calm || !root.current) return;
    const total = Math.max(1, (end.current - Date.now()) / 1000);
    const ctx = gsap.context(() => {
      gsap.to(".st-dim", { autoAlpha: 0.78, duration: total * 0.8 });
      gsap.fromTo(".st-beams", { autoAlpha: 0 }, { autoAlpha: 1, duration: 1 });
      gsap.to(".st-beams", {
        rotation: 360 * 1.5,
        duration: total,
        ease: "power2.in",
      });
      gsap.fromTo(
        ".st-shuffle",
        { scale: 0.7, autoAlpha: 0 },
        { scale: 1, autoAlpha: 1, duration: 0.7, ease: "back.out(1.6)" },
      );
      gsap.to(".st-shuffle", {
        scale: 1.25,
        duration: total,
        ease: "power2.in",
      });
      gsap.to(cam.current, { scale: 1.14, duration: total, ease: "power2.in" });
      gsap.to(cam.current, {
        x: "random(-5, 5)",
        y: "random(-5, 5)",
        duration: 0.06,
        repeat: Math.ceil(1.4 / 0.06),
        repeatRefresh: true,
        delay: Math.max(0, total - 1.4),
      });
    }, root);
    // The names flip faster and faster until the countdown ends.
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    let n = 0;
    const flip = () => {
      const list = names.current.length ? names.current : ["?"];
      const el = root.current?.querySelector<HTMLElement>(".st-shuffle-name");
      if (el) {
        el.textContent = list[n++ % list.length];
        gsap.fromTo(
          el,
          { rotationX: -80, autoAlpha: 0.2 },
          { rotationX: 0, autoAlpha: 1, duration: 0.14, ease: "power2.out" },
        );
      }
      const progress = Math.min(1, (Date.now() - started) / (total * 1000));
      timer = setTimeout(flip, 320 - 250 * progress);
    };
    flip();
    return () => {
      clearTimeout(timer);
      ctx.revert();
    };
  }, [phase, calm]);

  // Each number of the countdown pops in.
  const secs = Math.ceil(left / 1000);
  useEffect(() => {
    if (phase !== "suspense" || calm || secs <= 0) return;
    gsap.fromTo(
      ".st-count",
      { scale: 1.6, autoAlpha: 0 },
      { scale: 1, autoAlpha: 1, duration: 0.45, ease: "back.out(2)" },
    );
  }, [secs, phase, calm]);

  // The reveal: a flash, the camera shakes, fireworks and confetti, the name in gold, snow in a hurry; then the
  // answer for whoever guessed. Sounds play on the same beats, whatever the motion setting.
  const won = !!view.target && view.myGuess === view.target.id;
  const guessed = view.myGuess !== null && !view.mine;
  useEffect(() => {
    const prior = lastPhase.current;
    lastPhase.current = phase;
    if (phase !== "revealed" || !root.current) return;
    if (!prior || prior === "revealed") return;
    fanfare();
    const answer = gsap.delayedCall(2.2, () => {
      if (guessed) (won ? chime : buzz)();
    });
    if (calm) return () => void answer.kill();
    const ctx = gsap.context(() => {
      const tl = gsap.timeline();
      tl.fromTo(
        ".st-flash",
        { autoAlpha: 1 },
        { autoAlpha: 0, duration: 1.2, ease: "power2.out" },
      )
        .from(".st-eyebrow", { y: 20, autoAlpha: 0, duration: 0.6 }, 0.15)
        .from(
          ".st-char",
          {
            yPercent: 130,
            rotateX: -90,
            autoAlpha: 0,
            duration: 1,
            ease: "back.out(1.8)",
            stagger: 0.07,
          },
          0.2,
        )
        .from(
          ".st-after",
          { y: 24, autoAlpha: 0, duration: 0.8, stagger: 0.12 },
          2.2,
        );
      gsap.fromTo(
        cam.current,
        { scale: 1.1 },
        { scale: 1, duration: 1.2, ease: "power3.out" },
      );
      gsap
        .timeline()
        .to(cam.current, {
          x: "random(-16, 16)",
          y: "random(-11, 11)",
          rotation: "random(-0.7, 0.7)",
          duration: 0.045,
          repeat: 8,
          repeatRefresh: true,
        })
        .to(cam.current, {
          x: "random(-7, 7)",
          y: "random(-5, 5)",
          duration: 0.05,
          repeat: 6,
          repeatRefresh: true,
        })
        .to(cam.current, { x: 0, y: 0, rotation: 0, duration: 0.25 });
      gsap.to(".st-name", {
        filter: "drop-shadow(0 0 46px #ffcf6acc)",
        duration: 1.4,
        yoyo: true,
        repeat: -1,
        ease: "sine.inOut",
        delay: 1.2,
      });
      fx.current?.show(3000);
      gsap.delayedCall(0.15, () => fx.current?.confetti());
      if (guessed && won) gsap.delayedCall(2.2, () => fx.current?.confetti());
      setSnow(8);
      gsap.delayedCall(3.5, () => setSnow(2.2));
    }, root);
    return () => {
      answer.kill();
      ctx.revert();
      fx.current?.clear();
    };
  }, [phase, calm]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const current = view.clues[view.clues.length - 1];
  const trail = view.clues.slice(0, -1);
  return (
    <main className={`st-screen st-${view.phase}`} ref={root}>
      <NightSky speed={snow} still={calm} />
      <header className="st-top">
        <Link className="st-back" to={`/grupo/${groupId}`}>
          <ArrowLeft size={18} /> Grupo
        </Link>
        <span className="st-kicker">ENTRE NÓS · AO VIVO</span>
        <div className="st-tools">
          <SoundControl />
          <button
            className="st-full"
            onClick={toggleFull}
            aria-label={full ? "Sair da tela cheia" : "Tela cheia"}
          >
            {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            <span>{full ? "Sair" : "Tela cheia"}</span>
          </button>
        </div>
      </header>

      <div className="st-cam" ref={cam}>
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
                      <Art name={c.art} size={22} /> <span>{c.body}</span>
                    </li>
                  ))}
                </ol>
              )}
              {current ? (
                <div className="st-current" key={current.id}>
                  <span className="st-big-art">
                    <Art name={current.art} size={110} />
                  </span>
                  <p className="st-clue-text">{current.body}</p>
                </div>
              ) : (
                <p className="st-wait">A primeira dica já vem...</p>
              )}
            </>
          )}

          {view.phase === "suspense" && (
            <div className="st-countdown">
              <h1 className="st-title">E a pessoa é...</h1>
              <div className="st-shuffle" aria-hidden="true">
                <span className="st-shuffle-name">?</span>
              </div>
              <p className="st-count" role="timer">
                {secs > 0 ? secs : ""}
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
                    <span className="st-char">
                      {ch === " " ? "\u00a0" : ch}
                    </span>
                  </span>
                ))}
              </h1>
              {guessed && (
                <p className={`st-after st-verdict ${won ? "win" : "lose"}`}>
                  {won ? (
                    <PartyPopper size={30} aria-hidden="true" />
                  ) : (
                    <Meh size={30} aria-hidden="true" />
                  )}
                  {won ? "Você acertou!" : "Dessa vez não foi."}
                </p>
              )}
              {view.guesses && view.guesses.length > 0 && (
                <ul className="st-after st-results" aria-label="Palpites">
                  {view.guesses.map((g, i) => (
                    <li key={i} className={g.correct ? "ok" : ""}>
                      {g.correct && <Check size={16} aria-hidden="true" />}{" "}
                      {g.name}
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
      </div>
      {view.phase === "suspense" && (
        <>
          <div className="st-dim" aria-hidden="true" />
          <div className="st-beams" aria-hidden="true" />
        </>
      )}
      <canvas className="st-fx" ref={canvas} aria-hidden="true" />
    </main>
  );
}

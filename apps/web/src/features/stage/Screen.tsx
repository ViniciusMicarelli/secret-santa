import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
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
import type { Clue, View } from "./types";
import { Art, drawArt } from "./art";
import {
  armOnFirstGesture,
  buzz,
  chime,
  drumroll,
  fanfare,
  paperFlip,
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

type Box = { x: number; y: number; w: number; h: number };
type Leaving = {
  clue: Clue | null;
  dir: 1 | -1;
  from: { card: Box | null; pill: Box | null };
};

// Center and size of an element, as it is on screen now.
function boxOf(el: Element | null | undefined): Box | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return {
    x: r.left + r.width / 2,
    y: r.top + r.height / 2,
    w: r.width,
    h: r.height,
  };
}

type Parts = {
  out: HTMLElement | null;
  card: HTMLElement | null;
  envs: HTMLElement[];
  flap: HTMLElement | null;
  flapBox: HTMLElement | null;
  seal: HTMLElement | null;
  pill: HTMLElement | null;
};

// The choreography, about 1.5 s. Every move uses transform and opacity only.
function noteTransition(tl: gsap.core.Timeline, leaving: Leaving, p: Parts) {
  const { out, card, envs, flap, flapBox, seal, pill } = p;
  const env = boxOf(envs[0]);
  const here = boxOf(card);
  const gone = boxOf(out);
  const content = (el: HTMLElement | null) =>
    el ? el.querySelectorAll(".st-big-art, .st-clue-text") : [];
  const seat = (
    el: HTMLElement | null,
    box: Box | null,
    fromBox: Box | null,
  ) => {
    // The layout may have shifted when the row of pills grew: start from where the card really was.
    if (el && box && fromBox)
      gsap.set(el, { x: fromBox.x - box.x, y: fromBox.y - box.y });
  };
  if (!env) return;

  if (leaving.dir === 1) {
    // The shown card flies in an arc into its pill.
    if (out && gone && pill) {
      const to = boxOf(pill)!;
      seat(out, gone, leaving.from.card);
      gsap.set(pill, { autoAlpha: 0 });
      tl.to(
        out,
        {
          x: to.x - gone.x,
          duration: 0.72,
          ease: "power3.out",
        },
        0,
      )
        .to(
          out,
          {
            y: to.y - gone.y,
            duration: 0.72,
            ease: "power2.inOut",
          },
          0,
        )
        .to(
          out,
          {
            scaleX: to.w / gone.w,
            scaleY: to.h / gone.h,
            duration: 0.72,
            ease: "power3.inOut",
          },
          0,
        )
        .to(out, { rotation: -3, duration: 0.3, ease: "sine.out" }, 0)
        .to(out, { rotation: 0, duration: 0.42, ease: "sine.inOut" }, 0.3)
        .to(content(out), { autoAlpha: 0, duration: 0.22 }, 0)
        .to(out, { autoAlpha: 0, duration: 0.14 }, 0.62)
        .to(pill, { autoAlpha: 1, duration: 0.2 }, 0.6);
    } else if (pill) {
      gsap.set(pill, { autoAlpha: 0 });
      tl.to(pill, { autoAlpha: 1, duration: 0.2 }, 0.3);
    }
    // The next note rises out of the envelope.
    if (!card || !here) return;
    const start = Math.min(0.5, (env.w * 0.78) / here.w);
    gsap.set(card, { scale: start, y: env.h * 0.1, autoAlpha: 0, zIndex: 2 });
    gsap.set(envs, { autoAlpha: 0 });
    if (flap) gsap.set(flap, { rotationX: 0 });
    if (flapBox) gsap.set(flapBox, { zIndex: 5 });
    if (out) gsap.set(out, { zIndex: 7 });
    tl.fromTo(
      envs,
      { autoAlpha: 0, scale: 0.82, rotation: -4, y: 20 },
      {
        autoAlpha: 1,
        scale: 1,
        rotation: 0,
        y: 0,
        duration: 0.3,
        ease: "power3.out",
      },
      0.05,
    )
      .call(() => paperFlip(), [], 0.36)
      .to(seal, { autoAlpha: 0, duration: 0.12 }, 0.33)
      .to(flap, { rotationX: -180, duration: 0.38, ease: "power2.inOut" }, 0.33)
      // The flap lies open behind the note, which slides up out of the pocket and then grows over the envelope.
      .set(card, { autoAlpha: 1 }, 0.42)
      .set(flapBox, { zIndex: 1 }, 0.5)
      .to(
        card,
        {
          y: -env.h * 0.5,
          scale: start * 1.2,
          duration: 0.25,
          ease: "power2.out",
        },
        0.5,
      )
      .set(card, { zIndex: 6 }, 0.74)
      .to(card, { scale: 1, y: 0, duration: 0.42, ease: "power3.out" }, 0.74)
      .to(
        envs,
        { autoAlpha: 0, y: 24, duration: 0.3, ease: "power2.in" },
        0.88,
      );
    const svg = card.querySelector<SVGSVGElement>(".st-art");
    if (svg) {
      gsap.set(svg, { autoAlpha: 0 });
      tl.add(drawArt(svg, 0, 1.5), 0.82);
    }
    const words = card.querySelectorAll(".st-w");
    if (words.length)
      tl.from(
        words,
        {
          autoAlpha: 0,
          y: 14,
          duration: 0.4,
          stagger: Math.min(0.05, 0.5 / words.length),
          ease: "power3.out",
        },
        0.82,
      );
    const shine = card.querySelector(".st-shine");
    const star = card.querySelector(".st-star");
    if (shine)
      tl.fromTo(
        shine,
        { xPercent: -140, autoAlpha: 1 },
        { xPercent: 320, duration: 0.55, ease: "power2.inOut" },
        0.95,
      ).set(shine, { autoAlpha: 0 });
    if (star)
      tl.fromTo(
        star,
        { autoAlpha: 1, scale: 0, rotation: -30, x: 0, y: 0 },
        {
          scale: 1.2,
          rotation: 90,
          x: here.w * 0.78,
          y: here.h * 0.42,
          duration: 0.5,
          ease: "power2.out",
        },
        0.95,
      ).to(
        star,
        {
          scale: 0,
          autoAlpha: 0,
          rotation: 180,
          duration: 0.25,
          ease: "power2.in",
        },
        1.4,
      );
    return;
  }

  // Back: the card on screen goes into the envelope, the one before it flies back from its pill.
  gsap.set(envs, { autoAlpha: 0 });
  if (flap) gsap.set(flap, { rotationX: -180 });
  if (flapBox) gsap.set(flapBox, { zIndex: 1 });
  if (seal) gsap.set(seal, { autoAlpha: 0 });
  tl.fromTo(
    envs,
    { autoAlpha: 0, scale: 0.9, y: 16 },
    { autoAlpha: 1, scale: 1, y: 0, duration: 0.3, ease: "power3.out" },
    0,
  );
  if (out && gone) {
    seat(out, gone, leaving.from.card);
    gsap.set(out, { zIndex: 2 });
    tl.to(
      out,
      {
        x: 0,
        y: env.h * 0.1,
        scale: Math.min(0.5, (env.w * 0.78) / gone.w),
        duration: 0.55,
        ease: "power3.inOut",
      },
      0.08,
    ).set(out, { autoAlpha: 0 }, 0.66);
  }
  tl.call(() => paperFlip(true), [], 0.52)
    .set(flapBox, { zIndex: 5 }, 0.55)
    .to(flap, { rotationX: 0, duration: 0.35, ease: "power2.inOut" }, 0.5)
    .to(seal, { autoAlpha: 1, duration: 0.12 }, 0.8)
    .to(envs, { autoAlpha: 0, y: 24, duration: 0.3, ease: "power2.in" }, 0.88);
  const from = leaving.from.pill;
  if (card && here && from) {
    gsap.set(card, {
      x: from.x - here.x,
      y: from.y - here.y,
      scaleX: from.w / here.w,
      scaleY: from.h / here.h,
      autoAlpha: 0,
      zIndex: 6,
    });
    gsap.set(content(card), { autoAlpha: 0 });
    tl.to(card, { autoAlpha: 1, duration: 0.12 }, 0.3)
      .to(card, { x: 0, duration: 0.72, ease: "power2.inOut" }, 0.3)
      .to(card, { y: 0, duration: 0.72, ease: "power3.out" }, 0.3)
      .to(
        card,
        { scaleX: 1, scaleY: 1, duration: 0.72, ease: "power3.inOut" },
        0.3,
      )
      .to(content(card), { autoAlpha: 1, duration: 0.3 }, 0.8);
  }
  // Make sure the timeline lasts as long as the slowest part.
  tl.set({}, {}, 1.2);
}

function ClueCard({
  clue,
  className,
  words,
}: {
  clue: Clue;
  className: string;
  words?: boolean;
}) {
  return (
    <div className={`st-card ${className}`}>
      <span className="st-big-art">
        <Art name={clue.art} size={110} />
      </span>
      <p className="st-clue-text">
        {words
          ? clue.body.split(" ").map((w, i) => (
              <Fragment key={i}>
                <span className="st-w">{w}</span>{" "}
              </Fragment>
            ))
          : clue.body}
      </p>
      {words && (
        <>
          <i className="st-shine" />
          <svg className="st-star" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M12 0l2.6 9.4L24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6z"
              fill="currentColor"
            />
          </svg>
        </>
      )}
    </div>
  );
}

// The envelope the next note comes out of: a back, and a front with a flap that turns open in 3D.
function Envelope() {
  return (
    <>
      <div className="st-env st-env-bk" aria-hidden="true">
        <i className="st-env-back" />
      </div>
      <div className="st-env st-env-fr" aria-hidden="true">
        <i className="st-env-front" />
      </div>
      <div className="st-env st-env-fl" aria-hidden="true">
        <i className="st-env-flap" />
        <b className="st-env-seal" />
      </div>
    </>
  );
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

  // Changing notes. Going forward the card on screen shrinks into a pill in the row of shown notes while the
  // next note comes out of an envelope; going back plays it the other way. Only transform and opacity move.
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const prevClues = useRef<Clue[]>(view.clues);
  const prevPhase = useRef(view.phase);
  const boxes = useRef<{ card: Box | null; pill: Box | null }>({
    card: null,
    pill: null,
  });
  const clueKey = view.clues.map((c) => c.id).join(",");
  useLayoutEffect(() => {
    const before = prevClues.current;
    const wasLive = prevPhase.current === "live";
    prevClues.current = view.clues;
    prevPhase.current = phase;
    const delta = view.clues.length - before.length;
    if (!wasLive || phase !== "live" || delta === 0) return;
    if (calm) {
      const card = root.current?.querySelector(".st-current");
      if (card)
        gsap.fromTo(card, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.35 });
      return;
    }
    if (Math.abs(delta) === 1)
      setLeaving({
        clue: before[before.length - 1] ?? null,
        dir: delta > 0 ? 1 : -1,
        from: { ...boxes.current },
      });
  }, [clueKey, phase]); // eslint-disable-line react-hooks/exhaustive-deps
  // Where the card and the last pill are, while nothing is moving.
  useLayoutEffect(() => {
    if (leaving) return;
    const measure = () => {
      boxes.current = {
        card: boxOf(root.current?.querySelector(".st-current")),
        pill: boxOf(root.current?.querySelector(".st-trail li:last-child")),
      };
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  });
  useEffect(() => {
    if (phase !== "live") setLeaving(null);
  }, [phase]);
  useLayoutEffect(() => {
    const el = root.current;
    if (!leaving || !el) return;
    const q = (sel: string) => el.querySelector<HTMLElement>(sel);
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ onComplete: () => setLeaving(null) });
      noteTransition(tl, leaving, {
        out: q(".st-out"),
        card: q(".st-current"),
        envs: gsap.utils.toArray<HTMLElement>(".st-env"),
        flap: q(".st-env-flap"),
        flapBox: q(".st-env-fl"),
        seal: q(".st-env-seal"),
        pill: q(".st-trail li:last-child"),
      });
    }, el);
    return () => ctx.revert();
  }, [leaving]);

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
              <div className="st-slot">
                {leaving?.clue && (
                  <ClueCard clue={leaving.clue} className="st-out" />
                )}
                {current && (
                  <ClueCard
                    key={current.id}
                    clue={current}
                    className="st-current"
                    words
                  />
                )}
                {leaving && <Envelope />}
              </div>
              {!current && <p className="st-wait">A primeira dica já vem...</p>}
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

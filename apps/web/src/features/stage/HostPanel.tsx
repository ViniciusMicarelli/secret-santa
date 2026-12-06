import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Tv,
} from "lucide-react";
import { api } from "../../shared/api/client";
import { useDialog } from "../../shared/ui/useDialog";
import type { Group, User } from "../../shared/types";
import type { HostState } from "./types";
import { useStageSocket } from "./useStageSocket";
import "../../styles/stage.css";

const emojis = [
  "🎁",
  "🎄",
  "⭐",
  "🍫",
  "☕",
  "🎵",
  "📚",
  "🏠",
  "✈️",
  "⚽",
  "🎨",
  "🐶",
];

export default function HostPanel({
  group,
  user,
}: {
  group: Group;
  user: User;
}) {
  const base = `/groups/${group.id}/stage`;
  const [data, setData] = useState<HostState | null>(null);
  const [error, setError] = useState("");
  const [icon, setIcon] = useState("");
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState({ icon: "", body: "" });
  const { ask, dialog } = useDialog();

  const refresh = useCallback(
    () =>
      api(base)
        .then((next: HostState) => {
          setData(next);
          setError("");
        })
        .catch((e) => setError(e.message)),
    [base],
  );
  useEffect(() => {
    refresh();
  }, [refresh]);
  useStageSocket(group.id, refresh);

  async function run(path: string, method = "POST", payload?: unknown) {
    setError("");
    try {
      // The client drops an identical request sent within a second; a remote control must not, so each press differs.
      setData(await api(base + path, method, payload ?? { at: Date.now() }));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function add(event: FormEvent) {
    event.preventDefault();
    await run("/clues", "POST", { icon, body });
    setBody("");
  }
  async function save(id: number) {
    await run(`/clues/${id}`, "PUT", draft);
    setEditing(null);
  }
  function move(index: number, by: -1 | 1) {
    if (!data) return;
    const ids = data.clues.map((c) => c.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    run("/order", "POST", { ids });
  }
  async function confirm(title: string, description: string, path: string) {
    // An empty answer is still a yes; only null means cancelled.
    if ((await ask({ title, description, confirm: "Confirmar" })) !== null)
      run(path);
  }

  if (!data)
    return <div className="panel st-panel">{error || "Carregando..."}</div>;
  const editable = data.state === "draft";
  const total = data.clues.length;
  return (
    <div className="st-host">
      {dialog}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <section className="panel st-panel">
        <div className="panel-head">
          <div>
            <div className="kicker">SÓ VOCÊ VÊ ESTA ÁREA</div>
            <h2>Revele quem você tirou ao vivo</h2>
          </div>
          <Sparkles />
        </div>
        <p className="panel-copy">
          Monte uma sequência de dicas sobre{" "}
          {group.targetName || "a pessoa que você tirou"}. Na hora do show, o
          grupo vê uma dica por vez na tela e, no final, o nome aparece.
        </p>
        <div className="st-status">
          <span className={`st-chip st-${data.state}`}>
            {data.state === "draft"
              ? "Em preparação"
              : data.state === "live"
                ? "No ar"
                : "Revelado"}
          </span>
          {data.state !== "draft" && (
            <span className="muted">
              {data.guesses} {data.guesses === 1 ? "palpite" : "palpites"}
            </span>
          )}
        </div>

        {data.state === "draft" ? (
          <div className="st-actions">
            <button
              className="btn btn-pink"
              disabled={total === 0}
              onClick={() => run("/start")}
            >
              <Play size={18} /> Colocar no ar
            </button>
            <small className="muted">
              {total === 0
                ? "Adicione ao menos uma dica."
                : "A plateia só passa a ver algo quando você colocar no ar."}
            </small>
          </div>
        ) : (
          <div className="st-remote" aria-label="Controles do show">
            <div className="st-progress" aria-live="polite">
              <strong>
                {data.state === "revealed"
                  ? "Nome revelado"
                  : `Dica ${data.shown} de ${total}`}
              </strong>
              <div className="st-dots" aria-hidden="true">
                {data.clues.map((c, i) => (
                  <i key={c.id} className={i < data.shown ? "on" : ""} />
                ))}
              </div>
            </div>
            <div className="st-actions">
              <button
                className="btn btn-outline"
                disabled={data.state !== "live" || data.shown === 0}
                onClick={() => run("/back")}
              >
                <ChevronLeft size={18} /> Voltar
              </button>
              <button
                className="btn btn-navy"
                disabled={data.state !== "live" || data.shown >= total}
                onClick={() => run("/next")}
              >
                Próxima dica <ChevronRight size={18} />
              </button>
              <button
                className="btn btn-pink"
                disabled={data.state !== "live"}
                onClick={() =>
                  confirm(
                    "Revelar agora?",
                    "Depois de uma contagem rápida, todo o grupo vê quem você tirou.",
                    "/end",
                  )
                }
              >
                <Sparkles size={18} /> Revelar
              </button>
              <button
                className="btn btn-outline"
                onClick={() =>
                  confirm(
                    "Reiniciar o show?",
                    "As dicas voltam a ficar escondidas e os palpites são apagados.",
                    "/reset",
                  )
                }
              >
                <RotateCcw size={18} /> Reiniciar
              </button>
            </div>
            <a
              className="btn btn-outline btn-small st-screen-link"
              href={`/grupo/${group.id}/palco/${user.id}`}
              target="_blank"
              rel="noopener"
            >
              <Tv size={18} /> Abrir o telão (para projetar na TV)
            </a>
          </div>
        )}
      </section>

      <section className="panel st-panel">
        <div className="panel-head">
          <div>
            <div className="kicker">A SEQUÊNCIA</div>
            <h2>
              Dicas{" "}
              <span className="muted">
                {total}/{data.maxClues}
              </span>
            </h2>
          </div>
        </div>
        {!editable && (
          <p className="panel-copy">Para mudar as dicas, reinicie o show.</p>
        )}
        <ol className="st-list">
          {data.clues.map((c, i) => (
            <li key={c.id} className={i < data.shown ? "shown" : ""}>
              <span className="st-n">{i + 1}</span>
              {editing === c.id ? (
                <form
                  className="st-edit"
                  onSubmit={(e) => {
                    e.preventDefault();
                    save(c.id);
                  }}
                >
                  <input
                    aria-label="Ícone"
                    className="st-icon-input"
                    maxLength={12}
                    value={draft.icon}
                    onChange={(e) =>
                      setDraft({ ...draft, icon: e.target.value })
                    }
                  />
                  <input
                    aria-label="Texto da dica"
                    maxLength={data.clueLength}
                    required
                    autoFocus
                    value={draft.body}
                    onChange={(e) =>
                      setDraft({ ...draft, body: e.target.value })
                    }
                  />
                  <button className="btn btn-navy btn-small">Salvar</button>
                  <button
                    type="button"
                    className="btn btn-outline btn-small"
                    onClick={() => setEditing(null)}
                  >
                    Cancelar
                  </button>
                </form>
              ) : (
                <>
                  <span className="st-icon" aria-hidden="true">
                    {c.icon || "•"}
                  </span>
                  <span className="st-text">{c.body}</span>
                  {editable && (
                    <span className="st-row-actions">
                      <button
                        aria-label="Subir"
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowUp size={16} />
                      </button>
                      <button
                        aria-label="Descer"
                        disabled={i === total - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown size={16} />
                      </button>
                      <button
                        aria-label="Editar"
                        onClick={() => {
                          setEditing(c.id);
                          setDraft({ icon: c.icon, body: c.body });
                        }}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        aria-label="Apagar"
                        onClick={() => run(`/clues/${c.id}`, "DELETE")}
                      >
                        <Trash2 size={16} />
                      </button>
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ol>
        {total === 0 && (
          <p className="muted">Nenhuma dica ainda. Comece pela mais difícil.</p>
        )}
        {editable && total < data.maxClues && (
          <form className="st-new" onSubmit={add}>
            <div
              className="st-emojis"
              role="group"
              aria-label="Ícones sugeridos"
            >
              {emojis.map((e) => (
                <button
                  type="button"
                  key={e}
                  className={icon === e ? "on" : ""}
                  aria-pressed={icon === e}
                  onClick={() => setIcon(icon === e ? "" : e)}
                >
                  {e}
                </button>
              ))}
            </div>
            <div className="st-new-row">
              <input
                aria-label="Ícone (opcional)"
                className="st-icon-input"
                placeholder="🎁"
                maxLength={12}
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
              />
              <input
                aria-label="Nova dica"
                placeholder="Ex.: Essa pessoa nunca perde um jogo do time"
                maxLength={data.clueLength}
                required
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
              <button className="btn btn-navy">Adicionar</button>
            </div>
            <small className="muted">
              {body.length}/{data.clueLength} caracteres. Não cite o nome nem
              deixe pistas fáceis demais.
            </small>
          </form>
        )}
      </section>
    </div>
  );
}

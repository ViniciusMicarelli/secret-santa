import { Link } from "react-router-dom";
import { Radio } from "lucide-react";
import type { Group } from "../../shared/types";
import "../../styles/stage.css";

// Shown on the group page only while someone is running a session for the group.
export default function Banner({ group }: { group: Group }) {
  const live = group.stage?.live ?? [];
  if (!live.length) return null;
  return (
    <div className="st-banner" role="status">
      {live.map((s) => (
        <Link key={s.host} to={`/grupo/${group.id}/palco/${s.host}`}>
          <Radio size={18} aria-hidden="true" />
          <span>
            {s.finished
              ? `Reveja a revelação de ${s.name}`
              : `Ao vivo agora: a revelação de ${s.name}`}
          </span>
          <strong>{s.finished ? "Ver" : "Assistir"}</strong>
        </Link>
      ))}
    </div>
  );
}

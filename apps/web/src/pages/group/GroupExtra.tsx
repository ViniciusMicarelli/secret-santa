import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { api } from "../../shared/api/client";
import type { User } from "../../shared/types";

// Extra full-page views of a group. This route is generic on purpose: the module behind it is requested only
// after the server says this account has something to show for the group; otherwise the address behaves like any
// unknown one and `fallback` (the app's normal page for those) is rendered.
const Extra = lazy(() => import("../../features/stage/Screen"));

export function GroupExtra({
  user,
  fallback,
}: {
  user: User | null;
  fallback: ReactNode;
}) {
  const { id } = useParams();
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    setAvailable(null);
    if (!user) return;
    api("/groups/" + id)
      .then((group) => active && setAvailable(!!group.stage))
      .catch(() => active && setAvailable(false));
    return () => {
      active = false;
    };
  }, [id, user]);
  if (!user || available === false) return <>{fallback}</>;
  if (available === null) return null;
  return (
    <Suspense fallback={null}>
      <Extra user={user} fallback={fallback} />
    </Suspense>
  );
}

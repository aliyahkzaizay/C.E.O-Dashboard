import { useEffect, useState } from "react";
import { loadClubPhoto } from "../lib/clubPhoto";

export function useClubPhoto(organizationId: string | undefined) {
  const [result, setResult] = useState<{ organizationId: string; url: string }>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    let url: string | undefined;
    void loadClubPhoto(organizationId).then(blob => {
      if (!active || !blob) return;
      url = URL.createObjectURL(blob);
      setResult({ organizationId, url });
    }).catch(() => {
      if (active) setResult(undefined);
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [organizationId, revision]);

  return {
    photoUrl: result?.organizationId === organizationId ? result?.url : undefined,
    refreshPhoto: () => {
      setResult(undefined);
      setRevision(value => value + 1);
    },
  };
}

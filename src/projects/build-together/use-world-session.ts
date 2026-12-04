"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { stopOnPageHide } from "@/shared/lib/peer";
import { createWorldSession, type SessionSnapshot, type WorldSession } from "./session";

/**
 * A world session for as long as the component is mounted: started on mount,
 * left on unmount and when the tab goes away. The snapshot re-renders on its
 * room, load and error changes; bricks and presence are read from the session
 * itself, from the frame loop.
 */
export function useWorldSession(
  world: string,
  profileId: string,
  profileName: string,
): { session: WorldSession; snapshot: SessionSnapshot } {
  const session = useMemo(
    () => createWorldSession({ world, profile: { id: profileId, name: profileName } }),
    [world, profileId, profileName],
  );
  useEffect(() => {
    session.start();
    const unhook = stopOnPageHide(session);
    return () => {
      unhook();
      session.stop();
    };
  }, [session]);
  const snapshot = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  return { session, snapshot };
}

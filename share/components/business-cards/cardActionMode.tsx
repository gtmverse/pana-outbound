"use client";

import { createContext, useContext, type ReactNode } from "react";
import { leadFormEnabled } from "./individualCardActions";

const IndividualCardContext = createContext(false);

export function IndividualCardMode({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  return (
    <IndividualCardContext.Provider value={enabled}>
      {children}
    </IndividualCardContext.Provider>
  );
}

export function useIndividualCard() {
  return useContext(IndividualCardContext);
}

/** Team cards keep a designed Connect button. Individual cards show it only while the lead form is on. */
export function IndividualConnect({
  form,
  children,
}: {
  form: Parameters<typeof leadFormEnabled>[0];
  children: ReactNode;
}) {
  const individual = useIndividualCard();
  if (individual && !leadFormEnabled(form)) return null;
  return <>{children}</>;
}

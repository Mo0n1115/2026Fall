import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** The card area above the map. The search fields and the current guidance step are shown there. */
export const TopSlotContext = createContext<HTMLElement | null>(null);

export function TopSlot({ children }: { children: ReactNode }) {
  const slot = useContext(TopSlotContext);
  return slot ? createPortal(children, slot) : <>{children}</>;
}

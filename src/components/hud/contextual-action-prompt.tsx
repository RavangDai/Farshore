import { Check, Compass, TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import type { Action } from "../../systems/input/profiles";
import type { ReactNode } from "react";
import { GlassLayers } from "../glass/liquid";

export interface HudSignal {
  id: string;
  message: string;
  priority: 1 | 2 | 3 | 4;
  actions?: readonly Action[];
  danger?: boolean;
  confirmed?: boolean;
  mechanic?: string;
}

export function ContextualActionPrompt({ signal, keys, intensity }: { signal: HudSignal; keys?: ReactNode; intensity: number }) {
  const Icon = signal.confirmed ? Check : signal.danger ? TriangleAlert : Compass;
  return <motion.div className="fh-prompt fh-material" data-lg="frosted" data-lg-fade=""
    data-danger={signal.danger || undefined} data-confirmed={signal.confirmed || undefined} role="status"
    initial={intensity ? { "--lg-fade": 0, y: 3 } : false} animate={{ "--lg-fade": 1, y: 0 }}
    exit={{ "--lg-fade": 0, transition: { duration: .16 * intensity } }}
    transition={{ duration: .23 * intensity, ease: [.23, 1, .32, 1] }}>
    <GlassLayers preset="frosted" />
    <div className="glass-content">
      <Icon size={14} aria-hidden="true" />
      {keys && <span className="fh-prompt-keys">{keys}</span>}
      <span>{signal.message}</span>
    </div>
  </motion.div>;
}

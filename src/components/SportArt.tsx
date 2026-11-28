import type { ReactElement } from "react";
import type { Sport } from "../lib/leagues.ts";

/** Line drawings of each sport's playing surface, drawn for this site. Decorative: hidden from assistive tech. */
export function SportArt({ sport, className }: { sport: Sport; className?: string }) {
  const s = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, vectorEffect: "non-scaling-stroke" as const };
  const shapes: Record<Sport, ReactElement> = {
    NBA: <><rect x="4" y="4" width="152" height="82" rx="2" {...s} /><line x1="80" y1="4" x2="80" y2="86" {...s} /><circle cx="80" cy="45" r="12" {...s} /><rect x="4" y="30" width="30" height="30" {...s} /><rect x="126" y="30" width="30" height="30" {...s} /><path d="M4 14a42 42 0 0 1 0 62M156 14a42 42 0 0 0 0 62" {...s} /></>,
    NHL: <><rect x="4" y="4" width="152" height="82" rx="26" {...s} /><line x1="80" y1="4" x2="80" y2="86" {...s} /><line x1="54" y1="4" x2="54" y2="86" {...s} /><line x1="106" y1="4" x2="106" y2="86" {...s} /><circle cx="80" cy="45" r="11" {...s} /><circle cx="30" cy="25" r="9" {...s} /><circle cx="30" cy="65" r="9" {...s} /><circle cx="130" cy="25" r="9" {...s} /><circle cx="130" cy="65" r="9" {...s} /></>,
    NFL: <><rect x="4" y="4" width="152" height="82" {...s} /><rect x="4" y="4" width="14" height="82" {...s} /><rect x="142" y="4" width="14" height="82" {...s} />{[32, 46, 60, 74, 88, 102, 116, 130].map((x) => <line key={x} x1={x} y1="4" x2={x} y2="86" {...s} />)}</>,
    MLB: <><path d="M80 82 30 40 80 8 130 40Z" {...s} /><circle cx="80" cy="46" r="5" {...s} /><path d="M80 82 4 14M80 82 156 14" {...s} /><path d="M18 26a90 90 0 0 1 124 0" {...s} /></>,
    Soccer: <><rect x="4" y="4" width="152" height="82" {...s} /><line x1="80" y1="4" x2="80" y2="86" {...s} /><circle cx="80" cy="45" r="13" {...s} /><rect x="4" y="22" width="24" height="46" {...s} /><rect x="132" y="22" width="24" height="46" {...s} /><rect x="4" y="34" width="9" height="22" {...s} /><rect x="147" y="34" width="9" height="22" {...s} /></>,
    Tennis: <><rect x="14" y="8" width="132" height="74" {...s} /><line x1="14" y1="18" x2="146" y2="18" {...s} /><line x1="14" y1="72" x2="146" y2="72" {...s} /><line x1="80" y1="4" x2="80" y2="86" strokeDasharray="3 3" {...s} /><line x1="46" y1="18" x2="46" y2="72" {...s} /><line x1="114" y1="18" x2="114" y2="72" {...s} /><line x1="46" y1="45" x2="114" y2="45" {...s} /></>,
    UFC: <><path d="M58 4h44l30 30v22l-30 30H58L28 56V34Z" {...s} /><path d="M64 18h32l20 20v14L96 72H64L44 52V38Z" {...s} /><circle cx="80" cy="45" r="6" {...s} /></>,
  };
  return <svg className={className} viewBox="0 0 160 90" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid slice">{shapes[sport]}</svg>;
}

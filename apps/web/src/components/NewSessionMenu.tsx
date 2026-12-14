import { useGT } from "gt-react";

import type { NewSessionKind, NewSessionUnavailable } from "../hooks/useNewSession";
import { MenuItem } from "./ui/menu";

export function NewSessionMenuItems(props: {
  onSelect: (kind: NewSessionKind) => void;
  unavailable?: NewSessionUnavailable | undefined;
  terminal?: boolean;
}) {
  const gt = useGT();
  const item = (kind: "claude" | "codex", label: string) => {
    const hint = props.unavailable?.[kind];
    return (
      <MenuItem disabled={hint !== undefined} onClick={() => props.onSelect(kind)}>
        <span>{label}</span>
        {hint === undefined ? null : (
          <span className="ml-auto pl-3 text-xs text-muted-foreground">{hint}</span>
        )}
      </MenuItem>
    );
  };
  return (
    <>
      {item("claude", gt`Claude session`)}
      {props.terminal === false ? null : (
        <MenuItem onClick={() => props.onSelect("terminal")}>{gt`Terminal`}</MenuItem>
      )}
      {item("codex", gt`Codex session`)}
    </>
  );
}

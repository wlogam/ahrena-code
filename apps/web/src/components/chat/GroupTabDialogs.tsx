import { useGT } from "gt-react";
import { useState } from "react";

import type { ChatGroup } from "../../sidebarChatGroups";
import { Button } from "../ui/button";
import { Dialog, DialogFooter, DialogPopup, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";

export function RenameThreadDialog(props: {
  title: string;
  onSave: (title: string) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const [title, setTitle] = useState(props.title);
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : props.onClose())}>
      <DialogPopup>
        <DialogTitle>{gt`Rename chat`}</DialogTitle>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const value = title.trim();
            if (value) props.onSave(value);
          }}
        >
          <div className="my-4">
            <Input
              aria-label={gt`Chat title`}
              autoFocus
              required
              maxLength={200}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" type="button" onClick={props.onClose}>
              {gt`Cancel`}
            </Button>
            <Button type="submit" disabled={!title.trim()}>
              {gt`Save`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

export function MoveToGroupDialog(props: {
  groups: readonly ChatGroup[];
  currentGroupId: string;
  onMove: (groupId: string | null) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : props.onClose())}>
      <DialogPopup>
        <DialogTitle>{gt`Move to another group`}</DialogTitle>
        <div className="my-4 flex flex-col gap-1">
          {props.groups
            .filter((group) => group.id !== props.currentGroupId)
            .map((group) => (
              <Button
                key={group.id}
                variant="ghost"
                className="justify-start"
                onClick={() => props.onMove(group.id)}
              >
                {group.name}
              </Button>
            ))}
          <Button variant="ghost" className="justify-start" onClick={() => props.onMove(null)}>
            {gt`Ungrouped`}
          </Button>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={props.onClose}>
            {gt`Cancel`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

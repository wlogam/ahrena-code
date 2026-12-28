# Organize chats in Ahrena Code

Use **New group** in the sidebar to collect conversations from different projects or connected environments. Drag a chat onto a group header, or choose **Move to group** in its existing menu. A chat belongs to one group; its repository, account, agent, history and execution state stay unchanged.

The status tabs filter chats inside their groups. An approval or input request takes priority over a snooze. Snoozed chats show their return time, and retain their wake action. Settled chats retain their reopen action. Older settled chats load in pages through **Show more**, rather than loading the whole history at startup.

The card shows the coordinating agent's portrait and name. Auto shows the active specialist when the server has recorded a delegation; otherwise it shows Ahrena Auto. Legacy sessions retain the Ahrena label.

Use a group's plus button to choose a project for a new chat. Rename a group through its menu. **Ungroup chats** removes the group, returning its chats to **Ungrouped** without deleting conversations.

## Group tabs (opt-in)

Turn on **Settings → General → Group tabs** (off by default) to change the following. Turning it off brings back everything above unchanged.

- When the open chat's group has two or more chats, its tabs replace the title in the conversation header, and the thread actions stay one click away. Hover a tab to see the session's title, project, agent, machine and status together; the check button on a tab settles it. `mod+1`–`mod+9` jump between the tabs (see [keybindings](./keybindings.md)).
- A group's plus button starts a new chat in it: choose the project (when the group spans several), then **Claude session** or **Codex session**. A provider that is not ready on that machine is shown disabled with the reason. The header's new-session menu also offers **Terminal**, which opens the terminal drawer of the open chat.
- Clicking a group or project folder name opens its most recent chat; the chevron beside it folds the group. Drag a chat card onto another group to move it there; a collapsed group opens while a card hovers over it.
- Settled chats stay out of **All**, the groups and the other counters; **More → Settled** shows how many there are, and choosing it lists them by group (or by project folder when the chat is in no group). The **Sort** button next to **More** switches between by group and most recent, and is kept on this device.

Pinned chats appear in a special group above the other groups. Pinning preserves the original group; unpinning returns the chat there. The status tabs also apply to pinned chats. Use **Pin group** in a group menu to keep it above ordinary groups, below pinned chats. You can pin several groups; they keep their relative order. **Unpin group** restores its normal position. Pinning and collapsing groups are preferences on this device and apply across its local and remote environments.

Groups synchronize with compatible connected environments, including Workstation. Your existing groups are imported automatically, without moving or copying conversations. Offline edits merge when the app reconnects. When the same chat is moved differently on two disconnected devices, one assignment wins consistently; different chats' edits are preserved. A removed group is not restored by an older offline snapshot.

Agents can use `ahrena_groups_list` and `ahrena_groups_update` through the internal MCP. Listing returns chat ids for the agent's current environment. Moving a chat changes only its group. Group names and removal synchronize between connected environments; removing a group never deletes its conversations. Writes require a full-access calling agent. Changes made while clients are disconnected remain stored on that server until a compatible client reconnects and synchronizes them. Older servers retain the existing sidebar behavior until updated.

Turning off **Chat groups and status tabs** in Settings → Labs restores the original sidebar while retaining your groups.

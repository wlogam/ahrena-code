# Organize chats in Ahrena Code

Use **New group** in the sidebar to collect conversations from different projects or connected environments. Drag a chat onto a group header, or choose **Move to group** in its existing menu. A chat belongs to one group; its repository, account, agent, history and execution state stay unchanged.

The status tabs filter chats inside their groups. An approval or input request takes priority over a snooze. Snoozed chats show their return time, and retain their wake action. Settled chats retain their reopen action. Settled chats stay out of **All**, the groups and the counters; choose **More → Settled** to list them. There they appear by group (or by project folder when the chat is in no group), or from the most recently settled, with the **Sort** button next to **More**. Older settled chats load in pages through **Show more**, rather than loading the whole history at startup. The sort choice is kept on this device.

The card shows the coordinating agent's portrait and name. Auto shows the active specialist when the server has recorded a delegation; otherwise it shows Ahrena Auto. Legacy sessions retain the Ahrena label.

Use a group's plus button to start a new chat in it: choose the project (when the group spans several), then **Claude session** or **Codex session**. A provider that is not ready on that machine is shown disabled with the reason. Rename a group through its menu. **Ungroup chats** removes the group, returning its chats to **Ungrouped** without deleting conversations.

When the open chat's group has two or more chats, its tabs sit in the conversation header, where the title would be; the thread actions stay one click away in the **⋯** button beside them. The arrow at the start of the tabs opens each session as a card with its title, project, agent, machine and status, inside the same header, and closes it again; the choice is kept on this device. Its plus button offers **Claude session**, **Terminal** (opens the terminal drawer of the open chat) and **Codex session**.

Pinned chats appear in a special group above the other groups. Pinning preserves the original group; unpinning returns the chat there. The status tabs also apply to pinned chats. Use **Pin group** in a group menu to keep it above ordinary groups, below pinned chats. You can pin several groups; they keep their relative order. **Unpin group** restores its normal position. Pinning and collapsing groups are preferences on this device and apply across its local and remote environments.

Groups synchronize with compatible connected environments, including Workstation. Your existing groups are imported automatically, without moving or copying conversations. Offline edits merge when the app reconnects. When the same chat is moved differently on two disconnected devices, one assignment wins consistently; different chats' edits are preserved. A removed group is not restored by an older offline snapshot.

Agents can use `ahrena_groups_list` and `ahrena_groups_update` through the internal MCP. Listing returns chat ids for the agent's current environment. Moving a chat changes only its group. Group names and removal synchronize between connected environments; removing a group never deletes its conversations. Writes require a full-access calling agent. Changes made while clients are disconnected remain stored on that server until a compatible client reconnects and synchronizes them. Older servers retain the existing sidebar behavior until updated.

Turning off **Chat groups and status tabs** in Settings → Labs restores the original sidebar while retaining your groups.

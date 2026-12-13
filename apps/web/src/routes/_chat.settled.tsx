import { createFileRoute } from "@tanstack/react-router";

import { SettledSessionsRoute } from "../components/SettledSessionsRoute";

export const Route = createFileRoute("/_chat/settled")({
  component: SettledSessionsRoute,
});

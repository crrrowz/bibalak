import { lazy } from "react";

export const LazyStudioNewNotetypeDialog = lazy(() =>
  import("./StudioNewNotetypeDialog").then((m) => ({ default: m.StudioNewNotetypeDialog })),
);

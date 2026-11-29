import type { ReactNode } from "react";
import { Link as RouterLink } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import { useMyModules } from "./useMyModules";

/**
 * Client gate of a module route (SR-015 AC 3-5, ADR-0026 decision 3; the server `ModuleAccessGuard`
 * stays the control). It mounts its children, and so triggers the module's lazy chunk and its
 * requests, only when `moduleKey` is in the user's list. Before the first successful load it shows
 * nothing of the module (fail closed); a failed refetch keeps the last list, so an enabled module is
 * not hidden by a transient failure (RISK-004).
 */
export function ModuleGate({ moduleKey, children }: { moduleKey: string; children: ReactNode }) {
  const { data: modules, isError } = useMyModules();

  if (!modules) {
    if (isError) return <Alert severity="error">Your modules could not be loaded.</Alert>;
    return (
      <Box sx={{ display: "flex", justifyContent: "center", p: 4 }}>
        <CircularProgress aria-label="Loading" />
      </Box>
    );
  }
  if (!modules.includes(moduleKey)) {
    return (
      <Box sx={{ p: 2 }}>
        <Typography variant="h6" component="h1">
          This module is not available to you
        </Typography>
        <Link component={RouterLink} to="/profile">
          Back to your profile
        </Link>
      </Box>
    );
  }
  return <>{children}</>;
}

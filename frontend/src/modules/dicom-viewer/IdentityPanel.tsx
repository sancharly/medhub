import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { NOT_IN_FILE, type Identity } from "./identity";
import type { Markers } from "./orientation";

/** The MedHub patient of the attachment, as `useMedHubPatient` resolves it. */
export interface MedHubName {
  name: string | null;
  loading: boolean;
  /** The server could not be asked which patient the attachment belongs to (a temporary failure). */
  unchecked: boolean;
}

/** The markers as one line, for the panel; the same letters stand on the image edges. */
function describeMarkers(markers: Markers | null): string {
  if (!markers) return NOT_IN_FILE;
  return `top ${markers.top}, bottom ${markers.bottom}, left ${markers.left}, right ${markers.right}`;
}

function Rows({ label, rows }: { label: string; rows: [string, string][] }) {
  return (
    <Box
      component="dl"
      aria-label={label}
      sx={{
        m: 0,
        display: "grid",
        // Two columns of label and value on a tablet, to keep the whole panel in view with the image.
        gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "1fr" },
        columnGap: 3,
        rowGap: { xs: 0, md: 0.5 },
      }}
    >
      <Typography
        aria-hidden
        variant="overline"
        color="text.secondary"
        sx={{ gridColumn: "1 / -1", lineHeight: { xs: 1.6, md: 2.66 } }}
      >
        {label}
      </Typography>
      {rows.map(([name, value]) => (
        <Box key={name} sx={{ display: "flex", gap: 1, justifyContent: "space-between" }}>
          <Typography
            component="dt"
            variant="body2"
            color="text.secondary"
            sx={{ fontSize: { xs: "0.75rem", md: "0.875rem" } }}
          >
            {name}
          </Typography>
          <Typography
            component="dd"
            variant="body2"
            sx={{
              m: 0,
              fontWeight: 600,
              textAlign: "right",
              overflowWrap: "anywhere",
              fontSize: { xs: "0.75rem", md: "0.875rem" },
            }}
          >
            {value}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

/**
 * The identity of the displayed object, beside the image, with no user action (SR-017 AC 12,
 * RISK-003): every value labelled, "not in file" for a missing one. The MedHub patient is in its own
 * labelled group, so a mismatch with the DICOM patient can be seen.
 */
export function IdentityPanel({ identity, medhub }: { identity: Identity; medhub: MedHubName }) {
  const unknown = medhub.unchecked ? "unknown (could not be checked)" : "unknown";
  const medhubName = medhub.loading ? "loading" : (medhub.name ?? unknown);
  return (
    <Box
      component="section"
      aria-label="Study identity"
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: { xs: 1, md: 2 },
        p: { xs: 1, md: 2 },
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        boxSizing: "border-box",
      }}
    >
      <Rows
        label="In the DICOM file"
        rows={[
          ["Patient's Name", identity.patientName],
          ["Patient ID", identity.patientId],
          ["Patient's Birth Date", identity.birthDate],
          ["Study Date", identity.studyDate],
          ["Study Description", identity.studyDescription],
          ["Series Number", identity.seriesNumber],
          ["Series Description", identity.seriesDescription],
          ["Laterality", identity.laterality],
          ["Orientation", describeMarkers(identity.markers)],
        ]}
      />
      <Rows label="In MedHub" rows={[["MedHub patient", medhubName]]} />
    </Box>
  );
}

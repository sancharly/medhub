import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemText from "@mui/material/ListItemText";
import Typography from "@mui/material/Typography";
import Divider from "@mui/material/Divider";
import Box from "@mui/material/Box";
import { apiClient } from "../../api";
import type { Attachment, ClinicalEntry } from "../../api/generated/types";
import { AttachmentItem } from "./AttachmentItem";

interface ClinicalEntryListProps {
  entries: ClinicalEntry[];
  patientId: string;
}

function EntryAttachments({
  entryId,
  attachments,
}: {
  entryId: string;
  attachments: Attachment[] | undefined;
}) {
  if (!attachments || attachments.length === 0) return null;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5, mt: 1 }}>
      {attachments.map((attachment) => (
        <AttachmentItem key={attachment.id} attachment={attachment} entryId={entryId} />
      ))}
    </Box>
  );
}

export function ClinicalEntryList({ entries, patientId }: ClinicalEntryListProps) {
  // One request for the attachments of every entry (PRB-125, SR-026 AC 1), grouped here by entry.
  const { data: attachments } = useQuery<Attachment[]>({
    queryKey: ["attachments", "patient", patientId],
    queryFn: () => apiClient.listPatientAttachments(patientId),
  });
  const byEntry = useMemo(() => {
    const grouped = new Map<string, Attachment[]>();
    for (const attachment of attachments ?? []) {
      const list = grouped.get(attachment.clinicalEntryId);
      if (list) list.push(attachment);
      else grouped.set(attachment.clinicalEntryId, [attachment]);
    }
    return grouped;
  }, [attachments]);

  // Sort reverse-chronological (newest first)
  const sorted = [...entries].sort(
    (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()
  );

  return (
    <List>
      {sorted.map((entry) => (
        <ListItem
          key={entry.id}
          alignItems="flex-start"
          sx={{ flexDirection: "column" }}
        >
          <ListItemText
            primary={entry.description}
            secondary={
              <Typography component="span" variant="caption" color="text.secondary">
                {new Date(entry.occurredAt).toLocaleString()} — Author: {entry.authorName}
              </Typography>
            }
          />
          <EntryAttachments entryId={entry.id} attachments={byEntry.get(entry.id)} />
          <Divider sx={{ width: "100%", mt: 1 }} />
        </ListItem>
      ))}
    </List>
  );
}

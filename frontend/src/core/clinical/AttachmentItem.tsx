import { Link as RouterLink } from "react-router-dom";
import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import type { Attachment } from "../../api/generated/types";
import { apiClient } from "../../api";
import { moduleRegistry, useMyModules } from "../../modules";

interface AttachmentItemProps {
  attachment: Attachment;
  entryId: string;
}

/**
 * The actions of the enabled modules that apply to this attachment, as in-app links (SR-015 AC 5,
 * SR-017 AC 11). The only reader of the user's module list is `useMyModules()`.
 */
function ModuleActions({ attachment, entryId }: AttachmentItemProps) {
  const { data: modules } = useMyModules();
  const enabled = moduleRegistry.list().filter((m) => modules?.includes(m.moduleKey));

  return (
    <>
      {enabled.flatMap((module) =>
        (module.attachmentActions ?? [])
          .filter((action) => action.appliesTo(attachment))
          .map((action) => (
            <Link
              key={`${module.moduleKey}/${action.label}`}
              component={RouterLink}
              to={action.to(attachment, { entryId })}
              variant="body2"
            >
              {action.label}
            </Link>
          ))
      )}
    </>
  );
}

export function AttachmentItem({ attachment, entryId }: AttachmentItemProps) {
  const url = apiClient.getAttachmentUrl(attachment.id);
  // No module request unless some registered module declares an attachment action.
  const hasActions = moduleRegistry.list().some((m) => m.attachmentActions?.length);

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
      <Typography variant="body2">{attachment.filename}</Typography>
      <Link href={url} target="_blank" rel="noopener noreferrer" variant="body2">
        Download
      </Link>
      {hasActions && <ModuleActions attachment={attachment} entryId={entryId} />}
    </Box>
  );
}

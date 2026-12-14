import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Box from "@mui/material/Box";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemText from "@mui/material/ListItemText";
import IconButton from "@mui/material/IconButton";
import DeleteIcon from "@mui/icons-material/Delete";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import Alert from "@mui/material/Alert";
import { apiClient } from "../../../api";
import { ApiError } from "../../../api/client";
import { queryKeys } from "../../../api/queryKeys";
import type { GroupMember } from "../../../api/generated/types";

interface GroupMembersProps {
  groupId: string;
  members: GroupMember[];
}

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_AN_ADDRESS_OR_ID = "Enter the account's e-mail address or its account id.";

export function GroupMembers({ groupId, members }: GroupMembersProps) {
  const [accountId, setAccountId] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const removeMutation = useMutation({
    mutationFn: (id: string) => apiClient.removeGroupMember(groupId, id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["groups"] });
      queryClient.invalidateQueries({ queryKey: queryKeys.myModules });
    },
  });

  const addMutation = useMutation({
    mutationFn: (value: string) =>
      apiClient.addGroupMember(
        groupId,
        value.includes("@") ? { email: value } : { accountId: value }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["groups"] });
      queryClient.invalidateQueries({ queryKey: queryKeys.myModules });
      setAccountId("");
    },
  });

  function handleAddSubmit(e: React.FormEvent) {
    e.preventDefault();
    const value = accountId.trim();
    if (!value) return;
    if (!value.includes("@") && !UUID_SHAPE.test(value)) {
      setInputError(NOT_AN_ADDRESS_OR_ID);
      return;
    }
    setInputError(null);
    addMutation.mutate(value);
  }

  return (
    <Box>
      <List dense>
        {members.map((member) => (
          <ListItem
            key={member.accountId}
            secondaryAction={
              member.membershipSource === "MANUAL" ? (
                <IconButton
                  edge="end"
                  aria-label={`Remove ${member.name}`}
                  size="small"
                  onClick={() => removeMutation.mutate(member.accountId)}
                  disabled={removeMutation.isPending}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              ) : undefined
            }
          >
            <ListItemText
              primary={member.name}
              secondary={
                <Typography component="span" variant="caption" color="text.secondary">
                  {member.membershipSource === "AUTO" ? "Auto-assigned" : "Manual"}
                </Typography>
              }
            />
          </ListItem>
        ))}
      </List>
      <Box
        component="form"
        onSubmit={handleAddSubmit}
        sx={{ display: "flex", gap: 1, alignItems: "center", mt: 1 }}
      >
        <TextField
          label="Account ID or email"
          id={`add-member-${groupId}`}
          size="small"
          value={accountId}
          onChange={(e) => {
            setAccountId(e.target.value);
            setInputError(null);
          }}
        />
        <Button
          type="submit"
          variant="outlined"
          size="small"
          disabled={!accountId.trim() || addMutation.isPending}
        >
          Add member
        </Button>
      </Box>
      {inputError && (
        <Alert severity="error" sx={{ mt: 1, py: 0 }}>
          {inputError}
        </Alert>
      )}
      {!inputError && addMutation.isError && (
        <Alert severity="error" sx={{ mt: 1, py: 0 }}>
          {addMutation.error instanceof ApiError && addMutation.error.problem.detail
            ? addMutation.error.problem.detail
            : "The member could not be added."}
        </Alert>
      )}
    </Box>
  );
}

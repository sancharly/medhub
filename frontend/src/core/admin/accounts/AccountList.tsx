import Table from "@mui/material/Table";
import TableHead from "@mui/material/TableHead";
import TableBody from "@mui/material/TableBody";
import TableRow from "@mui/material/TableRow";
import TableCell from "@mui/material/TableCell";
import type { Theme } from "@mui/material/styles";
import type { AccountSummary } from "../../../api/generated/types";
import { LifecycleActions } from "./LifecycleActions";
import { StatusPill, type StatusPillSeverity } from "../../theme/StatusPill";

interface AccountListProps {
  accounts: AccountSummary[];
  isSysadmin: boolean;
  actingUserId: string;
}

const STATE_SEVERITY: Record<string, StatusPillSeverity> = {
  ACTIVE: "success",
  INACTIVE: "warning",
  DEACTIVATED: "warning",
  DELETED: "error",
};

// Below `md` every account is one stacked row (a card): its details first and its actions wrapped
// under them, so no button lies outside a phone or tablet width (SR-020 AC 1, AC 3). From `md` the
// table stays. An unbroken word (a long surname, an erased address) breaks inside the cell so it
// cannot widen the table (PRB-120).
const stackedBelowMd = {
  "& thead": {
    position: "absolute",
    top: 0,
    left: 0,
    width: "1px",
    height: "1px",
    margin: "-1px",
    padding: 0,
    border: 0,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  },
  "& tbody tr": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 2,
    py: 1,
    borderBottom: 1,
    borderColor: "divider",
  },
  "& tbody td": { display: "block", border: 0, px: 1, py: 0.5, minWidth: 0 },
  "& tbody td:nth-of-type(2), & tbody td:last-of-type": { flex: "1 1 100%" },
};

const tableSx = (theme: Theme) => ({
  [theme.breakpoints.down("md")]: stackedBelowMd,
});

const breakable = { overflowWrap: "anywhere" } as const;

export function AccountList({ accounts, isSysadmin, actingUserId }: AccountListProps) {
  return (
    <Table sx={tableSx}>
      <TableHead>
        <TableRow>
          <TableCell>Name</TableCell>
          <TableCell>Email</TableCell>
          <TableCell>Role</TableCell>
          <TableCell>Status</TableCell>
          {isSysadmin && <TableCell>Actions</TableCell>}
        </TableRow>
      </TableHead>
      <TableBody>
        {accounts.map((account) => (
          <TableRow key={account.id}>
            <TableCell sx={breakable}>
              {account.firstName} {account.surname}
            </TableCell>
            <TableCell sx={breakable}>{account.email}</TableCell>
            <TableCell>{account.userType}</TableCell>
            <TableCell>
              <StatusPill
                label={account.state}
                severity={STATE_SEVERITY[account.state] ?? "info"}
              />
            </TableCell>
            {isSysadmin && (
              <TableCell>
                <LifecycleActions
                  account={account}
                  isSelf={account.id === actingUserId}
                />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

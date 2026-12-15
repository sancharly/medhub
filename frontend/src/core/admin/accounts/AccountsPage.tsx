import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import CircularProgress from "@mui/material/CircularProgress";
import Box from "@mui/material/Box";
import TablePagination from "@mui/material/TablePagination";
import { apiClient } from "../../../api";
import { AccountList } from "./AccountList";
import { CreateAccountForm } from "./CreateAccountForm";
import { useMe } from "../../../auth/useMe";

export function AccountsPage() {
  const { data: me, isLoading: meLoading } = useMe();

  // `page` counts from 0, as TablePagination does; the API counts from 1
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);

  const { data, isLoading, error } = useQuery({
    queryKey: ["accounts", page, pageSize],
    queryFn: () => apiClient.listAccounts(page + 1, pageSize),
    placeholderData: keepPreviousData,
  });

  // The last account of the last page was deleted: show the new last page
  const pageCount = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;
  useEffect(() => {
    if (data && page > pageCount - 1) setPage(pageCount - 1);
  }, [data, page, pageCount]);

  if (meLoading || isLoading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", mt: 4 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (error || !data || !me) {
    return (
      <Alert severity="error" role="alert">
        Failed to load accounts. Please try again.
      </Alert>
    );
  }

  const isSysadmin = me.userType === "SYSADMIN";

  return (
    <Box>
      <Typography variant="h5" gutterBottom>
        Account Management
      </Typography>

      <CreateAccountForm isSysadmin={isSysadmin} />

      {data.total === 0 ? (
        <Typography color="text.secondary">No accounts found.</Typography>
      ) : (
        <>
          <AccountList accounts={data.items} isSysadmin={isSysadmin} actingUserId={me.id} />
          <TablePagination
            component="div"
            count={data.total}
            page={Math.min(page, pageCount - 1)}
            rowsPerPage={pageSize}
            rowsPerPageOptions={[20, 50, 100]}
            sx={{
              "& .MuiTablePagination-toolbar": { flexWrap: "wrap", justifyContent: "flex-end" },
            }}
            onPageChange={(_event, next) => setPage(next)}
            onRowsPerPageChange={(event) => {
              setPageSize(Number(event.target.value));
              setPage(0);
            }}
          />
        </>
      )}
    </Box>
  );
}

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Box from "@mui/material/Box";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { apiClient } from "../../api";
import type { CreateAppointmentRequest } from "../../api/generated/types";
import { clinicWallTime } from "./clinicTime";

interface CreateAppointmentFormProps {
  clinicTimeZone: string;
}

export function CreateAppointmentForm({ clinicTimeZone }: CreateAppointmentFormProps) {
  const [doctorId, setDoctorId] = useState("");
  const [patientId, setPatientId] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (data: CreateAppointmentRequest) =>
      apiClient.createAppointment(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      setDoctorId("");
      setPatientId("");
      setScheduledAt("");
    },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // The time typed is clinic time (SR-010 AC 1): it is sent with the clinic zone's offset.
    if (!scheduledIso) return;
    mutation.mutate({ doctorId, patientId, scheduledAt: scheduledIso });
  }

  const wallTime = scheduledAt ? clinicWallTime(scheduledAt, clinicTimeZone) : null;
  const scheduledIso = wallTime && "iso" in wallTime ? wallTime.iso : null;
  const problem = wallTime && "problem" in wallTime ? wallTime.problem : null;
  const timeProblem =
    problem === "repeated"
      ? `That time happens twice in ${clinicTimeZone}: the clocks go back then, so it does not say which hour is meant. Choose another time.`
      : problem
        ? `That time does not exist in ${clinicTimeZone}: the clocks change then. Choose another time.`
        : null;
  const isDisabled = !doctorId.trim() || !patientId.trim() || scheduledIso === null;

  return (
    <Box
      component="form"
      onSubmit={handleSubmit}
      sx={{ display: "flex", flexDirection: "column", gap: 2, mb: 3 }}
    >
      <Typography variant="h6">Schedule Appointment</Typography>
      <TextField
        label="Doctor ID"
        value={doctorId}
        onChange={(e) => setDoctorId(e.target.value)}
        required
      />
      <TextField
        label="Patient ID"
        value={patientId}
        onChange={(e) => setPatientId(e.target.value)}
        required
      />
      <TextField
        label="Date & Time"
        type="datetime-local"
        value={scheduledAt}
        onChange={(e) => setScheduledAt(e.target.value)}
        slotProps={{ inputLabel: { shrink: true } }}
        error={timeProblem !== null}
        helperText={timeProblem ?? `Clinic time (${clinicTimeZone})`}
        required
      />
      <Button type="submit" variant="contained" disabled={isDisabled}>
        Schedule
      </Button>
    </Box>
  );
}

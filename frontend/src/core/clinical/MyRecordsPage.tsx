import { useMe } from "../../auth/useMe";
import { ClinicalEntriesPage } from "./ClinicalEntriesPage";

/**
 * The patient's own clinical entries and files (PRB-119, SR-007 AC 2): the existing entries view for the
 * signed-in account's id. Reached through `/my-records`, which only PATIENT may open (`routeRoles`); the
 * server still decides access to the entries.
 */
export function MyRecordsPage() {
  const { data: me } = useMe();
  if (!me) return null;
  return <ClinicalEntriesPage userType="PATIENT" patientId={me.id} />;
}

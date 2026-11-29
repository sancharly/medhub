import { useEffect, useState } from "react";
import { ApiError, AuthError, apiClient } from "../../api";
import { loadObject, showSlices, type LoadedObject } from "./cornerstone";
import {
  DecodeError,
  IdentityUnreadableError,
  SeriesRefusedError,
  UnsupportedTransferSyntaxError,
} from "./errors";
import { readSeriesInstanceUid, refusalOf } from "./objectCheck";
import { orderSlices, seriesInstanceUidOf, slicesOf, type SeriesNotice } from "./series";
import type { SeriesProgress } from "./ViewerStatus";

/** At most this many attachments are fetched at the same time (TASK-243). */
const MAX_IN_FLIGHT = 4;

/** Runs `work` for every item, at most `limit` at a time, in list order; rejects with the first failure. */
async function inParallel<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  let next = 0;
  const lane = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

/** A DICOM attachment of the entry that may be a slice of the opened object's series. */
export interface Sibling {
  id: string;
  filename: string;
}

/**
 * Why a slice of the series could not be added, named by its file, so the message does not blame
 * the opened image or the user's access to it (a 401 is left alone: it goes to the sign-in path).
 */
function refusalFor(error: unknown, name: string): unknown {
  if (error instanceof SeriesRefusedError || error instanceof AuthError) return error;
  if (error instanceof UnsupportedTransferSyntaxError) {
    return new SeriesRefusedError(
      `${name} is in an encoding that cannot be shown (${error.uid ?? "not declared"})`
    );
  }
  if (error instanceof DecodeError) {
    return new SeriesRefusedError(`${name} could not be decoded`);
  }
  if (error instanceof IdentityUnreadableError) {
    return new SeriesRefusedError(`the identity of ${name} could not be read`);
  }
  const status = error instanceof ApiError ? (error.status ?? error.problem.status) : undefined;
  return new SeriesRefusedError(
    status === 403 || status === 404 ? `${name} is not accessible` : `${name} could not be loaded`
  );
}

interface Series {
  /** While the other files of the series are still being fetched; `null` when all are in. */
  loading: SeriesProgress | null;
  /** Set when the slice order could not be confirmed from the geometry. */
  notice: SeriesNotice | null;
}

/**
 * Completes the stack of the opened object with the other slices of its series, which are the
 * other DICOM attachments of the same entry (SR-017 AC 3, SR-026 AC 3; ADR-0025 decision 5). Starts
 * when the viewport has reported the first state of the opened object, that is, once it has been
 * drawn (`opened` is `null` until then). Each attachment is fetched from the module endpoint only,
 * its series is read from its header, and only an object of the opened series is checked, decoded
 * and inserted, in order, with the opened image kept on screen; the others are dropped unread. A
 * slice of the series that cannot be shown, or an order that cannot be stated, ends the whole
 * series in `onError`: no image is left with a hole in it (RISK-003).
 */
export function useSeries(
  opened: LoadedObject | null,
  siblings: Sibling[],
  onError: (error: unknown) => void
): Series {
  const [loading, setLoading] = useState<SeriesProgress | null>(null);
  const [notice, setNotice] = useState<SeriesNotice | null>(null);

  useEffect(() => {
    setLoading(null);
    setNotice(null);
    if (!opened) return;
    let current = true;
    const seriesUid = seriesInstanceUidOf(opened.dataSet);
    // Without a Series Instance UID no other object can be shown to belong to the opened series.
    const candidates = seriesUid ? siblings : [];
    const total = candidates.length + 1;
    const objects = [opened];
    let fetched = 1;
    // A multi-frame object is checked on its own as well, before any other file arrives.
    setNotice(orderSlices(slicesOf(opened.dataSet, opened.imageIds, 0)).notice);
    if (candidates.length) setLoading({ loaded: fetched, total });

    const addSlice = async ({ id, filename }: Sibling) => {
      if (!current) return;
      const bytes = await apiClient.getDicomStudy(id);
      if (!current) return;
      const uid = readSeriesInstanceUid(bytes);
      if (uid === null) throw new SeriesRefusedError(`slice ${filename} does not name its series`);
      if (uid === seriesUid) {
        const refusal = refusalOf(bytes);
        if (refusal) throw refusal;
        const loaded = await loadObject(bytes);
        if (!current || !loaded) return;
        objects.push(loaded);
        const { slices, notice: found } = orderSlices(
          objects.flatMap((object, index) => slicesOf(object.dataSet, object.imageIds, index))
        );
        setNotice(found);
        await showSlices(slices.map((slice) => slice.imageId));
      }
      fetched += 1;
      if (current) setLoading(fetched < total ? { loaded: fetched, total } : null);
    };

    inParallel(candidates, MAX_IN_FLIGHT, async (sibling) => {
      try {
        await addSlice(sibling);
      } catch (error) {
        throw refusalFor(error, `slice ${sibling.filename}`);
      }
    }).catch((error: unknown) => {
      if (!current) return;
      current = false;
      onError(error);
    });
    return () => {
      current = false;
    };
  }, [opened, siblings, onError]);

  return { loading, notice };
}

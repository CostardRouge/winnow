"use client";

// Download a selection or a whole session to this computer: one dialog, two
// questions — which form, and how it arrives. It replaced a dropdown whose three
// lines asked only the second one, and handed RAW and HIF files to a computer
// that opens neither.
//
// Everything it prints (counts, weight, wait) comes from planDownload over one
// read of what the scope holds, the same plan the ZIP routes stream, so the
// dialog never announces files the archive does not carry.
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchJson } from "@/lib/fetchJson";
import { formatBytes } from "@/lib/format";
import {
  downloadHref,
  MAX_DOWNLOAD_IDS,
  planDownload,
  rawExtras,
  SET_FORMATS,
  waitWords,
  type PlanFile,
  type SetFormat,
  type Shot,
} from "@/lib/downloadPlan";
import { useDownloadSizes } from "./AppContext";
import { canSaveToFolder, downloadEach, openLink, pickFolder, saveToFolder, sayDownload, type OutFile } from "./downloads";
import { OptionPicker } from "./OptionPicker";
import { LoadingState } from "./ui";
import { useOverlayDismiss } from "./useOverlayDismiss";

export type DownloadModalScope = { ids: number[] } | { sessionId: number; name: string };

type Delivery = "zip" | "each" | "folder";

/** The last form chosen on this device: whoever cannot open a HIF today cannot
 *  tomorrow, and whoever wants originals wants them again. */
const FORMAT_KEY = "winnow.download.format";

const n = (x: number) => x.toLocaleString("en-GB");
const plural = (x: number, one: string) => `${n(x)} ${one}${x === 1 ? "" : "s"}`;

export default function DownloadModal({ scope, onClose }: { scope: DownloadModalScope; onClose: () => void }) {
  const sizes = useDownloadSizes();
  const [shots, setShots] = useState<Shot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wanted, setWanted] = useState<SetFormat>(storedFormat);
  const [raw, setRaw] = useState(false);
  const [delivery, setDelivery] = useState<Delivery>("zip");
  const backdrop = useOverlayDismiss<HTMLDivElement>(onClose);

  // The scope of the opening: the grid behind may change its selection.
  const [asked] = useState(scope);
  const load = useCallback(async () => {
    setError(null);
    try {
      if ("sessionId" in asked)
        return setShots((await fetchJson<{ shots: Shot[] }>(`/api/sessions/${asked.sessionId}/files`)).shots);
      const all: Shot[] = [];
      for (let i = 0; i < asked.ids.length; i += MAX_DOWNLOAD_IDS)
        all.push(
          ...(
            await fetchJson<{ shots: Shot[] }>(
              `/api/assets/download/shots?ids=${asked.ids.slice(i, i + MAX_DOWNLOAD_IDS).join(",")}`,
            )
          ).shots,
        );
      setShots(all);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [asked]);
  useEffect(() => void load(), [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const photos = shots?.filter((s) => s.view.media_type === "photo").length ?? 0;
  const clips = (shots?.length ?? 0) - photos;

  // The forms worth offering for what is in there: "full size" only when some
  // photo needs converting, one "light" line for a set of clips.
  const forms = useMemo(() => {
    if (!shots) return [];
    const has = { clip: clips > 0, photo: photos > 0 };
    return SET_FORMATS.map((format) => ({ format, files: planDownload(shots, { format, raw: false }, sizes) }))
      .filter(({ format, files }) =>
        format === "original"
          ? true
          : format === "jpeg"
            ? files.some((f) => f.format === "jpeg")
            : has.photo || files.some((f) => f.format === "mp4"),
      )
      .map(({ format, files }) => ({ format, files, ...formWords(format, has, sizes) }))
      .sort((a, b) => ORDER.indexOf(a.format) - ORDER.indexOf(b.format));
  }, [shots, clips, photos, sizes]);

  const format = (forms.find((f) => f.format === wanted) ?? forms[0])?.format ?? wanted;
  const raws = shots ? rawExtras(shots, format) : 0;
  const files = useMemo(
    () => (shots ? planDownload(shots, { format, raw }, sizes) : []),
    [shots, format, raw, sizes],
  );

  const zipOff = "ids" in asked && asked.ids.length > MAX_DOWNLOAD_IDS;
  const ways: { key: Delivery; label: string }[] = [
    ...(zipOff ? [] : [{ key: "zip" as const, label: "One ZIP" }]),
    { key: "each", label: "Each file" },
    ...(canSaveToFolder() ? [{ key: "folder" as const, label: "Into a folder" }] : []),
  ];
  const way = ways.some((w) => w.key === delivery) ? delivery : ways[0].key;

  async function go() {
    try {
      localStorage.setItem(FORMAT_KEY, format);
    } catch {}
    if (way === "zip") {
      const q = `format=${format}${raw ? "&raw=1" : ""}`;
      openLink(
        "sessionId" in asked
          ? `/api/sessions/${asked.sessionId}/download?${q}`
          : `/api/assets/download?ids=${asked.ids.join(",")}&${q}`,
      );
      // The browser shows the archive once its first file is ready.
      sayDownload("The ZIP is being prepared; it will show in your browser’s downloads.", "done");
      return onClose();
    }
    const out = files.map(outFile);
    if (way === "folder") {
      const dir = await pickFolder();
      if (!dir) return; // dismissed: the dialog is still there
      onClose();
      return void saveToFolder(dir, out);
    }
    onClose();
    void downloadEach(out);
  }

  const what = !shots
    ? ""
    : [photos && plural(photos, "photo"), clips && plural(clips, "clip")].filter(Boolean).join(" and ");
  const noMp4 = format === "original" ? 0 : files.filter((f) => f.format === "original" && isClip(shots, f)).length;

  return (
    <div className="modal-overlay" {...backdrop}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dl-title">
        <h2 className="modal-title" id="dl-title">
          Download {what}
        </h2>
        <p className="hint">
          {"name" in asked ? `The whole of “${asked.name}”, to` : "To"} this device. Nothing changes in the library.
        </p>

        {error ? (
          <div className="error-box">
            <span>Couldn’t list the files: {error}</span>
            <button className="btn" onClick={() => void load()}>
              Retry
            </button>
          </div>
        ) : !shots ? (
          <LoadingState label="Listing the files…" />
        ) : shots.length === 0 ? (
          <p className="modal-warn">There is nothing to download here.</p>
        ) : (
          <>
            <span className="modal-label">Format</span>
            <div className="type-choices" role="radiogroup" aria-label="Format">
              {forms.map((f) => (
                <label key={f.format} className={`type-choice dl-choice${f.format === format ? " active" : ""}`}>
                  <input
                    type="radio"
                    name="download-format"
                    value={f.format}
                    checked={f.format === format}
                    onChange={() => setWanted(f.format)}
                  />
                  <span className="dl-choice-line">
                    <span className="type-choice-label">{f.label}</span>
                    <span className="dl-choice-size">
                      {f.format === "original" ? "" : "about "}
                      {formatBytes(sum(f.files, "bytes"))}
                    </span>
                  </span>
                  <span className="type-choice-hint">{f.hint}</span>
                </label>
              ))}
            </div>

            {raws > 0 && (
              <label className="export-check">
                <input type="checkbox" checked={raw} onChange={(e) => setRaw(e.target.checked)} />
                <span>
                  Add the RAW files <span className="hint">({plural(raws, "file")}, for Capture One)</span>
                </span>
              </label>
            )}

            <span className="modal-label">Delivery</span>
            <OptionPicker options={ways} value={way} onChange={setDelivery} ariaLabel="Delivery" size="md" />
            {zipOff && (
              <p className="hint dl-note">A ZIP takes up to {n(MAX_DOWNLOAD_IDS)} media at a time.</p>
            )}

            <p className="hint dl-note" aria-live="polite">
              {plural(files.length, "file")}, {format === "original" ? "" : "about "}
              {formatBytes(sum(files, "bytes"))}
              {sum(files, "seconds") > 0 && (
                <>
                  {" · "}
                  {waitWords(sum(files, "seconds"))} to convert
                  {way === "zip" ? ", while it downloads" : ", keep this tab open"}
                </>
              )}
              {noMp4 > 0 && <> · {plural(noMp4, "clip")} without an MP4 yet: the original goes instead</>}
            </p>
          </>
        )}

        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => void go()} disabled={files.length === 0}>
            {way === "zip" ? "Download ZIP" : way === "folder" ? "Choose folder…" : `Download ${plural(files.length, "file")}`}
          </button>
        </div>
      </div>
    </div>
  );
}

const ORDER: SetFormat[] = ["jpeg", "light", "original"];

function storedFormat(): SetFormat {
  try {
    const v = localStorage.getItem(FORMAT_KEY) as SetFormat | null;
    if (v && SET_FORMATS.includes(v)) return v;
  } catch {}
  return "jpeg";
}

function formWords(
  format: SetFormat,
  has: { photo: boolean; clip: boolean },
  sizes: { light: number; video: number },
): { label: string; hint: string } {
  const mp4 = `clips as MP4 ${sizes.video}p`;
  if (format === "original") return { label: "Originals", hint: "What the camera wrote: HIF, JPG, MP4…" };
  if (!has.photo) return { label: `MP4, ${sizes.video}p`, hint: "Opens anywhere, lighter" };
  const end = has.clip ? ` · ${mp4}` : "";
  return format === "jpeg"
    ? { label: "JPEG, full size", hint: `Every pixel, opens anywhere${end}` }
    : { label: "JPEG, light", hint: `${sizes.light} px, for mail or WhatsApp${end}` };
}

const sum = (files: PlanFile[], key: "bytes" | "seconds") => files.reduce((t, f) => t + f[key], 0);

const isClip = (shots: Shot[] | null, f: PlanFile) =>
  !!shots?.some((s) => s.view.id === f.id && s.view.media_type === "video");

const outFile = (f: PlanFile): OutFile => ({
  filename: f.filename,
  href: f.kind === "sidecar" ? `/api/sidecars/${f.id}/download` : downloadHref(f.id, f.format),
  slow: f.seconds > 0,
});

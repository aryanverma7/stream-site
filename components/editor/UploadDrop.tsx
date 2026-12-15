"use client";

import { useState } from "react";
import { startUpload } from "@/lib/useTransfers";

/**
 * An edit's drop zone for a new version (drag-drop or the picker, one file
 * at a time). Dropping a file that is stored as unfinished on this edit
 * resumes it instead of making another version. The upload itself runs in
 * the transfers store, so it carries on if this edit is left.
 *
 * `disabled` is true while a delete covering the edit is in its undo hour,
 * when the server would refuse the upload anyway.
 */
export function UploadDrop({
  editId,
  projectId,
  disabled,
  onUploaded,
}: {
  editId: number;
  projectId: number;
  disabled: boolean;
  onUploaded: () => void;
}) {
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const take = (files: FileList | File[] | null) => {
    if (disabled || !files?.length) return;
    if (files.length > 1) return setError("One file at a time.");
    setError(null);
    void startUpload({ editId, projectId }, files[0], onUploaded);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer.files);
      }}
      className={`space-y-1 border-2 border-dashed p-4 text-sm focus-within:outline focus-within:outline-3 focus-within:outline-phosphor ${
        over ? "border-field bg-bezel-2" : "border-seam bg-bezel"
      } ${disabled ? "opacity-40" : ""}`}
    >
      <label className={disabled ? "block text-dim" : "block cursor-pointer text-dim"}>
        Drop a new version here, or <span className="text-phosphor underline">choose a file</span>
        <input
          type="file"
          accept="video/*"
          disabled={disabled}
          onChange={(e) => {
            take(e.target.files);
            e.target.value = "";
          }}
          className="sr-only"
        />
      </label>
      {disabled && <p className="text-xs text-dim">Uploads are off while a delete is pending.</p>}
      {error && (
        <p role="alert" className="text-xs text-rec">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * A file picker for a create form, so the video goes up in the same step as the name and details
 * (the form calls startUpload once the output exists). Shows the chosen file's name.
 */
export function VideoFileField({ file, onFile, label = "Video file", hint = "Optional: you can also add it later." }: {
  file: File | null;
  onFile: (f: File | null) => void;
  label?: string;
  hint?: string;
}) {
  return (
    <div className="space-y-1 text-xs text-dim">
      <label className="block space-y-1">
        <span className="label">{label}</span>
        <input type="file" accept="video/*" onChange={(e) => onFile(e.target.files?.[0] ?? null)} className="block w-full min-w-0 text-sm text-phosphor file:mr-3 file:cursor-pointer file:border file:border-field file:bg-transparent file:px-3 file:py-1.5 file:text-xs file:font-bold file:uppercase file:tracking-wider file:text-phosphor" />
      </label>
      <p>{file ? `${file.name} goes up as v1 once this is created.` : hint}</p>
    </div>
  );
}

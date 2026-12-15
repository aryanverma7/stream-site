"use client";

import type { ReactNode } from "react";
import { driveDownloadUrl, driveViewUrl } from "@/lib/editorApi";

/**
 * A Download that is a real new-tab link to Google, so Google's "can't scan
 * for viruses" page for a large file opens beside /editor instead of
 * replacing it (and every upload running in it). `onClick` must not await
 * before the link opens. Disabled (a delete in its undo hour) it is a
 * disabled button, since a link cannot be.
 */
export function DownloadLink({
  fileId,
  disabled = false,
  onClick,
  className,
  children,
}: {
  fileId: string;
  disabled?: boolean;
  onClick?: () => void;
  className: string;
  children: ReactNode;
}) {
  if (disabled) {
    return (
      <button type="button" disabled className={className}>
        {children}
      </button>
    );
  }
  return (
    <a href={driveDownloadUrl(fileId)} target="_blank" rel="noopener noreferrer" onClick={onClick} className={className}>
      {children}
    </a>
  );
}

/** One look for the small "also here" links (Open in Drive, Download from Drive): dim, a dim blue underline on hover, never wrapping. */
export const TERTIARY = "whitespace-nowrap text-xs text-dim underline-offset-2 hover:text-phosphor hover:underline hover:decoration-field-deep disabled:opacity-40";

export function OpenInDrive({ fileId }: { fileId: string }) {
  return (
    <a href={driveViewUrl(fileId)} target="_blank" rel="noopener noreferrer" className={TERTIARY}>
      Open in Drive{" "}↗
    </a>
  );
}

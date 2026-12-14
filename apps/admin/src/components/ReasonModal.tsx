"use client";

import { useState } from "react";
import { Button, TextField } from "@sidi/ui";
import { ErrorNote, Modal } from "./ui";
import styles from "./ReasonModal.module.css";

/** Asks staff for a written reason (sent to the vendor), then hands it back. */
export function ReasonModal({
  title,
  description,
  label,
  minLength,
  confirm,
  busy,
  problem,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  label: string;
  minLength: number;
  confirm: string;
  busy: boolean;
  problem: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const ready = reason.trim().length >= minLength;
  return (
    <Modal title={title} description={description} onClose={onClose}>
      <div className={styles.stack}>
        <TextField label={label} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={255} />
        {problem && <ErrorNote>{problem}</ErrorNote>}
      </div>
      <div className={styles.actions}>
        <Button variant="ghost" size="medium" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="brand" size="medium" disabled={!ready || busy} onClick={() => onConfirm(reason.trim())}>
          {busy ? "Saving…" : confirm}
        </Button>
      </div>
    </Modal>
  );
}

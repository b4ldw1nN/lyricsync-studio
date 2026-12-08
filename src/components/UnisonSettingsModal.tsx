"use client";

import React, { useEffect, useRef, useState } from "react";
import { KeyRound, CheckCircle2, Trash2, X, AlertCircle, Upload } from "lucide-react";
import { UnisonIdentity } from "@/types/lyrics";
import { parseUnisonIdentityJson } from "@/lib/unison-crypto";

interface UnisonSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  identity: UnisonIdentity | null;
  onSaveIdentity: (identity: UnisonIdentity | null) => void;
}

export function UnisonSettingsModal({
  isOpen,
  onClose,
  identity,
  onSaveIdentity,
}: UnisonSettingsModalProps) {
  const [rawJson, setRawJson] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const validateAndSave = async (jsonText: string) => {
    setError(null);
    setSaving(true);
    try {
      const parsed = await parseUnisonIdentityJson(jsonText);
      onSaveIdentity(parsed);
      setRawJson("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid identity JSON");
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === "string") {
        setRawJson(reader.result);
        await validateAndSave(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-md sm:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="unison-settings-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/10 bg-zinc-950/95 p-4 shadow-2xl sm:p-6"
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="unison-settings-title"
                className="text-base font-semibold text-white"
              >
                Unison Account Identity
              </h2>
              <p className="text-xs text-zinc-400">
                Stored locally in your browser — never sent to our server
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {identity ? (
          <div className="mb-4 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span className="text-sm font-medium">
                  Unison Identity Connected
                </span>
              </div>
              <button
                onClick={() => onSaveIdentity(null)}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-rose-300 transition hover:bg-rose-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove
              </button>
            </div>
            <p className="mt-1.5 truncate font-mono text-[11px] text-emerald-200/75">
              Key ID: {identity.keyId}
            </p>
          </div>
        ) : (
          <div className="mb-4 rounded-xl border border-white/10 bg-white/[0.03] p-3.5 text-xs leading-relaxed text-zinc-300">
            Paste your exported <strong>Better Lyrics / Unison Identity JSON</strong>{" "}
            (containing <code className="text-violet-300">publicKey</code> and{" "}
            <code className="text-violet-300">privateKey</code>). Submissions are
            signed directly in your browser using ECDSA P-256.
          </div>
        )}

        <div className="mb-1.5 flex items-center justify-between">
          <label className="text-xs font-medium text-zinc-400">
            {identity ? "Replace Identity JSON" : "Upload or Paste Identity JSON"}
          </label>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs font-medium text-violet-300 transition hover:bg-white/10"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload .json file
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileUpload}
            className="hidden"
          />
        </div>
        <textarea
          value={rawJson}
          onChange={(e) => setRawJson(e.target.value)}
          rows={6}
          placeholder='{"publicKey": {"kty": "EC", "crv": "P-256", ...}, "privateKey": {"kty": "EC", "crv": "P-256", ...}}'
          className="w-full rounded-xl border border-white/10 bg-black/50 p-3 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-violet-500/50 focus:outline-none"
        />

        {error && (
          <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-white/5"
          >
            Close
          </button>
          <button
            onClick={() => validateAndSave(rawJson)}
            disabled={!rawJson.trim() || saving}
            className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? "Validating..." : "Save Identity"}
          </button>
        </div>
      </div>
    </div>
  );
}

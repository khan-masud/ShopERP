"use client";

import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  HardDrive,
  HardDriveDownload,
  History,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from "lucide-react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { openWithReload } from "@/lib/full-reload";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { StatCard } from "@/components/ui/StatCard";
import { formatDateTime } from "@/lib/utils";

interface SnapshotSummary {
  filename: string;
  fileSizeBytes: number;
  formattedSize: string;
  createdAt: string;
  createdBy?: string;
  version: string;
  totalRecords: number;
  tableStats: Record<string, number>;
  isSafetySnapshot?: boolean;
  isEncrypted?: boolean;
  isPasswordProtected?: boolean;
}

interface SnapshotsResponse {
  snapshots: SnapshotSummary[];
  total: number;
}

interface ParsedUploadBackup {
  metadata?: {
    platform?: string;
    version?: string;
    createdAt?: string;
    totalRecords?: number;
    tableStats?: Record<string, number>;
    checksum?: string;
  };
  tablesCount?: number;
  isEncrypted: boolean;
  isPasswordProtected: boolean;
  rawJson: string;
  filename: string;
  fileSizeBytes: number;
}

async function fetchSnapshots(): Promise<SnapshotsResponse> {
  const res = await fetch("/api/backup/snapshots", { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load snapshots");
  const data = await res.json();
  return data.data;
}

export default function BackupPage() {
  const t = useT();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [search, setSearch] = useState("");
  const [snapshotNameInput, setSnapshotNameInput] = useState("");
  const [exportPassword, setExportPassword] = useState("");
  const [isDownloadingFull, setIsDownloadingFull] = useState(false);

  // Restore Modal State
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<
    | { type: "snapshot"; snapshot: SnapshotSummary }
    | { type: "file"; data: ParsedUploadBackup }
    | null
  >(null);
  const [confirmText, setConfirmText] = useState("");
  const [decryptPassword, setDecryptPassword] = useState("");

  // Delete Modal State
  const [snapshotToDelete, setSnapshotToDelete] = useState<SnapshotSummary | null>(null);

  // Upload state
  const [uploadedBackup, setUploadedBackup] = useState<ParsedUploadBackup | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Query snapshots list
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["backup-snapshots"],
    queryFn: fetchSnapshots,
  });

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const snapshots = useMemo(() => data?.snapshots ?? [], [data]);

  const filteredSnapshots = useMemo(() => {
    if (!search.trim()) return snapshots;
    const q = search.toLowerCase();
    return snapshots.filter(
      (s) =>
        s.filename.toLowerCase().includes(q) ||
        (s.createdBy && s.createdBy.toLowerCase().includes(q)),
    );
  }, [snapshots, search]);

  const totalSnapshots = filteredSnapshots.length;
  const totalPages = Math.max(1, Math.ceil(totalSnapshots / pageSize));
  const currentPage = Math.min(page, totalPages);

  const paginatedSnapshots = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredSnapshots.slice(start, start + pageSize);
  }, [filteredSnapshots, currentPage, pageSize]);

  // Snapshot Mutations
  const createSnapshotMutation = useMutation({
    mutationFn: async (name?: string) => {
      const res = await fetch("/api/backup/snapshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name || undefined }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) throw new Error(payload.message ?? "Failed to create snapshot");
      return payload.data;
    },
    onSuccess: () => {
      toast.success(t("AES-256-GCM encrypted snapshot created"));
      setSnapshotNameInput("");
      void queryClient.invalidateQueries({ queryKey: ["backup-snapshots"] });
    },
    onError: (err: Error) => toast.error(t(err.message)),
  });

  const deleteSnapshotMutation = useMutation({
    mutationFn: async (filename: string) => {
      const res = await fetch(`/api/backup/snapshots/${encodeURIComponent(filename)}`, {
        method: "DELETE",
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) throw new Error(payload.message ?? "Failed to delete snapshot");
      return payload;
    },
    onSuccess: () => {
      toast.success(t("Snapshot deleted successfully"));
      setSnapshotToDelete(null);
      void queryClient.invalidateQueries({ queryKey: ["backup-snapshots"] });
    },
    onError: (err: Error) => toast.error(t(err.message)),
  });

  const restoreMutation = useMutation({
    mutationFn: async () => {
      if (!restoreTarget) throw new Error("No restore target selected");

      let body: { snapshotFilename?: string; payload?: unknown; password?: string };

      if (restoreTarget.type === "snapshot") {
        body = {
          snapshotFilename: restoreTarget.snapshot.filename,
          password: decryptPassword || undefined,
        };
      } else {
        const parsed = JSON.parse(restoreTarget.data.rawJson);
        body = {
          payload: parsed,
          password: decryptPassword || undefined,
        };
      }

      const res = await fetch("/api/backup/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const payload = await res.json();
      if (!res.ok || !payload.success) throw new Error(payload.message ?? "Failed to restore database");
      return payload.data;
    },
    onSuccess: (data) => {
      toast.success(t("Database restored ({totalRecordsRestored} records). Sign in again to continue.", { totalRecordsRestored: data.totalRecordsRestored }));
      setRestoreModalOpen(false);
      setRestoreTarget(null);
      setUploadedBackup(null);
      setConfirmText("");
      setDecryptPassword("");
      queryClient.clear();
      openWithReload("/login");
    },
    onError: (err: Error) => toast.error(t(err.message)),
  });

  // KPI Calculations
  const kpis = useMemo(() => {
    const totalCount = snapshots.length;
    const latest = snapshots[0];
    const totalBytes = snapshots.reduce((sum, s) => sum + s.fileSizeBytes, 0);

    const formatBytes = (bytes: number) => {
      if (bytes === 0) return "0 MB";
      const mb = bytes / (1024 * 1024);
      return `${mb.toFixed(2)} MB`;
    };

    return {
      totalSnapshots: totalCount,
      lastBackupTime: latest ? formatDateTime(latest.createdAt) : t("No Backups Yet"),
      totalStorage: formatBytes(totalBytes),
      isProtected: totalCount > 0,
    };
  }, [snapshots, t]);

  // Handle direct 1-click download (AES-256-GCM Encrypted .shoperp archive)
  async function handleDownloadFullBackup() {
    try {
      setIsDownloadingFull(true);
      const res = await fetch("/api/backup/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: exportPassword || undefined }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(payload?.message ?? "Failed to download backup");
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      a.download = `shoperp_encrypted_backup_${timestamp}.shoperp`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      setExportPassword("");
      toast.success(t("Encrypted backup downloaded"));
    } catch (error) {
      toast.error(t((error as Error).message));
    } finally {
      setIsDownloadingFull(false);
    }
  }

  // Handle file selection / upload
  function handleFileSelected(file: File) {
    if (!file.name.endsWith(".json") && !file.name.endsWith(".shoperp")) {
      toast.error(t("Please upload a valid .shoperp or .json backup file"));
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result as string;
        const parsed = JSON.parse(text);

        if (!parsed || typeof parsed !== "object") {
          throw new Error("Invalid backup format: Not a valid JSON payload");
        }

        const isEncrypted = parsed.format === "SHOPERP_ENCRYPTED_ARCHIVE_V1";
        const isPasswordProtected = Boolean(parsed.isPasswordProtected);

        const uploadData: ParsedUploadBackup = {
          metadata: isEncrypted
            ? {
                platform: "ShopERP (Encrypted)",
                version: parsed.version,
                createdAt: parsed.createdAt,
                totalRecords: parsed.totalRecords,
                tableStats: parsed.tableStats,
                checksum: parsed.checksum,
              }
            : (parsed.metadata ?? {}),
          tablesCount: isEncrypted ? Object.keys(parsed.tableStats ?? {}).length : Object.keys(parsed.tables ?? {}).length,
          isEncrypted,
          isPasswordProtected,
          rawJson: text,
          filename: file.name,
          fileSizeBytes: file.size,
        };

        setUploadedBackup(uploadData);
        toast.success(
          isEncrypted
            ? t("Loaded AES-256-GCM encrypted backup archive")
            : t("Loaded backup file ({tablesCount} tables found)", { tablesCount: uploadData.tablesCount }),
        );
      } catch (err: unknown) {
        toast.error(t((err as Error).message) || t("Failed to parse backup file"));
      }
    };
    reader.readAsText(file);
  }

  function openRestoreModal(
    target:
      | { type: "snapshot"; snapshot: SnapshotSummary }
      | { type: "file"; data: ParsedUploadBackup },
  ) {
    setRestoreTarget(target);
    setConfirmText("");
    setDecryptPassword("");
    setRestoreModalOpen(true);
  }

  return (
    <div className="space-y-6">
      {/* Top KPI Cards Strip */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title={t("Server Snapshots")}
          value={String(kpis.totalSnapshots)}
          icon={<Database size={16} />}
          accent="blue"
          helperText={t("Ready for instant 1-click restore")}
        />
        <StatCard
          title={t("Last Backup")}
          value={kpis.lastBackupTime}
          icon={<History size={16} />}
          accent="emerald"
          helperText={t("Most recent database snapshot")}
        />
        <StatCard
          title={t("Storage Allocated")}
          value={kpis.totalStorage}
          icon={<HardDrive size={16} />}
          accent="purple"
          helperText={t("AES-256 encrypted storage")}
        />
        <StatCard
          title={t("System Protection")}
          value={kpis.isProtected ? t("Protected") : t("Action Needed")}
          icon={kpis.isProtected ? <ShieldCheck size={16} /> : <ShieldAlert size={16} />}
          accent={kpis.isProtected ? "emerald" : "orange"}
          helperText={kpis.isProtected ? t("Snapshots ready") : t("Create first backup")}
        />
      </div>

      {/* Action Control Hub */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Backup & Snapshot Creator Card */}
        <Card className="p-4 space-y-3 lg:col-span-6 flex flex-col justify-between">
          <div className="border-b border-slate-100 pb-2.5">
            <h3 className="text-sm font-semibold tracking-tight text-slate-900 flex items-center gap-2">
              <HardDriveDownload size={15} className="text-slate-600" />
              {t("Encrypted Backup & Snapshot Engine")}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {t("Exports full database (AES-256-GCM)")}
            </p>
          </div>

          <div className="space-y-3">
            {/* Quick Export to PC */}
            <div className="rounded-lg border border-slate-200/90 bg-slate-50/60 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-semibold text-slate-900">{t("Download Encrypted Backup (.shoperp)")}</p>
                  <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-800">
                    <Lock size={9} /> AES-256
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {t("Set a password to be able to open the file on another server")}
                </p>
              </div>
              <input
                type="password"
                autoComplete="new-password"
                aria-label={t("Backup password (optional)")}
                placeholder={t("Password (optional)")}
                value={exportPassword}
                onChange={(e) => setExportPassword(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200/90 bg-white px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none sm:w-40"
              />
              <Button
                onClick={handleDownloadFullBackup}
                disabled={isDownloadingFull}
                isLoading={isDownloadingFull}
                size="sm"
                className="bg-primary hover:bg-primary-hover text-white font-semibold shadow-xs shrink-0"
              >
                <Download size={13} />
                {t("Download Backup")}
              </Button>
            </div>

            {/* Create Server Snapshot */}
            <div className="rounded-lg border border-slate-200/90 bg-slate-50/60 p-3 space-y-2">
              <div>
                <p className="text-xs font-semibold text-slate-900">{t("Create Server Snapshot")}</p>
                <p className="text-[11px] text-slate-500">
                  {t("Store instant rollback point on the server for 1-click restore")}
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder={t("Snapshot label (e.g. pre_month_end)")}
                  value={snapshotNameInput}
                  onChange={(e) => setSnapshotNameInput(e.target.value)}
                  className="h-9 flex-1 rounded-lg border border-slate-200/90 bg-white px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                <Button
                  onClick={() => createSnapshotMutation.mutate(snapshotNameInput)}
                  disabled={createSnapshotMutation.isPending}
                  isLoading={createSnapshotMutation.isPending}
                  size="sm"
                  variant="secondary"
                  className="border-slate-200 bg-white hover:bg-slate-100 text-slate-700 shadow-2xs shrink-0"
                >
                  <Plus size={13} />
                  {t("Save Snapshot")}
                </Button>
              </div>
            </div>
          </div>

        </Card>

        {/* Upload & External Restore Card */}
        <Card className="p-4 space-y-3 lg:col-span-6 flex flex-col justify-between">
          <div className="border-b border-slate-100 pb-2.5">
            <h3 className="text-sm font-semibold tracking-tight text-slate-900 flex items-center gap-2">
              <UploadCloud size={15} className="text-slate-600" />
              {t("Restore Database from Archive")}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {t("Upload an encrypted `.shoperp` or `.json` backup file to restore database.")}
            </p>
          </div>

          <input
            type="file"
            ref={fileInputRef}
            accept=".shoperp,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFileSelected(file);
            }}
          />

          {!uploadedBackup ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleFileSelected(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex flex-col items-center justify-center p-6 border-2 border-dashed rounded-xl cursor-pointer transition-colors text-center ${
                isDragging
                  ? "border-blue-500 bg-blue-50/40"
                  : "border-slate-300 hover:border-slate-400 bg-slate-50/40"
              }`}
            >
              <UploadCloud size={28} className="text-slate-400 mb-1.5" />
              <p className="text-xs font-semibold text-slate-800">{t("Click to upload or drag & drop backup file")}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{t("Supports .shoperp (Encrypted) or .json backup files")}</p>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200/90 bg-slate-50/60 p-3 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Archive size={16} className="text-blue-600" />
                  <div>
                    <p className="text-xs font-semibold text-slate-900 font-mono">{uploadedBackup.filename}</p>
                    <p className="text-[11px] text-slate-500">
                      {t("Exported: {value}", { value: uploadedBackup.metadata?.createdAt ? formatDateTime(uploadedBackup.metadata.createdAt) : t("Valid Backup") })}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {uploadedBackup.isEncrypted && (
                    <Badge variant="emerald" size="sm">
                      <Lock size={10} className="mr-1" /> {t("Encrypted")}
                    </Badge>
                  )}
                  <Badge variant="blue" size="sm">{t("{tablesCount} Tables", { tablesCount: uploadedBackup.tablesCount ?? 0 })}</Badge>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-200">
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => setUploadedBackup(null)}
                  className="text-slate-600 bg-white"
                >
                  {t("Clear File")}
                </Button>
                <Button
                  size="xs"
                  onClick={() => openRestoreModal({ type: "file", data: uploadedBackup })}
                  className="bg-rose-600 hover:bg-rose-500 text-white font-semibold"
                >
                  <RotateCcw size={11} />
                  {t("Restore this Backup")}
                </Button>
              </div>
            </div>
          )}

        </Card>
      </div>

      {/* Snapshot Registry Table */}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold tracking-tight text-slate-900">
                {t("Server Snapshot Registry")}
              </h3>
              <Badge variant="slate" size="sm">
                {t("{count} Snapshots", { count: filteredSnapshots.length })}
              </Badge>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {t("Encrypted rollback points stored securely in server storage.")}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative w-48">
              <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder={t("Search snapshots...")}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50/60 pl-7 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void refetch()}
              className="border-slate-200 bg-white text-xs shadow-2xs h-8"
            >
              <RefreshCw size={12} />
              {t("Refresh")}
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
              <tr>
                <th className="p-3 text-left">{t("Snapshot Details")}</th>
                <th className="p-3 text-left">{t("Timestamp")}</th>
                <th className="p-3 text-left">{t("Security & Integrity")}</th>
                <th className="p-3 text-left">{t("Size")}</th>
                <th className="p-3 text-left">{t("Created By")}</th>
                <th className="p-3 text-right">{t("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    {t("Loading snapshots...")}
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-rose-500">
                    {t("Failed to load server snapshots.")}
                  </td>
                </tr>
              ) : filteredSnapshots.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    {t("No server snapshots found.")}
                  </td>
                </tr>
              ) : (
                paginatedSnapshots.map((s) => (
                  <tr key={s.filename} className="hover:bg-slate-50/60 transition-colors">
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        {s.isSafetySnapshot ? (
                          <ShieldAlert size={14} className="text-amber-500 shrink-0" />
                        ) : (
                          <Database size={14} className="text-blue-600 shrink-0" />
                        )}
                        <div>
                          <p className="font-semibold text-slate-900 font-mono text-[11px] truncate max-w-xs">
                            {s.filename}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="p-3 text-slate-600 whitespace-nowrap">
                      {formatDateTime(s.createdAt)}
                    </td>
                    <td className="p-3 text-slate-600">
                      <div className="flex items-center gap-1.5">
                        {s.isEncrypted ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-full">
                            <Lock size={10} className="text-emerald-600" /> AES-256-GCM
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 bg-amber-50 border border-amber-200/70 px-2 py-0.5 rounded-full">
                            {t("Not encrypted")}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 font-mono text-slate-700 whitespace-nowrap tabular-nums">
                      {s.formattedSize}
                    </td>
                    <td className="p-3 text-slate-600 whitespace-nowrap">
                      {s.createdBy || t("System")}
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <a
                          href={`/api/backup/snapshots/${encodeURIComponent(s.filename)}`}
                          download={s.filename}
                          className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 shadow-2xs transition-colors"
                          title={t("Download Encrypted Snapshot File")}
                        >
                          <Download size={13} />
                        </a>
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => openRestoreModal({ type: "snapshot", snapshot: s })}
                          className="border-slate-200 bg-white hover:bg-slate-50 text-slate-800 shadow-2xs text-[11px]"
                        >
                          <RotateCcw size={11} />
                          {t("Restore")}
                        </Button>
                        <button
                          type="button"
                          onClick={() => setSnapshotToDelete(s)}
                          className="inline-flex items-center justify-center rounded-lg border border-transparent p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                          title={t("Delete Snapshot")}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-col sm:flex-row items-center justify-between border-t border-slate-100 p-3 text-xs text-slate-500 gap-2">
          <span>
            {t("Showing {first} to {last} of {count} snapshots", { first: totalSnapshots === 0 ? 0 : (currentPage - 1) * pageSize + 1, last: Math.min(currentPage * pageSize, totalSnapshots), count: totalSnapshots })}
          </span>
          <div className="flex items-center gap-2">
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value={5}>{t("5 / page")}</option>
              <option value={10}>{t("10 / page")}</option>
              <option value={20}>{t("20 / page")}</option>
              <option value={50}>{t("50 / page")}</option>
            </select>
            <div className="flex items-center gap-1">
              <Button
                size="xs"
                aria-label={t("Previous page")}
                variant="secondary"
                onClick={() => setPage((p) => Math.max(p - 1, 1))}
                disabled={currentPage <= 1}
              >
                <ChevronLeft size={12} />
              </Button>
              <span className="px-2 font-mono text-[11px]">
                {currentPage} / {totalPages}
              </span>
              <Button
                size="xs"
                aria-label={t("Next page")}
                variant="secondary"
                onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
                disabled={currentPage >= totalPages}
              >
                <ChevronRight size={12} />
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* Confirmation & Pre-Restore Modal */}
      {restoreModalOpen && restoreTarget ? (
        <Modal
          isOpen={restoreModalOpen}
          onClose={() => {
            if (!restoreMutation.isPending) {
              setRestoreModalOpen(false);
              setRestoreTarget(null);
            }
          }}
          title={t("Authorize Database Rollback")}
          maxWidth="md"
        >
          <div className="p-5 space-y-4">
            {/* Warning Alert Banner */}
            <div className="rounded-xl border border-rose-200/90 bg-rose-50/60 p-3.5 flex items-start gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-100 text-rose-600 shrink-0 mt-0.5">
                <AlertTriangle size={17} />
              </div>
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-rose-900">
                  {t("Critical: Irreversible Database Overwrite")}
                </p>
                <p className="text-slate-600 leading-relaxed">
                  {t("Executing this operation replaces all current data with the data from the selected backup. Sales made after that backup are removed, and everyone is signed out.")}
                </p>
              </div>
            </div>

            {/* Target Details Card */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200/60">
                <span className="text-slate-500 font-medium">{t("Archive Source")}</span>
                <span className="font-mono text-[11px] font-semibold text-slate-800 bg-white border border-slate-200 px-2 py-0.5 rounded max-w-[240px] truncate">
                  {restoreTarget.type === "snapshot"
                    ? restoreTarget.snapshot.filename
                    : restoreTarget.data.filename}
                </span>
              </div>

              <div className="flex items-center justify-between pb-2 border-b border-slate-200/60">
                <span className="text-slate-500 font-medium">{t("Encryption & Integrity")}</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-full">
                  <Lock size={11} className="text-emerald-600" />
                  {t("AES-256-GCM Authenticated")}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">{t("Safety Mechanism")}</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-full">
                  <ShieldCheck size={12} className="text-emerald-600" />
                  {t("Auto-Snapshot Before Restore")}
                </span>
              </div>
            </div>

            {/* Password Input (If Password Protected) */}
            {((restoreTarget.type === "snapshot" && restoreTarget.snapshot.isPasswordProtected) ||
              (restoreTarget.type === "file" && restoreTarget.data.isPasswordProtected)) && (
              <div className="space-y-1.5">
                <label htmlFor="backup-decryption-password" className="block text-xs font-medium text-slate-700 flex items-center gap-1">
                  <KeyRound size={13} className="text-slate-500" />
                  {t("Decryption Password:")}
                </label>
                <input
                  id="backup-decryption-password"
                  type="password"
                  placeholder={t("Enter backup password")}
                  value={decryptPassword}
                  onChange={(e) => setDecryptPassword(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
            )}

            {/* Authorization Verification Input */}
            <div className="space-y-2 pt-1">
              <label className="block text-xs font-medium text-slate-700">
                {t("To go on, write")} <span className="font-mono font-bold text-rose-600 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded text-[11px]">RESTORE</span> {t("below:")}
              </label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="RESTORE"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value.toUpperCase())}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-center font-mono text-sm tracking-widest text-slate-900 placeholder:text-slate-300 placeholder:tracking-normal focus:border-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-600/10"
                />
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setRestoreModalOpen(false);
                  setRestoreTarget(null);
                }}
                disabled={restoreMutation.isPending}
                className="border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
              >
                {t("Cancel")}
              </Button>
              <Button
                size="sm"
                disabled={confirmText !== "RESTORE" || restoreMutation.isPending}
                isLoading={restoreMutation.isPending}
                onClick={() => restoreMutation.mutate()}
                className={`font-semibold shadow-xs transition-all ${
                  confirmText === "RESTORE"
                    ? "bg-rose-600 hover:bg-rose-700 text-white"
                    : "bg-slate-200 text-slate-400 cursor-not-allowed"
                }`}
              >
                <RotateCcw size={13} />
                {t("Authorize & Restore")}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {/* Delete Snapshot Confirmation Modal */}
      {snapshotToDelete ? (
        <Modal
          isOpen={Boolean(snapshotToDelete)}
          onClose={() => {
            if (!deleteSnapshotMutation.isPending) {
              setSnapshotToDelete(null);
            }
          }}
          title={t("Delete Backup Snapshot")}
          maxWidth="md"
        >
          <div className="p-5 space-y-4">
            <div className="rounded-xl border border-rose-200/90 bg-rose-50/60 p-3.5 flex items-start gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-100 text-rose-600 shrink-0 mt-0.5">
                <Trash2 size={16} />
              </div>
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-rose-900">
                  {t("Are you sure you want to permanently delete this snapshot?")}
                </p>
                <p className="text-slate-600 leading-relaxed">
                  {t("This action cannot be undone. The snapshot archive will be removed permanently from server storage.")}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">{t("Snapshot File")}</span>
                <span className="font-mono text-[11px] font-semibold text-slate-800 bg-white border border-slate-200 px-2 py-0.5 rounded max-w-[240px] truncate">
                  {snapshotToDelete.filename}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-200/60">
                <span className="text-slate-500 font-medium">{t("File Size")}</span>
                <span className="font-mono text-[11px] font-semibold text-slate-700">
                  {snapshotToDelete.formattedSize}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setSnapshotToDelete(null)}
                disabled={deleteSnapshotMutation.isPending}
                className="border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
              >
                {t("Cancel")}
              </Button>
              <Button
                size="sm"
                disabled={deleteSnapshotMutation.isPending}
                isLoading={deleteSnapshotMutation.isPending}
                onClick={() => deleteSnapshotMutation.mutate(snapshotToDelete.filename)}
                className="bg-rose-600 hover:bg-rose-700 text-white font-semibold shadow-xs"
              >
                <Trash2 size={13} />
                {t("Delete Snapshot")}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

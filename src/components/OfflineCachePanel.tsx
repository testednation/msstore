import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  HardDriveDownload,
  Save,
  Server,
  ShieldCheck,
  Trash2,
  Upload,
  WifiOff,
} from 'lucide-react';
import type { ProductPackageResponse, TransferItem } from '../types/store';
import { formatBytes, resolveLocalEngineOrigin } from '../utils/urlSanitizer';

interface OfflineCachePanelProps {
  cachedProducts: ProductPackageResponse[];
  completedTransfers: TransferItem[];
  offlineOnly: boolean;
  onToggleOfflineOnly: (next: boolean) => void;
  localEngineUrl: string;
  onSaveLocalEngineUrl: (url: string) => void;
  onImportLocalPackage: (file: File, expectedSha256?: string | null) => Promise<void>;
  onLoadProduct: (product: ProductPackageResponse) => void;
  onDeleteCachedProduct: (productId: string) => void;
  onSaveCompleted: (item: TransferItem) => void;
  onGoToFinder: () => void;
}

export const OfflineCachePanel: React.FC<OfflineCachePanelProps> = ({
  cachedProducts,
  completedTransfers,
  offlineOnly,
  onToggleOfflineOnly,
  localEngineUrl,
  onSaveLocalEngineUrl,
  onImportLocalPackage,
  onLoadProduct,
  onDeleteCachedProduct,
  onSaveCompleted,
  onGoToFinder,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [expectedHashInput, setExpectedHashInput] = useState('');
  const [importingFile, setImportingFile] = useState(false);
  const [engineDraft, setEngineDraft] = useState(localEngineUrl);

  const activeEngine = resolveLocalEngineOrigin();

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    e.target.value = '';
    if (!selected) return;
    setImportingFile(true);
    try {
      await onImportLocalPackage(selected, expectedHashInput.trim() || null);
      setExpectedHashInput('');
    } finally {
      setImportingFile(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Zero-API / Offline Runtime Controls */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Offline Vault &amp; Zero-API Mode
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Sideload runs directly in your browser without Vercel API calls. Store lookups, package manifests, and downloaded bundles are persisted in IndexedDB so the app works offline as an installed PWA.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0">
            <input
              type="checkbox"
              checked={offlineOnly}
              onChange={(e) => onToggleOfflineOnly(e.target.checked)}
              className="size-4 rounded border-slate-300 accent-[#4453E0]"
            />
            <WifiOff className="size-3.5 text-[#4453E0] dark:text-[#7A87FF]" />
            <span>Force Offline-Only Mode</span>
          </label>
        </div>

        <div className="grid gap-4 border-t border-slate-200 dark:border-slate-800 pt-4 md:grid-cols-2">
          {/* Local Package Importer & Offline SHA-256 Verifier */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <ShieldCheck className="size-4 text-emerald-600 dark:text-emerald-400" />
              <span>Offline Package Vault &amp; SHA-256 Verifier</span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Import any local <code className="font-mono">.msix</code>,{' '}
              <code className="font-mono">.msixbundle</code>,{' '}
              <code className="font-mono">.appx</code>, or installer file to store it in IndexedDB and verify its SHA-256 hash 100% offline.
            </p>
            <div className="mt-3 flex flex-col gap-2">
              <input
                type="text"
                value={expectedHashInput}
                onChange={(e) => setExpectedHashInput(e.target.value)}
                placeholder="Optional expected SHA-256 (64 hex chars)…"
                className="h-8 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-mono text-[11px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#4453E0] focus:outline-none"
              />
              <input
                ref={fileInputRef}
                type="file"
                accept=".msix,.msixbundle,.appx,.appxbundle,.emsix,.eappx,.exe,.msi,application/octet-stream"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={importingFile}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[#4453E0] px-3.5 text-xs font-semibold text-white hover:bg-[#3846C9] disabled:opacity-60"
              >
                <Upload className="size-3.5" />
                {importingFile ? 'Hashing & Storing Offline…' : 'Import & Verify Local Package'}
              </button>
            </div>
          </div>

          {/* Optional Local Companion Engine (never Vercel) */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <Server className="size-4 text-[#4453E0] dark:text-[#7A87FF]" />
                <span>Optional Local Companion Server</span>
              </div>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {offlineOnly
                  ? 'Offline-Only'
                  : activeEngine === null
                    ? 'Direct Browser (Zero API)'
                    : activeEngine || 'Localhost Engine'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Leave blank for zero-API direct browser mode + PowerShell FE3 scripts, or point to your own local{' '}
              <code className="font-mono">http://localhost:3000</code> instance to proxy UWP FE3 SOAP locally.
            </p>
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                onSaveLocalEngineUrl(engineDraft.trim());
              }}
            >
              <input
                type="url"
                value={engineDraft}
                onChange={(e) => setEngineDraft(e.target.value)}
                placeholder="http://localhost:3000 (optional)"
                className="h-8 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-mono text-[11px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#4453E0] focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex h-8 items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Save
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Completed Offline Packages */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-5 py-3">
          <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Completed Offline Packages ({completedTransfers.length})
          </h2>
        </div>

        {completedTransfers.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No completed offline packages stored yet. Download a bundle or import a local package above.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {completedTransfers.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {item.fileName}
                    </p>
                    {item.verificationStatus === 'verified' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                        <CheckCircle2 className="size-3" />
                        Verified
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    {item.appTitle} · {formatBytes(item.bytesDownloaded)} ·{' '}
                    {new Date(item.completedAt || item.updatedAt).toLocaleString()}
                  </p>
                  {item.computedSha256 && (
                    <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      SHA-256: {item.computedSha256}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onSaveCompleted(item)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
                >
                  <Save className="size-3.5" />
                  Save to Disk
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Cached Store Manifests */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-5 py-3">
          <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Cached Store Lookups ({cachedProducts.length})
          </h2>
        </div>

        {cachedProducts.length === 0 ? (
          <div className="p-8 text-center">
            <HardDriveDownload className="mx-auto size-8 text-slate-400" />
            <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
              No cached manifests yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Look up any app in Finder and its package catalog will be stored here for offline reference.
            </p>
            <button
              type="button"
              onClick={onGoToFinder}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#4453E0] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3846C9]"
            >
              Search Microsoft Store
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {cachedProducts.map((prod) => (
              <div
                key={prod.productId}
                className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {prod.iconUrl ? (
                    <img
                      src={prod.iconUrl}
                      alt={prod.title}
                      referrerPolicy="no-referrer"
                      className="size-10 shrink-0 rounded-lg border border-slate-200 dark:border-slate-800 object-cover"
                    />
                  ) : (
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#4453E0]/10 font-bold text-[#4453E0]">
                      {prod.title.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {prod.title}
                    </p>
                    <p className="truncate text-xs text-slate-600 dark:text-slate-400">
                      {prod.publisher ?? 'Microsoft Store'} ·{' '}
                      <span className="font-mono">{prod.productId}</span> · {prod.files.length}{' '}
                      packages · {prod.ring}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onLoadProduct(prod)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    Open Links
                    <ArrowRight className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCachedProduct(prod.productId)}
                    aria-label="Delete cached entry"
                    className="inline-flex size-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-rose-600"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

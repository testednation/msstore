import React, { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Laptop,
  RotateCcw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface ProtocolIntegrationPanelProps {
  onOpenBookmarklet: () => void;
  onTestProtocolLink: (link: string) => void;
  onToast: (kind: 'success' | 'error' | 'info', msg: string) => void;
}

export const ProtocolIntegrationPanel: React.FC<ProtocolIntegrationPanelProps> = ({
  onOpenBookmarklet,
  onTestProtocolLink,
  onToast,
}) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, swReady, install } = usePWAInstall();
  const [webProtoStatus, setWebProtoStatus] = useState<'idle' | 'registered' | 'unsupported'>('idle');
  const [copiedPs, setCopiedPs] = useState(false);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://localhost:3000';

  const installTakeoverPs1 = useMemo(() => {
    const safeOrigin = origin.replace(/"/g, '');
    return `# Sideload PWA — Windows Native Microsoft Store Protocol Takeover Installer
# Intercepts ms-windows-store://, ms-windows-store2://, and ms-store:// links
# No administrator privileges required (writes strictly to HKCU & %LOCALAPPDATA%)

$ErrorActionPreference = "Stop"
$AppOrigin = "${safeOrigin}"
$InstallDir = Join-Path $env:LOCALAPPDATA "Sideload"
$LauncherScript = Join-Path $InstallDir "launch-msstore.ps1"

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

# 1. Create URL-safe launcher script (preserves '&' query params & opens in standalone Edge/Chrome PWA window)
$LauncherContent = @'
param([string]$IncomingUrl)
$Origin = "__APP_ORIGIN__"
if (-not $IncomingUrl) {
  $Target = $Origin
} else {
  $Encoded = [System.Uri]::EscapeDataString($IncomingUrl)
  $Target = "$Origin/?link=$Encoded"
}

$BrowserPaths = @(
  "$env:ProgramFiles(x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "$env:ProgramFiles\\Microsoft\\Edge\\Application\\msedge.exe",
  "$env:ProgramFiles\\Google\\Chrome\\Application\\chrome.exe",
  "$env:ProgramFiles(x86)\\Google\\Chrome\\Application\\chrome.exe",
  "$env:LOCALAPPDATA\\Google\\Chrome\\Application\\chrome.exe"
)
$Browser = $BrowserPaths | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($Browser) {
  Start-Process -FilePath $Browser -ArgumentList "--app=$Target"
} else {
  Start-Process $Target
}
'@
$LauncherContent = $LauncherContent.Replace("__APP_ORIGIN__", $AppOrigin)
Set-Content -Path $LauncherScript -Value $LauncherContent -Encoding UTF8

$OpenCommand = "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \`"$LauncherScript\`" \`"%1\`""
$ProgId = "SideloadPWA.MSStore"

# 2. Register ProgID & direct HKCU URL classes
$Protocols = @("ms-windows-store", "ms-windows-store2", "ms-store")

New-Item -Path "HKCU:\\Software\\Classes\\$ProgId\\shell\\open\\command" -Force | Out-Null
Set-ItemProperty -Path "HKCU:\\Software\\Classes\\$ProgId" -Name "(Default)" -Value "URL:Sideload MS Store Handler"
New-ItemProperty -Path "HKCU:\\Software\\Classes\\$ProgId" -Name "URL Protocol" -Value "" -Force | Out-Null
Set-ItemProperty -Path "HKCU:\\Software\\Classes\\$ProgId\\shell\\open\\command" -Name "(Default)" -Value $OpenCommand

foreach ($Proto in $Protocols) {
  $KeyPath = "HKCU:\\Software\\Classes\\$Proto"
  New-Item -Path "$KeyPath\\shell\\open\\command" -Force | Out-Null
  Set-ItemProperty -Path $KeyPath -Name "(Default)" -Value "URL:Sideload MS Store Protocol"
  New-ItemProperty -Path $KeyPath -Name "URL Protocol" -Value "" -Force | Out-Null
  Set-ItemProperty -Path "$KeyPath\\shell\\open\\command" -Name "(Default)" -Value $OpenCommand
}

# 3. Register Sideload PWA in Windows Default Apps (Settings -> Apps -> Default apps)
$CapPath = "HKCU:\\Software\\SideloadPWA\\Capabilities"
New-Item -Path "$CapPath\\URLAssociations" -Force | Out-Null
Set-ItemProperty -Path $CapPath -Name "ApplicationName" -Value "Sideload PWA"
Set-ItemProperty -Path $CapPath -Name "ApplicationDescription" -Value "Direct Microsoft Store MSIX/APPX Package Downloader"
foreach ($Proto in $Protocols) {
  Set-ItemProperty -Path "$CapPath\\URLAssociations" -Name $Proto -Value $ProgId
}
New-Item -Path "HKCU:\\Software\\RegisteredApplications" -Force | Out-Null
Set-ItemProperty -Path "HKCU:\\Software\\RegisteredApplications" -Name "SideloadPWA" -Value "Software\\SideloadPWA\\Capabilities"

Write-Host ""
Write-Host "Sideload protocol takeover installed successfully!" -ForegroundColor Green
Write-Host "Launcher saved to: $LauncherScript" -ForegroundColor Gray
Write-Host ""
Write-Host "Note for Windows 11: If Microsoft Store still intercepts links due to UserChoice," -ForegroundColor Yellow
Write-Host "select 'Sideload PWA' for MS-WINDOWS-STORE in Windows Default Apps settings." -ForegroundColor Yellow
Start-Process "ms-settings:defaultapps"
`;
  }, [origin]);

  const restoreDefaultPs1 = useMemo(() => {
    return `# Restore Default Windows Microsoft Store Protocol Handler
$ErrorActionPreference = "SilentlyContinue"

foreach ($Key in @(
  "HKCU:\\Software\\Classes\\ms-windows-store",
  "HKCU:\\Software\\Classes\\ms-windows-store2",
  "HKCU:\\Software\\Classes\\ms-store",
  "HKCU:\\Software\\Classes\\SideloadPWA.MSStore",
  "HKCU:\\Software\\SideloadPWA"
)) {
  if (Test-Path $Key) { Remove-Item -Path $Key -Recurse -Force }
}

Remove-ItemProperty -Path "HKCU:\\Software\\RegisteredApplications" -Name "SideloadPWA" -ErrorAction SilentlyContinue

$InstallDir = Join-Path $env:LOCALAPPDATA "Sideload"
if (Test-Path $InstallDir) {
  Remove-Item -Path $InstallDir -Recurse -Force
}

Write-Host "Default Microsoft Store protocol handlers restored!" -ForegroundColor Green
`;
  }, []);

  const takeoverRegContent = useMemo(() => {
    const safeOrigin = origin.replace(/"/g, '');
    const psCmd = `powershell.exe -NoProfile -WindowStyle Hidden -Command \\"Start-Process ('${safeOrigin}/?link=' + [uri]::EscapeDataString('%1'))\\"`;
    return [
      'Windows Registry Editor Version 5.00',
      '',
      '; Sideload — Route ms-windows-store:// and ms-store:// links cleanly (URL-encoded & safe)',
      '[HKEY_CURRENT_USER\\Software\\Classes\\ms-windows-store]',
      '@="URL:Sideload MS Store Protocol"',
      '"URL Protocol"=""',
      '',
      '[HKEY_CURRENT_USER\\Software\\Classes\\ms-windows-store\\DefaultIcon]',
      '@="msedge.exe,0"',
      '',
      '[HKEY_CURRENT_USER\\Software\\Classes\\ms-windows-store\\shell\\open\\command]',
      `@="${psCmd}"`,
      '',
      '[HKEY_CURRENT_USER\\Software\\Classes\\ms-store]',
      '@="URL:Sideload MS Store Protocol"',
      '"URL Protocol"=""',
      '',
      '[HKEY_CURRENT_USER\\Software\\Classes\\ms-store\\shell\\open\\command]',
      `@="${psCmd}"`,
      '',
    ].join('\r\n');
  }, [origin]);

  const restoreRegContent = useMemo(() => {
    return [
      'Windows Registry Editor Version 5.00',
      '',
      '; Remove user-level overrides so Windows restores the default Microsoft Store handler',
      '[-HKEY_CURRENT_USER\\Software\\Classes\\ms-windows-store]',
      '[-HKEY_CURRENT_USER\\Software\\Classes\\ms-windows-store2]',
      '[-HKEY_CURRENT_USER\\Software\\Classes\\ms-store]',
      '[-HKEY_CURRENT_USER\\Software\\Classes\\SideloadPWA.MSStore]',
      '[-HKEY_CURRENT_USER\\Software\\SideloadPWA]',
      '',
    ].join('\r\n');
  }, []);

  const powerShellOneLiner = useMemo(() => {
    const safeOrigin = origin.replace(/"/g, '');
    return `$cmd = 'powershell.exe -NoProfile -WindowStyle Hidden -Command "Start-Process (''${safeOrigin}/?link='' + [uri]::EscapeDataString(''%1''))"'; @('ms-windows-store','ms-windows-store2','ms-store') | ForEach-Object { $k = "HKCU:\\Software\\Classes\\$_"; New-Item "$k\\shell\\open\\command" -Force | Out-Null; Set-ItemProperty $k "(Default)" "URL:Sideload MS Store"; New-ItemProperty $k "URL Protocol" -Value "" -Force | Out-Null; Set-ItemProperty "$k\\shell\\open\\command" "(Default)" $cmd }; Write-Host "Sideload MS Store takeover active!" -ForegroundColor Green`;
  }, [origin]);

  const downloadTextFile = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const handleRegisterWebProtocol = () => {
    if (typeof navigator.registerProtocolHandler !== 'function') {
      setWebProtoStatus('unsupported');
      onToast('error', 'Browser does not support navigator.registerProtocolHandler.');
      return;
    }
    try {
      navigator.registerProtocolHandler('web+msstore', `${origin}/?link=%s`);
      try {
        navigator.registerProtocolHandler('web+ms-windows-store', `${origin}/?link=%s`);
      } catch {
        // Ignore if browser limits consecutive prompts to one per user gesture
      }
      setWebProtoStatus('registered');
      onToast('success', 'Registered web+msstore:// handler in your browser.');
    } catch (err) {
      setWebProtoStatus('unsupported');
      onToast(
        'error',
        err instanceof Error ? err.message : 'Protocol registration blocked by browser context.'
      );
    }
  };

  const handleCopyPs = async () => {
    try {
      await navigator.clipboard.writeText(powerShellOneLiner);
      setCopiedPs(true);
      onToast('success', 'PowerShell takeover command copied.');
      window.setTimeout(() => setCopiedPs(false), 1800);
    } catch {
      onToast('error', 'Failed to copy command');
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Install as Offline PWA &amp; Take Over MS Store Protocol
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Install Sideload as a standalone desktop/mobile Progressive Web App with offline caching, then bind{' '}
          <code className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-xs">
            ms-windows-store://
          </code>{' '}
          and{' '}
          <code className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-xs">
            web+msstore://
          </code>{' '}
          links so every Microsoft Store link opens directly inside Sideload.
        </p>
      </div>

      {/* Step 1: PWA Offline Installation */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#4453E0]/10 text-[#4453E0] dark:text-[#7A87FF]">
              <Laptop className="size-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                01. Install as Standalone Offline PWA
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Installs Sideload to your Start Menu / Taskbar / Home Screen with offline Service Worker precaching, single-window{' '}
                <code className="font-mono text-xs">launch_handler</code>, and declared{' '}
                <code className="font-mono text-xs">protocol_handlers</code>.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck
                    className={`size-3.5 ${
                      swReady ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                    }`}
                  />
                  {swReady ? 'Offline Service Worker active' : 'Service Worker initializing…'}
                </span>
                {isInIframe && (
                  <span className="text-amber-700 dark:text-amber-400">
                    · Open this app in its own top-level browser tab (Edge/Chrome) to enable one-click OS installation.
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="shrink-0">
            {isInstalled ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <Check className="size-4" />
                Installed as Standalone PWA
              </span>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={async () => {
                  const accepted = await install();
                  if (accepted) {
                    onToast('success', 'Sideload PWA installed! Now configure Step 03 for OS protocol takeover.');
                  }
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[#4453E0] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#3846C9] whitespace-nowrap shrink-0"
              >
                <Download className="size-3.5" />
                Install Sideload PWA
              </button>
            ) : isIOS ? (
              <span className="text-xs text-slate-600 dark:text-slate-400">
                Safari: tap <strong>Share → Add to Home Screen</strong>
              </span>
            ) : (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Edge/Chrome: click the <strong>Install</strong> icon in the address bar
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Step 2: Browser web+msstore:// registration */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#4453E0]/10 text-[#4453E0] dark:text-[#7A87FF]">
              <Globe className="size-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                02. Browser Protocol Handler (<span className="font-mono text-sm">web+msstore://</span>)
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Registers{' '}
                <code className="font-mono text-xs">web+msstore://</code> and{' '}
                <code className="font-mono text-xs">web+ms-windows-store://</code> directly in Edge/Chrome via Web Standards and the PWA manifest.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onTestProtocolLink('ms-windows-store://pdp/?ProductId=9WZDNCRFHVN5')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-[#4453E0]/50 hover:text-[#4453E0]"
                >
                  <ExternalLink className="size-3" />
                  Test Calculator (UWP)
                </button>
                <button
                  type="button"
                  onClick={() => onTestProtocolLink('ms-windows-store://pdp/?ProductId=XP9KHM4BK9FZ7Q')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-[#4453E0]/50 hover:text-[#4453E0]"
                >
                  <ExternalLink className="size-3" />
                  Test VS Code (Spark)
                </button>
                <button
                  type="button"
                  onClick={() => onTestProtocolLink('ms-windows-store://search/?query=Spotify')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-[#4453E0]/50 hover:text-[#4453E0]"
                >
                  <ExternalLink className="size-3" />
                  Test Search Link
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRegisterWebProtocol}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3.5 py-2 text-xs font-semibold text-white dark:text-slate-900 transition-colors hover:opacity-90 whitespace-nowrap shrink-0"
            >
              {webProtoStatus === 'registered' ? 'Registered' : 'Register Web Handler'}
            </button>
          </div>
        </div>
      </section>

      {/* Step 3: Windows OS Native Protocol Takeover */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex items-start gap-3.5">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#4453E0]/10 text-[#4453E0] dark:text-[#7A87FF]">
            <Terminal className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              03. Windows Native <span className="font-mono text-sm">ms-windows-store://</span> &amp;{' '}
              <span className="font-mono text-sm">ms-store://</span> Takeover
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Takes over Windows protocol links (<code className="font-mono text-xs">ms-windows-store://</code>,{' '}
              <code className="font-mono text-xs">ms-windows-store2://</code>, and{' '}
              <code className="font-mono text-xs">ms-store://</code>) without admin rights, safely URL-encoding all query parameters and launching directly inside your standalone Edge/Chrome Sideload PWA window. Also registers <strong>Sideload PWA</strong> in Windows 10/11 <em>Default Apps</em>.
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  downloadTextFile(installTakeoverPs1, 'Install-Sideload-MSStore-Takeover.ps1');
                  onToast(
                    'success',
                    'Downloaded PowerShell takeover installer. Right-click -> Run with PowerShell.'
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#4453E0] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#3846C9] whitespace-nowrap shrink-0"
              >
                <Download className="size-3.5" />
                Download PWA Takeover Installer (.ps1)
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadTextFile(restoreDefaultPs1, 'Restore-Default-MSStore.ps1');
                  onToast('info', 'Downloaded restore script to revert Microsoft Store defaults.');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="size-3.5" />
                Restore Default (.ps1)
              </button>
              <button
                type="button"
                onClick={() => downloadTextFile(takeoverRegContent, 'Sideload-Takeover-MSStore.reg')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Download className="size-3.5" />
                Takeover .reg
              </button>
              <button
                type="button"
                onClick={() => downloadTextFile(restoreRegContent, 'Restore-Default-MSStore.reg')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Restore .reg
              </button>
              <button
                type="button"
                onClick={onOpenBookmarklet}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Code2 className="size-3.5 text-[#4453E0]" />
                Browser Bookmarklet
              </button>
            </div>

            <div className="mt-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Quick one-liner for Windows PowerShell (No admin required)
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyPs()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {copiedPs ? (
                    <Check className="size-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  {copiedPs ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="mt-2 overflow-x-auto font-mono text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                {powerShellOneLiner}
              </pre>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
